import json
import sys
from pathlib import Path

import pytest

TESTS_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(TESTS_DIR))

import test_core_flow as core  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.config import settings  # noqa: E402
from app.main import app  # noqa: E402
from app.mentor.teaching import decide_mode, is_code_change_intent  # noqa: E402


@pytest.fixture(scope="session")
def client():
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture(autouse=True)
def clean_v12_database(client):
    core._wipe_database()
    yield


@pytest.fixture
def fake_llm(monkeypatch):
    fake = core.FakeLLM()
    monkeypatch.setattr(core.DeepSeekClient, "stream", fake.stream)
    monkeypatch.setattr(core.DeepSeekClient, "complete", fake.complete)
    return fake


@pytest.fixture
def workspace(tmp_path, monkeypatch):
    root = tmp_path / "project-code"
    (root / "src").mkdir(parents=True)
    (root / "src" / "app.py").write_bytes(
        b"def add(a, b):\n    return a + b\n\n\ndef subtract(a, b):\n    return a - b\n"
    )
    (root / "README.md").write_bytes(b"# Demo\n")
    (root / ".env").write_bytes(b"SECRET=top-secret\n")
    (tmp_path / "outside.txt").write_bytes(b"outside-secret\n")
    monkeypatch.setattr(settings, "workspace_root", str(root))
    return root


def raw_read(path: Path) -> str:
    return path.read_bytes().decode("utf-8")


def create_project(client, name="淘宝客服 Agent", goal="做一个能查询订单、处理售后的淘宝客服 Agent") -> dict:
    return core.create_project(client, name=name, goal=goal)


def send(client, session_id: int, content: str, task_id=None, active_file=None, selected_code=None):
    payload = {"content": content}
    if task_id is not None:
        payload["task_id"] = task_id
    if active_file is not None:
        payload["active_file"] = active_file
    if selected_code is not None:
        payload["selected_code"] = selected_code
    r = client.post(f"/api/sessions/{session_id}/messages/stream", json=payload)
    if r.status_code != 200:
        return r.status_code, [r.json()]
    return 200, core.parse_sse(r.text)


def batch_payload(files, summary="修改说明", risks=None, dependencies=None):
    return json.dumps({
        "summary": summary,
        "risks": risks or [],
        "dependencies": dependencies or [],
        "files": files,
    }, ensure_ascii=False)


def test_v12_intent_and_selected_code_context(client, workspace, fake_llm):
    assert decide_mode("这段代码是什么意思？", "mentor")[0] == "engineering_assistant"
    assert decide_mode("帮我增加订单查询功能", "mentor")[0] == "engineering_assistant"
    assert decide_mode("什么是 RRF 融合？", "mentor")[0] == "mentor"
    assert is_code_change_intent("帮我增加订单查询功能") is True
    assert is_code_change_intent("请删除 src/app.py 文件") is True
    assert is_code_change_intent("这段代码是什么意思？") is False
    assert is_code_change_intent("优化一下", has_active_file=True) is True

    project = create_project(client)
    session = core.create_session(client, project["id"])
    selected = "def add(a, b):\n    return a + b"
    status, events = send(
        client, session["id"], "这段代码是什么意思？",
        active_file="src/app.py", selected_code=selected,
    )
    assert status == 200
    assert events[0]["mode"] == "engineering_assistant"
    assert not [e for e in events if e["type"] in ("code_batch", "code_batch_error")]
    sent = fake_llm.stream_calls[-1]
    joined = "\n".join(m["content"] for m in sent)
    assert "用户当前在代码工作区打开的授权文件：src/app.py" in joined
    assert "def add(a, b)" in joined
    assert "用户在当前编辑器中选中的代码片段" in joined
    assert selected in joined
    assert "SECRET=top-secret" not in joined
    # 纯解释代码不触发代码修改方案生成
    assert fake_llm.complete_calls == []

    # 敏感文件不能作为选中代码上下文泄露
    status, events = send(
        client, session["id"], "这段代码是什么意思？",
        active_file=".env", selected_code="SECRET=top-secret",
    )
    assert status == 200
    # 选中代码由用户主动提供，允许作为资料；但读取 .env 必须失败且不泄露磁盘内容
    sent = fake_llm.stream_calls[-1]
    joined = "\n".join(m["content"] for m in sent)
    assert "无法读取：敏感文件不允许访问" in joined


