import asyncio
import json
import os
import sqlite3
import sys
import tempfile
from datetime import datetime
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))
from db_safety import assert_safe_test_database  # noqa: E402

if sys.platform == "win32":
    # psycopg 异步连接在 Windows 上需要 SelectorEventLoop（TestClient 默认用 Proactor）。
    policy_cls = getattr(asyncio, "WindowsSelectorEventLoopPolicy", None)
    if policy_cls is not None:
        asyncio.set_event_loop_policy(policy_cls())

TEST_DB_ENV = os.environ.get("DATABASE_URL")
if not TEST_DB_ENV:
    _db_path = Path(tempfile.gettempdir()) / "project_mentor_pytest.db"
    os.environ["DATABASE_URL"] = f"sqlite+aiosqlite:///{_db_path.as_posix()}"
# 强制安全检查：非测试数据库在导入/收集阶段直接终止，不执行任何清理。
assert_safe_test_database(os.environ["DATABASE_URL"])
os.environ.setdefault("DEEPSEEK_API_KEY", "test-key")

from fastapi.testclient import TestClient  # noqa: E402

from app.config import settings  # noqa: E402
from app.main import app  # noqa: E402
from app.mentor.deepseek import DeepSeekClient  # noqa: E402
from app.mentor.orchestrator import detect_hint_violation  # noqa: E402

TABLES_CHILD_FIRST = [
    "code_change_items",
    "code_change_batches",
    "code_change_proposals",
    "knowledge_nodes",
    "project_teaching_states",
    "project_code_settings",
    "app_settings",
    "evidence_records",
    "messages",
    "sessions",
    "learning_goals",
    "reviews",
    "tasks",
    "projects",
]


def _wipe_database():
    url = settings.database_url
    # 清理前再次校验，即使 DATABASE_URL 在运行期被改错也不会误删非测试库。
    assert_safe_test_database(url)
    if url.startswith("sqlite"):
        path = url.split("///", 1)[1]
        conn = sqlite3.connect(path)
        try:
            for table in TABLES_CHILD_FIRST:
                try:
                    conn.execute(f"DELETE FROM {table}")
                except sqlite3.OperationalError:
                    pass
            conn.commit()
        finally:
            conn.close()
    else:
        import psycopg

        dsn = url.replace("postgresql+psycopg://", "postgresql://")
        with psycopg.connect(dsn, autocommit=True) as conn:
            for table in TABLES_CHILD_FIRST:
                conn.execute(f"DELETE FROM {table}")


def _insert_legacy_evidence(project_id: int, note: str):
    url = settings.database_url
    assert_safe_test_database(url)
    now = datetime.utcnow().isoformat(sep=" ")
    if url.startswith("sqlite"):
        path = url.split("///", 1)[1]
        conn = sqlite3.connect(path)
        try:
            conn.execute(
                "INSERT INTO evidence_records "
                "(project_id, task_id, domain, kind, hint_level, note, created_at) "
                "VALUES (?, NULL, 'learning_decision', 'independent', NULL, ?, ?)",
                (project_id, note, now),
            )
            conn.commit()
        finally:
            conn.close()
    else:
        import psycopg

        dsn = url.replace("postgresql+psycopg://", "postgresql://")
        with psycopg.connect(dsn, autocommit=True) as conn:
            conn.execute(
                "INSERT INTO evidence_records "
                "(project_id, task_id, domain, kind, hint_level, note, created_at) "
                "VALUES (%s, NULL, 'learning_decision', 'independent', NULL, %s, %s)",
                (project_id, note, now),
            )


@pytest.fixture(scope="session")
def client():
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture(autouse=True)
def clean_database(client):
    _wipe_database()
    yield


