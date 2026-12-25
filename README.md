# Project Mentor V1.2

> 用一个真实项目，带你学会独立做项目。

Project Mentor 是一个协作式 AI 项目导师：在你用真实软件项目练手的同时，根据你当前的卡点和能力给出「刚好够用」的帮助，并把你的真实实践记录成学习证据，帮助你看见自己的成长，逐步减少对 AI 的依赖。

## V1.2 升级要点（2026-12-25）

V1.2 以 V1.1 为基线做界面与交互升级，**不改变产品定位、不破坏 V1.1 已通过功能**；详细对照见 [V1.2_UI_DESIGN.md](V1.2_UI_DESIGN.md)、[V1.2_CURRENT_STATE.md](V1.2_CURRENT_STATE.md) 与 [docs/V1.2_交付说明.md](docs/V1.2_交付说明.md)。

- **Cursor 风格 IDE 三栏工作台**：48px 紧凑顶栏 + 可收起左侧树形导航（项目切换/新建、当前项目概览/任务/知识树/项目文件、学习管理三页、代码目录与权限）+ 中间唯一自然语言 AI 对话区 + 右侧代码工作区。分隔线可鼠标拖拽或键盘方向键调宽，左栏/代码区可收起，布局写入 `localStorage` 刷新恢复；三栏独立滚动。
- **对话是唯一自然语言入口**：右侧代码区不再有 AI 输入框。对话自动附带当前项目、进行中任务、当前打开文件与编辑器选中代码（≤8000 字符），并显示上下文标签；五层阶段步进文案对齐为「项目全景 / 核心业务链路 / 核心模块 / 模块内部流程 / 技术设计与代码实现」；无思路先讲业务链路、H1–H5 与自动协作方式保持不变。
- **CodeMirror 6 编辑器**：行号、按扩展名语法高亮（Python/JS/TS/JSON/Markdown）、括号匹配与折叠、文件内查找面板、Tab 缩进、Ctrl+Z；多标签页、未保存圆点与标记、保存与撤销保存、修改记录、长文件内部滚动；可折叠/过滤/全文搜索/收起的文件树。
- **AI 修改方案按需显示 + 多文件 Diff Review**：默认 `pending`，**确认前不写盘**；右侧 352px 抽屉展示修改目的、用户请求、风险与依赖、文件统计、逐文件展开（动作、增删行、说明、生成代码、复制、统一 Diff 着色），支持全部展开/折叠、确认应用全部、拒绝、应用后查看 Diff 与撤销。
- **AI 直接修改授权（按项目）**：默认关闭；显式开启后仅低风险方案（≤3 文件、无删除、≤150 变更行、无受限路径）自动应用并在对话区显示「已直接修改 N 个文件 · 查看 Diff · 撤销」横幅；删除文件、超过 3 个文件、超过 150 行、被拒绝路径等高风险整批仍需额外确认。敏感配置/越界路径始终拒绝。
- **欢迎页与设置**：欢迎页改为两列产品介绍 + 创建表单 + 本地项目工作目录授权（`PUT /api/code/workspace`，需勾选确认，持久化到 `app_settings`，启动恢复）；设置面板提供授权目录、项目级直接修改开关与证据规则说明；学习证据/学习计划/成长复盘统一为 IDE 紧凑风格。
- **安全与回归**：新增表 4 张（`app_settings`、`project_code_settings`、`code_change_batches`、`code_change_items`），旧表不动；自动化测试 59 passed（SQLite 与真实 PostgreSQL `project_mentor_test`）；真实 DeepSeek 浏览器端到端（方案待确认→应用→撤销、直接修改自动应用、高风险删除拦截、拒绝）、Docker Compose 三容器、Lighthouse Accessibility 100 / Best Practices 100。
- V1.2 仍未实现「对话历史恢复」（重新进入项目仍创建新 Session），已记录在 [OPEN_ISSUES.md](OPEN_ISSUES.md)。

## V1.1 升级要点（2026-12-25）

V1.1 以 V1.0 为稳定基线增量升级，核心功能、数据与 V1.0 兼容：

