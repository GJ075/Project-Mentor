# PROJECT_STATUS — Project Mentor V1.2

更新日期：2026-12-25
版本：V1.2（V1.0、V1.1 基线保留；V1.0/V1.1 目录与 ZIP 未覆盖）

## V1.2 当前状态（2026-12-25）

**V1.2 界面与交互升级已全部实现并完成真实运行验证；V1.1 功能与测试保持通过。**

- 工作副本：`D:\Personal\Desktop\Claude-work\Project Mentor-v1.2\`（从 V1.1 复制，独立工作副本）。
- 交付包：`project-mentor-v1.2.zip`（不包含 `.env` / API Key / `.venv` / `node_modules` / `dist` / 数据库 / 缓存）。
- 设计文档：`V1.2_CURRENT_STATE.md`、`V1.2_UI_DESIGN.md`、`docs/V1.2_交付说明.md`、`screenshots/`。

| 任务书模块 | 实现内容 | 验证 |
|---|---|---|
| 紧凑顶栏与三栏 IDE | 48px 顶栏；左树形导航可收起为 48px 图标栏；中 AI 对话；右代码工作区可收起；分隔线可拖拽/键盘调整；布局 `localStorage.pm12_layout` 记忆；左/中/右独立滚动；1440×900 下默认 280 / 自适应 / 590 | 浏览器实测：键盘调宽 280→312、620→652；收起左栏刷新后保持；收起代码区刷新后保持且对话框自动填满；1440 无横向溢出 |
| 左侧导航 | 项目切换与内联新建；当前项目概览/任务进度/项目知识树/项目文件；学习管理三页入口；代码目录与权限设置；项目概览面板直接位于「当前项目」组下方 | 浏览器逐项点击验证：任务新增、知识树空态、文件列表、设置三块内容 |
| 中间 AI 对话（唯一入口） | 项目条 + 模式标签；五层阶段步进（新文案）+ 主题/下一步；上下文标签（当前文件、已选 N 行，可取消）；待确认/直接修改横幅；流式回答；快捷提示；Enter 发送 / Shift+Enter 换行 | 真实 DeepSeek：无思路 → 导师引导 H3 业务链路；工程助手 3 文件方案；直接修改安全自动应用；高风险删除待确认并拒绝 |
| 右侧代码工作区 | 文件树（折叠/过滤/全文搜索/收起）；CodeMirror 6 编辑器（行号、高亮、查找面板、Tab 缩进）；多标签与状态保留；未保存圆点与「未保存」标记；保存（写盘 + 可撤销记录）、撤销保存；修改记录；**无 AI 输入框** | 浏览器实测：打开 main.py 显示 21 行与语法高亮；编辑出现圆点/未保存；保存写盘；撤销恢复；过滤 `intent` 仅剩 intent.py；搜索 `query_order` 3 条结果；查找面板打开；文件树收起/展开 |
| AI 修改按需显示 | 默认 `pending`，确认前不写盘；右侧 352px 抽屉：修改目的、用户请求、风险与依赖、文件数/±行、逐文件展开（动作、增删行、需确认、说明、风险、生成代码、复制、统一 Diff）、全部展开/折叠、确认应用全部/拒绝方案；已应用可查看 Diff 与撤销 | 真实模型生成 3 文件方案（+22 −2）：确认前磁盘 grep 0；应用后 3 文件写入，编辑器刷新；撤销后全部恢复（grep 0）；拒绝删除方案后文件仍在 |
| AI 直接修改 | 按项目开关（默认关），持久化；低风险阈值：≤3 文件、无删除、≤150 变更行、无受限路径；高风险整批待确认 | 开启后 1 文件 +5 −2 自动应用（横幅「已直接修改 1 个文件 · 查看 Diff · 撤销」），编辑器刷新，撤销恢复；开启状态下删除请求仍为「待确认 · 含高风险」且需确认 |
| 多文件 Diff Review | 头部文件数/新增/删除统计；逐文件展开折叠；`+` 绿底 `-` 红底 hunk 灰蓝文件头加粗；每文件动作/增删/需确认徽标；依赖关系作为风险列表展示 | 真实批次 3 文件：Diff 18 行（可见首文件 +12）；逐文件统计正确（+12 −0、+4 −1、+6 −1） |
| 欢迎页 | 两列布局、三条价值、成长原则、创建表单、本地工作目录授权、已有项目「进入我的项目（N）」 | 真实首次流程：填写名称/目标，勾选确认后「授权目录」显示已授权 `/workspace`，创建后进入三栏工作台 |
| 学习管理页面 | 证据与画像、学习计划、成长复盘独立页面，统一 IDE 风格；保留全部 V1.1 接口与规则 | 记录独立证据 → 证据列表 1 条、编码实现能力 1 / 独立 100%；新增学习目标成功；真实 DeepSeek 生成复盘草案并确认保存 1 条；AI 修改后证据数仍为 0（未被自动计入） |
| 安全与回归 | 授权目录、路径穿越、绝对路径、符号链接、敏感文件、原子写入、预校验回滚、撤销冲突 409、测试库隔离保护 | 运行中 API：`.env` 403、`../.env` 400、`../../etc/passwd` 400、README 200、文件树不含 `.env`；自动化测试含上述安全用例全通过 |

**回归结果摘要：** 后端 pytest 在 SQLite 与真实 PostgreSQL（`project_mentor_test`）均为 **59 passed**；前端 `tsc -b && vite build` 通过；Docker Compose 三容器 Up（db healthy），端口 127.0.0.1:18000 / 55432 / 15173；真实 DeepSeek + Chrome 浏览器 E2E 全流程通过；Lighthouse（desktop snapshot）Accessibility 100 / Best Practices 100；平板 900px 与手机 390px 均无横向溢出；控制台 0 错误/警告。详见 [TEST_REPORT.md](TEST_REPORT.md) 第 9 节。

**V1.2 明确未实现：** 对话历史恢复仍为后续候选；无终端执行/自动运行项目；真实模型端到端为人工浏览器验证而非 CI 自动化脚本；其余见 [OPEN_ISSUES.md](OPEN_ISSUES.md)。

---

# PROJECT_STATUS — Project Mentor V1.1（历史记录）

更新日期：2026-12-25
版本：V1.1（V1.0 稳定基线保留，原始 `Project Mentor` 目录与 V1.0 ZIP 未覆盖）

## V1.1 升级状态（2026-12-25）

**五个产品升级模块已全部实现，并完成真实回归验证；V1.0 原有功能保持可用。**

- 开发基线：`D:\Personal\Desktop\Claude-work\Project Mentor-v1.1\`（从 V1.0 验收修复版复制，独立工作副本）。
- 交付包：`project-mentor-v1.1.zip`；原有 V1.0 交付包 `Project Mentor/project-mentor-v1.0.zip` 未改动。

| 模块 | 实现内容 | 验证 |
|---|---|---|
| 一、自动协作方式 | 单一 Orchestrator 按每轮意图自动选择 Mentor / Collaborator / Engineering Assistant；同会话动态切换；自然语言纠正；session.mode 自动更新；SSE meta 返回 mode 等元数据；工程助手不自动生成学习证据 | 16 项新测试中模式相关用例通过；真实 DeepSeek 浏览器实测 Mentor（H3、无思路引导）→ Collaborator 自动切换 |
| 二、五层教学流程 | 项目全景→核心业务链路→系统模块→技术方案→工程实现；无思路时先讲整体业务场景与链路，不追问字段/参数/代码；阶段自适应与细节深挖不误推进；认知检查点提示；教学进度持久化（新增 `project_teaching_states`） | 纯函数单测 + API 集成测试；真实 DeepSeek「我不知道淘宝客服 Agent 应该怎么设计」输出完整业务场景链路并以检查问题结尾，meta 显示 H3/overview |
| 三、三栏工作台与知识树 | 左：项目导航（概览/任务/知识树/文件）；中：AI 对话（主题、阶段、自动协作、待确认修改提示）；右：可收起代码工作区；知识树支持 AI 建议（待确认）、用户确认、编辑、关联任务/文件、删除、展开折叠、持久化（新增 `knowledge_nodes`） | 后端测试 + 浏览器实测（真实模型生成 9 个待确认节点、确认、折叠、刷新后仍在） |
| 四、受控代码协作 | 显式授权目录（WORKSPACE_ROOT / Compose 挂载 WORKSPACE_DIR）；文件树/读取/搜索；AI 分析；AI 修改建议（统一 diff，pending）；用户确认后原子写入；原内容备份与撤销（仅最近一次）；手动编辑保存同样记录可撤销；路径穿越/符号链接/敏感文件防护（新增 `code_change_proposals`） | 后端安全与流程测试全部通过（含符号链接测试）；真实模型生成修改建议→确认前磁盘未变→确认写入→撤销恢复原文件 |
| 五、学习管理与欢迎页 | 学习证据与能力画像 / 学习计划 / 成长复盘拆分为独立页面；欢迎页含产品定位、四个特性、创建第一个项目/了解 Project Mentor；已有项目可返回工作台 | 浏览器实测五视图切换正常；原有学习数据接口测试保持通过 |

**回归结果摘要：** 后端 pytest 在 SQLite 与真实 PostgreSQL（`project_mentor_test`）均为 **52 passed**；前端 `tsc -b && vite build` 通过；Docker Compose 三容器 Up（db healthy）、API health 200、前端 200、端口仅 127.0.0.1；Lighthouse Accessibility 100 / Best Practices 100、控制台无错误；移动端 390px 无横向溢出；V1.0 旧库升级实测新增 3 张表且旧项目/任务/证据完整保留。详见 [TEST_REPORT.md](TEST_REPORT.md) 第 8 节。

**V1.1 明确未实现：** 对话历史恢复（历史 Session 列表/恢复/切换）仍为后续候选，重新进入项目仍创建新 Session；其余已知限制见 [OPEN_ISSUES.md](OPEN_ISSUES.md)。

---

## V1.0 历史状态（保留）

## UI 美化状态（2026-12-25）

- **视觉方案**：参考 GitHub 开源 skill UI/UX Pro Max 的 Flat Design / App Shell 建议——青绿主色（#0D9488 / #0F766E）、橙色强调、清晰的侧栏项目列表 + 工作台卡片布局、Inter/系统无衬线字体。
- **修改范围**：仅 `frontend/src/style.css`、`frontend/src/App.tsx` 的展示与无障碍标记、`frontend/index.html`；未改后端、API、数据库、状态管理或任何业务逻辑，现有文本标签与交互流程保持不变。
- **验证**：`npm run build` 通过；Chrome 桌面 1440×1000、移动 390×844 无横向溢出且控制台无错误；新增任务、保存证据、添加学习目标、切换模式、真实 DeepSeek SSE 对话回归通过；Lighthouse snapshot Accessibility 100、Best Practices 100。

## 验收修复状态（2026-12-25，安全修复）

**验收阶段发现的两个安全问题已修复，并完成真实回归验证。**

- **Docker 端口暴露**：`docker-compose.yml` 中 api / web 端口均显式绑定 `127.0.0.1`（db 原本已绑定），保留 `API_PORT` / `WEB_PORT` / `DB_PORT` 覆盖能力，默认端口 8000 / 5173 / 5432 不变。`docker compose config`、`docker compose up --build -d`、容器端口发布、`netstat` 监听地址、本机浏览器访问均验证通过。
- **自动化测试隔离**：新增 `backend/tests/db_safety.py` 与 `backend/tests/test_db_safety.py`（23 项测试），强制要求 PostgreSQL 测试库为 `project_mentor_test` 或 `*_test`（SQLite 为内存库或文件名含 `test` 的独立文件）；`test_core_flow.py` 在收集阶段和清理/写入前双重校验；日常库 `project_mentor`、`project_mentor_dev`、`other_db` 实测均被拒绝（exit code 2）且日常库哨兵数据完好；`project_mentor_test` 上 36 项测试全部通过且只清理测试库。
- **测试库初始化**：全新 Docker 数据卷会通过 `docker/postgres/init/01_create_test_database.sql` 自动创建 `project_mentor_test`；已有数据卷的手动创建命令已写入 README。
- **文档**：README、TEST_REPORT、OPEN_ISSUES、CHANGELOG 已同步更新。对话历史恢复已记录为 V1.1 候选，本次未实现。
- **工作副本**：修复在独立目录 `D:\Personal\Desktop\Claude-work\Project Mentor-fix` 完成，原始 `Project Mentor` 目录与原始交付包未被覆盖。

## 总体状态

**已完成（阶段一至阶段八）并通过真实验证；验收阶段两项安全问题已修复并验证通过。**

- 后端核心流程 13 项 pytest 测试在 SQLite 与真实 PostgreSQL（Docker）上均全部通过；验收修复后总计 36 项（原有 13 项 + 新增 23 项数据库安全测试）同样全部通过。
- 前端 TypeScript 检查与生产构建通过。
- Docker Compose 三容器（db / api / web）构建并启动成功，健康检查与前端访问正常。
- 真实 DeepSeek API 非流式与 SSE 流式调用成功，H1 / H2 / H5 行为与落库等级正确。
- Chrome 浏览器端到端操作验证通过（建项目、建任务、改状态/摘要、三模式对话、提示升级、证据与画像、学习目标、复盘草案/编辑/确认/历史）。
- Windows 原生后端启动入口 `backend/run.py` 验证通过。

## 阶段完成情况

| 阶段 | 内容 | 实现 | 真实验证 |
|---|---|---|---|
| 一 | 项目与任务管理（项目 CRUD、状态、任务、进度、摘要） | 完成 | 后端测试 + 浏览器 E2E |
| 二 | 单一 Orchestrator 与 DeepSeek 接入（非流式、超时、错误处理） | 完成 | 后端测试 + 真实 DeepSeek 调用 |
| 三 | SSE 流式对话（会话、历史、delta/done/error、消息落库、最近 10 条上下文） | 完成（增加 meta/warning 事件） | 后端测试 + 真实 DeepSeek SSE + 浏览器 E2E |
| 四 | 三种工作模式（Mentor / Collaborator / Engineering Assistant，会话保存模式） | 完成 | 后端测试 + 浏览器 E2E（真实模型） |
| 五 | H1–H5 自适应帮助（默认 H1、逐级升级、直接 H5、原理 H3、保存等级、前端显示与快捷操作） | 完成（增加 H1–H3 长代码块检测提醒） | 后端测试 + 真实 DeepSeek H1→H2→H5 + 浏览器 E2E |
| 六 | 学习证据与能力画像（六领域、三类证据、关联任务、提示等级、汇总统计、前端） | 完成（第六领域修正为 AI 应用，历史 `learning_decision` 兼容归并） | 后端测试（含历史数据兼容）+ 浏览器 E2E |
| 七 | 学习计划与成长复盘（学习目标、复盘草案、编辑确认、历史复盘） | 完成 | 后端测试 + 真实 DeepSeek 草案 + 浏览器 E2E |
| 八 | 测试、部署与使用说明 | 完成 | 见 TEST_REPORT.md |

## 与交接材料记录的差异（以实际源码为准）

交接材料描述与实际 stage7 源码包的差异，以及本次补齐情况：

| 交接材料描述 | 实际源码包 | 处理 |
|---|---|---|
| 存在 `backend/tests/test_core_flow.py` | 不存在 | 新增完整测试文件（13 项测试） |
| 存在 `backend/requirements-dev.txt` | 不存在 | 新增（pytest、aiosqlite） |
| README 含阶段七说明 | README 只写到阶段六，且缺少部署/安全边界 | 重写完整 README |
| README 称"尚未完成真实环境验证" | 属实，仅做过静态检查 | 本次完成真实运行验证 |
| 项目在 `project-mentor-v1/` | Downloads 下已有解压目录与 `project-mentor-v1-stage7.zip`（内容一致） | 工作副本位于 `Claude-work/Project Mentor/`，原 Downloads 目录保持不动 |
| 能力领域为六个（设计文档第六个是 AI 应用） | 代码第六个是 `learning_decision`（学习与技术决策） | 写入只允许 `ai_application`；读取旧数据时归并，不丢历史证据 |
| 项目未在交接材料中列出的前端口 | — | 前端 `App.tsx` 头部仍显示"阶段 3" | 更新为 V1.0 |

## 本次实际修复的代码问题

1. `orchestrator.py`：提示词中 `"\\n\\n"` 为字面量反斜杠 n，改为真实换行；移除"后续阶段接入"的过期提示。
2. `style.css`：两处字面量 `\n` 破坏 CSS 解析，改为真实换行。
3. `frontend`：缺少 `src/vite-env.d.ts` 导致 `tsc -b` 报 `ImportMeta.env` 不存在而构建失败，已补。
4. `orchestrator.py`：前端快捷语「我还不理解，请再给我一点提示。」未命中「再提示一点」关键词，H1 无法升 H2，已扩大并收紧关键词规则。
5. `main.py`：流式接口原先在会话不存在/未配置 Key 时仍返回 200 流，改为返回 404 / 503 JSON；流内 `HTTPException` 保留安全提示信息；记录服务端异常日志。
6. `main.py`：项目/学习目标/复盘的空字符串与 null 更新校验补全。
7. `deepseek.py` 既有实现复核通过（密钥只在服务端使用，错误信息已脱敏）。

## 尚未解决 / 未验证

见 [OPEN_ISSUES.md](OPEN_ISSUES.md)。

## 过度复杂化检查

未新增任何超出 V1 范围的表、Agent、队列、向量库、迁移框架或工作流。新增内容仅为：领域标识修正、提示词/样式修复、SSE 元数据与错误处理、H1–H3 代码块检测、上下文补充（当前任务 + 近期证据）、摘要编辑 UI、测试、文档、`run.py` 启动入口。
