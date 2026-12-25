# TEST_REPORT — Project Mentor V1.2

测试日期：2026-12-25
测试结论：**V1.2 界面与交互升级已完成自动化测试、真实 PostgreSQL 测试、Docker Compose 全栈验证、真实 DeepSeek 浏览器端到端验证与截图；V1.1 原有 52 项测试全部保留并通过（合计 59 passed）。** 未执行/未覆盖项见第 9.8 节。

## 9. V1.2 测试记录

### 9.1 环境与构建说明

| 项目 | 版本 / 说明 |
|---|---|
| 工作副本 | `D:\Personal\Desktop\Claude-work\Project Mentor-v1.2\`（V1.0/V1.1 目录与 ZIP 未改动） |
| 系统 / 浏览器 | Windows 11 Home；Google Chrome（chrome-devtools MCP 驱动） |
| 后端测试 | backend/.venv Python 3.15.2；pytest 9.2.0；SQLite 临时库 + PostgreSQL 16 容器 `project_mentor_test` |
| 前端 | Node v26.13.0 / npm 11.20.0；TypeScript 5.7；Vite 6.4.6；新增 `codemirror`、`@codemirror/lang-python|javascript|json|markdown`、`@codemirror/search` |
| Docker | Docker 29.9.2 / Compose v5.6.1；镜像 `projectmentor-v12-db/api/web` |
| 端口 | `127.0.0.1:55432`（db）/ `127.0.0.1:18000`（api）/ `127.0.0.1:15173`（web） |
| 模型 | DeepSeek `deepseek-chat` 真实 API（使用 V1.2 工作副本 `.env` 中的 Key，Key 不进入 ZIP） |
| 演示工作区 | `workspace/chat_agent/`（main.py / intent.py / tools/order_query.py / README.md / `__init__.py`）+ `workspace/.env`（假密钥，仅用于安全校验，不进入 ZIP） |

**Docker 基础镜像说明：** 本次本机 `docker pull node:22-alpine` 多次返回 `EOF`（Docker Hub 网络问题）。为完成真实 Compose 验证，本机使用与现有 V1.1 web 镜像同源的干净 Node 22 基础镜像（`node --version` → v22.24.0，`npm --version` → 10.9.9）作为本地 `node:22-alpine`；`frontend/Dockerfile` 与 `docker-compose.yml` 未修改，仍为标准的 `FROM node:22-alpine`。`python:3.12-slim` 本机已有，API 正常构建。

### 9.2 后端自动化测试

命令（SQLite）：

```bash
cd "D:/Personal/Desktop/Claude-work/Project Mentor-v1.2/backend"
.venv/Scripts/python.exe -m pytest tests -q
```

结果：`59 passed, 303 warnings in 8.25s`。

命令（真实 PostgreSQL 测试库，先 `docker compose up -d db` 等待 healthy）：

```bash
cd "D:/Personal/Desktop/Claude-work/Project Mentor-v1.2/backend"
DATABASE_URL="postgresql+psycopg://mentor:mentor_dev_password@127.0.0.1:55432/project_mentor_test" .venv/Scripts/python.exe -m pytest tests -q
```

结果：`59 passed, 303 warnings in 8.82s`。测试库强制校验来自 `tests/db_safety.py`（PostgreSQL 库名必须为 `project_mentor_test` 或 `_test` 结尾；日常库 `project_mentor` 被拒绝）。

新增 `tests/test_v12_upgrade.py` 7 项：

| 测试函数 | 覆盖内容 |
|---|---|
| `test_v12_intent_and_selected_code_context` | 代码修改意图识别；活动文件与选中代码注入上下文 |
| `test_v12_workspace_config_api` | `GET/PUT /api/code/workspace`：未确认 422、文件/不存在目录拒绝、合法目录保存并持久化 |
| `test_v12_chat_triggers_multi_file_batch_pending_apply_undo` | 聊天触发多文件 `pending` 方案（不写盘）→ 校验 diff/状态 → 应用写入 → 学习证据仍为 0 → 撤销恢复 |
| `test_v12_batch_reject_conflict_and_restricted_paths` | 拒绝不写盘；外部冲突不部分写入；敏感/越界路径拒绝并记录风险 |
| `test_v12_direct_write_safe_apply_and_high_risk_confirmation` | 直接修改安全方案自动应用；删除 / 4 文件 / >150 行等高风险保持待确认，确认后可应用与撤销 |
| `test_v12_generation_failure_and_undo_conflict` | 模型生成非法 JSON 时聊天不中断并给出 `code_batch_error`；应用后文件被外部修改时撤销返回 409 |
| `test_v12_v11_legacy_code_endpoints_and_learning_untouched` | V1.1 单文件 proposals/apply/undo 与学习功能保持可用 |

原有测试：`test_core_flow.py` 13 项、`test_db_safety.py` 23 项、`test_v11_upgrade.py` 16 项，均已按 V1.2 文案（核心模块 / 模块内部流程 / 技术设计与代码实现）与新增表清单更新，全部通过。

### 9.3 前端构建

```bash
cd "D:/Personal/Desktop/Claude-work/Project Mentor-v1.2/frontend"
npm run build
```

结果：`tsc -b` 无错误；`vite build` 成功：`60 modules transformed`，`dist/index.html` 约 0.58 kB，`assets/index-*.css` 约 40.1 kB（gzip 约 7.7 kB），`assets/index-*.js` 约 889.1 kB（gzip 约 302 kB）（仅 >500 kB 体积提示）。无 TypeScript 错误。

### 9.4 Docker Compose 验证

```bash
cd "D:/Personal/Desktop/Claude-work/Project Mentor-v1.2"
docker compose up -d --build api web
docker compose ps
```

实际结果：

| 容器 | 状态 | 端口 |
|---|---|---|
| `projectmentor-v12-db-1` | Up (healthy) | `127.0.0.1:55432->5432/tcp` |
| `projectmentor-v12-api-1` | Up | `127.0.0.1:18000->8000/tcp` |
| `projectmentor-v12-web-1` | Up | `127.0.0.1:15173->5173/tcp` |

- `GET http://localhost:18000/health` → `{"status":"ok","service":"project-mentor-api"}`；前端 `http://localhost:15173/` → 200。
- `GET http://localhost:18000/api/code/workspace` → `{"configured":true,"root_name":"workspace","root_path":"/workspace","message":""}`（`./workspace` 挂载至 `/workspace`）。
- 日常库 `project_mentor` 表清单共 **14 张**：V1.1 的 10 张（projects、tasks、sessions、messages、evidence_records、learning_goals、reviews、code_change_proposals、knowledge_nodes、project_teaching_states）+ V1.2 新增 4 张（app_settings、project_code_settings、code_change_batches、code_change_items）。未删除或重建旧表。