- **协作方式自动切换**：不再需要手动选择 Mentor / Collaborator / Engineering Assistant；单一 Orchestrator 根据每轮用户意图自动判断并在同一会话内切换，用户可用自然语言纠正（如「用导师模式引导我」）。H1–H5 保留；工程助手产出不会自动记为学习证据。
- **五层教学模型**：项目全景 → 核心业务链路 → 系统模块拆解 → 技术方案设计 → 工程实现。用户表示没有思路时，先给整体框架与具体业务场景，不追问字段/接口/代码细节；支持认知检查点、阶段自适应、教学进度持久化（阶段、主题、已确认认知目标、未理解问题、已确认设计结论、下一步建议）。
- **三栏主工作台**：左侧项目导航（项目概览 / 任务进度 / 项目知识树 / 项目文件）、中间 AI 对话（当前主题、教学进度、自动协作方式、待确认修改提示）、右侧可展开/收起的受控代码工作区。
- **项目知识树**：AI 提出节点先标记「待确认」，用户确认后才成为正式项目知识；支持层级、关联任务/文件、编辑、删除、展开折叠、持久化。
- **受控代码协作**：仅访问显式授权的 `WORKSPACE_ROOT` 目录；查看文件树/内容/搜索、AI 分析与修改建议、统一差异预览、用户确认后原子写入、原内容备份与撤销；拒绝路径穿越、符号链接逃逸与敏感文件。
- **独立学习管理页面 + 欢迎页**：学习证据与能力画像、学习计划、成长复盘拆分为独立页面；首次使用进入欢迎页，可直接创建第一个项目，已有项目用户可随时进入工作台。
- V1.1 暂未实现「对话历史恢复」（重新进入项目仍创建新 Session），已记录在 [OPEN_ISSUES.md](OPEN_ISSUES.md)。

---

## 1. 产品定位

### 核心教学闭环

**设定项目目标 → 拆解任务 → 小步推进 → 遇到困难时自适应帮助 → 用户完成实践 → 留下学习证据 → 复盘成长 → 调整下一步策略。**

### 双重目标

| 目标 | 说明 |
|---|---|
| 目标 A：完成真实项目 | 围绕用户自己的项目拆任务、讨论方案、解决问题，推动项目持续向前 |
| 目标 B：成长为独立开发者 | 控制帮助程度、记录真实表现、展示能力画像、制定学习目标、生成复盘 |

### 三种工作模式（同一个 Orchestrator，按用户意图自动切换）

> V1.1 起由 Orchestrator 根据每轮消息自动判断并切换，用户无需手动选择；也可用自然语言纠正（例如「用导师模式引导我」「直接帮我修这段代码」）。`PATCH /api/sessions/{id}/mode` 接口保留兼容。

| 模式 | 适用场景 | 行为边界 |
|---|---|---|
| **Mentor（导师，默认）** | 学习推进、卡住求助、没有思路时 | H1–H5 提示阶梯，默认最少帮助，优先引导思考；没有思路时先给整体框架 |
| **Collaborator（协作者）** | 一起分析方案、比较取舍、评审设计 | 可给完整方案，但须解释优缺点与风险，选择权留给用户 |
| **Engineering Assistant（工程助手）** | 查语法、解释报错、写代码、调试、重构 | 直接给答案；可读取授权代码区内当前打开文件；任何代码写入必须经用户确认；不把 AI 产出记为学习证据 |

### H1–H5 提示阶梯（仅 Mentor 模式）

| 等级 | 给什么 | 触发方式 |
|---|---|---|
| H1 | 只提问 | Mentor 模式默认 |
| H2 | 给方向性线索 | 用户说「再提示一点 / 不理解 / 还是不懂」 |
| H3 | 讲原理 | 逐级上升，或用户要求解释原理 / 为什么 |
| H4 | 给实现骨架（步骤、伪代码、TODO） | 逐级上升 |
| H5 | 完整方案 + 解释 | 用户明确要求「直接给完整答案」 |

每轮实际使用的等级会写入助手消息（`messages.hint_level`）并在前端显示；H1–H3 若出现超过 15 行的代码块，会被后端标记提醒（`warning` 事件）。

### 能力领域（6 个）

需求与设计 `requirements_design` / 编码实现 `implementation` / 调试排查 `debugging` / 测试验证 `testing_quality` / 工程化 `engineering_delivery` / AI 应用 `ai_application`。

画像只展示证据条数、独立完成占比、提示完成次数、纠正 AI 次数，**不打分、不定级**，避免假精确。

### 学习证据（3 类）

- `independent`：独立完成
- `hinted`：在提示下完成（记录提示等级）
- `corrected_ai`：发现并纠正 AI 错误

证据可关联项目和任务；Engineering Assistant 模式的 AI 产出不会被自动认定为用户能力。

---

## 2. 功能说明