class FakeLLM:
    def __init__(self):
        self.stream_calls: list[list[dict[str, str]]] = []
        self.complete_calls: list[list[dict[str, str]]] = []
        self.stream_parts = ["先想一想：", "两路结果的分数可以", "直接相加吗？"]
        self.complete_text = "复盘草案：本阶段独立完成了任务拆解，建议下一步练习检索融合。"
        self.stream_error: Exception | None = None

    async def stream(self, messages):
        self.stream_calls.append(messages)
        if self.stream_error:
            raise self.stream_error
        for part in self.stream_parts:
            yield part

    async def complete(self, messages):
        self.complete_calls.append(messages)
        return self.complete_text


@pytest.fixture
def fake_llm(monkeypatch):
    fake = FakeLLM()
    monkeypatch.setattr(DeepSeekClient, "stream", fake.stream)
    monkeypatch.setattr(DeepSeekClient, "complete", fake.complete)
    return fake


def parse_sse(text: str) -> list[dict]:
    events = []
    for block in text.strip().split("\n\n"):
        line = next((item for item in block.split("\n") if item.startswith("data: ")), None)
        if line:
            events.append(json.loads(line[6:]))
    return events


def create_project(client, name="知识库问答助手", goal="做一个能检索文档并回答问题的助手") -> dict:
    r = client.post("/api/projects", json={"name": name, "goal": goal})
    assert r.status_code == 201, r.text
    return r.json()


def create_session(client, project_id: int, mode="mentor") -> dict:
    r = client.post("/api/sessions", json={"project_id": project_id, "mode": mode})
    assert r.status_code == 201, r.text
    return r.json()


def send_stream(client, session_id: int, content: str, task_id=None) -> tuple[int, list[dict]]:
    payload = {"content": content}
    if task_id is not None:
        payload["task_id"] = task_id
    r = client.post(f"/api/sessions/{session_id}/messages/stream", json=payload)
    if r.status_code != 200:
        return r.status_code, [r.json()]
    return 200, parse_sse(r.text)


def test_project_and_task_flow(client):
    project = create_project(client)
    assert project["status"] == "idea"
    project_id = project["id"]

    assert client.post("/api/projects", json={"name": "   "}).status_code == 422
    assert client.get("/api/projects").json()[0]["id"] == project_id
    assert client.get(f"/api/projects/{project_id}").json()["name"] == "知识库问答助手"
    assert client.get("/api/projects/999999").status_code == 404

    r = client.patch(
        f"/api/projects/{project_id}",
        json={"status": "active", "summary": "  已完成需求梳理  "},
    )
    assert r.status_code == 200
    assert r.json()["status"] == "active"
    assert r.json()["summary"] == "已完成需求梳理"
    assert client.patch(f"/api/projects/{project_id}", json={"name": "  "}).status_code == 422

    r = client.post(f"/api/projects/{project_id}/tasks", json={"title": "设计数据表", "detail": "projects/tasks/evidence"})
    assert r.status_code == 201
    first = r.json()
    second = client.post(f"/api/projects/{project_id}/tasks", json={"title": "接入 DeepSeek"}).json()
    assert second["sort_order"] == 0

    tasks = client.get(f"/api/projects/{project_id}/tasks").json()
    assert [t["title"] for t in tasks] == ["设计数据表", "接入 DeepSeek"]

    r = client.patch(f"/api/tasks/{first['id']}", json={"status": "doing"})
    assert r.json()["status"] == "doing"
    r = client.patch(f"/api/tasks/{first['id']}", json={"status": "done", "detail": "三张表已建"})
    assert r.json()["status"] == "done"
    assert r.json()["detail"] == "三张表已建"
    assert client.patch(f"/api/tasks/{first['id']}", json={"status": "finished"}).status_code == 422
    assert client.patch("/api/tasks/999999", json={"status": "done"}).status_code == 404
    assert client.get("/api/projects/999999/tasks").status_code == 404