### 9.5 API 安全实测（运行中的 Docker API）

| 请求 | 结果 |
|---|---|
| `GET /api/code/file?path=.env` | **403**（敏感文件拒绝） |
| `GET /api/code/file?path=../.env` | **400**（路径穿越拒绝） |
| `GET /api/code/file?path=../../etc/passwd` | **400**（越界拒绝） |
| `GET /api/code/file?path=README.md` | **200** |
| `GET /api/code/tree` 内容搜索 `.env` | **0 处**（敏感文件不暴露在文件树） |
| `PUT /api/code/workspace` 未勾选确认 | 422（自动化测试覆盖） |
| 应用后外部修改再撤销冲突 | 409（自动化测试覆盖） |

### 9.6 真实 DeepSeek 浏览器端到端验证

执行方式：Chrome（chrome-devtools MCP）操作 `http://localhost:15173/`，后端为 Docker 容器内 FastAPI，调用真实 DeepSeek `deepseek-chat`。

| # | 步骤 | 实际结果 |
|---|---|---|
| 1 | 欢迎页（首次打开，空库） | 两列布局、三条价值、创建表单、本地目录配置均渲染；填写名称「淘宝客服 Agent」与目标，勾选确认授权后点击「授权目录」→ 状态文本「已授权目录：/workspace」，按钮恢复禁用；创建后进入三栏工作台 |
| 2 | 工作台初始布局（1440×900） | 左 280px / 中自适应 / 右 590–620px；五层阶段步进新文案全部单行显示；左栏项目概览面板位于「当前项目」组下方；文件树显示 6 个文件，无 `.env` |
| 3 | 打开 `chat_agent/main.py` | 编辑器出现 CodeMirror（21 行、行号、Python 语法高亮 33 个语法片段）；标签 `main.py`；对话上下文标签出现 `chat_agent/main.py` |
| 4 | 编辑器内追加 `# 手动编辑测试` | 标签出现未保存圆点、路径旁「未保存」、工具栏「保存」可用、出现「撤销保存」；点击保存 → 磁盘文件包含该注释，提示「已保存到文件…」，修改记录出现「chat_agent/main.py 已保存 撤销」；点击「撤销保存」→ 磁盘恢复、编辑器内容恢复、历史变为「已撤销」 |
| 5 | 选中编辑器前 3 行 | 对话区出现「已选 3 行」标签，输入框 placeholder 提示将附带当前文件与选中代码 |
| 6 | 发送「我不知道从哪开始做这个项目，完全没有思路」 | SSE 流式回答完成；协作方式「导师引导」、帮助等级 **H3**、阶段仍为「1 项目全景」；回答先给具体业务场景并输出 9 步完整业务链路（客户发送问题→…→返回给客户）并以检查问题结尾；无错误条 |
| 7 | 发送修改请求（order_query.py 增加 cancel_order + main.py 增加取消订单处理） | 协作方式自动切换为「工程助手」；流结束后 SSE 下发 `code_batch`：3 个文件（order_query.py +12 −0、intent.py +4 −1、main.py +6 −1，合计 +22 −2）；右侧自动打开 `order_query.py` 标签并滑出方案抽屉；标题「AI 修改方案 待确认」，显示目的、用户请求、3 文件 ±行统计、风险与依赖、生成代码与 Diff；对话区出现待确认横幅。**确认前磁盘 grep `cancel_order` 三文件均为 0** |
| 8 | 抽屉内滚动查看 Diff | 统一 Diff 渲染 18 行（`---/+++/@@`、绿色新增行）；`## 全部展开/全部折叠` 可用；复制代码按钮存在；底部「确认应用全部 / 拒绝方案」与提示「未确认前不会写入文件；你也可以只参考方案自己编写」 |
| 9 | 点击「确认应用全部」 | 抽屉标题变「AI 修改结果 已应用」，底部出现「撤销此次修改」；提示「已应用 3 个文件的修改，可撤销此次修改」；磁盘：order_query.py 出现 `def cancel_order`、intent.py 返回 `"cancel"`、main.py 导入并处理 cancel；编辑器标签刷新为新内容；修改记录显示「已应用 3 个文件 · +22 −2」 |
| 10 | 点击「撤销此次修改」 | 抽屉标题「AI 修改方案 已撤销」，提示「已撤销此次修改（3 个文件已恢复）」；编辑器内 `def cancel_order` 消失；磁盘三文件 grep `cancel_order` 均为 0；历史状态「已撤销 3 个文件 · +22 −2」 |
| 11 | 顶栏开启「AI 直接修改」，发送「为当前文件 query_order 增加 order_id 为空校验」 | 开关变青绿激活并提示已开启；工程助手流结束后自动应用 1 个文件（+5 −2）：**未展开完整抽屉**，对话区出现绿色横幅「已直接修改 1 个文件 · 查看 Diff · 撤销」；磁盘 order_query.py 第 13 行包含 `订单号不能为空`；编辑器自动刷新内容；修改记录「已应用 1 个文件 · +5 −2」 |
| 12 | 直接修改保持开启，发送「删除文件 chat_agent/README.md」 | **未自动删除**：方案保持待确认，抽屉标题「AI 修改方案 待确认 · 含高风险」，风险列表包含「删除文件后无法恢复…」与「包含删除文件操作，需要你额外确认」；条目为「删除 chat_agent/README.md +0 -7 需确认」；提示「已生成 AI 修改方案（含高风险操作，需你确认）：确认前不会写入文件」 |
| 13 | 点击「拒绝方案」 | 抽屉「AI 修改方案 已拒绝」，提示「已拒绝该方案，未修改任何文件」；磁盘 `chat_agent/README.md` 仍存在；修改记录「已拒绝 1 个文件 · +0 -7」 |
| 14 | 从修改记录打开上一条已应用方案并撤销 | 抽屉显示已应用 Diff 与「撤销此次修改」；撤销后提示「已撤销此次修改（1 个文件已恢复）」，编辑器不再包含空校验，历史为「已撤销 1 个文件 · +5 −2」 |
| 15 | 关闭直接修改（恢复默认） | 复选框取消，提示「已关闭 AI 直接修改：所有 AI 修改都需要你确认后才会写入」，设置面板同步为关闭 |
| 16 | 文件树过滤、代码搜索、收起、查找 | 过滤 `intent` → 仅 `intent.py`，清空恢复 6 个文件；搜索 `query_order` → 3 条命中（main.py:3、main.py:10、order_query.py:9）；顶栏按钮收起文件树后 `.code-tree` 移除、按钮变「展开文件树」，再次点击恢复，状态存 `pm12_tree_collapsed`；工具栏「查找」打开 CodeMirror 搜索面板 `.cm-search` |
| 17 | 布局键盘调整、收起与刷新记忆 | 聚焦左分隔线按 → 两次：左 280→312px；聚焦右分隔线按 ← 两次：右 620→652px；`localStorage.pm12_layout` 同步更新；收起左栏 → 出现 48px 图标栏、仅剩 1 条分隔线，刷新后仍为图标栏；点击「展开侧栏」恢复；收起代码区 → `.code-hidden`、代码列移除、对话区填满，刷新后仍隐藏；点击「展开代码区」恢复 |
| 18 | 学习证据与能力画像 | 左侧「学习证据与能力画像」进入独立页面（左侧导航保留）；六领域卡片齐全；此时证据数为 0（此前 AI 修改从未生成证据）；填写说明并保存 → 列表出现 1 条「独立完成 · 编码实现」，能力画像「编码实现 1 / 独立完成 100%」 |
| 19 | 学习计划 | 进入独立页面；添加「能独立设计客服 Agent 的意图识别与工具调用边界」→ 列表出现目标（编码实现 · 进行中） |
| 20 | 成长复盘 | 进入独立页面；点击「生成复盘草案」→ 真实 DeepSeek 返回草案（基于 1 条证据与学习目标生成，不虚构任务）；确认保存 → 历史复盘 1 条；返回工作台后三栏与文件树正常 |
| 21 | 左侧其他面板 | 任务进度新增「实现订单查询工具的参数校验」→ 列表出现（待开始）；知识树空态文案正常；项目文件列出 6 个路径；「代码目录与权限」显示三块：授权代码目录（当前 `/workspace`）、AI 直接修改（当前项目）、学习证据规则 |
| 22 | 控制台与页面错误 | `list_console_messages(error/warn)` → 无消息；全过程无 `.error-bar` |

