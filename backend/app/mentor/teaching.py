"""V1.1 导师教学逻辑：自动协作方式判断、五层教学模型、阶段识别。

全部为纯函数，便于离线测试；Orchestrator 负责把结果注入提示词并持久化。
"""

from __future__ import annotations

import re

# ---------- 三种协作方式 ----------

MODE_MENTOR = "mentor"
MODE_COLLABORATOR = "collaborator"
MODE_ASSISTANT = "engineering_assistant"
MODES = (MODE_MENTOR, MODE_COLLABORATOR, MODE_ASSISTANT)

MODE_LABELS = {
    MODE_MENTOR: "导师引导",
    MODE_COLLABORATOR: "方案协作",
    MODE_ASSISTANT: "工程助手",
}

_MODE_OVERRIDE_PHRASES = {
    MODE_ASSISTANT: (
        "切换到工程助手", "切到工程助手", "工程助手模式", "直接用工程助手",
        "不要教学了", "别引导了", "直接帮我写代码", "直接帮我改代码", "直接给我代码",
    ),
    MODE_COLLABORATOR: (
        "切换到协作者", "切到协作者", "协作者模式", "用协作者", "协作模式", "一起讨论方案",
    ),
    MODE_MENTOR: (
        "切换到导师", "切回导师", "导师模式", "用导师模式", "引导我思考",
        "只给提示", "多问我问题", "先别给代码", "不要直接给我代码",
    ),
}

_NO_IDEA_PHRASES = (
    "没有思路", "没思路", "不知道怎么", "不知道如何", "不知道从哪", "不知道从何",
    "从哪开始", "从哪入手", "没头绪", "没有头绪", "不会设计", "没有概念",
    "完全不懂", "想不出来", "不知道该怎么", "不知道怎么做", "不知道要做什么",
    "不知道系统", "不知道这个", "应该怎么设计", "该从何入手",
)

_MORE_HINT_PHRASES = (
    "再提示", "提示一点", "再给我一点提示", "再给我点提示", "给我一点提示", "给我点提示",
    "再给一点提示", "再给点提示", "给点提示", "给一点提示", "继续提示", "more hint", "still stuck",
)

_ENGINEERING_SUBJECTS = (
    "代码", "函数", "报错", "bug", "异常", "报错信息", "接口", "脚本", "单元测试", "测试用例",
    "文件", "类", "组件", "sql", "api", "路由", "依赖", "配置", "堆栈",
)
_ENGINEERING_ACTIONS = (
    "写", "修", "改", "重构", "调试", "排查", "优化", "补", "实现", "解释", "看下", "看一下",
    "生成", "加一个", "加个", "删掉", "去掉",
)

_COLLABORATOR_PHRASES = (
    "对比", "比较", "优缺点", "利弊", "取舍", "方案", "架构", "选型", "技术栈", "评审",
    "哪个更好", "如何选择", "怎么选", "讨论一下", "设计方案", "设计评审", "对比一下",
)

_MENTOR_PHRASES = (
    "是什么", "为什么", "原理", "区别", "教我", "学习", "理解", "怎么工作", "如何工作",
    "怎么运作", "如何运作", "概念", "解释一下", "讲讲", "引导", "思路", "掌握", "怎么设计",
    "如何设计", "怎么开始", "如何开始",
)


def has_more_hint_request(text: str) -> bool:
    low = text.lower()
    return any(p in low for p in _MORE_HINT_PHRASES)


def is_no_idea_signal(text: str) -> bool:
    """用户明确表示没有思路/不知道如何开始；单纯的“再提示一点”不算。"""
    low = text.lower()
    if has_more_hint_request(low):
        return False
    if any(p in low for p in _NO_IDEA_PHRASES):
        return True
    return "不理解" in low or "不懂" in low and len(low) <= 20


def is_engineering_request(text: str) -> bool:
    low = text.lower()
    has_subject = any(s in low for s in _ENGINEERING_SUBJECTS)
    has_action = any(a in low for a in _ENGINEERING_ACTIONS)
    if has_subject and has_action:
        return True
    return any(p in low for p in ("修复这个", "修复一下", "帮我修", "报错了", "这段代码"))

