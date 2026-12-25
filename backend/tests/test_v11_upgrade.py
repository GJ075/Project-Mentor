import json
import sqlite3
import sys
from pathlib import Path

import pytest

TESTS_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(TESTS_DIR))

import test_core_flow as core  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

from app.config import settings  # noqa: E402
from app.main import app  # noqa: E402
from app.mentor.teaching import (  # noqa: E402
    build_teaching_prompt,
    decide_mode,
    detect_stage_change,
    is_deep_dive_request,
    is_no_idea_signal,
)


@pytest.fixture(scope="session")
def client():
    with TestClient(app) as test_client:
        yield test_client


@pytest.fixture(autouse=True)
def clean_v11_database(client):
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
    (root / "src" / "app.py").write_text("def add(a, b):\n    return a + b\n", encoding="utf-8")
    (root / "README.md").write_text("# Demo\n", encoding="utf-8")
    (root / ".env").write_text("SECRET=top-secret\n", encoding="utf-8")
    (root / "secrets.json").write_text('{"key":"x"}\n', encoding="utf-8")
    (root / "node_modules").mkdir()
    (root / "node_modules" / "pkg.js").write_text("module.exports = 1\n", encoding="utf-8")
    (tmp_path / "outside.txt").write_text("outside-secret\n", encoding="utf-8")
    monkeypatch.setattr(settings, "workspace_root", str(root))
    return root


def create_project(client, name="淘宝客服 Agent", goal="做一个能查询订单、处理售后的淘宝客服 Agent") -> dict:
    return core.create_project(client, name=name, goal=goal)


def raw_read(path: Path) -> str:
    return path.read_bytes().decode("utf-8")


def send(client, session_id: int, content: str, task_id=None, active_file=None):
    payload = {"content": content}
    if task_id is not None:
        payload["task_id"] = task_id
    if active_file is not None:
        payload["active_file"] = active_file
    r = client.post(f"/api/sessions/{session_id}/messages/stream", json=payload)
    if r.status_code != 200:
        return r.status_code, [r.json()]
    return 200, core.parse_sse(r.text)


# ===================== 模块一：自动协作方式 =====================

def test_mode_classification_rules():
    assert decide_mode("什么是 RRF 融合？", "mentor")[0] == "mentor"
    assert decide_mode("帮我比较一下 PostgreSQL 和 SQLite 的优缺点，应该怎么选？", "mentor")[0] == "collaborator"
    assert decide_mode("帮我修复这段代码的报错：TypeError", "mentor")[0] == "engineering_assistant"
    assert decide_mode("切换到工程助手模式", "mentor")[0] == "engineering_assistant"
    assert decide_mode("还是用导师模式引导我思考", "engineering_assistant")[0] == "mentor"
    assert decide_mode("我想做淘宝客服 Agent，但我不知道应该怎么设计", "mentor")[0] == "mentor"
    assert decide_mode("继续", "collaborator")[0] == "collaborator"