### 9.7 Lighthouse、响应式与可访问性

- Lighthouse（desktop snapshot，工作台）首轮：Accessibility 91，失败项为 `.tab-bar[role=tablist]` 在无标签时缺少 `role=tab` 子项（aria-required-children）与 `.nav-section-title` 对比度 3.16（需 ≥4.5）。修复：空标签栏改 `role="group"`（有标签时 `role="tablist"`）；分组标题色改 `#52635f`。**复测：Accessibility 100、Best Practices 100**。SEO 80（本地 dev 服务器无有效 robots.txt）与 Agentic Browsing 33（无 llms.txt / ai-catalog.json）属于本地 SPA 不适用的审计项，未处理。报告保存在 `screenshots/report.html` / `report.json`。
- 响应式实测（Chrome emulate + reload）：

| 视口 | 结果 |
|---|---|
| 1440×900 桌面 | 三栏并排；`scrollWidth = clientWidth = 1441`；无横向溢出 |
| 900×900 平板 | 代码区 `position:absolute; width:560px` 作为覆盖面板，右分隔线 `display:none`，对话区 583px；`scrollWidth = clientWidth = 900` |
| 390×844 手机（mobile/touch） | 单列纵向：顶栏 83px → 左导航 1055px → 对话 480px → 代码区 608px；`scrollWidth = clientWidth = 390`，无横向溢出；触控按钮最小高度 34–40px |

- 截图（`screenshots/`，均由 Chrome 实测保存）：`V1.2-00-welcome.png`、`01-workspace-overview`、`02-editor-open-file`、`03-editor-unsaved`、`04-chat-no-idea-scaffold`、`05-ai-proposal-drawer`、`06-diff-review`、`07-batch-applied`、`08-direct-write-applied`、`09-high-risk-delete-confirm`、`10-left-collapsed-rail`、`11-evidence-page`、`12-mobile-top`、`13-mobile-chat`、`14-mobile-code`、`report.html`、`report.json`。

### 9.8 V1.2 未覆盖 / 未执行项

| 项目 | 状态 |
|---|---|
| 真实模型 E2E 的自动化脚本 | 未做；本次为人工驱动的 Chrome + 真实 DeepSeek 验证，自动化测试使用 FakeLLM |
| 五层教学 1→5 全流程真实多轮完整走完 | 未自动化；沿用 V1.1 的无思路引导事实，并以单元测试验证阶段关键词与文案 |
| 超过 3 文件 / 超过 150 变更行 / 删除的高风险真实模型浏览器用例 | 仅“删除”在浏览器真实模型验证；4 文件与 >150 行由后端 FakeLLM 自动化测试覆盖 |
| 直接修改开启时敏感/越界路径拒绝的浏览器用例 | 后端自动化测试覆盖；运行中 API 已验证 `.env` 403、穿越/越界 400 |
| 文件 >300KB、原文件 >24000 字符、二进制文件 | 明确跳过/拒绝，未做性能压测 |
| Firefox / Safari | 未测试（仅 Chrome） |
| 多用户 / 远程访问端口 | 不在范围；端口仅 127.0.0.1 绑定 |
| 对话历史恢复 | 未实现，见 OPEN_ISSUES #22 |

### 9.9 交付 ZIP 校验

- 生成 `project-mentor-v1.2.zip`：**79 个文件，约 4.9 MB**（含截图与 Lighthouse 报告）。
- `zipfile.testzip()` → `None`（压缩包完整性通过）；解压到独立临时目录后核对：
  - 无 `.env` / `.env.*`（仅保留 `.env.example`）、无 `workspace/.env`；
  - 无 `.venv`、`node_modules`、`dist`、`__pycache__`、`.pytest_cache`、`*.db`、`*.zip`、`*.tsbuildinfo`；
  - 用本机 V1.2 后端虚拟环境在解压副本的 `backend/` 运行 `pytest tests -q` → **59 passed, 303 warnings in 7.78s**；
- 密钥扫描：读取本机 `.env` 与 `workspace/.env` 中的 Key/Secret 值，在 ZIP 全部条目内容中检索 → **0 处命中**。

