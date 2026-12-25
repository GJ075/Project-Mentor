from contextlib import asynccontextmanager
from datetime import datetime
from fastapi import FastAPI, Depends, HTTPException, Query, Request
from fastapi.responses import JSONResponse, StreamingResponse
import json
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from . import code_workspace
from .code_collab import (
    apply_batch,
    batch_to_dict,
    get_direct_write_enabled,
    list_batches,
    reject_batch,
    undo_batch,
)
from .code_workspace import (
    MAX_AI_CHARS,
    CodeWorkspaceError,
    atomic_write_text,
    build_workspace_tree,
    compute_unified_diff,
    delete_workspace_file,
    inspect_target,
    normalize_relative_path,
    read_workspace_file,
    resolve_workspace_path,
    search_workspace_code,
    set_workspace_root,
    workspace_info,
)
from .config import settings
from .db import SessionLocal, engine, get_db
from .models import (
    AppSetting, Base, Project, Task, ConversationSession, Message, EvidenceRecord, LearningGoal,
    ReviewRecord, ProjectTeachingState, KnowledgeNode, CodeChangeProposal,
    ProjectCodeSetting, CodeChangeBatch, CodeChangeItem,
)
from .mentor.orchestrator import (
    MentorOrchestrator,
    dump_string_list,
    get_or_create_teaching_state,
    parse_string_list,
    teaching_state_payload,
)
from .mentor.teaching import STAGE_KEYS, STAGE_LABELS, STAGE_NEXT_STEP, validate_stage
from .schemas import (
    ProjectCreate, ProjectUpdate, ProjectOut,
    TaskCreate, TaskUpdate, TaskOut, MentorRequest, MentorResponse,
    SessionCreate, SessionModeUpdate, SessionOut, ChatMessageCreate, MessageOut,
    EvidenceCreate, EvidenceOut, CapabilityItem,
    LearningGoalCreate, LearningGoalUpdate, LearningGoalOut, ReviewCreate, ReviewOut, ReviewDraftOut,
    TeachingStateUpdate, TeachingStateOut,
    KnowledgeNodeCreate, KnowledgeNodeUpdate, KnowledgeNodeOut, KnowledgeProposeRequest, KnowledgeProposeOut,
    CodeFileOut, CodeFileSave, CodeAnalyzeRequest, CodeAnalyzeOut,
    CodeProposalCreate, CodeProposalOut,
    CodeWorkspaceConfigUpdate, CodeSettingsUpdate, CodeBatchOut, CodeChangeItemOut,
)

@asynccontextmanager
async def lifespan(app: FastAPI):
    # Lightweight local bootstrap; create_all 只新增缺失的表，不删除或重建已有表。
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    # 加载运行时授权目录（V1.2）：数据库中的显式授权优先于环境变量。
    try:
        async with SessionLocal() as session:
            saved = await session.get(AppSetting, "workspace_root")
            if saved and saved.value.strip():
                settings.workspace_root = saved.value.strip()
    except Exception:
        pass
    yield
    await engine.dispose()