def test_auto_mode_switching_in_one_session_keeps_context(client, fake_llm):
    project = create_project(client)
    task = client.post(f"/api/projects/{project['id']}/tasks", json={"title": "设计客服链路"}).json()
    session = core.create_session(client, project["id"])

    status, events = send(client, session["id"], "什么是 RRF 融合？")
    assert status == 200
    meta = events[0]
    assert meta["mode"] == "mentor" and meta["hint_level"] == 1
    assert "当前模式：Mentor" in fake_llm.stream_calls[-1][0]["content"]

    status, events = send(client, session["id"], "帮我比较一下 PostgreSQL 和 SQLite 的优缺点，应该怎么选？")
    meta = events[0]
    assert meta["mode"] == "collaborator"
    assert meta["mode_changed"] is True
    assert meta["hint_level"] is None
    assert "当前模式：Collaborator" in fake_llm.stream_calls[-1][0]["content"]

    status, events = send(client, session["id"], "帮我修复这段代码的报错：TypeError", task_id=task["id"])
    meta = events[0]
    assert meta["mode"] == "engineering_assistant"
    assert meta["mode_changed"] is True
    assert meta["hint_level"] is None
    assistant_prompt = fake_llm.stream_calls[-1][0]["content"]
    assert "当前模式：Engineering Assistant" in assistant_prompt
    assert "不要把 AI 生成的代码当作已记录的用户独立学习证据" in assistant_prompt

    status, events = send(client, session["id"], "还是用导师模式引导我思考")
    meta = events[0]
    assert meta["mode"] == "mentor"
    assert meta["mode_changed"] is True
    assert meta["hint_level"] is not None

    last_messages = fake_llm.stream_calls[-1]
    contents = "\n".join(m["content"] for m in last_messages)
    assert "什么是 RRF 融合？" in contents
    assert "帮我比较一下 PostgreSQL" in contents
    assert "帮我修复这段代码的报错" in contents
    history_roles = [m["role"] for m in last_messages]
    assert history_roles.count("user") >= 4
    messages = client.get(f"/api/sessions/{session['id']}/messages").json()
    assert len(messages) == 8
    assert messages[-1]["hint_level"] is not None


def test_auto_mode_engineering_intent_does_not_create_evidence(client, fake_llm):
    project = create_project(client)
    session = core.create_session(client, project["id"])
    status, events = send(client, session["id"], "帮我修复这个函数的 bug")
    assert events[0]["mode"] == "engineering_assistant"
    assert events[0]["hint_level"] is None
    assert client.get(f"/api/projects/{project['id']}/evidence").json() == []
    assert client.get(f"/api/projects/{project['id']}/capabilities").json()[0]["evidence_count"] == 0


# ===================== 模块二：五层教学模型 =====================

def test_teaching_pure_logic():
    assert is_no_idea_signal("我不知道淘宝客服 Agent 应该怎么设计") is True
    assert is_no_idea_signal("我还不理解，请再给我一点提示。") is False
    assert is_no_idea_signal("帮我比较一下两个方案") is False

    assert detect_stage_change("我们进入下一阶段", "overview") == ("business_flow", True)
    assert detect_stage_change("开始模块拆解吧", "business_flow") == ("modules", True)
    assert detect_stage_change("进入技术方案设计", "modules") == ("implementation", True)
    assert detect_stage_change("开始工程实现", "tech_design") == ("implementation", True)
    assert detect_stage_change("我们进入模块内部流程", "modules") == ("tech_design", True)
    assert detect_stage_change("回到项目全景", "implementation") == ("overview", True)
    assert detect_stage_change("订单查询需要哪些字段？", "overview") == ("overview", False)
    assert detect_stage_change("我理解了，下一步呢", "overview") == ("overview", False)
    assert is_deep_dive_request("订单查询需要哪些字段？", "overview") is True

    prompt = build_teaching_prompt("overview", "淘宝客服 Agent", no_idea=True, deep_dive=False)
    assert "当前教学阶段：第 1 层 · 项目全景认知" in prompt
    assert "不要继续向用户提出更具体的工程问题" in prompt
    assert "具体业务场景" in prompt
    assert "调用工具" in prompt
    assert "认知检查点" in prompt
    assert "用户仅说“知道了”“明白了”不算掌握" in prompt


