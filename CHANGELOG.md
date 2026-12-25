# CHANGELOG

## V1.2 — 2026-12-25

工作副本：`D:\Personal\Desktop\Claude-work\Project Mentor-v1.2`（从 V1.1 复制）。V1.0、V1.1 目录与交付包未覆盖；V1.1 全部接口与功能保持兼容。

### 新增

- **IDE 式三栏工作台**：48px 紧凑顶栏（品牌/版本/当前项目/视图导航/布局开关）；可收起左侧树形导航（项目切换与新建、当前项目概览/任务/知识树/项目文件、学习管理三页、代码目录与权限设置）；中间唯一自然语言 AI 对话区；右侧代码工作区；两条分隔线支持鼠标拖拽与键盘方向键调整宽度，布局写入 `localStorage.pm12_layout`，刷新恢复。
- **代码工作区前端组件**：`CodeEditor.tsx`（CodeMirror 6：行号、语法高亮、括号匹配/折叠、文件内查找面板、Tab 缩进、选中代码监听）、`CodeWorkspace.tsx`（可收起/过滤/全文搜索文件树、多标签页、未保存圆点、保存、撤销保存、修改记录、右侧 AI 修改方案抽屉、复制生成代码、多文件 Diff Review、确认应用/拒绝/撤销）、`DiffView.tsx`（统一 Diff 着色与增删统计）、`icons.tsx`（统一 SVG 图标）、`api.ts`、`types.ts`。
- **右侧不再提供 AI 输入**：所有分析/修改/重构需求统一从中间对话提出；对话自动附带当前项目、进行中任务、当前打开文件 `active_file` 与选中代码 `selected_code`（≤8000 字符），上下文标签可查看/取消选中代码。
- **多文件 AI 修改方案（受控协作）**：新增 `backend/app/code_collab.py`、表 `code_change_batches` / `code_change_items`；工程助手模式识别代码修改意图后生成最多 6 个文件的 JSON 方案（summary、risks、files[{path,summary,action,new_content}]），后端校验授权路径、敏感/穿越/符号链接（拒绝并记录风险）、生成统一 Diff 与增删行；SSE 新增 `code_batch`（含 `direct_applied`）与 `code_batch_error` 事件。方案默认 `pending`，**确认前不写盘**；应用时先预校验全部文件再逐文件原子写入，任何失败回滚且不产生部分写入；撤销需通过“未被后续修改”检查（冲突返回 409）。
- **AI 直接修改授权**：按项目持久化（表 `project_code_settings`），默认关闭；开启后仅自动应用低风险方案（≤3 个文件、无删除、变更行 ≤150、无受限路径）；删除文件、修改 >3 个文件、变更 >150 行、被拒绝路径等高风险方案整批保持待确认并要求额外确认。前端代码区顶栏与设置面板均可开关，直接应用后在对话区显示「已直接修改 N 个文件 · 查看 Diff · 撤销」横幅。
- **运行时代码目录配置**：新增 `GET/PUT /api/code/workspace`（`PUT` 必须 `confirm=true`，校验目录存在、非根目录/用户主目录）；授权目录写入 `app_settings` 并在启动时恢复；欢迎页与设置面板可显示当前目录并重新授权。新增 `GET/PATCH /api/projects/{id}/code/settings`、`GET /api/projects/{id}/code/batches`、`POST /api/code/batches/{id}/apply|reject|undo`。
- **五层教学文案对齐**：第三层「核心模块」、第四层「模块内部流程」、第五层「技术设计与代码实现」；无思路先讲业务链路的引导保持；`is_code_change_intent()` 辅助识别代码修改请求。
- **欢迎页与学习页面统一**：欢迎页两列产品介绍 + 创建项目表单 + 本地工作目录授权；学习证据与能力画像 / 学习计划 / 成长复盘继续作为独立页面，采用 IDE 紧凑面板风格。
- **测试**：新增 `backend/tests/test_v12_upgrade.py`（7 项）；原有 52 项全部保留并通过，合计 **59 passed**（SQLite 与真实 PostgreSQL `project_mentor_test`）。
- **文档与截图**：`V1.2_CURRENT_STATE.md`、`V1.2_UI_DESIGN.md`、`docs/V1.2_交付说明.md`、`screenshots/`（欢迎页、工作台、编辑器、未保存、无思路引导、AI 方案抽屉、Diff Review、已应用、直接修改、高风险删除、左栏收起、证据页、手机端 3 张、Lighthouse report）。

