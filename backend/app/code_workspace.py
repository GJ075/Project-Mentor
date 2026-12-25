"""V1.1 受控代码工作区：限定在用户授权目录内的安全读写、树、搜索与差异。

安全边界：
- 唯一授权根目录来自 WORKSPACE_ROOT（显式配置）；未配置时全部代码功能关闭。
- 拒绝路径穿越、绝对路径、驱动器路径、反斜杠混淆。
- 拒绝访问敏感文件（.env、密钥、凭证等）与常见依赖/版本控制目录。
- 逐段检查符号链接，解析后的真实路径必须仍在授权根目录内。
- 写入使用同目录临时文件 + 原子替换（os.replace），失败时原文件不受影响。
"""

from __future__ import annotations

import difflib
import os
import re
import tempfile
from pathlib import Path

from .config import settings

MAX_TREE_FILES = 500
MAX_TREE_DEPTH = 6
MAX_FILE_BYTES = 300_000
MAX_AI_CHARS = 24_000
MAX_SEARCH_RESULTS = 40
MAX_SEARCH_FILES = 300
MAX_SEARCH_BYTES = 2_000_000

BLOCKED_DIRS = {
    ".git", ".ssh", ".aws", ".gnupg", ".venv", "venv", "node_modules", "__pycache__",
    ".pytest_cache", "dist", "build", ".next", ".idea", ".vscode", ".mentor_backups",
}

_SENSITIVE_EXACT = {
    ".env", ".npmrc", ".pypirc", ".netrc", ".htpasswd", "id_rsa", "id_dsa", "id_ecdsa",
    "id_ed25519", "known_hosts", "credentials.json", "secrets.json", "service-account.json",
}
_SENSITIVE_SUFFIXES = (".pem", ".key", ".p12", ".pfx", ".crt", ".cer", ".keystore", ".jks", ".kdbx")
_SENSITIVE_PARTS = ("secret", "credential", "private_key", "private-key")


class CodeWorkspaceError(Exception):
    def __init__(self, status_code: int, detail: str):
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail


def is_sensitive_name(name: str) -> bool:
    low = name.lower()
    if low == ".env" or low.startswith(".env."):
        return True
    if low in _SENSITIVE_EXACT:
        return True
    if low.endswith(_SENSITIVE_SUFFIXES):
        return True
    if any(part in low for part in _SENSITIVE_PARTS):
        return True
    return False


def workspace_root() -> Path:
    raw = (settings.workspace_root or "").strip()
    if not raw:
        raise CodeWorkspaceError(
            503,
            "尚未授权代码目录。请在项目根目录 .env 中设置 WORKSPACE_DIR（Docker Compose 会挂载到 /workspace）或直接设置 WORKSPACE_ROOT，或在界面中授权本地项目目录后使用。",
        )
    root = Path(raw).expanduser().resolve()
    if not root.is_dir():
        raise CodeWorkspaceError(503, f"已授权的代码目录不存在：{root.name or raw}")
    return root


def workspace_info() -> dict:
    try:
        root = workspace_root()
    except CodeWorkspaceError as exc:
        return {"configured": False, "root_name": "", "root_path": "", "message": exc.detail}
    return {"configured": True, "root_name": root.name, "root_path": str(root), "message": ""}


def set_workspace_root(raw_path: str) -> Path:
    """用户显式授权/切换本地代码目录；拒绝文件、根目录与用户主目录本身。"""
    text = (raw_path or "").strip()
    if not text:
        raise CodeWorkspaceError(422, "代码目录路径不能为空")
    if "\x00" in text:
        raise CodeWorkspaceError(422, "代码目录路径包含非法字符")
    try:
        root = Path(text).expanduser().resolve()
    except OSError as exc:
        raise CodeWorkspaceError(422, "代码目录路径无法解析") from exc
    if not root.exists() or not root.is_dir():
        raise CodeWorkspaceError(422, "指定的代码目录不存在或不是目录")
    try:
        if root == Path(root.anchor) or root == Path.home().resolve():
            raise CodeWorkspaceError(422, "为安全起见，不能把整个磁盘根目录或用户主目录作为授权代码目录")
    except OSError:
        pass
    return root