def test_v12_workspace_config_api(client, tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "workspace_root", "")
    info = client.get("/api/code/workspace").json()
    assert info["configured"] is False
    root = tmp_path / "my-project"
    root.mkdir()
    (root / "a.py").write_text("print('hi')\n", encoding="utf-8")

    r = client.put("/api/code/workspace", json={"path": str(root), "confirm": False})
    assert r.status_code == 422
    r = client.put("/api/code/workspace", json={"path": str(root / "a.py"), "confirm": True})
    assert r.status_code == 422
    r = client.put("/api/code/workspace", json={"path": str(tmp_path / "missing"), "confirm": True})
    assert r.status_code == 422
    r = client.put("/api/code/workspace", json={"path": str(root), "confirm": True})
    assert r.status_code == 200, r.text
    data = r.json()
    assert data["configured"] is True and data["saved"] is True
    assert data["root_name"] == "my-project"
    assert settings.workspace_root == str(root.resolve())
    tree = client.get("/api/code/tree").json()
    assert tree["configured"] is True and "a.py" in json.dumps(tree)


def test_v12_chat_triggers_multi_file_batch_pending_apply_undo(client, workspace, fake_llm):
    project = create_project(client)
    session = core.create_session(client, project["id"])
    target = workspace / "src" / "app.py"
    original = raw_read(target)
    modified = original + "\n\ndef is_valid(value):\n    return isinstance(value, int)\n"
    helper = "def is_int(value):\n    return isinstance(value, int)\n"
    fake_llm.stream_parts = ["好的，我先给出两个文件的修改方案。"]
    fake_llm.complete_text = batch_payload(
        [
            {
                "path": "src/app.py", "summary": "增加 is_valid 校验函数",
                "action": "modify", "new_content": modified,
            },
            {
                "path": "src/helpers.py", "summary": "新建校验工具函数",
                "action": "create", "new_content": helper,
            },
        ],
        summary="为订单查询增加参数校验工具",
        risks=["保持现有函数签名不变"],
        dependencies=["src/app.py 使用 src/helpers.py 中的 is_int"],
    )

    status, events = send(
        client, session["id"],
        "帮我给 src/app.py 增加参数校验函数，并新建一个校验工具函数文件",
        active_file="src/app.py", selected_code="def add(a, b):\n    return a + b",
    )
    assert status == 200
    assert events[0]["mode"] == "engineering_assistant"
    batch_events = [e for e in events if e["type"] == "code_batch"]
    assert len(batch_events) == 1
    event = batch_events[0]
    assert event["direct_applied"] is False
    batch = event["batch"]
    assert batch["status"] == "pending"
    assert batch["files_count"] == 2
    assert batch["additions"] > 0 and batch["deletions"] >= 0
    assert [item["file_path"] for item in batch["items"]] == ["src/app.py", "src/helpers.py"]
    assert batch["items"][0]["diff"] and "+" in batch["items"][0]["diff"]
    assert batch["items"][1]["action"] == "create" and batch["items"][1]["is_new"] is True
    assert batch["items"][1]["proposed_content"] == helper
    # 未确认前不写入磁盘
    assert raw_read(target) == original
    assert not (workspace / "src" / "helpers.py").exists()
    # 生成方案时带上了项目信息、当前文件与选中代码
    complete_prompt = "\n".join(m["content"] for m in fake_llm.complete_calls[-1])
    assert "淘宝客服 Agent" in complete_prompt
    assert "def add(a, b)" in complete_prompt
    assert "用户当前在编辑器中选中的代码片段" in complete_prompt

    batches = client.get(f"/api/projects/{project['id']}/code/batches").json()
    assert len(batches) == 1 and batches[0]["id"] == batch["id"]

    r = client.post(f"/api/code/batches/{batch['id']}/apply")
    assert r.status_code == 200, r.text
    applied = r.json()
    assert applied["status"] == "applied" and applied["applied_at"] is not None
    assert all(item["status"] == "applied" for item in applied["items"])
    assert raw_read(target) == modified
    assert raw_read(workspace / "src" / "helpers.py") == helper
    # AI 修改不会自动生成学习证据
    assert client.get(f"/api/projects/{project['id']}/evidence").json() == []

    r = client.post(f"/api/code/batches/{batch['id']}/undo")
    assert r.status_code == 200, r.text
    reverted = r.json()
    assert reverted["status"] == "reverted" and reverted["reverted_at"] is not None
    assert raw_read(target) == original
    assert not (workspace / "src" / "helpers.py").exists()
    assert client.post(f"/api/code/batches/{batch['id']}/apply").status_code == 409
    assert client.post(f"/api/code/batches/{batch['id']}/undo").status_code == 409