### 修改

- `backend/app/models.py`：新增 `AppSetting`、`ProjectCodeSetting`、`CodeChangeBatch`、`CodeChangeItem`（仅新增表）。
- `backend/app/schemas.py`：`ChatMessageCreate` 增加 `selected_code`；新增工作目录、直接修改设置、批次/条目输出 Schema。
- `backend/app/code_workspace.py`：新增 `workspace_info()`、`set_workspace_root()`。
- `backend/app/mentor/orchestrator.py`：活动文件 + 选中代码上下文注入；流结束后按需生成多文件方案并推送 SSE 事件；代码方案不生成学习证据。
- `backend/app/mentor/teaching.py`：五层文案与工程动作扩展、代码修改意图识别。
- `backend/app/main.py`：lifespan 恢复授权目录；新增 V1.2 接口；`app.version = 1.2.0`。
- `frontend/src/App.tsx`、`frontend/src/style.css`：重写为 V1.2 IDE 界面；`frontend/package.json` / `package-lock.json`：新增 CodeMirror 6 相关依赖。
- 文档：更新 `README.md`、`PROJECT_STATUS.md`、`DECISIONS.md`、`OPEN_ISSUES.md`、`TEST_REPORT.md`、`V1.2_CURRENT_STATE.md`、`V1.2_UI_DESIGN.md`、`workspace/README.md`。

### 保持不变

- 自动协作方式自动判断与自然语言纠正、H1–H5、教学进度持久化、知识树（建议/确认/编辑/删除）、学习证据/能力画像/学习计划/成长复盘规则与接口、V1.1 单文件 `CodeChangeProposal` 接口与 `code_change_proposals` 表、路径/敏感/符号链接安全边界、测试数据库隔离保护。
- 未引入多 Agent、LangGraph、工作流引擎、终端执行、向量库或登录系统。

### 验证

- 后端 pytest：SQLite **59 passed**（8.25s）；真实 PostgreSQL 测试库 `project_mentor_test` **59 passed**（8.82s）。
- 前端：`npm run build`（`tsc -b && vite build`）通过（60 modules；JS 889.03 kB / gzip 301.96 kB，CSS 39.94 kB / gzip 7.66 kB）。
- Docker Compose：db/api/web 三容器 Up，端口均绑定 127.0.0.1（55432 / 18000 / 15173）；`/health` 200；`/api/code/workspace` 返回 `/workspace`；当日数据库共 14 张表（V1.1 10 张 + V1.2 4 张）。
- 真实 DeepSeek + 浏览器 E2E：无思路引导（导师引导 H3）、3 文件方案（+22 −2，确认前磁盘未变 → 应用写入 → 撤销恢复）、直接修改安全自动应用（1 文件 +5 −2）与撤销、高风险删除在开启直接修改时仍待确认并成功拒绝、手动编辑保存/撤销、选中代码上下文、文件树过滤/搜索/收起、布局拖拽/收起/刷新记忆、学习证据/计划/复盘、平板与 390px 手机无横向溢出。
- Lighthouse（desktop snapshot，工作台）：Accessibility **100**、Best Practices **100**；控制台 0 错误/警告。

## V1.1 — 2026-12-25

工作副本：`D:\Personal\Desktop\Claude-work\Project Mentor-v1.1`。V1.0 原始目录与 V1.0 交付包未覆盖。

### 新增