def test_taobao_agent_overview_first_and_no_idea_scaffold(client, fake_llm):
    project = create_project(client)
    session = core.create_session(client, project["id"])

    status, events = send(client, session["id"], "我不知道淘宝客服 Agent 应该怎么设计")
    assert status == 200
    meta = events[0]
    assert meta["mode"] == "mentor"
    assert meta["no_idea_scaffold"] is True
    assert meta["hint_level"] == 3
    assert meta["teaching_stage"] == "overview"
    system_instruction = fake_llm.stream_calls[-1][0]["content"]
    assert "【五层教学模型】" in system_instruction
    assert "项目全景认知" in system_instruction
    assert "核心业务链路" in system_instruction
    assert "核心模块" in system_instruction
    assert "模块内部流程" in system_instruction
    assert "技术设计与代码实现" in system_instruction
    assert "用户表示没有思路" in system_instruction
    assert "不要继续向用户提出更具体的工程问题" in system_instruction
    assert "认知检查点" in system_instruction
    assert "用户仅说“知道了”“明白了”不算掌握" in system_instruction
    context = fake_llm.stream_calls[-1][1]["content"]
    assert "淘宝客服 Agent" in context

    state = client.get(f"/api/projects/{project['id']}/teaching-state").json()
    assert state["stage"] == "overview"
    assert state["stage_label"] == "项目全景认知"
    assert state["stage_index"] == 1
    assert "怎么设计" in state["topic"]
    assert state["next_step"]


def test_teaching_stage_advance_persists_and_detail_does_not_advance(client, fake_llm):
    project = create_project(client)
    session = core.create_session(client, project["id"])

    status, events = send(client, session["id"], "我想做淘宝客服 Agent，先帮我理解整个项目")
    assert events[0]["teaching_stage"] == "overview"

    # 在整体阶段主动问实现细节：允许深入讨论，但不推进教学阶段
    status, events = send(client, session["id"], "订单查询需要哪些字段？")
    meta = events[0]
    assert meta["teaching_stage"] == "overview"
    assert meta["teaching_stage_changed"] is False
    system_instruction = fake_llm.stream_calls[-1][0]["content"]
    assert "主动询问了具体实现细节" in system_instruction
    assert "不要因此改变当前教学阶段" in system_instruction

    # 用户明确推进阶段后持久化
    status, events = send(client, session["id"], "我理解了，我们进入下一阶段")
    meta = events[0]
    assert meta["teaching_stage"] == "business_flow"
    assert meta["teaching_stage_changed"] is True
    assert "第 2 层 · 核心业务链路" in fake_llm.stream_calls[-1][0]["content"]

    state = client.get(f"/api/projects/{project['id']}/teaching-state").json()
    assert state["stage"] == "business_flow"
    assert state["stage_index"] == 2
    assert "核心业务场景" in state["next_step"]

    # 新 Session / 重新进入项目后进度仍在
    core.create_session(client, project["id"])
    state_again = client.get(f"/api/projects/{project['id']}/teaching-state").json()
    assert state_again["stage"] == "business_flow"
    assert state_again["topic"] == "我理解了，我们进入下一阶段"

    # 用户主动改变顺序，直接进入技术设计与代码实现（第 5 层）
    status, events = send(client, session["id"], "我们直接进入技术方案设计吧")
    assert events[0]["teaching_stage"] == "implementation"
    assert client.get(f"/api/projects/{project['id']}/teaching-state").json()["stage"] == "implementation"

    # 非导师模式下依然保留教学阶段背景
    status, events = send(client, session["id"], "帮我比较一下 ReAct 和 Workflow 的优缺点")
    assert events[0]["mode"] == "collaborator"
    system_instruction = fake_llm.stream_calls[-1][0]["content"]
    assert "【教学阶段背景】" in system_instruction
    assert "技术设计与代码实现" in system_instruction