def test_v12_batch_reject_conflict_and_restricted_paths(client, workspace, fake_llm):
    project = create_project(client)
    session = core.create_session(client, project["id"])
    target = workspace / "src" / "app.py"
    original = raw_read(target)

    fake_llm.complete_text = batch_payload([
        {"path": "src/app.py", "summary": "修改", "action": "modify", "new_content": original + "# change\n"},
        {"path": "src/new.py", "summary": "新建", "action": "create", "new_content": "x = 1\n"},
    ])
    status, events = send(client, session["id"], "帮我修改 src/app.py 并新建 src/new.py 文件")
    batch = [e for e in events if e["type"] == "code_batch"][0]["batch"]

    # reject：不写盘
    r = client.post(f"/api/code/batches/{batch['id']}/reject")
    assert r.status_code == 200 and r.json()["status"] == "rejected"
    assert all(item["status"] == "rejected" for item in r.json()["items"])
    assert raw_read(target) == original and not (workspace / "src" / "new.py").exists()
    assert client.post(f"/api/code/batches/{batch['id']}/apply").status_code == 409
    assert client.post(f"/api/code/batches/{batch['id']}/undo").status_code == 409

    # 外部修改冲突：整批预校验失败，任何文件都不写入
    fake_llm.complete_text = batch_payload([
        {"path": "src/app.py", "summary": "修改1", "action": "modify", "new_content": original + "# ai1\n"},
        {"path": "src/new.py", "summary": "新建1", "action": "create", "new_content": "x = 1\n"},
    ])
    status, events = send(client, session["id"], "再次修改 src/app.py 并新建 src/new.py 文件")
    batch2 = [e for e in events if e["type"] == "code_batch"][0]["batch"]
    manual = original + "# manual\n"
    target.write_bytes(manual.encode("utf-8"))
    r = client.post(f"/api/code/batches/{batch2['id']}/apply")
    assert r.status_code == 409
    assert raw_read(target) == manual
    assert not (workspace / "src" / "new.py").exists()
    assert client.post(f"/api/code/batches/{batch2['id']}/reject").status_code == 200
    target.write_bytes(original.encode("utf-8"))

    # 越界/敏感路径被拒绝，只保留安全文件
    fake_llm.complete_text = batch_payload([
        {"path": "../outside.txt", "summary": "越界", "action": "modify", "new_content": "hacked\n"},
        {"path": ".env", "summary": "敏感", "action": "modify", "new_content": "SECRET=hacked\n"},
        {"path": "src/app.py", "summary": "安全修改", "action": "modify", "new_content": original + "# safe\n"},
    ])
    status, events = send(client, session["id"], "帮我修改 src/app.py 文件，并顺便更新外部配置")
    batch3 = [e for e in events if e["type"] == "code_batch"][0]["batch"]
    assert batch3["files_count"] == 1
    assert batch3["items"][0]["file_path"] == "src/app.py"
    assert batch3["requires_confirmation"] is True  # 尝试访问受限路径，必须确认
    risk_text = "\n".join(batch3["risks"])
    assert "已拒绝路径" in risk_text
    assert raw_read(workspace.parent / "outside.txt") == "outside-secret\n"
    assert raw_read(workspace / ".env") == "SECRET=top-secret\n"
    assert raw_read(target) == original