def test_sse_stream_saves_messages_and_h1_first(client, fake_llm):
    project = create_project(client)
    client.patch(f"/api/projects/{project['id']}", json={"summary": "项目摘要：先做检索融合"})
    task = client.post(f"/api/projects/{project['id']}/tasks", json={"title": "实现 RRF 融合", "detail": "合并 BM25 和向量结果"}).json()
    session = create_session(client, project["id"])

    status, events = send_stream(client, session["id"], "我的检索结果很差，该怎么融合两路结果？", task_id=task["id"])
    assert status == 200
    types = [e["type"] for e in events]
    assert types[0] == "meta" and events[0]["hint_level"] == 1
    assert types.count("delta") == 3
    assert types[-1] == "done"
    text = "".join(e["content"] for e in events if e["type"] == "delta")
    assert text == "先想一想：两路结果的分数可以直接相加吗？"

    messages = client.get(f"/api/sessions/{session['id']}/messages").json()
    assert [m["role"] for m in messages] == ["user", "assistant"]
    assert messages[0]["content"] == "我的检索结果很差，该怎么融合两路结果？"
    assert messages[1]["content"] == text
    assert messages[1]["hint_level"] == 1

    sent = fake_llm.stream_calls[-1]
    system_instruction = sent[0]["content"]
    context = sent[1]["content"]
    assert "当前模式：Mentor" in system_instruction
    assert "H1 提问" in system_instruction
    assert "本轮帮助等级：H1" in system_instruction
    assert "\n\n本轮帮助等级" in system_instruction
    assert "项目摘要：先做检索融合" in context
    assert "实现 RRF 融合" in context
    assert "当前任务：实现 RRF 融合" in context
    assert "合并 BM25 和向量结果" in context
    assert sent[-1] == {"role": "user", "content": "我的检索结果很差，该怎么融合两路结果？"}


def test_history_context_is_limited_to_ten_messages(client, fake_llm):
    project = create_project(client)
    session = create_session(client, project["id"])
    for index in range(6):
        status, _ = send_stream(client, session["id"], f"第{index}次提问")
        assert status == 200

    last = fake_llm.stream_calls[-1]
    history = last[2:-1]
    assert len(history) == 10
    assert history[0] == {"role": "user", "content": "第0次提问"}
    assert history[-1]["role"] == "assistant"
    assert last[-1] == {"role": "user", "content": "第5次提问"}
    assert len(last) == 2 + 10 + 1


def test_hint_ladder_h1_to_h5(client, fake_llm):
    project = create_project(client)
    session = create_session(client, project["id"])
    expectations = [
        ("RRF 怎么实现？", 1),
        ("我还不理解，请再给我一点提示。", 2),
        ("还是不懂", 3),
        ("解释一下原理", 3),
        ("请直接给我完整答案，并解释关键步骤。", 5),
        ("再提示一点", 5),
    ]
    for content, expected in expectations:
        status, events = send_stream(client, session["id"], content)
        assert status == 200
        assert events[0]["type"] == "meta"
        assert events[0]["hint_level"] == expected, (content, events[0])

    other = create_session(client, project["id"])
    _, events = send_stream(client, other["id"], "解释一下 RRF 的原理")
    assert events[0]["hint_level"] == 3

    messages = client.get(f"/api/sessions/{session['id']}/messages").json()
    assistant_levels = [m["hint_level"] for m in messages if m["role"] == "assistant"]
    assert assistant_levels == [1, 2, 3, 3, 5, 5]