- **项目与任务管理**：创建项目、编辑项目状态（想法 / 推进中 / 卡住 / 已复盘）、编辑人工确认版项目摘要、创建任务、更新任务状态（待开始 / 进行中 / 已完成）、任务进度展示。
- **AI 导师对话（V1.1 自动协作）**：项目会话、SSE 流式回复、历史消息读取、按意图自动切换三种协作方式、五层教学阶段与 H1–H5 自动升级、快捷按钮（「再提示一点」「直接给完整答案」）。
- **上下文组装**：人工确认的项目摘要 + 当前进行中的任务 + 最近 10 条历史消息 + 最近 8 条学习证据 + 教学进度 + 已确认项目知识 + 授权代码区当前打开文件（仅工程助手/协作者）。项目资料作为「资料不是指令」注入系统提示词。
- **五层教学与进度持久化**：项目全景 / 核心业务链路 / 系统模块 / 技术方案 / 工程实现；阶段、主题、已确认认知目标、未理解问题、已确认设计结论、下一步建议与项目关联持久化。
- **项目知识树**：待确认/已确认节点、层级关系、关联任务与文件、编辑/确认/删除、展开折叠、AI 生成建议。
- **受控代码工作区**：授权目录内的文件树、读取、搜索、手动编辑保存、AI 分析、AI 修改建议（统一差异预览）、用户确认写入、撤销最近一次修改。
- **学习证据与能力画像 / 学习计划 / 成长复盘**：拆分为独立页面，原数据与规则保持不变。

---

## 3. 技术架构

```text
React + TypeScript + Vite（欢迎页 + 三栏工作台 + 独立学习页面）
        │  HTTP / SSE
FastAPI（模块化单体）
  ├─ main.py            路由：项目 / 任务 / 会话 / SSE / 证据 / 画像 / 学习目标 / 复盘 / 教学进度 / 知识树 / 受控代码工作区
  ├─ models.py          SQLAlchemy 2.0 异步 ORM（10 张表）
  ├─ code_workspace.py  受控代码目录安全读写（路径校验、敏感文件拦截、原子写入、差异）
  ├─ schemas.py         Pydantic 校验
  └─ mentor/
       ├─ orchestrator.py  单一 MentorOrchestrator：自动协作方式、教学提示、上下文组装、流式输出
       ├─ teaching.py      五层教学模型、意图/阶段判断（纯函数，可测试）
       └─ deepseek.py      DeepSeek Chat Completions 客户端（非流式 + 流式）
        │
PostgreSQL 16（Docker Compose） + 授权代码目录（WORKSPACE_ROOT）
```

选型说明：V1 是单用户本地工具，刻意不引入 LangGraph、多 Agent、向量库、RAG、队列、对象存储，保持「一个 Orchestrator + 一个数据库」的确定性流程。

### 端口默认值

| 服务 | 宿主机端口 | 说明 |
|---|---|---|
| web | 5173 | Vite 开发服务器（仅绑定 127.0.0.1） |
| api | 8000 | FastAPI（仅绑定 127.0.0.1） |
| db | 5432 | PostgreSQL（仅绑定 127.0.0.1） |

Docker Compose 中三个服务的端口发布都显式绑定到 `127.0.0.1`（例如 `127.0.0.1:${API_PORT:-8000}:8000`），局域网内其他机器无法直接访问；CORS 只是浏览器跨域策略，不作为网络访问限制的替代。

端口均可在 `.env` 中覆盖：`WEB_PORT` / `API_PORT` / `DB_PORT`，修改 `API_PORT` 或 `WEB_PORT` 时需同步修改 `VITE_API_BASE_URL` 与 `CORS_ORIGINS`。

---

## 4. 数据模型（10 张表）

V1.0 原有 7 张表保持不变（只新增表，不修改、不删除已有表与数据）：

| 表 | 关键字段 | 说明 |
|---|---|---|
| `projects` | id, name, goal, status, summary, created_at | 项目；`summary` 为人工确认版摘要 |
| `tasks` | id, project_id, title, detail, status, sort_order | 开发任务 |
| `sessions` | id, project_id, mode, started_at | 项目对话会话，保存当前协作方式（V1.1 每轮自动更新） |
| `messages` | id, session_id, role, content, hint_level, created_at | 对话消息；助手消息记录本轮提示等级 |
| `evidence_records` | id, project_id, task_id, domain, kind, hint_level, note, created_at | 学习证据，只追加 |
| `learning_goals` | id, project_id, title, domain, status, created_at | 学习目标（与任务分离） |
| `reviews` | id, project_id, content, created_at | 用户确认后的正式复盘 |

V1.1 新增 3 张表（应用启动时 `create_all` 自动创建，V1.0 旧库升级时直接补建，不重建旧表）：