---

# TEST_REPORT — Project Mentor V1.1（历史记录）

测试日期：2026-12-25
测试结论：**V1.0 原有验收项保持通过；V1.1 升级模块完成自动化测试、真实 PostgreSQL 测试、Docker 全栈、真实 DeepSeek 与浏览器端到端验证。** 未执行/未覆盖项见文末。

## 1. 测试环境

| 项目 | 版本 / 说明 |
|---|---|
| 操作系统 | Windows 11 Home（Git Bash） |
| Python | 3.15.2（backend/.venv）；Docker 容器内为 python:3.12-slim |
| 后端依赖 | fastapi 0.168.4、sqlalchemy 2.1.10、psycopg 3.3.11、pydantic-settings 2.16.4、httpx 0.29.0、uvicorn 0.58.0 |
| 测试依赖 | pytest 9.2.0、aiosqlite 0.22.1 |
| Node / npm | v26.13.0 / 11.20.0 |
| 前端依赖 | react 18、vite 6.4.6、typescript 5.7 |
| 数据库 | SQLite（测试临时库）+ PostgreSQL 16（postgres:16-alpine 容器，真实连接） |
| Docker | Docker 29.9.2 / Docker Compose v5.6.1 |
| 浏览器 | Google Chrome（chrome-devtools MCP 自动化操作） |
| 模型 | DeepSeek `deepseek-chat` 真实 API（使用本机既有 Key，Key 不进入仓库与交付包） |
| 宿主机验证端口 | DB 55432 / API 18000 / Web 15173（默认的 5432/8000 被本机其他项目占用，Compose 支持端口覆盖） |

## 2. 测试命令与实际结果

### 2.1 后端自动化测试（SQLite）

```bash
cd backend
.venv/Scripts/python -m pytest tests -q
```

结果：**13 passed**（74 条弃用警告来自 `datetime.utcnow` 与 TestClient/httpx 组合，不影响功能）。

### 2.2 后端自动化测试（真实 PostgreSQL）

先 `docker compose up -d db`，然后：

```bash
DATABASE_URL=postgresql+psycopg://mentor:mentor_dev_password@localhost:55432/project_mentor \
DEEPSEEK_API_KEY=test-key .venv/Scripts/python -m pytest tests -q
```

结果：**13 passed in 33.04s**（同一套用例在真实 PostgreSQL 上全部通过，验证了建表、外键、时间字段、级联/清表、历史域兼容写入）。

### 2.3 前端类型检查与构建

```bash
cd frontend
npm run build
```

结果：`tsc -b` 与 `vite build` 均通过，产物 `dist/index.html`、CSS 8.43 kB、JS 161.01 kB。

### 2.4 Docker Compose 全栈

```bash
docker compose up --build -d
```

结果：镜像 `projectmentor-api`、`projectmentor-web` 构建成功；`postgres:16-alpine` 拉取成功；三容器均 Up（db healthy）；`GET :18000/health` → `{"status":"ok","service":"project-mentor-api"}`；`GET :15173/` → HTTP 200。验证结束后已 `docker compose down`（保留数据卷，且已清空验证数据）。

### 2.5 Windows 原生启动

```bash
cd backend
DATABASE_URL=postgresql+psycopg://mentor:mentor_dev_password@localhost:55432/project_mentor \
DEEPSEEK_API_KEY=test-key PORT=18001 .venv/Scripts/python run.py
```

结果：`/health` 200、`GET /api/projects` 200。（直接 `python -m uvicorn` 在 Windows 上会因 ProactorEventLoop 与 psycopg 不兼容而启动失败，已由 `run.py` 解决。）

### 2.6 真实 DeepSeek 调用（非流式 + SSE）

通过运行中的 Docker API 执行（真实 Key）：

| 场景 | 结果 |
|---|---|
| `POST /api/mentor/respond` 问「RRF 融合怎么实现？…」附带任务上下文 | HTTP 200，model=deepseek-chat，返回中文完整解释 |
| Mentor 会话首次提问「RRF 融合怎么实现？」（SSE） | `meta.hint_level=1`，52 个 delta，`done`，无 error/warning；回复是引导提问，未给完整代码；消息落库 user + assistant(hint_level=1) |
| 发送「再给我一点提示」（SSE） | `meta.hint_level=2`，230 个 delta，无代码块 |
| 发送「直接给我完整答案」（SSE） | `meta.hint_level=5`，1024 个 delta，包含完整代码块，无 warning |
| 会话助手消息等级序列 | `[1, 2, 5]`（与请求一致） |

### 2.7 Chrome 浏览器端到端操作（真实前后端 + 真实 DeepSeek）

在同一干净数据上操作，全部通过：

1. 创建项目「E2E验证-日程助手」→ 列表与详情出现新项目。
2. 添加任务「设计日程数据表」→ 任务列表出现。
3. 修改项目状态为「推进中」、任务状态为「进行中」→ 刷新后状态保持。
4. 编辑并保存项目摘要 → 显示保存后的摘要。
5. Mentor 模式发送「我想做日程提醒功能，应该怎么设计？」→ 流式显示回复，`本轮帮助等级：H1`，回复引用了项目摘要与当前任务，首答是提问而非完整实现。
6. 点击「再提示一点」并发送 → `本轮帮助等级：H2`，回复给方向性线索。
7. 切换到 Engineering Assistant → 提示区显示「当前模式不使用 H1–H5 提示阶梯」，提问 FastAPI Depends → 直接给出含代码示例的答案。
8. 切换到 Collaborator → 提问轮询 vs 定时任务 → 给出方案对比、取舍与建议，并把选择权交回用户。
9. 切回 Mentor，记录学习证据（关联任务、编码实现、提示下完成、含说明）→ 证据数量 1，编码实现卡片显示提示完成 1。
10. 添加学习目标「掌握日程提醒的数据建模」（AI 应用）→ 目标出现；改为「已达成」→ 状态保持。
11. 生成复盘草案（真实 DeepSeek）→ 草案引用真实任务与证据，多处明确写「尚无证据」，并注明是待确认草案。
12. 修改复盘文本并点击「确认并保存复盘」→ 历史复盘出现且内容为人工修改后的版本（首次长文本填充存在自动化时序问题，重试后成功）。
13. 任务改为「已完成」→ 进度显示 `1/1 已完成`。
14. 浏览器控制台仅有 `favicon.ico` 404（已修复为内联空图标），无其他错误。

