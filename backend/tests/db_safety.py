"""自动化测试数据库隔离保护。

任何会清理数据的测试只允许连接独立的测试数据库：
- PostgreSQL：数据库名必须为 project_mentor_test，或以 _test 结尾；
- SQLite：仅允许内存库或文件名包含 test 的独立文件。

检查失败时立即抛出 UnsafeTestDatabaseError，调用方不会执行任何清理操作。
不提供关闭该检查的环境变量或命令行开关。
"""

from __future__ import annotations

from urllib.parse import unquote, urlparse

SAFE_POSTGRES_DB_NAME = "project_mentor_test"


class UnsafeTestDatabaseError(RuntimeError):
    """当前数据库连接不是安全的测试数据库。"""


def database_name_from_url(database_url: str) -> str:
    parsed = urlparse(database_url)
    return unquote((parsed.path or "").lstrip("/"))


def is_safe_test_database_url(database_url: str) -> bool:
    parsed = urlparse(database_url)
    scheme = (parsed.scheme or "").lower()
    name = database_name_from_url(database_url)
    if scheme.startswith("sqlite"):
        if name == ":memory:":
            return True
        basename = name.replace("\\", "/").rsplit("/", 1)[-1]
        return "test" in basename.lower()
    if scheme.startswith("postgresql") or scheme.startswith("postgres"):
        return name == SAFE_POSTGRES_DB_NAME or name.endswith("_test")
    return False


def assert_safe_test_database(database_url: str) -> None:
    if is_safe_test_database_url(database_url):
        return
    name = database_name_from_url(database_url) or "<empty>"
    raise UnsafeTestDatabaseError(
        "拒绝在非测试数据库上运行自动化测试或清理数据："
        f"当前数据库为 {name!r}。"
        "PostgreSQL 测试库必须命名为 project_mentor_test 或以 _test 结尾；"
        "SQLite 测试库必须是内存库或文件名包含 test 的独立文件。"
        "已终止，未执行任何清理操作。"
    )