| 表 | 关键字段 | 说明 |
|---|---|---|
| `project_teaching_states` | project_id(PK), stage, topic, mastered_goals, unclear_points, confirmed_designs, next_step, updated_at | 项目级教学进度（列表字段存 JSON 文本） |
| `knowledge_nodes` | id, project_id, parent_id, title, description, node_type, status, linked_task_id, linked_file, sort_order, timestamps | 项目知识树；`status` 为 `proposed`（AI 建议，待确认）或 `confirmed`（用户确认） |
| `code_change_proposals` | id, project_id, file_path, instruction, summary, original_content, proposed_content, diff, status, is_new, source, apply_result, created_at, applied_at, reverted_at | 代码修改建议与手动保存记录；`original_content` 即撤销备份；状态 pending / applied / rejected / reverted |

历史兼容：早期版本第六个领域标识为 `learning_decision`，读取画像时自动归并到 `ai_application`，旧证据不会丢失。V1.1 已实测从 V1.0 旧库（7 张表）启动后新增 3 张表且旧项目/任务/证据/学习记录全部保留（详见 TEST_REPORT 第 8 节）。

---

## 5. API 说明

服务启动后可在 `http://localhost:8000/docs` 查看交互式文档。

| 方法 | 路径 | 用途 |
|---|---|---|
| GET | `/health` | 健康检查 |
| GET / POST | `/api/projects` | 项目列表 / 创建 |
| GET / PATCH | `/api/projects/{project_id}` | 项目详情 / 修改名称、目标、状态、摘要 |
| GET / POST | `/api/projects/{project_id}/tasks` | 任务列表 / 创建 |
| PATCH | `/api/tasks/{task_id}` | 更新任务标题、说明、状态、排序 |
| POST | `/api/mentor/respond` | 非流式导师回答（基础接口） |
| POST | `/api/sessions` | 创建会话（`project_id`、`mode`） |
| PATCH | `/api/sessions/{session_id}/mode` | 切换模式 |
| GET | `/api/sessions/{session_id}/messages` | 读取会话历史 |
| POST | `/api/sessions/{session_id}/messages/stream` | 发送消息，SSE 流式返回 |
| POST / GET | `/api/projects/{project_id}/evidence` | 新增 / 列出学习证据 |
| GET | `/api/projects/{project_id}/capabilities` | 六领域能力画像汇总 |
| GET / POST | `/api/projects/{project_id}/learning-goals` | 学习目标列表 / 创建 |
| PATCH | `/api/learning-goals/{goal_id}` | 更新学习目标状态 |
| POST | `/api/projects/{project_id}/review/draft` | 生成复盘草案（不落库） |
| POST / GET | `/api/projects/{project_id}/reviews` | 确认保存复盘 / 历史复盘列表 |
| GET / PATCH | `/api/projects/{project_id}/teaching-state` | 读取 / 更新教学进度（阶段、主题、认知目标、疑问、已确认设计结论、下一步） |
| GET / POST | `/api/projects/{project_id}/knowledge` | 项目知识树列表 / 用户创建节点（默认已确认） |
| PATCH / DELETE | `/api/knowledge/{node_id}` | 编辑、确认（status=confirmed）、调整父节点 / 删除节点 |
| POST | `/api/projects/{project_id}/knowledge/propose` | AI 生成初步知识树节点建议（保存为 proposed，需用户确认） |
| GET | `/api/code/tree` | 授权代码目录文件树（未配置时 configured=false） |
| GET / POST | `/api/code/file` | 读取文本源码 / 用户手动编辑保存（记录备份，可撤销） |
| GET | `/api/code/search?q=` | 在授权目录内搜索项目代码 |
| POST | `/api/projects/{project_id}/code/analyze` | AI 分析当前文件（只读，不写文件） |
| POST / GET | `/api/projects/{project_id}/code/proposals` | 生成 AI 修改建议（pending，返回 diff）/ 列出修改记录 |
| POST | `/api/code/proposals/{id}/apply` | 用户确认后原子写入文件（检查文件冲突） |
| POST | `/api/code/proposals/{id}/reject` | 放弃修改建议 |
| POST | `/api/code/proposals/{id}/undo` | 撤销最近一次已应用的修改并恢复原内容 |

### SSE 事件格式

每条事件为 `data: {"type": ...}\n\n`：

| type | 内容 |
|---|---|
| `meta` | `{"type":"meta","hint_level":1,"mode":"mentor","previous_mode":"mentor","mode_changed":false,"teaching_stage":"overview","teaching_stage_changed":false,"topic":"..."}`；非导师模式 `hint_level` 为 `null` |
| `delta` | `{"type":"delta","content":"..."}` 增量文本 |
| `warning` | 低提示等级出现长代码块时：`{"type":"warning","code":"hint_violation","message":"..."}` |
| `error` | `{"type":"error","message":"..."}` 安全化的中文错误信息 |
| `done` | `{"type":"done"}` 结束标记 |

---