def test_three_modes_use_same_orchestrator(client, fake_llm):
    project = create_project(client)
    session = create_session(client, project["id"])

    for mode, message, marker in [
        ("collaborator", "帮我比较一下这两个技术方案的优缺点。", "当前模式：Collaborator"),
        ("engineering_assistant", "帮我修复这段代码的报错。", "当前模式：Engineering Assistant"),
    ]:
        status, events = send_stream(client, session["id"], message)
        assert status == 200
        assert events[0]["type"] == "meta"
        assert events[0]["hint_level"] is None
        assert events[0]["mode"] == mode
        system_instruction = fake_llm.stream_calls[-1][0]["content"]
        assert marker in system_instruction
        assert "本轮帮助等级" not in system_instruction

    status, events = send_stream(client, session["id"], "我想理解 RRF，你能引导我思考吗？")
    assert events[0]["type"] == "meta"
    assert events[0]["mode"] == "mentor"
    assert events[0]["hint_level"] == 1
    assert "当前模式：Mentor" in fake_llm.stream_calls[-1][0]["content"]

    # V1.0 的显式模式接口保留兼容
    assert client.patch(f"/api/sessions/{session['id']}/mode", json={"mode": "mentor"}).json()["mode"] == "mentor"
    assert client.patch(f"/api/sessions/{session['id']}/mode", json={"mode": "unknown"}).status_code == 422
    assert client.patch("/api/sessions/999999/mode", json={"mode": "mentor"}).status_code == 404
    assert client.post("/api/sessions", json={"project_id": 999999}).status_code == 404
    assert client.get("/api/sessions/999999/messages").status_code == 404


def test_hint_guard_flags_long_code_block_in_low_level(client, fake_llm):
    project = create_project(client)
    session = create_session(client, project["id"])
    code_block = "```python\n" + "\n".join(f"x = {i}" for i in range(20)) + "\n```"
    fake_llm.stream_parts = [code_block]

    _, events = send_stream(client, session["id"], "怎么做 RRF？")
    assert events[0]["hint_level"] == 1
    warnings = [e for e in events if e["type"] == "warning"]
    assert len(warnings) == 1 and warnings[0]["code"] == "hint_violation"
    assert events[-1]["type"] == "done"

    _, events = send_stream(client, session["id"], "直接给我完整答案")
    assert events[0]["hint_level"] == 5
    assert not [e for e in events if e["type"] == "warning"]


def test_detect_hint_violation_rules():
    fifteen = "```\n" + "\n".join("a" for _ in range(15)) + "\n```"
    sixteen = "```\n" + "\n".join("a" for _ in range(16)) + "\n```"
    assert detect_hint_violation(fifteen, 1) is False
    assert detect_hint_violation(sixteen, 1) is True
    assert detect_hint_violation(sixteen, 3) is True
    assert detect_hint_violation(sixteen, 4) is False
    assert detect_hint_violation(sixteen, 5) is False
    assert detect_hint_violation(sixteen, None) is False
    unclosed = "```\n" + "\n".join("a" for _ in range(16))
    assert detect_hint_violation(unclosed, 2) is True


def test_stream_error_handling(client, fake_llm, monkeypatch):
    project = create_project(client)
    session = create_session(client, project["id"])

    status, events = send_stream(client, 999999, "你好")
    assert status == 404

    other = create_project(client, name="另一个项目")
    task = client.post(f"/api/projects/{other['id']}/tasks", json={"title": "别的任务"}).json()
    status, events = send_stream(client, session["id"], "继续", task_id=task["id"])
    assert status == 200
    assert events == [{"type": "error", "message": "Task not found in this project"}]
    assert client.get(f"/api/sessions/{session['id']}/messages").json() == []

    monkeypatch.setattr(settings, "deepseek_api_key", "")
    status, body = send_stream(client, session["id"], "你好")
    assert status == 503
    assert "DEEPSEEK_API_KEY" in body[0]["detail"]
    monkeypatch.setattr(settings, "deepseek_api_key", "test-key")

    from fastapi import HTTPException

    fake_llm.stream_error = HTTPException(status_code=502, detail="DeepSeek 流式连接中断，请稍后重试。")
    status, events = send_stream(client, session["id"], "你好")
    assert status == 200
    assert events[0]["type"] == "meta"
    assert events[-1] == {"type": "error", "message": "DeepSeek 流式连接中断，请稍后重试。"}