## 3. 自动化测试用例清单（backend/tests/test_core_flow.py）

| # | 测试 | 覆盖点 | 结果 |
|---|---|---|---|
| 1 | `test_project_and_task_flow` | 项目创建/列表/详情/更新/校验/404；任务创建/排序/更新/校验/404 | PASS |
| 2 | `test_sse_stream_saves_messages_and_h1_first` | SSE meta/delta/done；H1 起始；消息落库与 hint_level；系统提示含 Mentor/H1/当前任务/摘要/证据；历史上下文 | PASS |
| 3 | `test_history_context_is_limited_to_ten_messages` | 第 6 轮时上下文只带 10 条历史 + 当前提问，最早消息被裁剪 | PASS |
| 4 | `test_hint_ladder_h1_to_h5` | H1→H2→H3；「解释一下原理」至少 H3；「直接给完整答案」→H5；达到 H5 后保持 H5；新会话首问原理→H3；落库等级序列一致 | PASS |
| 5 | `test_three_modes_use_same_orchestrator` | Collaborator / Engineering Assistant 无提示等级、系统提示不同；切回 Mentor 恢复 H1；非法模式 422；会话 404 | PASS |
| 6 | `test_hint_guard_flags_long_code_block_in_low_level` | H1 返回 >15 行代码块触发 warning(hint_violation)；H5 不触发 | PASS |
| 7 | `test_detect_hint_violation_rules` | 15 行不违规、16 行违规、H4/H5/null 不违规、未闭合代码块计算 | PASS |
| 8 | `test_stream_error_handling` | 不存在的会话 404；跨项目 task_id 返回错误且不落库；无 Key 503；上游流式异常转为脱敏 error 事件 | PASS |
| 9 | `test_missing_api_key_guard` | DeepSeek 客户端无 Key 抛 503 中文提示 | PASS |
| 10 | `test_non_stream_mentor_respond` | 非流式导师接口、任务上下文注入、空消息 422、项目 404 | PASS |
| 11 | `test_evidence_and_capability_profile` | 三类证据、六领域画像统计与独立占比、跨项目任务 404、非法领域/类型/等级 422、旧 `learning_decision` 记录归并到 `ai_application` 且不丢 | PASS |
| 12 | `test_learning_goals` | 创建/去空格/列表/状态流转/空白校验/非法状态/404 | PASS |
| 13 | `test_review_draft_edit_and_confirm_flow` | 草案提示词包含任务/证据/目标与「不得编造」「草案」约束；编辑后确认保存；列表；空内容 422；404 | PASS |

说明：自动化测试通过 monkeypatch 替换 DeepSeek 客户端的 `stream` / `complete`，不消耗真实 API；真实 API 行为由 2.6、2.7 的实测覆盖。

## 4. 测试发现并已修复的缺陷

1. 提示关键词不匹配：前端快捷语「我还不理解，请再给我一点提示。」未能从 H1 升到 H2（首次 pytest 失败发现）。
2. 关键词过宽：修复时「再给我」误伤普通语句「再给我一个思路」（第二次 pytest 失败发现），已收紧为具体提示短语。
3. 原文 `\\n\\n` 字面量转义、CSS 字面量 `\n`、缺少 `vite-env.d.ts` 导致无法构建、第六领域标识与设计文档不一致、流式接口错误返回 200 等问题在代码审查中修复。

## 5. 未执行 / 未覆盖项（如实说明）

| 项目 | 状态 |
|---|---|
| 20 条场景回归表做成自动化评测 | 未执行。仅对核心结构规则（H1 起始、升级、H5、模式差异、上下文裁剪、代码块检测）自动化测试，并对真实模型做了 1 次多轮抽查 |
| 多轮长对话（>50 轮）容量与成本压测 | 未执行 |
| 并发用户 / 多实例 | 不在 V1 范围 |
| Firefox / Safari / 真实手机浏览器 | 未执行（仅 Chrome 桌面） |
| 从真实旧版生产数据库升级迁移 | 无旧库；旧领域标识兼容通过插入 `learning_decision` 记录测试 |
| 复盘内容是否编造的人工评估 | 真实调用抽查看起来符合约束，但未做系统化人工打分 |
| 生产环境 HTTPS / 反向代理部署 | 不在 V1 范围，CORS 与端口仅按本地演示配置 |

## 6. 验收安全修复回归测试（2026-12-25）

修复工作副本：`D:\Personal\Desktop\Claude-work\Project Mentor-fix`。原始交付目录与原始 ZIP 未覆盖。测试环境同上，验证端口仍为 DB 55432 / API 18000 / Web 15173（由本地 `.env` 覆盖，未进入 ZIP）。

### 6.1 后端自动化测试（SQLite 默认隔离临时库）

```bash
cd backend
.venv/Scripts/python -m pytest tests -q
```

实际结果：**36 passed, 74 warnings in 9.21s**（原有 13 项核心测试 + 新增 23 项数据库安全测试）。

### 6.2 后端自动化测试（真实 PostgreSQL，独立测试库 project_mentor_test）

测试库创建：工作副本使用全新 Compose 数据卷，启动 `docker compose up -d db` 时 `docker/postgres/init/01_create_test_database.sql` 自动执行；`psql` 查询确认 `project_mentor` 与 `project_mentor_test` 同时存在。

```bash
DATABASE_URL="postgresql+psycopg://mentor:mentor_dev_password@127.0.0.1:55432/project_mentor_test" \
DEEPSEEK_API_KEY="test-key" .venv/Scripts/python.exe -m pytest tests -q
```

实际结果：第一次 **36 passed, 74 warnings in 7.07s**；第二次（预置测试数据后）**36 passed, 74 warnings in 7.00s**。

### 6.3 数据安全实测（真实 PostgreSQL）