def test_teaching_state_patch_and_validation(client):
    project = create_project(client)
    assert client.get("/api/projects/999999/teaching-state").status_code == 404

    r = client.patch(
        f"/api/projects/{project['id']}/teaching-state",
        json={
            "stage": "tech_design",
            "topic": "Agent 技术选型",
            "mastered_goals": ["理解项目全景", "理解核心链路", "理解项目全景", "  "],
            "unclear_points": ["工具调用失败如何处理"],
            "confirmed_designs": ["后端使用 FastAPI + PostgreSQL"],
        },
    )
    assert r.status_code == 200
    data = r.json()
    assert data["stage"] == "tech_design"
    assert data["stage_label"] == "模块内部流程"
    assert data["stage_index"] == 4
    assert data["mastered_goals"] == ["理解项目全景", "理解核心链路"]
    assert data["unclear_points"] == ["工具调用失败如何处理"]
    assert data["confirmed_designs"] == ["后端使用 FastAPI + PostgreSQL"]
    assert "内部流程" in data["next_step"]

    r = client.patch(f"/api/projects/{project['id']}/teaching-state", json={"topic": "  新的主题  "})
    assert r.json()["topic"] == "新的主题"
    assert client.patch(f"/api/projects/{project['id']}/teaching-state", json={"stage": "bad"}).status_code == 422

    persisted = client.get(f"/api/projects/{project['id']}/teaching-state").json()
    assert persisted["stage"] == "tech_design"
    assert persisted["confirmed_designs"] == ["后端使用 FastAPI + PostgreSQL"]


# ===================== 模块三：知识树 =====================

KNOWLEDGE_PAYLOAD = [
    {"title": "项目目标", "description": "解决淘宝客服自动回复问题", "node_type": "goal", "parent_title": ""},
    {"title": "订单查询场景", "description": "客户询问订单状态", "node_type": "scenario", "parent_title": "项目目标"},
    {"title": "订单查询工具", "description": "调用订单系统查询", "node_type": "tech", "parent_title": "订单查询场景"},
    {"title": "订单查询场景", "description": "重复节点", "node_type": "scenario", "parent_title": ""},
    {"title": "非法类型节点", "description": "", "node_type": "weird", "parent_title": ""},
]