- **自动协作方式**：`backend/app/mentor/teaching.py` 实现基于规则的可测试意图判断（`decide_mode`），单一 Orchestrator 每轮自动切换 Mentor / Collaborator / Engineering Assistant，支持自然语言纠正；SSE `meta` 增加 `mode / previous_mode / mode_changed / teaching_stage / teaching_stage_changed / topic` 等字段；`PATCH /api/sessions/{id}/mode` 保留兼容。
- **五层教学模型**：项目全景认知 / 核心业务链路 / 系统模块拆解 / 技术方案设计 / 工程实现；无思路信号检测后注入“先讲具体业务场景与完整链路、不追问工程细节”的教学指令，并将本轮帮助等级至少提升到 H3；阶段关键词/“进入下一阶段”自动切换阶段；整体阶段主动询问实现细节时允许深入但不推进阶段；认知检查点提示写入系统提示词。
- **教学进度持久化**：新增表 `project_teaching_states`；新增 `GET/PATCH /api/projects/{id}/teaching-state`，保存阶段、主题、已确认认知目标、尚未理解问题、已确认设计结论、下一步建议；未确认内容不自动写入。
- **项目知识树**：新增表 `knowledge_nodes`；新增 `GET/POST /api/projects/{id}/knowledge`、`PATCH/DELETE /api/knowledge/{id}`、`POST /api/projects/{id}/knowledge/propose`；AI 建议节点状态为 `proposed`，用户确认后才为 `confirmed`；支持父子层级（父节点归属校验、防循环）、关联任务与文件（路径校验）、编辑、删除（子节点上移）。
- **受控代码工作区**：新增 `backend/app/code_workspace.py` 与表 `code_change_proposals`；新增 `GET /api/code/tree`、`GET/POST /api/code/file`、`GET /api/code/search`、`POST /api/projects/{id}/code/analyze`、`POST/GET /api/projects/{id}/code/proposals`、`POST /api/code/proposals/{id}/apply|reject|undo`。仅允许显式授权根目录 `WORKSPACE_ROOT`；拒绝路径穿越、绝对/驱动器路径、反斜杠混淆、符号链接逃逸、`.env`/密钥/凭证等敏感文件与 `.git`、`node_modules`、`.venv` 等目录；原子写入；保存原内容作撤销记录；只能撤销该文件最近一次已应用修改；AI 修改必须用户确认后才写入；AI 写入不生成学习证据。
- **三栏主工作台**：左侧项目导航（项目概览 / 任务进度 / 知识树 / 项目文件），中间 AI 对话（教学阶段条、当前主题、自动协作方式、提示等级、待确认修改提醒），右侧可收起代码工作区。
- **欢迎页**：产品定位、四项特性、创建第一个项目、了解 Project Mentor；已有项目可直接进入工作台。
- **独立学习页面**：学习证据与能力画像 / 学习计划 / 成长复盘三个独立视图；数据接口与规则复用 V1.0。
- **测试**：`backend/tests/test_v11_upgrade.py`（16 项测试）覆盖自动协作、五层教学、教学进度、知识树、受控代码工作区安全与完整流程、旧学习数据兼容；原有 36 项测试全部保留并通过（共 52 项）。
- **文档**：`docs/V1.1_产品设计文档.md`、`docs/V1.1_技术架构文档.md`、`docs/V1.1_交付说明.md`；更新 README、PROJECT_STATUS、DECISIONS、OPEN_ISSUES、TEST_REPORT。

### 修改

- `backend/app/models.py`：新增 `ProjectTeachingState`、`KnowledgeNode`、`CodeChangeProposal`（仅新增表，不改动 V1.0 的 7 张表结构与数据）。
- `backend/app/schemas.py`：`ChatMessageCreate` 增加可选 `active_file`；新增教学进度、知识树、代码工作区相关 Schema。
- `backend/app/config.py`：新增 `workspace_root`（默认空，关闭代码工作区）。
- `backend/app/mentor/orchestrator.py`：集成自动协作方式、五层教学提示、教学进度更新与知识树上下文、授权文件只读注入、非导师模式不适用 H1–H5；提示词禁止 H1–H3 输出超 15 行代码块。
- `backend/app/main.py`：版本号 1.1.0；新增教学进度、知识树、代码工作区路由与 `CodeWorkspaceError` 处理；SSE 传入 `active_file`。
- `docker-compose.yml`：api 增加 `WORKSPACE_ROOT=/workspace` 与 `${WORKSPACE_DIR:-./workspace}:/workspace` 挂载；`.env.example` 增加 `WORKSPACE_DIR` / `WORKSPACE_ROOT` 说明；新增 `workspace/README.md`。
- `frontend/src/App.tsx`、`frontend/src/style.css`：重构为欢迎页 + 三栏工作台 + 独立学习页面，保留青绿扁平主题与无障碍标记。
- `backend/tests/test_core_flow.py`：清理列表加入 3 张新表；因 V1.1 自动协作方式与新增 meta 字段，同步更新 3 处断言/消息（原有业务验证保持不变）。