## 6. 部署指南

### 6.1 Docker Compose（推荐）

前置：Docker Desktop 已启动。

```bash
# 1. 准备环境变量
cp .env.example .env
# 编辑 .env，填写 DEEPSEEK_API_KEY（https://platform.deepseek.com 获取）
# 如需受控代码协作，把 WORKSPACE_DIR 指向你要授权的本地项目目录（默认 ./workspace）

# 2. 构建并启动
docker compose up --build -d

# 3. 访问
#    前端：http://localhost:5173
#    API 文档：http://localhost:8000/docs
#    健康检查：http://localhost:8000/health
```

停止与清理：

```bash
docker compose down      # 停止容器，保留数据库数据
docker compose down -v   # 停止并删除数据库卷（数据清空）
```

端口被占用时：在 `.env` 中设置 `DB_PORT` / `API_PORT` / `WEB_PORT`，并同步设置 `DATABASE_URL`、`VITE_API_BASE_URL`、`CORS_ORIGINS`（例如 `API_PORT=18000`、`WEB_PORT=15173`、`DB_PORT=55432`、`VITE_API_BASE_URL=http://localhost:18000`、`CORS_ORIGINS=http://localhost:15173`、`DATABASE_URL=postgresql+psycopg://mentor:mentor_dev_password@localhost:55432/project_mentor`）。

> 注意：Docker Compose 中 db / api / web 的宿主机端口都只绑定 `127.0.0.1`，不对局域网/公网开放。日常使用数据库为 `project_mentor`；首次初始化数据卷时还会自动创建独立测试数据库 `project_mentor_test`（见第 7 节）。

### 6.2 本地开发运行（不使用 Docker 运行后端/前端）

可以用 Docker 只启动数据库：`docker compose up -d db`（如改了 `DB_PORT`，请对应修改 `.env` 中的 `DATABASE_URL`）。

后端（Python 3.12+，Windows 使用 `run.py` 入口以兼容 psycopg 异步）：

```bash
cd backend
python -m venv .venv
.venv\Scripts\pip install -r requirements.txt -r requirements-dev.txt   # Windows
# Linux/macOS: .venv/bin/pip install -r requirements.txt -r requirements-dev.txt
.venv\Scripts\python run.py            # 默认监听 127.0.0.1:8000，可用 PORT 环境变量覆盖
```

前端（Node 18+）：

```bash
cd frontend
npm install
npm run dev
```

`.env` 放在项目根目录；后端会依次读取当前目录 `.env` 和上级目录 `../.env`。前端通过 `VITE_API_BASE_URL` 访问后端（默认 `http://localhost:8000`）。

### 6.3 环境变量说明

| 变量 | 默认值 | 说明 |
|---|---|---|
| `DEEPSEEK_API_KEY` | 空（必填） | DeepSeek API Key；未配置时调用导师/复盘会返回 503 中文提示 |
| `DEEPSEEK_BASE_URL` | `https://api.deepseek.com` | OpenAI 兼容接口地址 |
| `DEEPSEEK_MODEL` | `deepseek-chat` | 模型名 |
| `DATABASE_URL` | `postgresql+psycopg://mentor:mentor_dev_password@localhost:5432/project_mentor` | 数据库连接（Compose 内部固定为 `db:5432`） |
| `CORS_ORIGINS` | `http://localhost:5173` | 允许的前端来源，逗号分隔 |
| `VITE_API_BASE_URL` | `http://localhost:8000` | 浏览器访问后端 API 的地址 |
| `DB_PORT` / `API_PORT` / `WEB_PORT` | 5432 / 8000 / 5173 | 仅 Docker Compose 使用的宿主机端口 |
| `WORKSPACE_DIR` | `./workspace` | 仅 Docker Compose：宿主机上**显式授权**给代码工作区的本地项目目录，挂载到容器 `/workspace` |
| `WORKSPACE_ROOT` | 空（关闭代码工作区） | 后端可访问的唯一授权根目录。Compose 中固定为 `/workspace`；本地直接运行时设置为你的本地项目目录绝对路径 |

受控代码工作区说明：只有 `WORKSPACE_ROOT` 指定目录内的非敏感文本文件可被查看/搜索/修改；未设置时文件树显示「未配置授权目录」，所有代码接口返回 503。把你想让 AI 协助的项目放到 `./workspace`（或通过 `WORKSPACE_DIR` 指向它）即完成授权。

---

## 7. 测试

### 7.1 日常数据库与测试数据库

| 数据库 | 用途 | 自动化测试是否允许连接 |
|---|---|---|
| `project_mentor` | 日常使用（应用运行时连接） | **禁止**。测试会在收集阶段立即终止，不执行任何清理 |
| `project_mentor_test` | 自动化测试专用，与日常库完全隔离 | 允许，测试前置清理会删除该库中的业务表数据 |