def test_v12_direct_write_safe_apply_and_high_risk_confirmation(client, workspace, fake_llm):
    project = create_project(client)
    session = core.create_session(client, project["id"])
    target = workspace / "src" / "app.py"
    original = raw_read(target)

    assert client.get(f"/api/projects/{project['id']}/code/settings").json()["direct_write_enabled"] is False
    r = client.patch(f"/api/projects/{project['id']}/code/settings", json={"direct_write_enabled": True})
    assert r.status_code == 200 and r.json()["direct_write_enabled"] is True

    # 安全的小修改：直接写入
    modified = original + "# direct\n"
    fake_llm.complete_text = batch_payload([
        {"path": "src/app.py", "summary": "加注释", "action": "modify", "new_content": modified},
    ])
    status, events = send(client, session["id"], "帮我修改 src/app.py 文件，加一行注释")
    batch_event = [e for e in events if e["type"] == "code_batch"][0]
    assert batch_event["direct_applied"] is True
    batch = batch_event["batch"]
    assert batch["status"] == "applied" and batch["direct_write_enabled"] is True
    assert raw_read(target) == modified
    assert client.get(f"/api/projects/{project['id']}/evidence").json() == []
    assert client.post(f"/api/code/batches/{batch['id']}/undo").status_code == 200
    assert raw_read(target) == original

    # 高风险：删除文件即使开启直接修改也不自动执行
    fake_llm.complete_text = batch_payload([
        {"path": "src/app.py", "summary": "删除文件", "action": "delete", "new_content": ""},
    ])
    status, events = send(client, session["id"], "请删除 src/app.py 文件")
    batch_event = [e for e in events if e["type"] == "code_batch"][0]
    assert batch_event["direct_applied"] is False
    batch = batch_event["batch"]
    assert batch["status"] == "pending" and batch["requires_confirmation"] is True
    assert any("删除" in risk for risk in batch["risks"])
    assert batch["items"][0]["requires_confirmation"] is True
    assert raw_read(target) == original
    assert client.post(f"/api/code/batches/{batch['id']}/apply").status_code == 200
    assert not target.exists()
    assert client.post(f"/api/code/batches/{batch['id']}/undo").status_code == 200
    assert raw_read(target) == original

    # 高风险：一次修改 4 个文件（超过 3 个）需要确认，即使开启了直接修改
    for index in range(3):
        (workspace / "src" / f"mod{index}.py").write_bytes(f"value = {index}\n".encode("utf-8"))
    files = [
        {"path": f"src/mod{index}.py", "summary": "加注释", "action": "modify",
         "new_content": f"value = {index}  # changed\n"}
        for index in range(3)
    ] + [{"path": "src/app.py", "summary": "加注释", "action": "modify", "new_content": original + "# x\n"}]
    fake_llm.complete_text = batch_payload(files)
    status, events = send(client, session["id"], "帮我批量修改这四个模块文件，给每个文件增加注释")
    batch_event = [e for e in events if e["type"] == "code_batch"][0]
    assert batch_event["direct_applied"] is False
    batch = batch_event["batch"]
    assert batch["status"] == "pending" and batch["files_count"] == 4 and batch["requires_confirmation"] is True
    assert any("批量" in risk for risk in batch["risks"])
    assert raw_read(target) == original
    assert raw_read(workspace / "src" / "mod0.py") == "value = 0\n"
    assert client.post(f"/api/code/batches/{batch['id']}/reject").status_code == 200

    # 高风险：大范围重构（变更行数 > 150）需要确认
    big_content = "\n".join(f"line_{i} = {i}" for i in range(170)) + "\n"
    (workspace / "src" / "big.py").write_bytes(b"x = 1\n")
    fake_llm.complete_text = batch_payload([
        {"path": "src/big.py", "summary": "重写大文件", "action": "modify", "new_content": big_content},
    ])
    status, events = send(client, session["id"], "帮我重构 src/big.py 文件")
    batch_event = [e for e in events if e["type"] == "code_batch"][0]
    assert batch_event["direct_applied"] is False
    batch = batch_event["batch"]
    assert batch["requires_confirmation"] is True
    assert any("150" in risk or "重构" in risk for risk in batch["risks"])
    assert raw_read(workspace / "src" / "big.py") == "x = 1\n"