app = FastAPI(title="Project Mentor API", version="1.2.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[x.strip() for x in settings.cors_origins.split(",") if x.strip()],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(CodeWorkspaceError)
async def code_workspace_error_handler(request: Request, exc: CodeWorkspaceError):
    return JSONResponse(status_code=exc.status_code, content={"detail": exc.detail})


async def require_project(db: AsyncSession, project_id: int) -> Project:
    project = await db.get(Project, project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    return project

@app.get("/health")
async def health():
    return {"status": "ok", "service": "project-mentor-api"}

@app.get("/api/projects", response_model=list[ProjectOut])
async def list_projects(db: AsyncSession = Depends(get_db)):
    result = await db.execute(select(Project).order_by(Project.created_at.desc()))
    return result.scalars().all()

@app.post("/api/projects", response_model=ProjectOut, status_code=201)
async def create_project(payload: ProjectCreate, db: AsyncSession = Depends(get_db)):
    name = payload.name.strip()
    if not name:
        raise HTTPException(status_code=422, detail="Project name is required")
    project = Project(name=name, goal=payload.goal.strip())
    db.add(project)
    await db.commit()
    await db.refresh(project)
    return project

@app.get("/api/projects/{project_id}", response_model=ProjectOut)
async def get_project(project_id: int, db: AsyncSession = Depends(get_db)):
    project = await db.get(Project, project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    return project

@app.patch("/api/projects/{project_id}", response_model=ProjectOut)
async def update_project(
    project_id: int,
    payload: ProjectUpdate,
    db: AsyncSession = Depends(get_db),
):
    project = await db.get(Project, project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    changes = payload.model_dump(exclude_unset=True)
    if "name" in changes:
        if changes["name"] is None:
            changes.pop("name")
        else:
            changes["name"] = changes["name"].strip()
            if not changes["name"]:
                raise HTTPException(status_code=422, detail="Project name is required")
    for key in ("goal", "summary"):
        if key in changes:
            if changes[key] is None:
                changes.pop(key)
            else:
                changes[key] = changes[key].strip()
    if "status" in changes and changes["status"] is None:
        changes.pop("status")
    for key, value in changes.items():
        setattr(project, key, value)
    await db.commit()
    await db.refresh(project)
    return project

@app.get("/api/projects/{project_id}/tasks", response_model=list[TaskOut])
async def list_tasks(project_id: int, db: AsyncSession = Depends(get_db)):
    project = await db.get(Project, project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    result = await db.execute(
        select(Task)
        .where(Task.project_id == project_id)
        .order_by(Task.sort_order, Task.id)
    )
    return result.scalars().all()

@app.post("/api/projects/{project_id}/tasks", response_model=TaskOut, status_code=201)
async def create_task(
    project_id: int,
    payload: TaskCreate,
    db: AsyncSession = Depends(get_db),
):
    project = await db.get(Project, project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    title = payload.title.strip()
    if not title:
        raise HTTPException(status_code=422, detail="Task title is required")
    task = Task(
        project_id=project_id,
        title=title,
        detail=payload.detail.strip(),
    )
    db.add(task)
    await db.commit()
    await db.refresh(task)
    return task

@app.patch("/api/tasks/{task_id}", response_model=TaskOut)
async def update_task(
    task_id: int,
    payload: TaskUpdate,
    db: AsyncSession = Depends(get_db),
):
    task = await db.get(Task, task_id)
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")
    changes = payload.model_dump(exclude_unset=True)
    if "title" in changes:
        changes["title"] = changes["title"].strip()
        if not changes["title"]:
            raise HTTPException(status_code=422, detail="Task title is required")
    if "detail" in changes and changes["detail"] is not None:
        changes["detail"] = changes["detail"].strip()
    for key, value in changes.items():
        setattr(task, key, value)
    await db.commit()
    await db.refresh(task)
    return task


@app.post("/api/mentor/respond", response_model=MentorResponse)
async def mentor_respond(
    payload: MentorRequest,
    db: AsyncSession = Depends(get_db),
):
    if not payload.message.strip():
        raise HTTPException(status_code=422, detail="Message is required")
    orchestrator = MentorOrchestrator()
    return await orchestrator.respond(
        db=db,
        project_id=payload.project_id,
        task_id=payload.task_id,
        user_message=payload.message,
    )


@app.post("/api/sessions", response_model=SessionOut, status_code=201)
async def create_session(payload: SessionCreate, db: AsyncSession = Depends(get_db)):
    project = await db.get(Project, payload.project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    session = ConversationSession(project_id=payload.project_id, mode=payload.mode)
    db.add(session)
    await db.commit()
    await db.refresh(session)
    return session



@app.patch("/api/sessions/{session_id}/mode", response_model=SessionOut)
async def update_session_mode(
    session_id: int,
    payload: SessionModeUpdate,
    db: AsyncSession = Depends(get_db),
):
    session = await db.get(ConversationSession, session_id)
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")
    session.mode = payload.mode
    await db.commit()
    await db.refresh(session)
    return session

@app.get("/api/sessions/{session_id}/messages", response_model=list[MessageOut])
async def list_session_messages(session_id: int, db: AsyncSession = Depends(get_db)):
    session = await db.get(ConversationSession, session_id)
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")
    result = await db.execute(
        select(Message)
        .where(Message.session_id == session_id)
        .order_by(Message.created_at, Message.id)
    )
    return result.scalars().all()

@app.post("/api/sessions/{session_id}/messages/stream")
async def stream_session_message(
    session_id: int,
    payload: ChatMessageCreate,
    db: AsyncSession = Depends(get_db),
):
    if not payload.content.strip():
        raise HTTPException(status_code=422, detail="Message is required")
    session = await db.get(ConversationSession, session_id)
    if not session:
        raise HTTPException(status_code=404, detail="Session not found")
    if not settings.deepseek_api_key:
        raise HTTPException(
            status_code=503,
            detail="尚未配置 DEEPSEEK_API_KEY，请在 .env 中填写后重启服务。",
        )
    orchestrator = MentorOrchestrator()

    async def event_stream():
        try:
            async for event in orchestrator.stream_session_reply(
                db, session_id, payload.content,
                task_id=payload.task_id, active_file=payload.active_file,
                selected_code=payload.selected_code,
            ):
                yield "data: " + json.dumps(event, ensure_ascii=False) + "\n\n"
            yield "data: " + json.dumps({"type": "done"}, ensure_ascii=False) + "\n\n"
        except HTTPException as exc:
            # These messages are curated in DeepSeekClient and contain no secrets.
            message = exc.detail if isinstance(exc.detail, str) else "导师服务暂时不可用，请稍后重试。"
            yield "data: " + json.dumps({"type": "error", "message": message}, ensure_ascii=False) + "\n\n"
        except Exception:
            # Avoid leaking provider details, request headers, or secrets in the stream.
            yield "data: " + json.dumps({"type": "error", "message": "导师服务暂时不可用，请稍后重试。"}, ensure_ascii=False) + "\n\n"

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


CAPABILITY_DOMAINS = [
    "requirements_design",
    "implementation",
    "debugging",
    "testing_quality",
    "engineering_delivery",
    "ai_application",
]
# 早期阶段把第六个领域记作 learning_decision；读取时归并到 ai_application，历史证据不丢。
DOMAIN_ALIASES = {"learning_decision": "ai_application"}


def normalize_domain(domain: str) -> str:
    return DOMAIN_ALIASES.get(domain, domain)

@app.post("/api/projects/{project_id}/evidence", response_model=EvidenceOut, status_code=201)
async def create_evidence(
    project_id: int,
    payload: EvidenceCreate,
    db: AsyncSession = Depends(get_db),
):
    project = await db.get(Project, project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    if payload.task_id is not None:
        task = await db.get(Task, payload.task_id)
        if not task or task.project_id != project_id:
            raise HTTPException(status_code=404, detail="Task not found in this project")
    evidence = EvidenceRecord(
        project_id=project_id,
        task_id=payload.task_id,
        domain=payload.domain,
        kind=payload.kind,
        hint_level=payload.hint_level,
        note=payload.note.strip(),
    )
    db.add(evidence)
    await db.commit()
    await db.refresh(evidence)
    return evidence

@app.get("/api/projects/{project_id}/evidence", response_model=list[EvidenceOut])
async def list_evidence(project_id: int, db: AsyncSession = Depends(get_db)):
    project = await db.get(Project, project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    result = await db.execute(
        select(EvidenceRecord)
        .where(EvidenceRecord.project_id == project_id)
        .order_by(EvidenceRecord.created_at.desc(), EvidenceRecord.id.desc())
    )
    return result.scalars().all()

@app.get("/api/projects/{project_id}/capabilities", response_model=list[CapabilityItem])
async def get_capabilities(project_id: int, db: AsyncSession = Depends(get_db)):
    project = await db.get(Project, project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    result = await db.execute(
        select(EvidenceRecord).where(EvidenceRecord.project_id == project_id)
    )
    records = result.scalars().all()
    summary = []
    for domain in CAPABILITY_DOMAINS:
        items = [item for item in records if normalize_domain(item.domain) == domain]
        total = len(items)
        independent = sum(item.kind == "independent" for item in items)
        hinted = sum(item.kind == "hinted" for item in items)
        corrected = sum(item.kind == "corrected_ai" for item in items)
        summary.append({
            "domain": domain,
            "evidence_count": total,
            "independent_count": independent,
            "independent_ratio": round(independent / total, 3) if total else 0.0,
            "hinted_count": hinted,
            "corrected_ai_count": corrected,
        })
    return summary


@app.get("/api/projects/{project_id}/learning-goals", response_model=list[LearningGoalOut])
async def list_learning_goals(project_id: int, db: AsyncSession = Depends(get_db)):
    project = await db.get(Project, project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    result = await db.execute(
        select(LearningGoal)
        .where(LearningGoal.project_id == project_id)
        .order_by(LearningGoal.created_at.desc())
    )
    return result.scalars().all()

@app.post("/api/projects/{project_id}/learning-goals", response_model=LearningGoalOut, status_code=201)
async def create_learning_goal(
    project_id: int,
    payload: LearningGoalCreate,
    db: AsyncSession = Depends(get_db),
):
    project = await db.get(Project, project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    title = payload.title.strip()
    if not title:
        raise HTTPException(status_code=422, detail="Learning goal title is required")
    goal = LearningGoal(
        project_id=project_id,
        title=title,
        domain=payload.domain,
    )
    db.add(goal)
    await db.commit()
    await db.refresh(goal)
    return goal

@app.patch("/api/learning-goals/{goal_id}", response_model=LearningGoalOut)
async def update_learning_goal(
    goal_id: int,
    payload: LearningGoalUpdate,
    db: AsyncSession = Depends(get_db),
):
    goal = await db.get(LearningGoal, goal_id)
    if not goal:
        raise HTTPException(status_code=404, detail="Learning goal not found")
    goal.status = payload.status
    await db.commit()
    await db.refresh(goal)
    return goal

@app.post("/api/projects/{project_id}/review/draft", response_model=ReviewDraftOut)
async def generate_review_draft(project_id: int, db: AsyncSession = Depends(get_db)):
    project = await db.get(Project, project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")

    task_result = await db.execute(select(Task).where(Task.project_id == project_id))
    tasks = task_result.scalars().all()
    evidence_result = await db.execute(
        select(EvidenceRecord)
        .where(EvidenceRecord.project_id == project_id)
        .order_by(EvidenceRecord.created_at.desc())
        .limit(30)
    )
    evidence = evidence_result.scalars().all()
    goal_result = await db.execute(
        select(LearningGoal).where(
            LearningGoal.project_id == project_id,
            LearningGoal.status == "active",
        )
    )
    goals = goal_result.scalars().all()

    task_summary = "\n".join(f"- {t.title}: {t.status}" for t in tasks) or "暂无任务记录"
    evidence_summary = "\n".join(
        f"- {e.domain} / {e.kind} / H{e.hint_level if e.hint_level else '-'}：{e.note or '无补充说明'}"
        for e in evidence
    ) or "暂无学习证据"
    goal_summary = "\n".join(f"- {g.title}（{g.domain}）" for g in goals) or "暂无进行中的学习目标"

    orchestrator = MentorOrchestrator()
    draft = await orchestrator.client.complete([
        {
            "role": "system",
            "content": (
                "你是 Project Mentor 的成长复盘助手。只依据提供的项目任务、学习证据和目标撰写复盘草案。"
                "明确区分已知事实和建议；没有证据的地方写“尚无证据”，不得编造用户能力、完成情况或测试结果。"
                "输出简洁中文，包含：本阶段项目进展、已表现出的能力证据、仍需练习的方面、下一阶段建议（最多3项）。"
                "这是待用户确认的草案，不是正式记录。"
            ),
        },
        {
            "role": "user",
            "content": (
                f"项目：{project.name}\n项目目标：{project.goal}\n项目摘要：{project.summary or '暂无'}\n"
                f"任务：\n{task_summary}\n学习证据：\n{evidence_summary}\n"
                f"进行中的学习目标：\n{goal_summary}"
            ),
        },
    ])
    return {"project_id": project_id, "draft": draft}

@app.post("/api/projects/{project_id}/reviews", response_model=ReviewOut, status_code=201)
async def confirm_review(
    project_id: int,
    payload: ReviewCreate,
    db: AsyncSession = Depends(get_db),
):
    project = await db.get(Project, project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    content = payload.content.strip()
    if not content:
        raise HTTPException(status_code=422, detail="Review content is required")
    review = ReviewRecord(project_id=project_id, content=content)
    db.add(review)
    await db.commit()
    await db.refresh(review)
    return review

@app.get("/api/projects/{project_id}/reviews", response_model=list[ReviewOut])
async def list_reviews(project_id: int, db: AsyncSession = Depends(get_db)):
    project = await db.get(Project, project_id)
    if not project:
        raise HTTPException(status_code=404, detail="Project not found")
    result = await db.execute(
        select(ReviewRecord)
        .where(ReviewRecord.project_id == project_id)
        .order_by(ReviewRecord.created_at.desc())
    )
    return result.scalars().all()


# ===================== V1.1 教学进度 =====================

def _clean_str_list(items: list[str] | None) -> list[str]:
    cleaned: list[str] = []
    seen: set[str] = set()
    for item in items or []:
        text = str(item).strip()
        if not text:
            continue
        if len(text) > 500:
            raise HTTPException(status_code=422, detail="条目内容过长（最多 500 字符）")
        if text not in seen:
            seen.add(text)
            cleaned.append(text)
    if len(cleaned) > 100:
        raise HTTPException(status_code=422, detail="条目数量过多（最多 100 条）")
    return cleaned


@app.get("/api/projects/{project_id}/teaching-state", response_model=TeachingStateOut)
async def get_teaching_state(project_id: int, db: AsyncSession = Depends(get_db)):
    await require_project(db, project_id)
    state = await get_or_create_teaching_state(db, project_id)
    await db.commit()
    await db.refresh(state)
    return teaching_state_payload(state)


@app.patch("/api/projects/{project_id}/teaching-state", response_model=TeachingStateOut)
async def update_teaching_state(
    project_id: int,
    payload: TeachingStateUpdate,
    db: AsyncSession = Depends(get_db),
):
    await require_project(db, project_id)
    state = await get_or_create_teaching_state(db, project_id)
    changes = payload.model_dump(exclude_unset=True)
    if "stage" in changes and changes["stage"] is not None:
        stage = validate_stage(changes["stage"])
        state.stage = stage
        if "next_step" not in changes:
            state.next_step = STAGE_NEXT_STEP[stage]
    if "topic" in changes and changes["topic"] is not None:
        state.topic = changes["topic"].strip()
    if "next_step" in changes and changes["next_step"] is not None:
        state.next_step = changes["next_step"].strip()
    for field in ("mastered_goals", "unclear_points", "confirmed_designs"):
        if field in changes and changes[field] is not None:
            setattr(state, field, dump_string_list(_clean_str_list(changes[field])))
    await db.commit()
    await db.refresh(state)
    return teaching_state_payload(state)


# ===================== V1.1 项目知识树 =====================

KNOWLEDGE_TYPES = {"goal", "scenario", "flow", "module", "tech", "task", "file", "concept"}


def _clean_linked_file(raw: str | None) -> str:
    text = (raw or "").strip()
    if not text:
        return ""
    try:
        return normalize_relative_path(text)
    except CodeWorkspaceError as exc:
        raise HTTPException(status_code=422, detail=exc.detail) from exc


async def _validate_knowledge_relations(
    db: AsyncSession,
    project_id: int,
    parent_id: int | None,
    linked_task_id: int | None,
    node_id: int | None = None,
) -> None:
    if parent_id is not None:
        parent = await db.get(KnowledgeNode, parent_id)
        if not parent or parent.project_id != project_id:
            raise HTTPException(status_code=404, detail="Parent knowledge node not found in this project")
        if node_id is not None:
            seen: set[int] = {node_id}
            current: KnowledgeNode | None = parent
            while current is not None:
                if current.id in seen:
                    raise HTTPException(status_code=422, detail="知识树节点不能形成循环父子关系")
                seen.add(current.id)
                current = await db.get(KnowledgeNode, current.parent_id) if current.parent_id else None
    if linked_task_id is not None:
        task = await db.get(Task, linked_task_id)
        if not task or task.project_id != project_id:
            raise HTTPException(status_code=404, detail="Linked task not found in this project")


@app.get("/api/projects/{project_id}/knowledge", response_model=list[KnowledgeNodeOut])
async def list_knowledge_nodes(project_id: int, db: AsyncSession = Depends(get_db)):
    await require_project(db, project_id)
    result = await db.execute(
        select(KnowledgeNode)
        .where(KnowledgeNode.project_id == project_id)
        .order_by(KnowledgeNode.sort_order, KnowledgeNode.id)
    )
    return result.scalars().all()


@app.post("/api/projects/{project_id}/knowledge", response_model=KnowledgeNodeOut, status_code=201)
async def create_knowledge_node(
    project_id: int,
    payload: KnowledgeNodeCreate,
    db: AsyncSession = Depends(get_db),
):
    await require_project(db, project_id)
    title = payload.title.strip()
    if not title:
        raise HTTPException(status_code=422, detail="Knowledge node title is required")
    await _validate_knowledge_relations(db, project_id, payload.parent_id, payload.linked_task_id)
    node = KnowledgeNode(
        project_id=project_id,
        parent_id=payload.parent_id,
        title=title,
        description=payload.description.strip(),
        node_type=payload.node_type,
        status=payload.status,
        linked_task_id=payload.linked_task_id,
        linked_file=_clean_linked_file(payload.linked_file),
        sort_order=payload.sort_order,
    )
    db.add(node)
    await db.commit()
    await db.refresh(node)
    return node


@app.patch("/api/knowledge/{node_id}", response_model=KnowledgeNodeOut)
async def update_knowledge_node(
    node_id: int,
    payload: KnowledgeNodeUpdate,
    db: AsyncSession = Depends(get_db),
):
    node = await db.get(KnowledgeNode, node_id)
    if not node:
        raise HTTPException(status_code=404, detail="Knowledge node not found")
    changes = payload.model_dump(exclude_unset=True)
    if "title" in changes:
        if changes["title"] is None:
            changes.pop("title")
        else:
            changes["title"] = changes["title"].strip()
            if not changes["title"]:
                raise HTTPException(status_code=422, detail="Knowledge node title is required")
    if "description" in changes:
        changes["description"] = (changes["description"] or "").strip()
    if "linked_file" in changes:
        changes["linked_file"] = _clean_linked_file(changes["linked_file"])
    new_parent = changes.get("parent_id", node.parent_id) if "parent_id" in changes else node.parent_id
    new_task = changes.get("linked_task_id", node.linked_task_id) if "linked_task_id" in changes else node.linked_task_id
    if "parent_id" in changes or "linked_task_id" in changes:
        await _validate_knowledge_relations(db, node.project_id, new_parent, new_task, node_id=node.id)
    for key, value in changes.items():
        setattr(node, key, value)
    await db.commit()
    await db.refresh(node)
    return node


@app.delete("/api/knowledge/{node_id}")
async def delete_knowledge_node(node_id: int, db: AsyncSession = Depends(get_db)):
    node = await db.get(KnowledgeNode, node_id)
    if not node:
        raise HTTPException(status_code=404, detail="Knowledge node not found")
    children_result = await db.execute(select(KnowledgeNode).where(KnowledgeNode.parent_id == node.id))
    for child in children_result.scalars().all():
        child.parent_id = node.parent_id
    await db.delete(node)
    await db.commit()
    return {"deleted": node_id}


def _parse_ai_knowledge_nodes(raw: str) -> list[dict]:
    text = raw.strip()
    if text.startswith("```"):
        lines = text.splitlines()
        lines = lines[1:]
        if lines and lines[-1].strip().startswith("```"):
            lines = lines[:-1]
        text = "\n".join(lines)
    start = text.find("[")
    end = text.rfind("]")
    if start == -1 or end == -1 or end < start:
        raise HTTPException(status_code=502, detail="AI 未返回有效的知识树建议格式，请重试。")
    try:
        data = json.loads(text[start:end + 1])
    except ValueError as exc:
        raise HTTPException(status_code=502, detail="AI 未返回有效的知识树建议格式，请重试。") from exc
    if not isinstance(data, list):
        raise HTTPException(status_code=502, detail="AI 未返回有效的知识树建议格式，请重试。")
    items: list[dict] = []
    for entry in data[:30]:
        if not isinstance(entry, dict):
            continue
        title = str(entry.get("title") or "").strip()[:240]
        if not title:
            continue
        node_type = str(entry.get("node_type") or "concept").strip().lower()
        if node_type not in KNOWLEDGE_TYPES:
            node_type = "concept"
        items.append({
            "title": title,
            "description": str(entry.get("description") or "").strip()[:2000],
            "node_type": node_type,
            "parent_title": str(entry.get("parent_title") or "").strip()[:240],
        })
    if not items:
        raise HTTPException(status_code=502, detail="AI 未返回可用的知识树节点建议，请重试。")
    return items


@app.post("/api/projects/{project_id}/knowledge/propose", response_model=KnowledgeProposeOut)
async def propose_knowledge_nodes(
    project_id: int,
    payload: KnowledgeProposeRequest,
    db: AsyncSession = Depends(get_db),
):
    project = await require_project(db, project_id)
    state = await db.get(ProjectTeachingState, project_id)
    state_payload = teaching_state_payload(state) if state else None
    task_result = await db.execute(
        select(Task).where(Task.project_id == project_id).order_by(Task.sort_order, Task.id).limit(20)
    )
    tasks = task_result.scalars().all()
    node_result = await db.execute(
        select(KnowledgeNode).where(KnowledgeNode.project_id == project_id).order_by(KnowledgeNode.id)
    )
    existing_nodes = node_result.scalars().all()
    existing_titles = {node.title.strip().lower() for node in existing_nodes}

    task_text = "\n".join(f"- [{t.status}] {t.title}" for t in tasks) or "暂无任务"
    confirmed_text = "\n".join(
        f"- [{n.node_type}] {n.title}" for n in existing_nodes if n.status == "confirmed"
    ) or "暂无"
    teaching_text = (
        f"第 {state_payload['stage_index']} 层 · {state_payload['stage_label']}；"
        f"主题：{state_payload['topic'] or '未记录'}"
        if state_payload else "尚未开始"
    )
    orchestrator = MentorOrchestrator()
    raw = await orchestrator.client.complete([
        {
            "role": "system",
            "content": (
                "你是 Project Mentor 的项目知识树助手。根据项目目标、教学进度、任务和已确认知识，"
                "提出初步知识树节点（最多 12 个，体现层级关系）。只输出 JSON 数组，不要输出 Markdown 代码围栏或额外文字。"
                "每个元素格式：{\"title\":\"节点标题\",\"description\":\"简短说明\","
                "\"node_type\":\"goal|scenario|flow|module|tech|task|file|concept\",\"parent_title\":\"父节点标题或空字符串\"}。"
                "内容必须基于已知项目信息，不得编造未提供的事实；这些只是待用户确认的建议，不是正式设计结论。"
            ),
        },
        {
            "role": "user",
            "content": (
                f"项目：{project.name}\n项目目标：{project.goal}\n项目摘要：{project.summary or '暂无'}\n"
                f"教学进度：{teaching_text}\n任务：\n{task_text}\n已确认知识：\n{confirmed_text}\n"
                f"补充要求：{payload.instruction.strip() or '无'}"
            ),
        },
    ])
    items = _parse_ai_knowledge_nodes(raw)

    created: list[KnowledgeNode] = []
    skipped = 0
    title_to_node: dict[str, KnowledgeNode] = {node.title.strip().lower(): node for node in existing_nodes}
    pending_parents: list[tuple[KnowledgeNode, str]] = []
    for item in items:
        key = item["title"].lower()
        if key in title_to_node:
            skipped += 1
            continue
        node = KnowledgeNode(
            project_id=project_id,
            title=item["title"],
            description=item["description"],
            node_type=item["node_type"],
            status="proposed",
            sort_order=len(existing_nodes) + len(created),
        )
        db.add(node)
        title_to_node[key] = node
        created.append(node)
        if item["parent_title"]:
            pending_parents.append((node, item["parent_title"]))
    await db.flush()
    for node, parent_title in pending_parents:
        parent = title_to_node.get(parent_title.lower())
        if parent is not None and parent.id != node.id:
            node.parent_id = parent.id
    await db.commit()
    for node in created:
        await db.refresh(node)
    return {"project_id": project_id, "created": created, "skipped": skipped}


# ===================== V1.1 受控代码工作区 =====================

def _parse_ai_code_patch(raw: str) -> tuple[str, str]:
    text = raw.strip()
    if text.startswith("```"):
        lines = text.splitlines()
        lines = lines[1:]
        if lines and lines[-1].strip().startswith("```"):
            lines = lines[:-1]
        text = "\n".join(lines)
    start = text.find("{")
    end = text.rfind("}")
    if start == -1 or end == -1 or end < start:
        raise HTTPException(status_code=502, detail="AI 未返回有效的修改建议格式，请重试。")
    try:
        data = json.loads(text[start:end + 1])
    except ValueError as exc:
        raise HTTPException(status_code=502, detail="AI 未返回有效的修改建议格式，请重试。") from exc
    new_content = data.get("new_content")
    if not isinstance(new_content, str):
        raise HTTPException(status_code=502, detail="AI 未返回有效的修改建议格式，请重试。")
    summary = str(data.get("summary") or "").strip()[:1000]
    return summary, new_content


@app.get("/api/code/tree")
async def get_code_tree():
    try:
        info = build_workspace_tree()
    except CodeWorkspaceError as exc:
        if exc.status_code == 503:
            return {"configured": False, "root_name": "", "files": [], "truncated": False, "message": exc.detail}
        raise
    return {"configured": True, "root_name": info["root_name"], "files": info["files"], "truncated": info["truncated"], "message": ""}


@app.get("/api/code/file", response_model=CodeFileOut)
async def get_code_file(path: str = Query(min_length=1, max_length=500)):
    return read_workspace_file(path)


@app.get("/api/code/search")
async def search_code(q: str = Query(min_length=1, max_length=200)):
    return {"query": q, "results": search_workspace_code(q)}


@app.post("/api/code/file", response_model=CodeProposalOut, status_code=201)
async def save_code_file(payload: CodeFileSave, db: AsyncSession = Depends(get_db)):
    await require_project(db, payload.project_id)
    if len(payload.content.encode("utf-8")) > 300_000:
        raise HTTPException(status_code=413, detail="文件内容过大（超过 300KB）")
    root, target, clean, exists, original = inspect_target(payload.path)
    if exists and original == payload.content:
        raise HTTPException(status_code=422, detail="文件内容没有变化")
    diff = compute_unified_diff(clean, original, payload.content)
    atomic_write_text(root, target, payload.content)
    now = datetime.utcnow()
    proposal = CodeChangeProposal(
        project_id=payload.project_id,
        file_path=clean,
        instruction="用户手动编辑保存",
        summary="用户手动编辑保存",
        original_content=original,
        proposed_content=payload.content,
        diff=diff,
        status="applied",
        is_new=not exists,
        source="manual",
        apply_result="success",
        applied_at=now,
    )
    db.add(proposal)
    await db.commit()
    await db.refresh(proposal)
    return proposal


@app.post("/api/projects/{project_id}/code/analyze", response_model=CodeAnalyzeOut)
async def analyze_code_file(
    project_id: int,
    payload: CodeAnalyzeRequest,
    db: AsyncSession = Depends(get_db),
):
    project = await require_project(db, project_id)
    file_data = read_workspace_file(payload.path)
    content = file_data["content"]
    if len(content) > MAX_AI_CHARS:
        raise HTTPException(status_code=413, detail="文件过大（超过 24000 字符），V1.1 暂不支持 AI 分析或修改建议")
    orchestrator = MentorOrchestrator()
    analysis = await orchestrator.client.complete([
        {
            "role": "system",
            "content": (
                "你是 Project Mentor 的代码分析助手。只分析系统提供的文件内容与项目资料，"
                "指出代码结构与潜在问题，给出可执行的建议。不要声称已修改文件或执行过代码、测试。"
                "内容简洁中文。"
            ),
        },
        {
            "role": "user",
            "content": (
                f"项目：{project.name}\n项目目标：{project.goal}\n项目摘要：{project.summary or '暂无'}\n"
                f"文件：{file_data['path']}\n```\n{content}\n```\n"
                f"用户问题：{payload.question.strip() or '请分析这个文件的实现与潜在问题'}"
            ),
        },
    ])
    return {"path": file_data["path"], "analysis": analysis}


@app.post("/api/projects/{project_id}/code/proposals", response_model=CodeProposalOut, status_code=201)
async def create_code_proposal(
    project_id: int,
    payload: CodeProposalCreate,
    db: AsyncSession = Depends(get_db),
):
    project = await require_project(db, project_id)
    instruction = payload.instruction.strip()
    if not instruction:
        raise HTTPException(status_code=422, detail="修改需求不能为空")
    _root, _target, clean, exists, original = inspect_target(payload.path)
    if original is not None and len(original) > MAX_AI_CHARS:
        raise HTTPException(status_code=413, detail="文件过大（超过 24000 字符），V1.1 暂不支持 AI 分析或修改建议")
    orchestrator = MentorOrchestrator()
    raw = await orchestrator.client.complete([
        {
            "role": "system",
            "content": (
                "你是 Project Mentor 的代码修改助手。根据用户需求修改给定文件，保持现有代码风格，只做必要修改。"
                "只输出一个 JSON 对象，不要输出 Markdown 代码围栏或额外文字，格式："
                "{\"summary\":\"一句话说明修改内容\",\"new_content\":\"修改后的完整文件内容\"}。"
                "new_content 必须是完整的文件内容；不得声称已写入文件或执行过代码。"
            ),
        },
        {
            "role": "user",
            "content": (
                f"项目：{project.name}\n项目目标：{project.goal}\n项目摘要：{project.summary or '暂无'}\n"
                f"文件路径：{clean}\n文件是否存在：{'是' if exists else '否（新建文件）'}\n"
                f"修改需求：{instruction}\n"
                f"原始内容：\n{original if original is not None else '（新文件，无原始内容）'}"
            ),
        },
    ])
    summary, new_content = _parse_ai_code_patch(raw)
    if exists and new_content == original:
        raise HTTPException(status_code=422, detail="AI 未提出有效修改，请补充更明确的修改需求")
    if not exists and not new_content.strip():
        raise HTTPException(status_code=422, detail="AI 未提供新文件内容，请补充更明确的修改需求")
    diff = compute_unified_diff(clean, original, new_content)
    proposal = CodeChangeProposal(
        project_id=project_id,
        file_path=clean,
        instruction=instruction,
        summary=summary,
        original_content=original,
        proposed_content=new_content,
        diff=diff,
        status="pending",
        is_new=not exists,
        source="ai",
    )
    db.add(proposal)
    await db.commit()
    await db.refresh(proposal)
    return proposal


@app.get("/api/projects/{project_id}/code/proposals", response_model=list[CodeProposalOut])
async def list_code_proposals(
    project_id: int,
    status: str | None = Query(default=None, max_length=16),
    db: AsyncSession = Depends(get_db),
):
    await require_project(db, project_id)
    query = select(CodeChangeProposal).where(CodeChangeProposal.project_id == project_id)
    if status:
        query = query.where(CodeChangeProposal.status == status)
    result = await db.execute(query.order_by(CodeChangeProposal.created_at.desc(), CodeChangeProposal.id.desc()).limit(50))
    return result.scalars().all()


@app.post("/api/code/proposals/{proposal_id}/apply", response_model=CodeProposalOut)
async def apply_code_proposal(proposal_id: int, db: AsyncSession = Depends(get_db)):
    proposal = await db.get(CodeChangeProposal, proposal_id)
    if not proposal:
        raise HTTPException(status_code=404, detail="Code proposal not found")
    if proposal.status != "pending":
        raise HTTPException(status_code=409, detail="该修改建议不是待确认状态，不能应用")
    root, target, clean, exists, original = inspect_target(proposal.file_path)
    if proposal.is_new:
        if exists:
            raise HTTPException(status_code=409, detail="目标文件已存在，请重新生成修改建议")
    else:
        if not exists:
            raise HTTPException(status_code=409, detail="目标文件已不存在，请重新生成修改建议")
        if original != proposal.original_content:
            raise HTTPException(status_code=409, detail="文件在生成建议后已被修改，请重新生成修改建议")
    atomic_write_text(root, target, proposal.proposed_content)
    proposal.status = "applied"
    proposal.applied_at = datetime.utcnow()
    proposal.apply_result = "success"
    await db.commit()
    await db.refresh(proposal)
    return proposal


@app.post("/api/code/proposals/{proposal_id}/reject", response_model=CodeProposalOut)
async def reject_code_proposal(proposal_id: int, db: AsyncSession = Depends(get_db)):
    proposal = await db.get(CodeChangeProposal, proposal_id)
    if not proposal:
        raise HTTPException(status_code=404, detail="Code proposal not found")
    if proposal.status != "pending":
        raise HTTPException(status_code=409, detail="该修改建议不是待确认状态")
    proposal.status = "rejected"
    proposal.apply_result = "rejected"
    await db.commit()
    await db.refresh(proposal)
    return proposal


@app.post("/api/code/proposals/{proposal_id}/undo", response_model=CodeProposalOut)
async def undo_code_proposal(proposal_id: int, db: AsyncSession = Depends(get_db)):
    proposal = await db.get(CodeChangeProposal, proposal_id)
    if not proposal:
        raise HTTPException(status_code=404, detail="Code proposal not found")
    if proposal.status != "applied":
        raise HTTPException(status_code=409, detail="只能撤销已应用的修改")
    newer_result = await db.execute(
        select(CodeChangeProposal)
        .where(
            CodeChangeProposal.file_path == proposal.file_path,
            CodeChangeProposal.status == "applied",
            CodeChangeProposal.id > proposal.id,
        )
        .limit(1)
    )
    if newer_result.scalars().first() is not None:
        raise HTTPException(status_code=409, detail="只能撤销该文件最近一次已应用的修改")
    root, target, clean = resolve_workspace_path(proposal.file_path)
    if proposal.is_new:
        if not target.exists():
            raise HTTPException(status_code=409, detail="目标文件不存在，无法撤销新建操作")
        delete_workspace_file(root, target)
    else:
        if not target.exists():
            raise HTTPException(status_code=409, detail="目标文件不存在，无法撤销修改")
        atomic_write_text(root, target, proposal.original_content or "")
    proposal.status = "reverted"
    proposal.reverted_at = datetime.utcnow()
    proposal.apply_result = "reverted"
    await db.commit()
    await db.refresh(proposal)
    return proposal


# ===================== V1.2 工作目录配置 / 直接修改授权 / 多文件批次 =====================

@app.get("/api/code/workspace")
async def get_workspace_config():
    return workspace_info()


@app.put("/api/code/workspace")
async def configure_workspace(payload: CodeWorkspaceConfigUpdate, db: AsyncSession = Depends(get_db)):
    if not payload.confirm:
        raise HTTPException(status_code=422, detail="必须明确确认授权该目录给 Project Mentor 读写")
    root = set_workspace_root(payload.path)
    saved = await db.get(AppSetting, "workspace_root")
    if saved:
        saved.value = str(root)
    else:
        db.add(AppSetting(key="workspace_root", value=str(root)))
    await db.commit()
    settings.workspace_root = str(root)
    info = workspace_info()
    info["saved"] = True
    return info


@app.get("/api/projects/{project_id}/code/settings")
async def get_code_settings(project_id: int, db: AsyncSession = Depends(get_db)):
    await require_project(db, project_id)
    return {
        "project_id": project_id,
        "direct_write_enabled": await get_direct_write_enabled(db, project_id),
    }


@app.patch("/api/projects/{project_id}/code/settings")
async def update_code_settings(
    project_id: int,
    payload: CodeSettingsUpdate,
    db: AsyncSession = Depends(get_db),
):
    await require_project(db, project_id)
    setting = await db.get(ProjectCodeSetting, project_id)
    if setting:
        setting.direct_write_enabled = payload.direct_write_enabled
    else:
        setting = ProjectCodeSetting(
            project_id=project_id, direct_write_enabled=payload.direct_write_enabled
        )
        db.add(setting)
    await db.commit()
    return {"project_id": project_id, "direct_write_enabled": bool(setting.direct_write_enabled)}


@app.get("/api/projects/{project_id}/code/batches", response_model=list[CodeBatchOut])
async def get_code_batches(
    project_id: int,
    status: str | None = Query(default=None, max_length=24),
    db: AsyncSession = Depends(get_db),
):
    await require_project(db, project_id)
    return await list_batches(db, project_id, status)


@app.post("/api/code/batches/{batch_id}/apply", response_model=CodeBatchOut)
async def apply_code_batch(batch_id: int, db: AsyncSession = Depends(get_db)):
    batch = await db.get(CodeChangeBatch, batch_id)
    if not batch:
        raise HTTPException(status_code=404, detail="Code change batch not found")
    batch, items = await apply_batch(db, batch)
    return batch_to_dict(batch, items)


@app.post("/api/code/batches/{batch_id}/reject", response_model=CodeBatchOut)
async def reject_code_batch(batch_id: int, db: AsyncSession = Depends(get_db)):
    batch = await db.get(CodeChangeBatch, batch_id)
    if not batch:
        raise HTTPException(status_code=404, detail="Code change batch not found")
    batch, items = await reject_batch(db, batch)
    return batch_to_dict(batch, items)


@app.post("/api/code/batches/{batch_id}/undo", response_model=CodeBatchOut)
async def undo_code_batch(batch_id: int, db: AsyncSession = Depends(get_db)):
    batch = await db.get(CodeChangeBatch, batch_id)
    if not batch:
        raise HTTPException(status_code=404, detail="Code change batch not found")
    batch, items = await undo_batch(db, batch)
    return batch_to_dict(batch, items)