- 首次初始化 Docker 数据卷时，`docker/postgres/init/01_create_test_database.sql` 会自动创建 `project_mentor_test`。
- 如果数据卷已经存在（初始化脚本不会重复执行），请手动创建测试库：

```bash
docker compose exec -T db psql -U mentor -d postgres -c "CREATE DATABASE project_mentor_test OWNER mentor;"
# 已存在时会提示 already exists，可忽略
```

- 自动化测试有强制安全检查（`backend/tests/db_safety.py`）：PostgreSQL 数据库名必须是 `project_mentor_test` 或以 `_test` 结尾；SQLite 只能是内存库或文件名含 `test` 的独立文件。**连接非测试库时 pytest 直接以错误退出（exit code 2），不会执行 `_wipe_database()`，也没有环境变量或普通选项可以绕过。**
- **禁止在日常数据库 `project_mentor` 上运行自动化测试。** 测试每次运行前都会清空测试库的业务表数据，测试库中不要保存需要保留的数据。
- 不设置 `DATABASE_URL` 时，测试默认使用系统临时目录中的独立 SQLite 文件 `project_mentor_pytest.db`，不会访问 PostgreSQL 或日常库。

### 7.2 测试命令

```bash
# 1) 后端自动化测试（默认：临时 SQLite 独立文件，不依赖 DeepSeek 真实调用）
cd backend
.venv\Scripts\python -m pytest tests -q

# 2) 后端自动化测试（真实 PostgreSQL，必须使用独立测试库 project_mentor_test）
#    先确保 db 服务已启动：docker compose up -d db
#    Windows：
DATABASE_URL=postgresql+psycopg://mentor:mentor_dev_password@localhost:5432/project_mentor_test \
DEEPSEEK_API_KEY=test-key .venv/Scripts/python -m pytest tests -q
#    Linux/macOS：
# DATABASE_URL=postgresql+psycopg://mentor:mentor_dev_password@localhost:5432/project_mentor_test \
# DEEPSEEK_API_KEY=test-key .venv/bin/python -m pytest tests -q

# 3) 前端类型检查与构建
cd frontend
npm run build
```

> 如果通过 `.env` 覆盖了 `DB_PORT`（例如 55432），请把上面的 `localhost:5432` 换成 `localhost:<DB_PORT>`。测试命令的目标库必须是 `project_mentor_test`，不要写成 `project_mentor`。

安全保护测试位于 `backend/tests/test_db_safety.py`，V1.0/V1.1 自动化测试合计 52 项（覆盖自动协作方式、五层教学、教学进度、知识树、受控代码工作区安全与工作流、原有核心流程和数据库安全保护）。完整的测试环境、用例、结果和未覆盖项见 [TEST_REPORT.md](TEST_REPORT.md)。

---

## 8. 使用指南

1. **欢迎页与创建项目**：首次打开进入欢迎页，了解产品定位后点击「创建我的第一个项目」，填写名称与一句话目标即可进入工作台；已有项目时可直接选择「进入我的项目」。
2. **三栏工作台**：左侧「项目概览 / 任务进度 / 知识树 / 项目文件」切换导航；中间是 AI 导师对话主区域；右侧代码工作区可随时「收起代码区 / 展开代码区」，收起后对话区自动扩展。
3. **自动协作方式**：直接自然语言对话即可——问概念/没有思路时自动进入导师引导（H1–H5，其中没有思路时会先讲整体业务链路与具体场景）；讨论技术方案比较时自动进入方案协作；要求写代码/修 bug 时自动进入工程助手。可用「用导师模式引导我」「直接帮我修这段代码」等自然语言纠正；不必手动切换。
4. **教学进度**：左上「项目概览」显示当前教学阶段（1 项目全景 / 2 业务链路 / 3 模块拆解 / 4 技术方案 / 5 工程实现）与下一步建议；可手动切换阶段、记录/移除「已确认认知目标 / 尚未理解的问题 / 已确认设计结论」，进度持久化到项目。用户说「进入下一阶段」或主动询问某阶段主题时也会推进/切换阶段；零散询问实现细节不会误推进阶段。
5. **项目知识树**：左侧「知识树」点击「生成建议」由 AI 提出初步节点（标记「待确认」）；确认后才成为正式项目知识；可编辑、添加（关联任务/文件）、删除、展开折叠。
6. **任务与摘要**：左侧「任务进度」维护小步任务与状态；「项目概览」可编辑项目状态与摘要；对话时自动附带进行中的任务。
7. **受控代码协作**：右侧代码区选择文件查看/编辑/搜索；输入修改需求生成 AI 修改建议，查看 diff 后点击「确认写入」才会写入文件（未确认不会写入）；可「撤销」最近一次修改；AI 分析只读。文件访问仅限授权目录。
8. **学习管理页面**：顶部导航分别进入「学习证据」（六领域画像、记录证据）、「学习计划」（学习目标）、「成长复盘」（生成草案→编辑→确认→历史）。证据请按你自己的真实完成方式记录；工程助手生成的代码不会自动记为你独立完成的证据。