def test_knowledge_tree_propose_confirm_edit_and_persist(client, fake_llm):
    project = create_project(client)
    task = client.post(f"/api/projects/{project['id']}/tasks", json={"title": "设计订单查询工具"}).json()
    other = create_project(client, name="其他项目", goal="其他")

    fake_llm.complete_text = json.dumps(KNOWLEDGE_PAYLOAD, ensure_ascii=False)
    r = client.post(
        f"/api/projects/{project['id']}/knowledge/propose",
        json={"instruction": "围绕淘宝客服 Agent 梳理整体知识结构"},
    )
    assert r.status_code == 200, r.text
    data = r.json()
    assert data["project_id"] == project["id"]
    assert len(data["created"]) == 4 and data["skipped"] == 1
    assert all(node["status"] == "proposed" for node in data["created"])

    nodes = client.get(f"/api/projects/{project['id']}/knowledge").json()
    assert len(nodes) == 4
    by_title = {node["title"]: node for node in nodes}
    goal_node = by_title["项目目标"]
    scenario = by_title["订单查询场景"]
    tool = by_title["订单查询工具"]
    assert scenario["parent_id"] == goal_node["id"]
    assert tool["parent_id"] == scenario["id"]
    assert by_title["非法类型节点"]["node_type"] == "concept"

    # 未确认节点不会当作已确认知识注入导师上下文
    session = core.create_session(client, project["id"])
    status, events = send(client, session["id"], "什么是意图识别？")
    assert status == 200
    context = fake_llm.stream_calls[-1][1]["content"]
    assert "待确认的知识建议：4 条" in context
    assert "已确认的项目知识（仅此部分可作为已确认事实）：\n暂无已确认知识" in context

    # 用户确认并编辑节点
    r = client.patch(
        f"/api/knowledge/{goal_node['id']}",
        json={"status": "confirmed", "title": "项目目标（已确认）", "description": "解决淘宝客服自动回复问题"},
    )
    assert r.status_code == 200
    assert r.json()["status"] == "confirmed"
    assert r.json()["title"] == "项目目标（已确认）"

    # 用户创建关联任务与文件的已确认节点
    r = client.post(
        f"/api/projects/{project['id']}/knowledge",
        json={
            "title": "订单查询 tool 实现",
            "description": "调用订单系统",
            "node_type": "file",
            "parent_id": scenario["id"],
            "linked_task_id": task["id"],
            "linked_file": "src/app.py",
        },
    )
    assert r.status_code == 201
    created = r.json()
    assert created["status"] == "confirmed"
    assert created["linked_task_id"] == task["id"]
    assert created["linked_file"] == "src/app.py"

    # 确认后的节点进入已确认上下文
    status, events = send(client, session["id"], "我想进一步理解订单查询场景")
    context = fake_llm.stream_calls[-1][1]["content"]
    assert "项目目标（已确认）" in context.split("已确认的项目知识（仅此部分可作为已确认事实）：", 1)[1]
    assert "待确认的知识建议：3 条" in context

    # 再次生成建议会跳过已存在标题（用户改过名的「项目目标（已确认）」不再与旧标题相同）
    fake_llm.complete_text = json.dumps(KNOWLEDGE_PAYLOAD, ensure_ascii=False)
    r = client.post(f"/api/projects/{project['id']}/knowledge/propose", json={})
    assert r.status_code == 200
    assert [node["title"] for node in r.json()["created"]] == ["项目目标"]
    assert r.json()["skipped"] == 4

    # 非法父子关系与跨项目关联
    foreign = client.post(f"/api/projects/{other['id']}/knowledge", json={"title": "外部节点"}).json()
    r = client.post(
        f"/api/projects/{project['id']}/knowledge",
        json={"title": "错误父节点", "parent_id": foreign["id"]},
    )
    assert r.status_code == 404
    r = client.patch(f"/api/knowledge/{scenario['id']}", json={"parent_id": tool["id"]})
    assert r.status_code == 422
    r = client.post(
        f"/api/projects/{project['id']}/knowledge",
        json={"title": "越界文件", "linked_file": "../outside.txt"},
    )
    assert r.status_code == 422

    # 删除节点后子节点上移到父节点，重新查询知识树仍存在
    r = client.delete(f"/api/knowledge/{scenario['id']}")
    assert r.status_code == 200
    nodes_after = client.get(f"/api/projects/{project['id']}/knowledge").json()
    assert all(node["id"] != scenario["id"] for node in nodes_after)
    tool_after = next(node for node in nodes_after if node["id"] == tool["id"])
    assert tool_after["parent_id"] == goal_node["id"]

    # 无效 AI 输出
    fake_llm.complete_text = "不是 JSON"
    r = client.post(f"/api/projects/{project['id']}/knowledge/propose", json={})
    assert r.status_code == 502


# ===================== 模块四：受控代码工作区 =====================

def test_code_tree_read_search_and_path_guards(client, workspace):
    tree = client.get("/api/code/tree").json()
    assert tree["configured"] is True
    assert tree["root_name"] == "project-code"
    text = json.dumps(tree, ensure_ascii=False)
    assert "app.py" in text and "README.md" in text
    assert ".env" not in text
    assert "secrets.json" not in text
    assert "node_modules" not in text

    r = client.get("/api/code/file", params={"path": "src/app.py"})
    assert r.status_code == 200
    assert r.json()["path"] == "src/app.py"
    assert "def add(a, b)" in r.json()["content"]

    r = client.get("/api/code/search", params={"q": "add"})
    assert r.status_code == 200
    assert any(item["path"] == "src/app.py" and item["line"] == 1 for item in r.json()["results"])

    for bad_path, expected in [
        (".env", 403),
        (".env.local", 403),
        ("secrets.json", 403),
        ("../outside.txt", 400),
        ("src/../../outside.txt", 400),
        ("/etc/passwd", 400),
        ("C:/Windows/win.ini", 400),
        ("src\\..\\..\\outside.txt", 400),
        ("node_modules/pkg.js", 403),
        ("src/missing.py", 404),
    ]:
        resp = client.get("/api/code/file", params={"path": bad_path})
        assert resp.status_code == expected, (bad_path, resp.status_code, resp.text)