def test_missing_api_key_guard(monkeypatch):
    from fastapi import HTTPException

    monkeypatch.setattr(settings, "deepseek_api_key", "")
    with pytest.raises(HTTPException) as exc_info:
        DeepSeekClient()._request_parts([{"role": "user", "content": "hi"}], stream=True)
    assert exc_info.value.status_code == 503
    assert "DEEPSEEK_API_KEY" in exc_info.value.detail


def test_non_stream_mentor_respond(client, fake_llm):
    project = create_project(client)
    task = client.post(f"/api/projects/{project['id']}/tasks", json={"title": "搭环境", "detail": "安装依赖"}).json()
    r = client.post("/api/mentor/respond", json={"project_id": project["id"], "task_id": task["id"], "message": "从哪开始？"})
    assert r.status_code == 200
    body = r.json()
    assert body["answer"] == fake_llm.complete_text
    assert body["model"] == settings.deepseek_model
    context = fake_llm.complete_calls[-1][1]["content"]
    assert "当前任务：搭环境" in context and "安装依赖" in context
    assert client.post("/api/mentor/respond", json={"project_id": project["id"], "message": "  "}).status_code in (422,)
    assert client.post("/api/mentor/respond", json={"project_id": 999999, "message": "hi"}).status_code == 404


def test_evidence_and_capability_profile(client):
    project = create_project(client)
    other = create_project(client, name="其他项目")
    task = client.post(f"/api/projects/{project['id']}/tasks", json={"title": "写检索接口"}).json()
    foreign_task = client.post(f"/api/projects/{other['id']}/tasks", json={"title": "外部任务"}).json()

    cases = [
        {"task_id": task["id"], "domain": "implementation", "kind": "independent", "note": "自己写了 BM25 检索"},
        {"task_id": task["id"], "domain": "implementation", "kind": "hinted", "hint_level": 2, "note": "在 H2 提示下完成接口"},
        {"domain": "debugging", "kind": "corrected_ai", "note": "发现 AI 给出的排序公式有误"},
        {"domain": "ai_application", "kind": "independent", "note": "自己写了 RRF 融合"},
        {"domain": "testing_quality", "kind": "independent", "note": "补了检索测试"},
        {"domain": "engineering_delivery", "kind": "independent", "note": "写了 Dockerfile"},
        {"domain": "requirements_design", "kind": "hinted", "hint_level": 1, "note": "梳理需求"},
    ]
    for payload in cases:
        r = client.post(f"/api/projects/{project['id']}/evidence", json=payload)
        assert r.status_code == 201, r.text

    assert client.post(
        f"/api/projects/{project['id']}/evidence",
        json={"task_id": foreign_task["id"], "domain": "implementation", "kind": "independent"},
    ).status_code == 404
    assert client.post(
        f"/api/projects/{project['id']}/evidence",
        json={"domain": "unknown", "kind": "independent"},
    ).status_code == 422
    assert client.post(
        f"/api/projects/{project['id']}/evidence",
        json={"domain": "learning_decision", "kind": "independent"},
    ).status_code == 422
    assert client.post(
        f"/api/projects/{project['id']}/evidence",
        json={"domain": "implementation", "kind": "independent", "hint_level": 6},
    ).status_code == 422
    assert client.post(
        "/api/projects/999999/evidence",
        json={"domain": "implementation", "kind": "independent"},
    ).status_code == 404

    listed = client.get(f"/api/projects/{project['id']}/evidence").json()
    assert len(listed) == 7

    profile = client.get(f"/api/projects/{project['id']}/capabilities").json()
    assert [item["domain"] for item in profile] == [
        "requirements_design", "implementation", "debugging",
        "testing_quality", "engineering_delivery", "ai_application",
    ]
    by_domain = {item["domain"]: item for item in profile}
    assert by_domain["implementation"] == {
        "domain": "implementation", "evidence_count": 2, "independent_count": 1,
        "independent_ratio": 0.5, "hinted_count": 1, "corrected_ai_count": 0,
    }
    assert by_domain["debugging"]["corrected_ai_count"] == 1
    assert by_domain["ai_application"]["evidence_count"] == 1
    assert by_domain["requirements_design"]["independent_ratio"] == 0.0
    assert client.get("/api/projects/999999/capabilities").status_code == 404

    _insert_legacy_evidence(project["id"], "历史 learning_decision 记录")
    profile = client.get(f"/api/projects/{project['id']}/capabilities").json()
    by_domain = {item["domain"]: item for item in profile}
    assert by_domain["ai_application"]["evidence_count"] == 2
    assert len(client.get(f"/api/projects/{project['id']}/evidence").json()) == 8