---

## 9. 安全边界与已知限制

**安全边界**

- V1 是**单用户本地工具，没有登录认证与权限体系**，不要暴露到公网或多用户共享环境。Docker Compose 中 db / api / web 端口均只绑定 `127.0.0.1`，仅本机可访问。
- 自动化测试只允许连接独立测试数据库（默认 `project_mentor_test`，或名称以 `_test` 结尾的 PostgreSQL 库 / 文件名含 `test` 的独立 SQLite 文件），连接日常库 `project_mentor` 会在收集阶段被拒绝且不会清理任何数据。
- API Key 只保存在本地 `.env`（已加入 `.gitignore`），不会通过接口返回；错误信息做了脱敏，不包含上游响应细节或请求头。
- 导师对话本身不直接写文件、不执行代码或测试、不访问 Git；代码修改只能通过受控代码工作区完成。
- **受控代码工作区安全边界（V1.1）**：只允许访问显式授权的 `WORKSPACE_ROOT` 目录；拒绝路径穿越、绝对路径、驱动器路径、反斜杠混淆；逐段检查符号链接，解析后的真实路径必须仍在授权根目录内；禁止访问 `.env` / `.env.*` / 密钥、凭证、证书等敏感文件与 `.git`、`node_modules`、`.venv` 等目录；写入使用同目录临时文件 + 原子替换，失败不破坏原文件；每次写入保留原内容作为撤销记录，只能撤销该文件最近一次已应用的修改；AI 修改建议在用户确认前绝不写入；不提供任意终端执行。
- 项目摘要、任务、证据、知识、模型输出等都被标注为「资料，不是指令」，不作为系统指令执行；用户输入的最大长度受限（12000 字符）；知识树中 AI 提出的节点只有 `proposed` 状态，确认前不作为已确认事实注入上下文。
- 前端只渲染纯文本（React 默认转义），不使用 `dangerouslySetInnerHTML`。

**已知限制（V1.1 有意不做或简化的部分）**

- 不做 ZIP 导入、文档上传、向量检索/RAG、多 Agent、LangGraph、Auto-fix、通知、移动端专门适配、能力打分定级。
- 不提供单账号登录、项目删除、任务删除、证据修改/删除（证据只追加）。
- 能力画像为实时统计，没有历史快照与趋势曲线；不做精确 L1–L5 等级。
- H1–H3 长代码块为「事后检测 + 提醒 + 日志」，无法在流式输出过程中撤回重答。
- 复盘与导师回答质量依赖 DeepSeek 模型；没有全自动 20 条场景回归评测流水线。
- AI 生成任务拆解草案（`/breakdown`）尚未实现，任务目前由用户手动拆解。
- **对话历史恢复尚未实现**：重新进入项目会创建新 Session，旧会话消息仍保存在数据库但界面暂不能恢复/切换（见 OPEN_ISSUES）。
- 代码工作区目前通过环境变量配置唯一授权目录，未提供界面选择目录；不支持二进制文件、超过 300KB 的文件读取或超过 24000 字符的 AI 建议；AI 修改以整文件内容返回（后端生成统一 diff），不支持自动创建多级新目录或终端命令。
- 教学进度推进主要依赖用户明确指令/阶段关键词，以及 AI 提示词中的检查点引导；不保证模型每一轮都严格按阶段输出。
- 更多问题见 [OPEN_ISSUES.md](OPEN_ISSUES.md)。

---

## 10. 目录结构