def test_code_workspace_disabled_without_authorized_root(client, monkeypatch):
    monkeypatch.setattr(settings, "workspace_root", "")
    tree = client.get("/api/code/tree").json()
    assert tree["configured"] is False and tree["files"] == []
    assert client.get("/api/code/file", params={"path": "src/app.py"}).status_code == 503


def test_code_symlink_escape_rejected(client, workspace, tmp_path):
    outside = tmp_path / "outside.txt"
    try:
        (workspace / "leak.txt").symlink_to(outside)
        (workspace / "src" / "leak-link.txt").symlink_to(outside)
    except (OSError, NotImplementedError):
        pytest.skip("当前系统权限不支持创建符号链接，跳过符号链接逃逸测试")
    assert client.get("/api/code/file", params={"path": "leak.txt"}).status_code == 400
    assert client.get("/api/code/file", params={"path": "src/leak-link.txt"}).status_code == 400
    tree_text = json.dumps(client.get("/api/code/tree").json(), ensure_ascii=False)
    assert "leak.txt" not in tree_text and "leak-link.txt" not in tree_text


def test_ai_code_proposal_requires_confirmation_apply_and_undo(client, workspace, fake_llm):
    project = create_project(client)
    target = workspace / "src" / "app.py"
    original = raw_read(target)
    new_content = (
        "def add(a, b):\n"
        "    if not isinstance(a, int) or not isinstance(b, int):\n"
        "        raise TypeError('int only')\n"
        "    return a + b\n"
    )
    fake_llm.complete_text = json.dumps({"summary": "增加类型检查", "new_content": new_content}, ensure_ascii=False)

    r = client.post(
        f"/api/projects/{project['id']}/code/proposals",
        json={"path": "src/app.py", "instruction": "为 add 增加类型检查"},
    )
    assert r.status_code == 201, r.text
    proposal = r.json()
    assert proposal["status"] == "pending"
    assert proposal["is_new"] is False
    assert proposal["source"] == "ai"
    assert proposal["summary"] == "增加类型检查"
    assert "-    return a + b" in proposal["diff"]
    assert "+    if not isinstance(a, int)" in proposal["diff"]
    # 未经确认不写入
    assert raw_read(target) == original
    assert client.get(f"/api/projects/{project['id']}/code/proposals").json()[0]["id"] == proposal["id"]
    prompt_text = "\n".join(m["content"] for m in fake_llm.complete_calls[-1])
    assert "为 add 增加类型检查" in prompt_text and "def add(a, b)" in prompt_text
    license_check = client.get(f"/api/projects/{project['id']}/evidence").json()
    assert license_check == []

    r = client.post(f"/api/code/proposals/{proposal['id']}/apply")
    assert r.status_code == 200
    applied = r.json()
    assert applied["status"] == "applied" and applied["apply_result"] == "success"
    assert applied["applied_at"] is not None
    assert raw_read(target) == new_content
    # 工程助手/AI 写入的代码不会自动成为用户学习证据
    assert client.get(f"/api/projects/{project['id']}/evidence").json() == []

    r = client.post(f"/api/code/proposals/{proposal['id']}/undo")
    assert r.status_code == 200
    reverted = r.json()
    assert reverted["status"] == "reverted" and reverted["reverted_at"] is not None
    assert raw_read(target) == original

    assert client.post(f"/api/code/proposals/{proposal['id']}/apply").status_code == 409
    assert client.post(f"/api/code/proposals/{proposal['id']}/undo").status_code == 409