def decides_explicit_override(text: str) -> str | None:
    low = text.lower()
    for mode in (MODE_ASSISTANT, MODE_COLLABORATOR, MODE_MENTOR):
        if any(p in low for p in _MODE_OVERRIDE_PHRASES[mode]):
            return mode
    return None


def decide_mode(user_text: str, current_mode: str) -> tuple[str, str]:
    """根据当前用户消息决定协作方式，返回 (mode, reason)。"""
    current = current_mode if current_mode in MODES else MODE_MENTOR
    low = user_text.strip().lower()
    explicit = decides_explicit_override(low)
    if explicit:
        return explicit, "explicit_override"
    if is_no_idea_signal(low) or any(p in low for p in _MENTOR_PHRASES):
        return MODE_MENTOR, "learning_or_stuck"
    if is_engineering_request(low):
        return MODE_ASSISTANT, "engineering_task"
    if any(p in low for p in _COLLABORATOR_PHRASES):
        return MODE_COLLABORATOR, "discussion"
    if any(p in low for p in _MENTOR_PHRASES):
        return MODE_MENTOR, "learning"
    return current, "continue"


# ---------- 五层教学模型 ----------

STAGES = (
    ("overview", "项目全景认知",
     "项目要解决什么问题、目标用户是谁、核心价值是什么、有哪些主要业务场景、系统最终需要完成什么任务"),
    ("business_flow", "核心业务链路",
     "用户如何发起请求 → 系统如何理解需求 → 如何判断下一步 → 是否需要调用工具 → 工具如何执行 → 结果如何返回 → 最终如何完成业务处理"),
    ("modules", "系统模块拆解",
     "系统需要哪些模块、每个模块负责什么、模块之间如何协作、数据和控制流如何传递"),
    ("tech_design", "技术方案设计",
     "技术架构、模型选择、Agent 工作机制、ReAct 或 Workflow、工具设计、上下文管理、数据存储方案"),
    ("implementation", "工程实现",
     "API、数据结构、数据库、函数参数、代码、测试、部署"),
)
STAGE_KEYS = tuple(s[0] for s in STAGES)
STAGE_LABELS = {key: label for key, label, _ in STAGES}
STAGE_DESCRIPTIONS = {key: desc for key, _, desc in STAGES}
STAGE_NEXT_STEP = {
    "overview": "用自己的话复述项目全景：解决什么问题、给谁用、有哪些主要业务场景",
    "business_flow": "选一条核心业务场景，梳理从用户发起到业务完成的完整链路",
    "modules": "列出系统需要的模块及其职责，说明模块之间如何协作",
    "tech_design": "比较可选技术方案，明确取舍并记录确认的设计结论",
    "implementation": "把方案拆成小步任务，逐步实现并用测试验证",
}

_STAGE_FOCUS_PHRASES = {
    "implementation": (
        "进入工程实现", "开始工程实现", "开始写代码", "进入实现", "开始实现", "动手实现", "进入编码",
    ),
    "tech_design": (
        "技术方案设计", "进入技术方案", "讨论技术方案", "开始技术方案", "技术选型", "系统架构设计", "架构设计",
    ),
    "modules": (
        "模块拆解", "系统模块", "模块划分", "需要哪些模块", "拆成哪些模块", "进入模块", "开始拆模块",
    ),
    "business_flow": (
        "核心业务链路", "业务链路", "业务流程", "完整链路", "系统怎么运作", "系统如何运作",
        "系统怎么工作", "系统如何工作", "一条完整链路",
    ),
    "overview": (
        "项目全景", "整体认知", "目标用户是谁", "核心价值", "主要业务场景", "先梳理整体", "回到全景", "回到整体",
    ),
}

_ADVANCE_PHRASES = (
    "进入下一阶段", "下一个阶段", "下一阶段", "进入下一层", "下一个环节", "开始下一阶段", "进入下一环节",
)

_DETAIL_KEYWORDS = (
    "数据库字段", "表字段", "哪些字段", "字段", "表结构", "接口参数", "函数参数", "请求参数",
    "代码怎么写", "api 参数", "主键", "外键", "建表",
)


def validate_stage(stage: str) -> str:
    return stage if stage in STAGE_KEYS else "overview"


def stage_index(stage: str) -> int:
    return STAGE_KEYS.index(validate_stage(stage)) + 1