def normalize_relative_path(rel: str) -> str:
    if not isinstance(rel, str):
        raise CodeWorkspaceError(422, "文件路径无效")
    rel = rel.strip()
    if not rel:
        raise CodeWorkspaceError(422, "文件路径不能为空")
    if "\x00" in rel:
        raise CodeWorkspaceError(400, "文件路径包含非法字符")
    if "\\" in rel:
        raise CodeWorkspaceError(400, "文件路径请使用 / 分隔")
    if rel.startswith("/") or re.match(r"^[A-Za-z]:", rel):
        raise CodeWorkspaceError(400, "只允许访问已授权目录内的相对路径")
    parts = [part for part in rel.split("/") if part not in ("", ".")]
    if not parts or any(part == ".." for part in parts):
        raise CodeWorkspaceError(400, "不允许路径穿越")
    return "/".join(parts)


def resolve_workspace_path(rel: str) -> tuple[Path, Path, str]:
    """返回 (root, resolved_path, clean_relative_path)。只做校验，不要求文件存在。"""
    root = workspace_root()
    clean = normalize_relative_path(rel)
    parts = clean.split("/")
    for index, part in enumerate(parts):
        low = part.lower()
        if low in BLOCKED_DIRS:
            raise CodeWorkspaceError(403, f"目录 {part} 不允许访问")
        if low == ".env" or low.startswith(".env."):
            raise CodeWorkspaceError(403, "敏感文件不允许访问")
        if index < len(parts) - 1 and is_sensitive_name(part):
            raise CodeWorkspaceError(403, "敏感目录不允许访问")
    if is_sensitive_name(parts[-1]):
        raise CodeWorkspaceError(403, "敏感文件不允许访问")

    current = root
    for part in parts:
        current = current / part
        if current.is_symlink():
            raise CodeWorkspaceError(400, "不允许通过符号链接访问授权目录之外的内容")
    try:
        resolved = current.resolve()
    except OSError as exc:
        raise CodeWorkspaceError(400, "文件路径无法解析") from exc
    try:
        resolved.relative_to(root)
    except ValueError as exc:
        raise CodeWorkspaceError(400, "路径超出已授权目录") from exc
    return root, resolved, clean


def _decode_text(data: bytes) -> str:
    if b"\x00" in data[:4096]:
        raise CodeWorkspaceError(415, "该文件可能是二进制文件，V1.1 暂不支持查看")
    try:
        return data.decode("utf-8")
    except UnicodeDecodeError as exc:
        raise CodeWorkspaceError(415, "该文件不是 UTF-8 文本文件，V1.1 暂不支持查看") from exc


def inspect_target(rel: str) -> tuple[Path, Path, str, bool, str | None]:
    """用于读取或修改前的检查，返回 (root, target, clean, exists, original_content)。"""
    root, target, clean = resolve_workspace_path(rel)
    if target.exists():
        if target.is_symlink():
            raise CodeWorkspaceError(400, "不允许通过符号链接修改文件")
        if not target.is_file():
            raise CodeWorkspaceError(400, "目标路径不是文件")
        if target.stat().st_size > MAX_FILE_BYTES:
            raise CodeWorkspaceError(413, "文件过大（超过 300KB），V1.1 暂不支持读取或修改")
        content = _decode_text(target.read_bytes())
        return root, target, clean, True, content
    parent = target.parent
    if not parent.exists() or not parent.is_dir():
        raise CodeWorkspaceError(404, "目标文件所在目录不存在")
    try:
        parent.resolve().relative_to(root)
    except ValueError as exc:
        raise CodeWorkspaceError(400, "路径超出已授权目录") from exc
    return root, target, clean, False, None


def read_workspace_file(rel: str) -> dict:
    _root, target, clean, exists, content = inspect_target(rel)
    if not exists or content is None:
        raise CodeWorkspaceError(404, "文件不存在")
    return {"path": clean, "content": content, "size": len(content.encode("utf-8"))}


def _iter_files(root: Path):
    count = 0
    for dirpath, dirnames, filenames in os.walk(root, followlinks=False):
        current_dir = Path(dirpath)
        kept = []
        for name in sorted(dirnames):
            candidate = current_dir / name
            if candidate.is_symlink() or name.lower() in BLOCKED_DIRS or is_sensitive_name(name):
                continue
            kept.append(name)
        dirnames[:] = kept
        for name in sorted(filenames):
            candidate = current_dir / name
            if candidate.is_symlink() or is_sensitive_name(name) or not candidate.is_file():
                continue
            count += 1
            if count > MAX_TREE_FILES:
                return
            yield candidate, candidate.relative_to(root).as_posix()