def test_learning_goals(client):
    project = create_project(client)
    r = client.post(
        f"/api/projects/{project['id']}/learning-goals",
        json={"title": "  理解 RRF 排序融合  ", "domain": "ai_application"},
    )
    assert r.status_code == 201
    goal = r.json()
    assert goal["title"] == "理解 RRF 排序融合"
    assert goal["status"] == "active"
    assert goal["domain"] == "ai_application"

    assert client.post(f"/api/projects/{project['id']}/learning-goals", json={"title": "   "}).status_code == 422
    assert client.post(f"/api/projects/{project['id']}/learning-goals", json={"title": "x", "domain": "learning_decision"}).status_code == 422
    assert client.post("/api/projects/999999/learning-goals", json={"title": "x"}).status_code == 404

    listed = client.get(f"/api/projects/{project['id']}/learning-goals").json()
    assert [g["id"] for g in listed] == [goal["id"]]
    for status in ("achieved", "paused", "active"):
        r = client.patch(f"/api/learning-goals/{goal['id']}", json={"status": status})
        assert r.status_code == 200 and r.json()["status"] == status
    assert client.patch(f"/api/learning-goals/{goal['id']}", json={"status": "done"}).status_code == 422
    assert client.patch("/api/learning-goals/999999", json={"status": "paused"}).status_code == 404


def test_review_draft_edit_and_confirm_flow(client, fake_llm, monkeypatch):
    project = create_project(client)
    task = client.post(f"/api/projects/{project['id']}/tasks", json={"title": "实现混合检索"}).json()
    client.patch(f"/api/tasks/{task['id']}", json={"status": "done"})
    client.post(
        f"/api/projects/{project['id']}/evidence",
        json={"task_id": task["id"], "domain": "ai_application", "kind": "hinted", "hint_level": 2, "note": "在提示下完成 RRF"},
    )
    client.post(f"/api/projects/{project['id']}/learning-goals", json={"title": "掌握检索融合", "domain": "ai_application"})

    r = client.post(f"/api/projects/{project['id']}/review/draft")
    assert r.status_code == 200
    assert r.json() == {"project_id": project["id"], "draft": fake_llm.complete_text}
    prompt = fake_llm.complete_calls[-1][1]["content"]
    assert "实现混合检索" in prompt
    assert "在提示下完成 RRF" in prompt
    assert "掌握检索融合" in prompt
    assert "不得编造" in fake_llm.complete_calls[-1][0]["content"]
    assert "草案" in fake_llm.complete_calls[-1][0]["content"]

    edited = fake_llm.complete_text + "\n用户补充：下周补单元测试。"
    r = client.post(f"/api/projects/{project['id']}/reviews", json={"content": edited})
    assert r.status_code == 201
    saved = r.json()
    assert saved["content"] == edited
    assert client.post(f"/api/projects/{project['id']}/reviews", json={"content": "   "}).status_code == 422
    assert client.post("/api/projects/999999/reviews", json={"content": "x"}).status_code == 404
    assert client.post("/api/projects/999999/review/draft").status_code == 404

    reviews = client.get(f"/api/projects/{project['id']}/reviews").json()
    assert [item["id"] for item in reviews] == [saved["id"]]
    assert client.get("/api/projects/999999/reviews").status_code == 404