def test_code_proposal_reject_conflict_new_file_and_bad_ai_output(client, workspace, fake_llm):
    project = create_project(client)
    target = workspace / "src" / "app.py"
    original = raw_read(target)

    fake_llm.complete_text = json.dumps({"summary": "改注释", "new_content": original + "# changed\n"})
    proposal = client.post(
        f"/api/projects/{project['id']}/code/proposals",
        json={"path": "src/app.py", "instruction": "加一行注释"},
    ).json()

    # 文件被外部修改后应用冲突，不覆盖
    manual_content = original + "# manual\n"
    target.write_bytes(manual_content.encode("utf-8"))
    r = client.post(f"/api/code/proposals/{proposal['id']}/apply")
    assert r.status_code == 409
    assert raw_read(target) == manual_content
    r = client.post(f"/api/code/proposals/{proposal['id']}/reject")
    assert r.status_code == 200 and r.json()["status"] == "rejected"
    assert client.post(f"/api/code/proposals/{proposal['id']}/apply").status_code == 409

    # 新建文件：确认后创建，撤销后删除
    target.write_bytes(original.encode("utf-8"))
    new_content = "def mul(a, b):\n    return a * b\n"
    fake_llm.complete_text = json.dumps({"summary": "新建乘法函数", "new_content": new_content})
    r = client.post(
        f"/api/projects/{project['id']}/code/proposals",
        json={"path": "src/math_utils.py", "instruction": "新建乘法工具函数"},
    )
    assert r.status_code == 201
    new_prop = r.json()
    assert new_prop["is_new"] is True
    assert not (workspace / "src" / "math_utils.py").exists()
    assert client.post(f"/api/code/proposals/{new_prop['id']}/apply").status_code == 200
    assert raw_read(workspace / "src" / "math_utils.py") == new_content
    assert client.post(f"/api/code/proposals/{new_prop['id']}/undo").status_code == 200
    assert not (workspace / "src" / "math_utils.py").exists()

    # 无效 AI 输出
    fake_llm.complete_text = "not a json"
    assert client.post(
        f"/api/projects/{project['id']}/code/proposals",
        json={"path": "src/app.py", "instruction": "优化代码"},
    ).status_code == 502
    # 无有效修改
    fake_llm.complete_text = json.dumps({"summary": "没改", "new_content": original})
    assert client.post(
        f"/api/projects/{project['id']}/code/proposals",
        json={"path": "src/app.py", "instruction": "优化代码"},
    ).status_code == 422
    # 敏感/越界路径不能生成建议
    assert client.post(
        f"/api/projects/{project['id']}/code/proposals",
        json={"path": ".env", "instruction": "读取密钥"},
    ).status_code == 403
    assert client.post(
        f"/api/projects/{project['id']}/code/proposals",
        json={"path": "../outside.txt", "instruction": "修改外部文件"},
    ).status_code == 400
    assert client.post(
        "/api/projects/999999/code/proposals",
        json={"path": "src/app.py", "instruction": "x"},
    ).status_code == 404


def test_manual_save_backup_and_only_latest_undo(client, workspace):
    project = create_project(client)
    target = workspace / "src" / "app.py"
    original = raw_read(target)

    r = client.post(
        "/api/code/file",
        json={"project_id": project["id"], "path": "src/app.py", "content": original + "# v1\n"},
    )
    assert r.status_code == 201
    p1 = r.json()
    assert p1["status"] == "applied" and p1["source"] == "manual"
    assert raw_read(target) == original + "# v1\n"

    r = client.post(
        "/api/code/file",
        json={"project_id": project["id"], "path": "src/app.py", "content": original + "# v1\n# v2\n"},
    )
    assert r.status_code == 201
    p2 = r.json()

    # 只能撤销最近一次对该文件的修改
    assert client.post(f"/api/code/proposals/{p1['id']}/undo").status_code == 409
    assert client.post(f"/api/code/proposals/{p2['id']}/undo").status_code == 200
    assert raw_read(target) == original + "# v1\n"
    assert client.post(f"/api/code/proposals/{p1['id']}/undo").status_code == 200
    assert raw_read(target) == original

    # 无变化
    assert client.post(
        "/api/code/file",
        json={"project_id": project["id"], "path": "src/app.py", "content": original},
    ).status_code == 422