| 步骤 | 操作 | 实际结果 |
|---|---|---|
| 1 | 通过运行中的 API 在日常库 `project_mentor` 创建哨兵项目「日常库哨兵-不可删除」 | HTTP 201，id=1 |
| 2 | 在 `project_mentor_test` 直接插入预置项目「测试库预置数据-应被清理」 | 测试库表中出现 id 14 |
| 3 | 以 `DATABASE_URL=.../project_mentor_test` 再次运行全部 pytest | 36 passed；测试库中两个预置项目均被清理（只剩测试自身最后创建的项目）；日常库仍为 `[(1, '日常库哨兵-不可删除')]` |
| 4 | 以 `DATABASE_URL=.../project_mentor` 运行 pytest | exit code 2，收集阶段抛出 `UnsafeTestDatabaseError: 拒绝在非测试数据库上运行自动化测试或清理数据：当前数据库为 'project_mentor'…已终止，未执行任何清理操作。` |
| 5 | 以 `DATABASE_URL=.../project_mentor_dev` 运行 pytest | exit code 2，同样被安全检查拒绝（未连接数据库） |
| 6 | 以 `DATABASE_URL=.../other_db` 运行 pytest | exit code 2，同样被安全检查拒绝（未连接数据库） |
| 7 | 全部拒绝测试后复查日常库 | 日常库项目仍为 `[(1, '日常库哨兵-不可删除')]`，未被删除 |
| 8 | 子进程收集阶段验证（已自动化在 `test_db_safety.py`） | `project_mentor_test` → 正常收集 13 项核心测试（exit 0）；`project_mentor` + `ALLOW_UNSAFE_TEST_DB=1` + `SKIP_DB_SAFETY=1` → 仍 exit 非 0 并报 `UnsafeTestDatabaseError` |

说明：自动化安全测试中用临时目录下名为 `project_mentor.db` 的 SQLite 文件作为「日常库替身」，验证 `_wipe_database()` 拒绝执行且表中哨兵行保留；并用 `settings.database_url` 指向日常 PostgreSQL URL 验证在建立连接前即抛错。这一过程未触碰真实日常库之外的数据。

### 6.4 新增自动化测试清单（backend/tests/test_db_safety.py，共 23 项）

| 用例 | 覆盖点 | 结果 |
|---|---|---|
| `test_safe_postgres_test_database_is_allowed`（3 组参数） | `project_mentor_test`、`*_test` 允许执行 | PASS ×3 |
| `test_daily_or_non_test_postgres_database_is_rejected`（6 组参数） | `project_mentor`、`postgres`、`project_mentor_dev`、`project_mentor_testing`、`project_mentor_test_backup` 等拒绝，并含清晰提示 | PASS ×6 |
| `test_safe_sqlite_test_database_is_allowed`（3 组参数） | `:memory:`、含 test 的独立 SQLite 文件允许 | PASS ×3 |
| `test_non_test_or_unsupported_database_is_rejected`（4 组参数） | 日常命名 SQLite、不支持的数据库类型、空 URL 拒绝 | PASS ×4 |
| `test_sqlite_check_only_inspects_file_name_not_directory` | 目录名含 test 时不能放行 `project_mentor.db` | PASS |
| `test_safe_postgres_database_name_constant_and_parsing` | 常量与 URL 数据库名解析 | PASS |
| `test_wipe_database_refuses_unsafe_targets_without_deleting_rows` | 日常库替身：`_wipe_database()` 抛错且哨兵行保留；日常 PostgreSQL URL 连接前拒绝 | PASS |
| `test_environment_switch_cannot_bypass_safety` | `ALLOW_UNSAFE_TEST_DB` / `SKIP_DB_SAFETY` 无法绕过 | PASS |
| `test_wipe_database_still_works_on_safe_sqlite_database` | 合法测试 SQLite 仍可正常清理 | PASS |
| `test_pytest_collection_accepts_project_mentor_test_database` | 子进程收集：test 库允许 | PASS |
| `test_pytest_collection_refuses_daily_project_mentor_database` | 子进程收集：日常库拒绝且环境变量无法绕过 | PASS |

### 6.5 前端构建

```bash
cd frontend
npm run build
```

实际结果：`tsc -b` 与 `vite build` 通过（`✓ built in 518ms`）。

### 6.6 Docker Compose 验证

| 检查 | 命令 | 实际结果 |
|---|---|---|
| 配置解析（默认端口） | `docker compose --env-file .env.example config --format json` | db `('127.0.0.1','5432',5432)`；api `('127.0.0.1','8000',8000)`；web `('127.0.0.1','5173',5173)` |
| 配置解析（`.env` 覆盖端口） | `docker compose config --format json` | db `('127.0.0.1','55432',5432)`；api `('127.0.0.1','18000',8000)`；web `('127.0.0.1','15173',5173)` |
| 构建与启动 | `docker compose up --build -d` | 三个容器 Up；db healthy；api / web 正常启动 |
| 容器端口发布 | `docker compose ps` | `127.0.0.1:18000->8000`、`127.0.0.1:15173->5173`、`127.0.0.1:55432->5432` |
| 本机监听地址 | `netstat -ano \| grep LISTENING` | 15173 / 18000 / 55432 均仅监听 `127.0.0.1` |
| API 健康检查 | `curl http://127.0.0.1:18000/health` | `{"status":"ok","service":"project-mentor-api"}` |
| 前端访问 | `curl http://127.0.0.1:15173/` | HTTP 200 |

验证说明：本次仅验证了「本机回环地址监听 + 本机可访问」，未从局域网另一台机器做负向访问测试（受环境限制）；端口绑定由 Compose 配置与 `netstat` 双重确认。

## 7. UI 视觉美化回归测试（2026-12-25）

**设计依据**：使用 GitHub 开源 skill UI/UX Pro Max（`nextlevelbuilder/ui-ux-pro-max-skill`）的本地检索脚本生成设计系统建议：App Shell（侧栏 + 工作台）+ Flat Design；主色青绿 `#0D9488` / `#0F766E`、强调色橙色 `#EA580C`、背景 `#F1F8F6`、字体 Inter 及系统中文字体回退。未引入任何新依赖，未改动后端、接口、数据结构、状态管理与业务逻辑。

**修改范围**：`frontend/src/style.css`（重写视觉样式）、`frontend/src/App.tsx`（仅品牌标识、分区修饰类、能力占比条、证据类型 class、表单 aria-label 等展示/无障碍标记）、`frontend/index.html`（meta description）。