### 未实现（延后）

- 对话历史恢复（历史 Session 列表 / 恢复 / 切换）：V1.1 任务未要求实现，仍记录在 OPEN_ISSUES。
- 终端命令、自动运行项目、复杂代码执行环境：明确属于后续版本。

## UI 视觉美化 — 2026-12-25

依据 GitHub 开源 skill UI/UX Pro Max（`nextlevelbuilder/ui-ux-pro-max-skill`）生成的建议：App Shell（侧栏 + 工作台）+ Flat Design；青绿主色（`#0D9488` / `#0F766E`）、橙色强调（`#EA580C`）、Inter/系统无衬线字体。仅改动前端展示层，未改 API、状态管理、数据结构、接口调用或业务逻辑。

### 修改

- `frontend/src/style.css`：完整重写视觉样式——CSS 变量设计令牌、无阴影扁平卡片、清晰的侧栏/工作台层次、任务状态色点、对话气泡区分、能力画像卡片与独立完成占比条、证据类型标签、学习目标与复盘卡片、响应式断点（1120 / 860 / 560）、`prefers-reduced-motion` 支持、可见焦点环、hover / disabled 状态。
- `frontend/src/App.tsx`：仅增加展示与无障碍标记（顶部品牌 SVG 标识、侧栏 `sidebar` 类、成长分区修饰类、能力卡 `cap-meter` 占比条、证据类型 class、表单 select / textarea 的 `aria-label`）；所有 state、handler、fetch、文本标签与交互顺序保持不变。
- `frontend/index.html`：增加 `meta description`。
- `PROJECT_STATUS.md`、`TEST_REPORT.md`：补充 UI 美化验证记录。

### 验证

- `npm run build`（`tsc -b && vite build`）通过。
- Chrome：桌面 1440×1000 与移动 390×844 布局正常、无横向溢出、控制台无错误；新增任务、保存证据、添加学习目标、切换协作模式、真实 DeepSeek SSE 流式对话均正常，证据/画像/目标计数实时更新。
- Lighthouse snapshot：Accessibility 100、Best Practices 100（SEO 80 仅因本地单页不存在 robots.txt，与产品功能无关）。

## V1.0 验收修复（安全） — 2026-12-25

工作副本：`D:\Personal\Desktop\Claude-work\Project Mentor-fix`（原始 `Project Mentor` 与原始交付包未覆盖）。

### 安全修复

- `docker-compose.yml`：API 端口发布改为 `127.0.0.1:${API_PORT:-8000}:8000`，Web 端口发布改为 `127.0.0.1:${WEB_PORT:-5173}:5173`，数据库保持 `127.0.0.1:${DB_PORT:-5432}:5432`；保留环境变量端口覆盖，默认端口不变。
- `docker-compose.yml`：挂载 `./docker/postgres/init:/docker-entrypoint-initdb.d:ro`，配合新增的 `docker/postgres/init/01_create_test_database.sql`，在全新数据卷初始化时自动创建独立测试库 `project_mentor_test`（不影响日常库 `project_mentor`）。
- 新增 `backend/tests/db_safety.py`：测试数据库强制安全检查（PostgreSQL 仅允许 `project_mentor_test` 或 `*_test`；SQLite 仅允许内存库或文件名含 `test` 的独立文件），失败抛出 `UnsafeTestDatabaseError`，无绕过开关。
- `backend/tests/test_core_flow.py`：导入/收集阶段调用安全检查；`_wipe_database()` 与 `_insert_legacy_evidence()` 执行前再次校验，非测试库直接抛错、不执行任何清删或写入。
- 新增 `backend/tests/test_db_safety.py`：23 项数据库安全保护测试（允许/拒绝/拒绝时不打印清理/不执行清理/环境变量不能绕过/安全 SQLite 仍可清理/子进程收集阶段验证）。
- `.env.example`：补充测试库 `project_mentor_test` 说明注释（仅注释，不改变默认运行库）。
- `README.md`：更新端口绑定与安全边界说明；新增“日常数据库与测试数据库”说明、测试库创建方式、安全测试命令（不再以 `project_mentor` 作为测试目标）、测试前置清理警告。
- 文档同步：`TEST_REPORT.md` 增加验收安全修复回归记录；`OPEN_ISSUES.md` 将两项安全问题标记为已解决并新增“对话历史恢复”为 V1.1 候选（未实现）；`PROJECT_STATUS.md` 更新当前验收状态。