def _walk_tree(root: Path, directory: Path, depth: int, counter: list[int]) -> list[dict]:
    entries: list[dict] = []
    try:
        children = sorted(directory.iterdir(), key=lambda p: (not p.is_dir(), p.name.lower()))
    except OSError:
        return entries
    for child in children:
        if counter[0] >= MAX_TREE_FILES:
            break
        name = child.name
        if child.is_symlink() or is_sensitive_name(name) or name.lower() in BLOCKED_DIRS:
            continue
        rel = child.relative_to(root).as_posix()
        if child.is_dir():
            counter[0] += 1
            sub = _walk_tree(root, child, depth + 1, counter) if depth < MAX_TREE_DEPTH else []
            entries.append({"name": name, "path": rel, "type": "dir", "children": sub})
        elif child.is_file():
            counter[0] += 1
            try:
                size = child.stat().st_size
            except OSError:
                size = 0
            entries.append({"name": name, "path": rel, "type": "file", "size": size})
    return entries


def build_workspace_tree() -> dict:
    root = workspace_root()
    counter = [0]
    files = _walk_tree(root, root, 0, counter)
    return {"root_name": root.name, "files": files, "truncated": counter[0] >= MAX_TREE_FILES}


def search_workspace_code(query: str) -> list[dict]:
    q = query.strip()
    if not q:
        raise CodeWorkspaceError(422, "搜索关键词不能为空")
    if len(q) > 200:
        raise CodeWorkspaceError(422, "搜索关键词过长")
    root = workspace_root()
    needle = q.lower()
    results: list[dict] = []
    scanned_bytes = 0
    scanned_files = 0
    for path, rel in _iter_files(root):
        if len(results) >= MAX_SEARCH_RESULTS or scanned_bytes >= MAX_SEARCH_BYTES or scanned_files >= MAX_SEARCH_FILES:
            break
        try:
            data = path.read_bytes()
        except OSError:
            continue
        scanned_files += 1
        scanned_bytes += len(data)
        if len(data) > MAX_FILE_BYTES or b"\x00" in data[:4096]:
            continue
        try:
            text = data.decode("utf-8")
        except UnicodeDecodeError:
            continue
        for lineno, line in enumerate(text.splitlines(), start=1):
            if needle in line.lower():
                results.append({"path": rel, "line": lineno, "text": line.strip()[:200]})
                if len(results) >= MAX_SEARCH_RESULTS:
                    break
    return results


def compute_unified_diff(rel_path: str, original: str | None, proposed: str) -> str:
    fromfile = "/dev/null" if original is None else f"a/{rel_path}"
    tofile = f"b/{rel_path}"
    original_lines = (original or "").splitlines(keepends=True)
    proposed_lines = proposed.splitlines(keepends=True)
    diff = difflib.unified_diff(original_lines, proposed_lines, fromfile=fromfile, tofile=tofile)
    return "".join(diff)


def atomic_write_text(root: Path, target: Path, content: str) -> None:
    parent = target.parent
    try:
        parent.resolve().relative_to(root)
    except ValueError as exc:
        raise CodeWorkspaceError(400, "路径超出已授权目录") from exc
    if not parent.is_dir():
        raise CodeWorkspaceError(404, "目标文件所在目录不存在")
    if parent.is_symlink():
        raise CodeWorkspaceError(400, "不允许通过符号链接写入文件")
    if target.exists() and (target.is_symlink() or not target.is_file()):
        raise CodeWorkspaceError(400, "目标路径不是可写入的普通文件")
    tmp_path: str | None = None
    try:
        fd, tmp_path = tempfile.mkstemp(prefix=".mentor_tmp_", dir=str(parent))
        with os.fdopen(fd, "w", encoding="utf-8", newline="") as handle:
            handle.write(content)
        os.replace(tmp_path, target)
        tmp_path = None
    except OSError as exc:
        raise CodeWorkspaceError(500, "写入文件失败，原文件保持不变") from exc
    finally:
        if tmp_path and os.path.exists(tmp_path):
            try:
                os.remove(tmp_path)
            except OSError:
                pass


def delete_workspace_file(root: Path, target: Path) -> None:
    if not target.exists():
        raise CodeWorkspaceError(404, "目标文件不存在")
    if target.is_symlink() or not target.is_file():
        raise CodeWorkspaceError(400, "目标路径不是普通文件")
    try:
        target.resolve().relative_to(root)
    except ValueError as exc:
        raise CodeWorkspaceError(400, "路径超出已授权目录") from exc
    try:
        target.unlink()
    except OSError as exc:
        raise CodeWorkspaceError(500, "删除文件失败") from exc