| 验证项 | 命令 / 方式 | 实际结果 |
|---|---|---|
| 前端类型检查与构建 | `cd frontend && npm run build` | `tsc -b` 与 `vite build` 通过（`✓ built in 510ms`） |
| 桌面端视觉与布局 | Chrome 1440×1000，载入演示项目数据 | 顶部品牌区 + 状态胶囊；左侧粘性项目侧栏；右侧工作台（项目头、进度、任务、摘要、对话、能力画像、学习计划、复盘）层次清晰；无横向溢出 |
| 移动端响应式 | Chrome 模拟 390×844（mobile/touch） | 单列布局正常；`scrollWidth === innerWidth === 390`，无横向溢出 |
| 控制台检查 | Chrome DevTools console | 无 error / warn |
| 功能回归 1：创建任务 | 浏览器填写任务名/说明并点击「添加任务」 | 任务列表从 3 项变为 4 项，「补充检索评测脚本」出现，进度显示 1/4 |
| 功能回归 2：保存学习证据 | 浏览器选择关联任务、领域「测试验证」、填写说明并保存 | 证据数 4 → 5，首条证据显示对应标签与说明 |
| 功能回归 3：添加学习目标 | 浏览器填写「理解 RAG 评测指标」、领域「AI 应用」并添加 | 进行中目标 2 → 3，列表出现新目标 |
| 功能回归 4：模式切换 | 浏览器切换为 Collaborator | 提示区显示「当前模式不使用 H1–H5 提示阶梯」，模式值 collaborator |
| 功能回归 5：真实 DeepSeek SSE 对话 | 浏览器发送「RRF 检索融合应该怎么实现？」 | 流式返回完成，`本轮帮助等级：H1`，用户/助手气泡各 1 条，无错误；助手回复引用项目上下文 |
| 无障碍与最佳实践 | Chrome DevTools Lighthouse snapshot（desktop） | **Accessibility 100、Best Practices 100**；SEO 80（仅缺 robots.txt，本地单页工具不适用） |

说明：验证结束后已清空演示数据并执行 `docker compose down`；本次未重新执行完整后端 pytest（仅前端展示层修改，后端与测试代码未变）。

## 8. V1.1 升级回归测试（2026-12-25）

测试工作副本：`D:\Personal\Desktop\Claude-work\Project Mentor-v1.1`。V1.0 原始目录与 V1.0 交付包未覆盖。环境同第 1 节；本地 `.env` 端口为 DB 55432 / API 18000 / Web 15173。

### 8.1 后端自动化测试

| 命令 | 实际结果 |
|---|---|
| `cd backend && .venv/Scripts/python.exe -m pytest tests -q`（SQLite 默认隔离临时库） | **52 passed, 214 warnings in 6.18s**（原有 36 项 + 新增 `test_v11_upgrade.py` 16 项） |
| `DATABASE_URL=postgresql+psycopg://mentor:mentor_dev_password@127.0.0.1:55432/project_mentor_test DEEPSEEK_API_KEY=test-key .venv/Scripts/python.exe -m pytest tests -q`（真实 PostgreSQL 测试库） | **52 passed, 214 warnings in 7.92s** |

说明：warnings 为 Python/SQLAlchemy 既有 `datetime.utcnow`、`asyncio` 策略与 TestClient/httpx 弃用提示，不影响功能。测试中模型调用通过 monkeypatch 替换，不消耗真实 API；真实模型行为见 8.3。

### 8.2 新增自动化测试用例（backend/tests/test_v11_upgrade.py，16 项）

| 用例 | 覆盖点 | 结果 |
|---|---|---|
| `test_mode_classification_rules` | 知识问题→mentor；方案比较→collaborator；代码修复→assistant；显式切换；无思路→mentor；继续保持当前模式 | PASS |
| `test_auto_mode_switching_in_one_session_keeps_context` | 同一会话 mentor→collaborator→engineering_assistant→显式回 mentor；meta 字段；各模式系统提示；上下文/历史不丢失；消息落库 8 条 | PASS |
| `test_auto_mode_engineering_intent_does_not_create_evidence` | 工程助手回答不自动生成证据，能力画像为 0 | PASS |
| `test_teaching_pure_logic` | 无思路信号、阶段检测/推进、细节深挖判定、五层教学提示与无思路提示、认知检查点文案 | PASS |
| `test_taobao_agent_overview_first_and_no_idea_scaffold` | 淘宝客服 Agent 无思路：mode=mentor、hint=H3、no_idea_scaffold=true、stage=overview；系统提示包含五层模型/禁止追问工程细节/认知检查点；教学状态落库 | PASS |
| `test_teaching_stage_advance_persists_and_detail_does_not_advance` | 整体阶段问“订单查询需要哪些字段”不推进阶段但深挖提示；明确“进入下一阶段”推进到 business_flow 并持久化；新 Session 仍保留；主动进入技术方案；协作者模式仍带教学阶段背景 | PASS |
| `test_teaching_state_patch_and_validation` | 教学进度 PATCH（阶段、主题、已掌握、疑问、已确认设计）、去重、非法阶段 422、持久化 | PASS |
| `test_knowledge_tree_propose_confirm_edit_and_persist` | AI 建议→4 个 proposed 节点（重复跳过 1、非法类型归一 concept）；未确认不进入已确认上下文；确认/编辑/用户创建（关联任务+文件）；确认后进入上下文；再次建议跳过已存在；跨项目父节点 404、循环 422、越界关联文件 422、删除上移子节点；无效 AI 输出 502 | PASS |
| `test_code_tree_read_search_and_path_guards` | 文件树隐藏 `.env`/`secrets.json`/`node_modules`；读取 app.py；搜索；10 类越界/敏感/不存在路径分别 403/400/404 | PASS |
| `test_code_workspace_disabled_without_authorized_root` | 未配置 `WORKSPACE_ROOT` 时 `configured=false`，读取 503 | PASS |
| `test_code_symlink_escape_rejected` | 符号链接指向授权目录外文件被拒绝（400）且不出现在文件树（本机 Windows 支持创建符号链接，测试实际执行 PASS） | PASS |
| `test_ai_code_proposal_requires_confirmation_apply_and_undo` | AI 建议 pending + diff；确认前磁盘不变；确认后写入；证据仍为空；撤销恢复原文件；重复 apply/undo 返回 409 | PASS |
| `test_code_proposal_reject_conflict_new_file_and_bad_ai_output` | 外部修改后 apply 409 不覆盖；reject；新建文件确认/撤销删除；无效 AI 输出 502；无有效修改 422；敏感/越界路径 403/400；不存在项目 404 | PASS |
| `test_manual_save_backup_and_only_latest_undo` | 手动保存进入记录 source=manual；连续两次修改只能撤销最近一次（旧记录 undo 409），依次撤销恢复原文件；无变化 422 | PASS |
| `test_code_analysis_and_active_file_context_is_safe` | AI 分析只读并带文件内容；敏感路径 403；对话 active_file 注入授权文件内容；敏感 `.env` 注入被拒且不泄露内容 | PASS |
| `test_v11_features_do_not_break_existing_learning_data` | 使用 V1.1 新功能后原证据/画像/学习目标/复盘数据不丢失 | PASS |