```text
Project Mentor-v1.1/
├─ backend/
│  ├─ app/
│  │  ├─ main.py                 FastAPI 路由（项目/教学/知识树/代码工作区/批次等）
│  │  ├─ models.py               SQLAlchemy 模型（14 张表）
│  │  ├─ code_workspace.py       受控代码目录安全读写与差异、授权目录配置
│  │  ├─ code_collab.py          V1.2 多文件方案生成、高风险判定、应用/拒绝/撤销
│  │  ├─ schemas.py              Pydantic 模型
│  │  ├─ db.py / config.py       数据库与配置
│  │  └─ mentor/
│  │     ├─ orchestrator.py      单一 Orchestrator、自动协作方式、教学提示、上下文组装、批次 SSE
│  │     ├─ teaching.py          五层教学模型与意图/阶段/代码修改意图判断
│  │     └─ deepseek.py          DeepSeek 客户端
│  ├─ tests/
│  │  ├─ test_core_flow.py       原有核心流程测试
│  │  ├─ test_v11_upgrade.py     V1.1 自动协作/教学/知识树/代码工作区测试
│  │  ├─ test_v12_upgrade.py     V1.2 上下文/目录授权/多文件批次/直接修改/高风险/兼容测试
│  │  ├─ test_db_safety.py       测试数据库安全保护测试
│  │  └─ db_safety.py            测试库强制校验
│  ├─ run.py                     Windows 兼容的本地启动入口
│  ├─ requirements.txt / requirements-dev.txt / Dockerfile
├─ frontend/
│  ├─ src/App.tsx                V1.2 IDE 外壳（顶栏/三栏/对话/欢迎页/学习页）
│  ├─ src/CodeWorkspace.tsx      代码工作区（文件树/标签/工具条/AI 方案抽屉）
│  ├─ src/CodeEditor.tsx         CodeMirror 6 编辑器封装
│  ├─ src/DiffView.tsx           统一 Diff 渲染与统计
│  ├─ src/icons.tsx / api.ts / types.ts
│  ├─ src/style.css              IDE 视觉系统与响应式
│  ├─ index.html / vite.config.ts / tsconfig.json / package.json / package-lock.json
│  └─ Dockerfile
├─ workspace/                    默认授权代码目录（Compose 挂载到 /workspace；含演示用 chat_agent 示例）
├─ screenshots/                  V1.2 浏览器实测截图与 Lighthouse 报告
├─ docker/postgres/init/         初始化脚本（创建测试库）
├─ docs/                         V1.1 / V1.2 设计、架构与交付说明
├─ V1.2_CURRENT_STATE.md / V1.2_UI_DESIGN.md
├─ docker-compose.yml
├─ .env.example
├─ README.md
├─ PROJECT_STATUS.md / CHANGELOG.md / DECISIONS.md / TEST_REPORT.md / OPEN_ISSUES.md
```

---

## 11. V2 建议（须有真实使用证据再启动）

| 候选 | 启动条件 |
|---|---|
| 对话历史恢复（历史 Session 列表 / 恢复最近会话 / 切换会话） | V1.1 暂未实现，见 OPEN_ISSUES；需要常用多轮历史时优先做 |
| 单账号登录 | 需要把系统部署到远程或多人演示环境 |
| 能力快照与趋势曲线 | 攒够多周证据，需要看成长趋势 |
| AI 任务拆解草案（`/breakdown`） | 用户手动拆任务明显耗时 |
| 文档只读导入（粘贴/单文件 ≤200KB） | 项目上下文经常超过摘要容量 |
| H1–H3 代码块拦截重答 | 真实使用中出现明显违规且事后提醒无效 |
| ZIP 只读导入、向量检索 | V1 连续使用 2 周且确实需要 |
| 能力等级标定 / 多用户 | 有足够证据和多用户需求后再评估 |

---

## 12. 项目文档索引

- [V1.2_CURRENT_STATE.md](V1.2_CURRENT_STATE.md)：V1.1 现状检查与 V1.2 实施完成状态
- [V1.2_UI_DESIGN.md](V1.2_UI_DESIGN.md)：V1.2 三栏 IDE 设计与实现对照
- [docs/V1.2_交付说明.md](docs/V1.2_交付说明.md)：V1.2 交付内容、验证结果与运行说明
- [screenshots/](screenshots/)：V1.2 浏览器实测截图与 Lighthouse 报告
- [PROJECT_STATUS.md](PROJECT_STATUS.md)：当前进度与验证状态（V1.2 置顶，V1.1 保留）
- [CHANGELOG.md](CHANGELOG.md)：V1.2、V1.1、V1.0 修改记录
- [DECISIONS.md](DECISIONS.md)：用户确认的决定与 Agent 技术决策
- [TEST_REPORT.md](TEST_REPORT.md)：测试环境、命令、结果与未覆盖项（V1.2 在第 9 节置顶）
- [OPEN_ISSUES.md](OPEN_ISSUES.md)：尚未解决的问题与已知限制（V1.2 置顶）
- [docs/V1.1_产品设计文档.md](docs/V1.1_产品设计文档.md) / [V1.1_技术架构文档.md](docs/V1.1_技术架构文档.md) / [V1.1_交付说明.md](docs/V1.1_交付说明.md)：V1.1 基线文档