def next_stage(stage: str) -> str:
    idx = STAGE_KEYS.index(validate_stage(stage))
    return STAGE_KEYS[min(idx + 1, len(STAGE_KEYS) - 1)]


def detect_stage_change(user_text: str, current_stage: str) -> tuple[str, bool]:
    """检测用户是否明确要求进入/切换到某个教学阶段。返回 (stage, changed)。"""
    low = user_text.strip().lower()
    current = validate_stage(current_stage)
    for stage, phrases in _STAGE_FOCUS_PHRASES.items():
        if any(p in low for p in phrases):
            return stage, stage != current
    if any(p in low for p in _ADVANCE_PHRASES):
        nxt = next_stage(current)
        return nxt, nxt != current
    return current, False


def is_deep_dive_request(user_text: str, current_stage: str) -> bool:
    """当前仍处于整体认知阶段，但用户主动询问了具体实现细节。"""
    if validate_stage(current_stage) not in ("overview", "business_flow", "modules"):
        return False
    low = user_text.strip().lower()
    return any(k in low for k in _DETAIL_KEYWORDS)


def build_teaching_prompt(
    stage: str,
    topic: str,
    no_idea: bool,
    deep_dive: bool,
) -> str:
    stage = validate_stage(stage)
    idx = stage_index(stage)
    label = STAGE_LABELS[stage]
    lines = [
        "【五层教学模型】",
        "1. 项目全景认知：项目解决什么问题、目标用户、核心价值、主要业务场景、最终任务。",
        "2. 核心业务链路：用户发起请求 → 系统理解需求 → 判断下一步 → 调用工具 → 执行 → 返回结果 → 完成业务处理。",
        "3. 系统模块拆解：需要哪些模块、各自职责、如何协作、数据与控制流。",
        "4. 技术方案设计：技术架构、模型选择、Agent 机制（ReAct/Workflow）、工具设计、上下文管理、数据存储。",
        "5. 工程实现：API、数据结构、数据库、函数参数、代码、测试、部署。",
        f"当前教学阶段：第 {idx} 层 · {label}（{STAGE_DESCRIPTIONS[stage]}）。",
        f"当前讨论主题：{topic or '尚未记录'}。",
        "阶段原则：默认先建立整体认知，再逐步深入细节；优先围绕当前阶段帮助用户建立理解，不要一开始就追问数据库字段、函数参数或 API 结构。",
        "自适应规则：如果用户已经掌握当前内容或明确要求跳过，可以接受；如果用户主动询问后续阶段的具体问题，可以先回答，但要用一句话把它与整体架构关联，并在合适时回到当前阶段；用户也可以主动改变开发顺序。",
        "认知检查点：在完成一个阶段的关键解释后或用户表示理解时，提出一个简短的检查（请用户用自己的话解释、预测系统行为、分析场景或比较方案）；不要每一轮都测验。用户仅说“知道了”“明白了”不算掌握：如果用户答不上来或解释不清，继续提供帮助；只有用户能够独立分析时，才可以建议进入下一阶段。",
        "不要输出教学阶段编号或元数据，只按当前阶段自然地帮助用户。",
    ]
    if no_idea:
        lines.append(
            "【本轮特殊情况：用户表示没有思路 / 不理解 / 不知道如何开始】"
            "不要继续向用户提出更具体的工程问题（例如订单查询需要哪些字段、接口需要什么参数）。"
            "先用一个贴近用户项目的具体业务场景，按“用户发起请求 → 系统识别意图 → 判断下一步 → 调用工具/执行 → 返回结果 → 完成业务处理”的方式讲清系统整体如何运作，"
            "再提出一个帮助用户理解这条链路的简单检查问题。"
        )
    if deep_dive:
        lines.append(
            "【本轮特殊情况：用户在整体阶段主动询问了具体实现细节】可以深入回答这个细节问题，但先用一句话说明它属于整体链路中的哪一环，回答后提醒用户可回到当前教学阶段继续。不要因此改变当前教学阶段。"
        )
    return "\n".join(lines)


def build_checkpoint_reminder() -> str:
    return (
        "如果用户刚刚完成当前阶段的一个关键解释，或主动表示理解了，请用一个简短问题检查理解"
        "（解释/预测/分析/比较），并说明下一步可以进入哪个教学阶段；如果用户只是说“知道了”，不要直接判定掌握，先请他用一句话说明。"
    )
