from pydantic import BaseModel, ConfigDict, Field
from typing import Literal
from datetime import datetime

ProjectStatus = Literal["idea", "active", "stuck", "reviewed"]
TaskStatus = Literal["todo", "doing", "done"]

class ProjectCreate(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    goal: str = ""

class ProjectUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=160)
    goal: str | None = None
    status: ProjectStatus | None = None
    summary: str | None = None

class ProjectOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    name: str
    goal: str
    status: str
    summary: str

class TaskCreate(BaseModel):
    title: str = Field(min_length=1, max_length=240)
    detail: str = ""

class TaskUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=240)
    detail: str | None = None
    status: TaskStatus | None = None
    sort_order: int | None = None

class TaskOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    project_id: int
    title: str
    detail: str
    status: str
    sort_order: int


class MentorRequest(BaseModel):
    project_id: int
    task_id: int | None = None
    message: str = Field(min_length=1, max_length=12000)

class MentorResponse(BaseModel):
    project_id: int
    task_id: int | None = None
    answer: str
    model: str


SessionMode = Literal["mentor", "collaborator", "engineering_assistant"]

class SessionCreate(BaseModel):
    project_id: int
    mode: SessionMode = "mentor"

class SessionModeUpdate(BaseModel):
    mode: SessionMode

class SessionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    project_id: int
    mode: str

class ChatMessageCreate(BaseModel):
    content: str = Field(min_length=1, max_length=12000)
    task_id: int | None = None
    # 用户在右侧代码区打开的文件（相对路径）；仅在授权目录内读取，用于对话上下文。
    active_file: str | None = Field(default=None, max_length=500)
    # 用户在编辑器中选中的代码片段；仅作为资料注入上下文。
    selected_code: str | None = Field(default=None, max_length=8000)

class MessageOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    session_id: int
    role: str
    content: str
    hint_level: int | None = None


EvidenceDomain = Literal[
    "requirements_design",
    "implementation",
    "debugging",
    "testing_quality",
    "engineering_delivery",
    "ai_application",
]
EvidenceKind = Literal["independent", "hinted", "corrected_ai"]

class EvidenceCreate(BaseModel):
    task_id: int | None = None
    domain: EvidenceDomain
    kind: EvidenceKind
    hint_level: int | None = Field(default=None, ge=1, le=5)
    note: str = Field(default="", max_length=4000)

class EvidenceOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    project_id: int
    task_id: int | None
    domain: str
    kind: str
    hint_level: int | None
    note: str
    created_at: datetime

class CapabilityItem(BaseModel):
    domain: EvidenceDomain
    evidence_count: int
    independent_count: int
    independent_ratio: float
    hinted_count: int
    corrected_ai_count: int


LearningGoalStatus = Literal["active", "achieved", "paused"]

class LearningGoalCreate(BaseModel):
    title: str = Field(min_length=1, max_length=240)
    domain: EvidenceDomain = "implementation"

class LearningGoalUpdate(BaseModel):
    status: LearningGoalStatus

class LearningGoalOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    project_id: int
    title: str
    domain: str
    status: str
    created_at: datetime

class ReviewCreate(BaseModel):
    content: str = Field(min_length=1, max_length=20000)

class ReviewOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    project_id: int
    content: str
    created_at: datetime

class ReviewDraftOut(BaseModel):
    project_id: int
    draft: str


# ---------- V1.1 教学进度 ----------

TeachingStage = Literal["overview", "business_flow", "modules", "tech_design", "implementation"]

class TeachingStateUpdate(BaseModel):
    stage: TeachingStage | None = None
    topic: str | None = Field(default=None, max_length=400)
    mastered_goals: list[str] | None = None
    unclear_points: list[str] | None = None
    confirmed_designs: list[str] | None = None
    next_step: str | None = Field(default=None, max_length=400)

class TeachingStateOut(BaseModel):
    project_id: int
    stage: str
    stage_label: str
    stage_index: int
    stage_count: int
    topic: str
    mastered_goals: list[str]
    unclear_points: list[str]
    confirmed_designs: list[str]
    next_step: str


# ---------- V1.1 知识树 ----------

KnowledgeStatus = Literal["proposed", "confirmed"]
KnowledgeNodeType = Literal["goal", "scenario", "flow", "module", "tech", "task", "file", "concept"]

class KnowledgeNodeCreate(BaseModel):
    title: str = Field(min_length=1, max_length=240)
    description: str = Field(default="", max_length=2000)
    node_type: KnowledgeNodeType = "concept"
    parent_id: int | None = None
    status: KnowledgeStatus = "confirmed"
    linked_task_id: int | None = None
    linked_file: str = Field(default="", max_length=500)
    sort_order: int = 0

class KnowledgeNodeUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=240)
    description: str | None = Field(default=None, max_length=2000)
    node_type: KnowledgeNodeType | None = None
    parent_id: int | None = None
    status: KnowledgeStatus | None = None
    linked_task_id: int | None = None
    linked_file: str | None = Field(default=None, max_length=500)
    sort_order: int | None = None

class KnowledgeNodeOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    project_id: int
    parent_id: int | None
    title: str
    description: str
    node_type: str
    status: str
    linked_task_id: int | None
    linked_file: str
    sort_order: int
    created_at: datetime
    updated_at: datetime

class KnowledgeProposeRequest(BaseModel):
    instruction: str = Field(default="", max_length=2000)

class KnowledgeProposeOut(BaseModel):
    project_id: int
    created: list[KnowledgeNodeOut]
    skipped: int


# ---------- V1.1 受控代码工作区 ----------

class CodeFileOut(BaseModel):
    path: str
    content: str
    size: int

class CodeFileSave(BaseModel):
    project_id: int
    path: str = Field(min_length=1, max_length=500)
    content: str = Field(max_length=300000)

class CodeAnalyzeRequest(BaseModel):
    path: str = Field(min_length=1, max_length=500)
    question: str = Field(default="", max_length=2000)

class CodeAnalyzeOut(BaseModel):
    path: str
    analysis: str

class CodeProposalCreate(BaseModel):
    path: str = Field(min_length=1, max_length=500)
    instruction: str = Field(min_length=1, max_length=4000)

class CodeProposalOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    project_id: int
    file_path: str
    instruction: str
    summary: str
    diff: str
    status: str
    is_new: bool
    source: str
    apply_result: str
    created_at: datetime
    applied_at: datetime | None = None
    reverted_at: datetime | None = None


# ---------- V1.2 多文件代码修改批次 / 直接修改授权 / 工作目录配置 ----------

class CodeWorkspaceConfigUpdate(BaseModel):
    path: str = Field(min_length=1, max_length=1000)
    confirm: bool = False

class CodeSettingsUpdate(BaseModel):
    direct_write_enabled: bool

class CodeChangeItemOut(BaseModel):
    id: int
    batch_id: int
    project_id: int
    file_path: str
    summary: str
    action: str
    proposed_content: str | None = None
    diff: str
    status: str
    is_new: bool
    requires_confirmation: bool
    risk_reason: str
    apply_result: str
    additions: int
    deletions: int
    created_at: datetime
    applied_at: datetime | None = None
    reverted_at: datetime | None = None

class CodeBatchOut(BaseModel):
    id: int
    project_id: int
    instruction: str
    summary: str
    risks: list[str]
    status: str
    source: str
    direct_write_enabled: bool
    requires_confirmation: bool
    created_at: datetime
    applied_at: datetime | None = None
    reverted_at: datetime | None = None
    files_count: int
    additions: int
    deletions: int
    items: list[CodeChangeItemOut]