def test_v12_generation_failure_and_undo_conflict(client, workspace, fake_llm):
    project = create_project(client)
    session = core.create_session(client, project["id"])
    target = workspace / "src" / "app.py"
    original = raw_read(target)

    fake_llm.complete_text = "这不是 JSON"
    status, events = send(client, session["id"], "帮我修改 src/app.py 文件，优化代码")
    assert status == 200
    assert events[0]["type"] == "meta"
    assert any(e["type"] == "code_batch_error" for e in events)
    assert events[-1]["type"] == "done"
    assert client.get(f"/api/projects/{project['id']}/code/batches").json() == []
    assert raw_read(target) == original
    messages = client.get(f"/api/sessions/{session['id']}/messages").json()
    assert len(messages) == 2

    # 应用后又被外部修改，撤销返回 409 且不覆盖外部内容
    fake_llm.complete_text = batch_payload([
        {"path": "src/app.py", "summary": "加注释", "action": "modify", "new_content": original + "# ai\n"},
    ])
    status, events = send(client, session["id"], "帮我再次修改 src/app.py 文件，加注释")
    batch = [e for e in events if e["type"] == "code_batch"][0]["batch"]
    assert client.post(f"/api/code/batches/{batch['id']}/apply").status_code == 200
    after_ai = raw_read(target)
    assert after_ai == original + "# ai\n"
    target.write_bytes((after_ai + "# manual-after-ai\n").encode("utf-8"))
    r = client.post(f"/api/code/batches/{batch['id']}/undo")
    assert r.status_code == 409
    assert raw_read(target) == after_ai + "# manual-after-ai\n"


def test_v12_v11_legacy_code_endpoints_and_learning_untouched(client, workspace, fake_llm):
    """V1.1 单文件接口、手动保存与学习证据规则保持兼容。"""
    project = create_project(client)
    target = workspace / "src" / "app.py"
    original = raw_read(target)
    # 手动保存沿用 V1.1 接口，仍然记录可撤销
    r = client.post(
        "/api/code/file",
        json={"project_id": project["id"], "path": "src/app.py", "content": original + "# manual\n"},
    )
    assert r.status_code == 201 and r.json()["source"] == "manual"
    assert raw_read(target) == original + "# manual\n"
    assert client.post(f"/api/code/proposals/{r.json()['id']}/undo").status_code == 200
    assert raw_read(target) == original
    # 学习证据接口保持可用且与代码修改隔离
    r = client.post(
        f"/api/projects/{project['id']}/evidence",
        json={"domain": "ai_application", "kind": "independent", "note": "自己实现订单查询工具"},
    )
    assert r.status_code == 201
    assert len(client.get(f"/api/projects/{project['id']}/evidence").json()) == 1
    assert len(client.get(f"/api/projects/{project['id']}/code/batches").json()) == 0