原有 `test_core_flow.py`（13 项核心流程 + 23 项数据库安全）与 `test_db_safety.py` 全部保持通过；因 V1.1 自动切换与新增 meta 字段，仅同步调整 `test_core_flow.py` 中 3 处断言/测试消息（H1–H5 阶梯、三模式测试消息、流式错误 meta 断言）。

### 8.3 真实 DeepSeek + Chrome 浏览器端到端验证

启动：`docker compose up --build -d`（V1.1 工作副本，db healthy，api / web Up，`/health` 200，前端 200，端口 127.0.0.1）。授权目录挂载 `./workspace`，临时放入 `demo.py` 与假敏感文件 `.env` 后操作：

1. **欢迎页**：首次打开进入欢迎页（产品定位、4 个特性、创建项目表单）；填写「淘宝客服 Agent」+ 目标并创建 → 自动进入三栏工作台。
2. **三栏布局**：左侧项目导航（概览/任务进度/知识树/项目文件）；中间 AI 对话 + 5 层阶段条 + 自动协作方式标签 + H 等级；右侧代码工作区显示 `demo.py`、`README.md`，**`.env` 未出现在文件树**。
3. **无思路引导（真实模型）**：在 Mentor 会话发送「我不知道淘宝客服 Agent 应该怎么设计」→ meta：mode=mentor、hint=H3、teaching_stage=overview、no_idea_scaffold=true；模型回复先用买家查询订单物流的具体场景，完整讲解「用户发起请求→识别意图→判断下一步→调用工具→执行→返回结果→完成业务处理」，结尾提出理解检查问题，**没有追问数据库字段或接口参数**；教学主题已更新。
4. **自动切换到方案协作（真实模型）**：发送「帮我比较一下 ReAct 和固定 Workflow 两种方案的优缺点，应该怎么选？」→ UI 协作方式自动变为「方案协作（自动判断）」，H1–H5 提示隐藏并提示可自然语言切回导师；模型给出适用场景对比。
5. **知识树（真实模型）**：切到「知识树」点击「生成建议」→ 真实模型生成 9 个层级节点，全部标记「待确认」；点击确认一个节点 → 标记变「已确认」；折叠根节点后可见节点 9→1；重新加载页面后知识节点仍在。
6. **受控代码协作（真实模型）**：点击 `demo.py` 读取内容；输入「为 add 和 subtract 增加整数类型检查，参数不是整数时抛出 TypeError」→ 生成待确认修改建议与统一 diff；**确认前磁盘文件未变化**；点击「确认写入」→ 磁盘与编辑器更新，AI 建议记录显示「已应用」；点击「撤销」→ 提示「已撤销该修改并恢复原内容」，磁盘与编辑器恢复原始 `demo.py`；整个过程学习证据仍为 0。
7. **代码区收起/展开**：点击「收起代码区」→ `workspace-shell code-collapsed`，右栏移除、对话区扩展；点击「展开代码区」恢复。
8. **学习管理页面**：顶部导航依次切换「学习证据」（六领域画像卡片、记录证据表单）、「学习计划」（目标表单）、「成长复盘」（生成复盘草案按钮）、「欢迎」（已有项目显示「进入我的项目（1）」并可返回工作台），均正常。
9. **移动端**：390×844 模拟下工作台单列显示，`scrollWidth === innerWidth === 390`，无横向溢出。
10. **无障碍/控制台**：Lighthouse snapshot（1500×1000 工作台）：**Accessibility 100、Best Practices 100**（SEO 80 仅缺 robots.txt）；浏览器控制台无 error / warn。

### 8.4 Docker Compose 与构建

| 检查 | 实际结果 |
|---|---|
| `cd frontend && npm run build` | `tsc -b` 与 `vite build` 通过（`✓ built in 312ms`；CSS 30.54 kB、JS 188.78 kB） |
| `docker compose up --build -d`（V1.1） | 三容器 Up；db healthy；api / web 正常启动 |
| `GET http://127.0.0.1:18000/health` | `{"status":"ok","service":"project-mentor-api"}` |
| `GET http://127.0.0.1:15173/` | HTTP 200 |
| `GET /api/code/tree` | `configured=true, root_name="workspace"`（默认容器挂载正常） |
| `docker compose config` / 端口 | 仅 `127.0.0.1` 绑定（沿用 V1.0 验收修复配置，环境变量覆盖仍生效） |

### 8.5 数据库升级兼容性实测（V1.0 → V1.1）

1. 使用 V1.0 工作副本的旧数据库（仅 7 张表：evidence_records、learning_goals、messages、projects、reviews、sessions、tasks），写入旧项目「旧版数据-迁移验证」、旧任务、旧证据。
2. 启动 V1.1 后端连接该旧库：`GET /api/projects` 返回旧项目；`GET /api/projects/{id}/teaching-state` 自动返回默认第 1 层状态；`GET /knowledge` 返回空列表；`GET /evidence` 返回旧证据。
3. 检查表清单：新增 `code_change_proposals`、`knowledge_nodes`、`project_teaching_states`（共 10 张表）；旧项目/任务/证据行完整保留。
4. 结论：V1.1 属于**仅新增表**的平滑升级，不修改、不删除 V1.0 表与数据。

### 8.6 V1.1 未执行 / 未覆盖项（如实说明）

| 项目 | 状态 |
|---|---|
| 对话历史恢复 UI/接口 | 未实现（V1.1 任务未要求）；重新进入项目仍创建新 Session；记录在 OPEN_ISSUES |
| 真实模型多轮完整跑完五层教学全流程（1→5） | 未自动化；已做无思路整体引导、自动切换、知识树、代码建议的真实调用抽查 |
| 真实模型 20 条回归场景全量人工打分 | 未执行 |
| 终端命令执行 / 自动运行项目 / 自动改代码 | 明确不在 V1.1 范围（受控写入需用户确认） |
| 多用户、从局域网另一机器负向访问端口测试 | 仍不在本机单用户范围（端口仅 127.0.0.1 由配置与 netstat 验证） |
| 超 300KB 文件、二进制文件、超 24000 字符 AI 修改 | 明确拒绝并返回 413/415，未做大文件性能测试 |