def test_code_analysis_and_active_file_context_is_safe(client, workspace, fake_llm):
    project = create_project(client)
    target = workspace / "src" / "app.py"
    original = target.read_text(encoding="utf-8")

    fake_llm.complete_text = "代码结构清晰，但缺少类型检查。"
    r = client.post(
        f"/api/projects/{project['id']}/code/analyze",
        json={"path": "src/app.py", "question": "有什么潜在问题？"},
    )
    assert r.status_code == 200
    assert r.json()["analysis"] == "代码结构清晰，但缺少类型检查。"
    prompt_text = "\n".join(m["content"] for m in fake_llm.complete_calls[-1])
    assert "def add(a, b)" in prompt_text and "有什么潜在问题" in prompt_text
    assert target.read_text(encoding="utf-8") == original
    assert client.post(
        f"/api/projects/{project['id']}/code/analyze",
        json={"path": ".env", "question": "看看密钥"},
    ).status_code == 403

    session = core.create_session(client, project["id"])
    status, events = send(client, session["id"], "帮我修复这段代码的报错", active_file="src/app.py")
    assert status == 200 and events[0]["mode"] == "engineering_assistant"
    sent_messages = fake_llm.stream_calls[-1]
    file_contexts = [m["content"] for m in sent_messages if "用户当前在代码工作区打开的授权文件" in m["content"]]
    assert file_contexts and "def add(a, b)" in file_contexts[0]

    status, events = send(client, session["id"], "帮我修复这个文件的报错", active_file=".env")
    assert status == 200
    sent_messages = fake_llm.stream_calls[-1]
    joined = "\n".join(m["content"] for m in sent_messages)
    assert "SECRET=top-secret" not in joined
    assert any("无法读取" in m["content"] or "敏感文件不允许访问" in m["content"] for m in sent_messages)


def test_v11_features_do_not_break_existing_learning_data(client, workspace, fake_llm):
    project = create_project(client)
    task = client.post(f"/api/projects/{project['id']}/tasks", json={"title": "梳理链路"}).json()
    evidence = client.post(
        f"/api/projects/{project['id']}/evidence",
        json={"task_id": task["id"], "domain": "ai_application", "kind": "independent", "note": "独立梳理客服链路"},
    ).json()
    goal = client.post(
        f"/api/projects/{project['id']}/learning-goals",
        json={"title": "掌握 Agent 链路设计", "domain": "ai_application"},
    ).json()
    review = client.post(
        f"/api/projects/{project['id']}/reviews",
        json={"content": "阶段复盘：独立完成了链路梳理。"},
    ).json()

    # 执行 V1.1 新功能
    client.get(f"/api/projects/{project['id']}/teaching-state")
    client.patch(f"/api/projects/{project['id']}/teaching-state", json={"stage": "modules"})
    fake_llm.complete_text = json.dumps([{"title": "项目目标", "node_type": "goal"}], ensure_ascii=False)
    client.post(f"/api/projects/{project['id']}/knowledge/propose", json={})
    client.post("/api/code/file", json={"project_id": project["id"], "path": "README.md", "content": "# Updated\n"})

    assert len(client.get(f"/api/projects/{project['id']}/evidence").json()) == 1
    assert client.get(f"/api/projects/{project['id']}/evidence").json()[0]["id"] == evidence["id"]
    profile = client.get(f"/api/projects/{project['id']}/capabilities").json()
    by_domain = {item["domain"]: item for item in profile}
    assert by_domain["ai_application"]["evidence_count"] == 1
    assert client.get(f"/api/projects/{project['id']}/learning-goals").json()[0]["id"] == goal["id"]
    assert client.get(f"/api/projects/{project['id']}/reviews").json()[0]["id"] == review["id"]
    assert client.get(f"/api/projects/{project['id']}/knowledge").json()[0]["status"] == "proposed"
    assert client.get(f"/api/projects/{project['id']}/teaching-state").json()["stage"] == "modules"