### 本次验证（详见 TEST_REPORT.md 第 6 节）

- 后端 pytest（SQLite，默认隔离临时库）：**36 passed**（原有 13 项 + 新增 23 项）。
- 后端 pytest（真实 PostgreSQL，`project_mentor_test`）：**36 passed**。
- 数据安全实测：测试库预置数据被清理、日常库 `project_mentor` 哨兵数据保留；连接 `project_mentor` / `project_mentor_dev` / `other_db` 时 pytest 以 exit code 2 拒绝，日常库数据未变。
- 前端：`tsc -b && vite build` 通过。
- Docker Compose：`docker compose config` 确认默认与覆盖端口均 `host_ip=127.0.0.1`；`docker compose up --build -d` 三容器 Up（db healthy），`/health` 200，前端 200，`netstat` 仅监听 `127.0.0.1`。

## V1.0 — 2026-12-25

### 修复

- 修复 `backend/app/mentor/orchestrator.py` 系统提示词与项目上下文中 `\\n\\n` 字面量转义错误，恢复真实换行。
- 修复前端快捷语「我还不理解，请再给我一点提示。」无法触发 H1→H2 升级的提示关键词匹配问题。
- 修复 `frontend/src/style.css` 中两组字面量 `\n` 导致的 CSS 解析异常。
- 修复前端缺少 `src/vite-env.d.ts` 导致的 `npm run build`（`tsc -b`）失败。
- 修复能力画像第六领域与产品设计文档不一致：`learning_decision` → `ai_application`（AI 应用）；读取历史 `learning_decision` 证据时自动归并到 `ai_application`，不丢数据。
- 修复流式接口在会话不存在或未配置 `DEEPSEEK_API_KEY` 时仍返回 200 流的问题，改为 404 / 503 JSON 响应。
- 流式接口内的 `HTTPException` 保留脱敏后的中文提示；记录未预期异常的服务端日志。
- 修复项目/学习目标/复盘更新时空字符串与 `null` 值缺少校验的问题。
- 修复页面 `favicon.ico` 404。

### 新增与完善

- 新增后端测试 `backend/tests/test_core_flow.py`（13 项测试，兼容 SQLite 与 PostgreSQL）。
- 新增 `backend/requirements-dev.txt`。
- 新增 `backend/run.py`：Windows 原生启动入口（SelectorEventLoop 兼容 psycopg 异步）。
- 新增 H1–H3 回复中超过 15 行代码块的检测（`detect_hint_violation`），通过 SSE `warning` 事件提示并写入日志。
- SSE 流式会话上下文补充：最近 8 条学习证据、可选的当前任务（`chat` 请求体新增可选 `task_id`，前端自动附带进行中的任务）。
- 前端新增项目摘要编辑与保存；证据列表显示提示等级；领域名称与设计文档对齐。
- Docker Compose：端口支持 `DB_PORT` / `API_PORT` / `WEB_PORT` 覆盖；数据库仅绑定 `127.0.0.1`；移除依赖宿主挂载的卷，使镜像自包含；前端镜像改用 `npm ci`。
- 新增 `backend/.dockerignore`、`frontend/.dockerignore`、`.gitignore`。
- 重写 `.env.example`，补齐全部环境变量说明。
- 重写 README，并新增 `PROJECT_STATUS.md`、`DECISIONS.md`、`TEST_REPORT.md`、`OPEN_ISSUES.md`。

### 验证

- 后端 pytest：SQLite 13 passed；真实 PostgreSQL 13 passed。
- 前端：`tsc -b && vite build` 通过。
- Docker Compose：三容器启动成功，`/health` 与前端 200。
- 真实 DeepSeek：非流式 200；SSE H1 / H2 / H5 行为与等级落库正确。
- 浏览器 E2E：全流程操作通过。
