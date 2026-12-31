# 工作台页面规范（Workspace Pages）

> 当前工作台是 Next.js 应用 `apps/workspace/`，运行于 `http://127.0.0.1:5173/`。
> 独立公开博客位于 `apps/blog/`（`:5175`，Sprint 1 冻结），VitePress 私人内容站位于
> `apps/workspace/.vitepress/`（`:5174`，Sprint 1 冻结）。

## 核心 5 入口导航架构（Sprint 1）

主侧栏（桌面端与移动端抽屉完全一致）精简为 5 项核心入口，计数与展示全部基于 Persona SQLite 运行数据：

| 序号 | 侧栏入口 | 主路由 | 核心内容 | 高亮匹配路由 |
| --- | --- | --- | --- | --- |
| 1 | **今日** | `/` | **方案 B 三轮（温润鼠尾草 + 180px 左栏「对话」分区 + 多会话历史搜索/归档弹窗 + 1440×900 右侧栏零裁切）**：左栏（`180px`，四段「日常核心 / 对话（最近 4–5 条 + 搜索/新建/重命名/归档与历史弹窗）/ 活跃项目 / 设备」+ 底部沉底「在线 + 系统」单行）与顶栏（`42px`）完全同色一体化外壳（`#F2EDE4` / `#191816`）+ 中间圆角主画布（`border-radius: 10px`，`TodayAgentCanvas` 独占 C 位，顶栏轻量展示当前会话标题、历史入口与 `+ 新对话`，消费顶层单一 `WorkspaceChatProvider` 按 `conversationId` 隔离的 `syncStateMap` 与四态 `ChatActionCards`，已归档会话自动切只读并提供一键「恢复对话」）+ 右侧可一键收起/展开的「今日紧凑上下文栏」（`324px`，收纳快速新建待办、今日待办、迷你日历与今日日程、底部可折叠「每日总结」与「待跟进 / Orca 摘要」双卡，`1440×900` 与 `1366×768` 下 Orca 汇总行与提示底沿零裁切） | `/`、`/focus` |
| 2 | **计划** | `/plan` | 页内 Tab 切换：项目（`projects`）/ 行动（`actions`）/ 等待中（`waiting`）/ 已完成（`done`）；支持 `/plan?project=<id>` 按活跃项目筛选待办与「全部项目」一键清除，以及 `/plan?tab=projects&new=1` 快捷新建项目；侧栏徽标实时显示 SQLite 待处理待办数 | `/plan`、`/projects`、`/actions`、`/waiting`、`/archive` |
| 3 | **日历** | `/calendar` | 纯 Persona SQLite 日程（月/周/日视图、事件 CRUD、周重复、标签管理、搜索过滤）；不再混入只读 Obsidian 待办 | `/calendar` |
| 4 | **复盘与记忆** | `/ai/review` | 侧栏直达 `/ai/review`（有待审记忆提案时显示角标计数）；页内顶栏切换：对话（`/ai`，消费全局 `WorkspaceChatProvider`）/ 记忆与提案（`/ai/memory`）/ 晚间复盘（`/ai/review`、`/review`） | `/ai`、`/ai/memory`、`/ai/review`、`/review` |
| 5 | **系统** | `/system` | 沉底单行左侧为 `24×24px` 个人头像按钮（右下角叠 `7×7px` 在线/离线状态圆点，点击展开极简向上菜单支持更换头像与恢复默认），右侧为 `系统` 设置入口；页内 Tab 切换：运行总览与精简单行事实拓扑（`overview`，含 `#client-downloads` 客户端下载区）/ 模型连接（`models`）/ 外观与服务（`settings`，含 `#mobile-pairing` 本地二维码配对区） | `/system`、`/tools`、`/ai/models`、`/ai/settings` |

## 变更前 vs 变更后对照表（Sprint 1）

### 1. 侧栏与路由对照

| 变更前（基线 `1ccc1b3`） | 变更后（`feat/sprint1-workspace-simplify`） | 兼容 / 冻结策略 |
| --- | --- | --- |
| 侧栏 14 项入口 + 固定入口区块 | 精简为 5 项核心入口（`今日` / `计划` / `日历` / `复盘与记忆` / `系统`） | 桌面端与移动端 `MobileWorkspaceNav` 共用同一组件，体验一致 |
| `/`（依赖 `todos.json` / `projects.json` + 知识卡片 + 重复快捷入口） | `/`（方案 A 弹性整屏网格：纯 SQLite 待办/日程/项目 + 生活 A 收口三件套「今日随手记 / 每日总结 / 待跟进」，移除重复 `HomeQuickActions`） | 彻底解除对静态 `todos.json`/`projects.json` 依赖，消除 1080p 底部留白 |
| `/projects`（运行项目 + Markdown 项目双栏） | `/plan?tab=projects`（纯 SQLite 运行项目） | `/projects` 路由保留，直接渲染 `PlanWorkspacePage(initialTab="projects")` |
| `/actions`（运行行动 + Obsidian 待办双栏） | `/plan?tab=actions`（纯 SQLite 运行行动） | `/actions` 路由保留，直接渲染 `PlanWorkspacePage(initialTab="actions")` |
| `/waiting`（等待中独立页） | `/plan?tab=waiting`（纯 SQLite 等待队列） | `/waiting` 路由保留，直接渲染 `PlanWorkspacePage(initialTab="waiting")` |
| `/archive`（运行记录 + 同步资料双栏归档） | `/plan?tab=done`（纯 SQLite 已完成待办 + 已结束项目） | `/archive` 路由保留，直接渲染 `PlanWorkspacePage(initialTab="done")` |
| `/calendar`（SQLite 日程 + 只读 Obsidian 待办投影） | `/calendar`（纯 Persona SQLite 日程） | 移除只读 `todos.json` 投影，支持多日全天事件精确展示与跨午夜刷新 |
| `/ai`（对话 + 右侧常驻调参栏） | `/ai`（单栏专注对话，调参折叠至「对话参数」二级抽屉） | 保留全部 `temperature`/`topP`/`maxTokens`/`historyLimit`/记忆开关参数 |
| `/ai/memory`（记忆与提案） | `/ai/memory`（归入「复盘与记忆」二级标签） | 路由与提案审核、来源审阅 API 契约保持不变 |
| 无独立每日复盘路由（散落在首页与工具页） | `/ai/review` 与 `/review`（归入「复盘与记忆」二级标签） | 复用 `DailySummaryPanel`，首页 `#daily-note` 同步保留 |
| `/tools` + `/ai/models` + `/ai/settings`（分散三处） | `/system`（一屏多端口拓扑 + 失败任务重试 + 模型连接 + 外观与服务） | `/tools`、`/ai/models`、`/ai/settings` 均保留，直达 `SystemWorkspacePage` 对应 Tab |
| `/focus`（侧栏一级入口） | 保留直达路由 `/focus`，入口收敛至 `今日` 焦点区、`计划` 页与 `系统` 页 | 仍通过 Working State S1 审计 API 读写，不删除代码 |
| `/knowledge`、`/inbox`、`/tags`（侧栏入口） | **冻结**：从主侧栏移出，底层代码与直达路由保留不删 | 仍在「系统」页提供 VitePress（`:5174`）入口 |
| `/blog`（侧栏「博客发布」）与 `:5175` 公开博客 | **冻结**：从主侧栏移出，底层代码、loopback API 与 `:5175` 独立站保留不删 | 仍在「系统」页提供公开博客（`:5175`）状态入口 |

### 2. 关键组件与数据口径对照

| 领域 / 缺陷编号 | 变更前 | 变更后 |
| --- | --- | --- |
| 运行列表拉取（`P1-01`） | `runtimeWorkApi.ts` 单次写死 `limit=100&offset=0`，超过 100 条静默截断 | `fetchAllRuntimePages` 按 `offset` 循环分页拉取直至取满 `total`（兼容旧响应无 `total` 回退），支持 `status`/`topic`/`projectId`/`dueAfter`/`dueBefore` 筛选并展示准确总数 |
| 侧栏待办计数（`P1-02`） | `WorkspaceSidebar.tsx` 读取 `todos.json` 静态待办，增改后不刷新 | 统一改为 Persona SQLite `runtimeTodos`，所有写操作触发 `RUNTIME_WORK_CHANGED_EVENT` 实时刷新侧栏计数 |
| 日历全天结束日与时区（`P1-03`） | `WorkspaceOverview.tsx` 对全天 exclusive `endDate` 拼 `T23:59:59` 并与 `toISOString()` 比较，结束日多算一天且存在 UTC 偏移 | 引入 `dateUtils.ts`（`getInclusiveAllDayEndDate`、`isCalendarEventUpcoming`、`isCalendarEventOnLocalDate`、`toLocalDateKey`），严格区分全天 exclusive 边界与本地日期 |
| 长标题状态切换/等待原因（`P1-04`） | `RuntimeTodosPanel.tsx` 拼接 500 字标题导致 `reason` 超过 500 字被后端 400 拒绝 | 引入 `buildTodoStatusReason` / `buildTodoProjectReason` / `buildProjectStatusReason` 安全截断自动生成原因；用户填写的等待原因原样完整保留（支持满 500 字不丢失） |
| 跨午夜日期刷新（`P1-05`） | `WorkspaceOverview.tsx`、`TodayFocus.tsx`、`CalendarWorkspace.tsx` 仅挂载时读一次 `new Date()` | 新增 `useLocalNow` Hook：本地午夜定时器 + `visibilitychange`/`focus` 跨日检测，跨 00:00 自动更新日期并重拉数据 |
| 系统多端口健康拓扑 | `/tools` 仅显示 4 项基础指标，未整合模型/设置与多端口状态 | `SystemWorkspacePage` + `systemStatus.ts` 一屏展示 Workspace、Persona API、SQLite、LLM/Hermes、Telegram、定时调度器与后台队列，精准对接 `/api/status` 扩展字段（`runtime`/`llm`/`telegram`/`schedulers`/`queues`）且兼容旧响应优雅降级 |

## 紧凑排版与首页方案 A 弹性整屏规范（Sprint 1 二轮 & 三轮精修）

### 1. 排版与间距基线

| 元素 | 规范值 | 说明 |
| --- | --- | --- |
| 页面主标题 `h1` | `19px` / `line-height: 1.2` / `font-weight: 600` | 取消巨幅 hero 标题与冗余 eyebrow |
| 模块 / 卡片标题 | `13.5–14px` / `font-weight: 600` | 仅保留名词 + 计数 / 必要操作 |
| 正文与列表项 | `12.5–13px` / `line-height: 1.45–1.55` | 单行截断或 2 行截断，避免撑高卡片 |
| 时间 / 标签 / 辅助元数据 | `11–11.5px` | 柔和浅灰，降低视觉噪音 |
| 框架与间距 | 顶栏 `44px`，左右栏 `200px / 310px`，首页中间栏内边距 `12px 18px 14px`，网格 gap `10px`，卡片内边距 `10–12px` | 细边框 + 轻量浅底色，去除厚重阴影与多层卡片嵌套 |

### 2. 首页 `/` 方案 A 弹性网格与生活 A 收口三件套

桌面端（`@media (min-width: 1181px) and (min-height: 680px)`）通过 `.today-home-frame` 使 `.today-dashboard` 采用三行弹性 CSS Grid（`grid-template-rows: auto minmax(0, 1.2fr) minmax(0, 1fr)`），每张卡片及内部列表均设置 `min-height: 0` 与局部轻滚动（`overflow-y: auto`）；移动端/窄屏自动回退为纵向堆叠布局。

- **顶部区（`auto`，`66px`）**：单行抬头（日期 + SQLite 实时统计 + 计划/日历/刷新）+ 快速新建待办与 `TodayFocus` 专注条并排。
- **上半工作 B 主区（`1.2fr` ≈ 54.5%，3 列等宽）**：
  1. **今日待办**：纯 SQLite `status === "open"`，支持行内勾选完成与页内新建，超出局部轻滚动。
  2. **日程**：纯 Persona SQLite 日程，月历固定在上，下方近期日程区弹性伸展并局部轻滚动。
  3. **活跃项目**：纯 SQLite `status === "active"`，展示项目进度条与待办完成比，超出局部轻滚动。
- **下半生活 A 收口区（`1fr` ≈ 45.5%，3 列等宽；移除重复 `HomeQuickActions`）**：
  1. **今日随手记（`TodayCapturesCard`）**：对接 `GET /api/captures?limit=20&offset=0` 展示最近 Telegram / 网页捕获（`note` / `idea` / `journal`，含来源标记与本地时间）；内联提供类型选择 +「快速记一笔」输入框，回车或点击提交调用 `POST /api/captures`（入参 `{ type, text }`），成功后清空输入并即时刷新列表；离线或异常返回时降级展示简洁提示，绝不白屏。
  2. **每日总结（`DailySummaryPanel compact`）**：紧凑卡片头（日期徽标 + `/ai/review` 复盘跳转）+ 单行日期/生成/归档控制条 + 最近日期快速切换 + 弹性铺满的摘要正文轻滚动区。
  3. **待跟进（`TodayFollowUpCard`）**：卡片内默认分为两个独立轻滚动分区，并经由预留 `extraSlot` 按需挂载 Orca 层级 2 只读摘要分区，确保低高度视口下分区同时可见且整页 `overflowY = 0`：
     - **等待中任务**：消费纯 SQLite `runtimeTodos` 中 `status === "waiting"` 条目，展示标题与等待原因，点击跳 `/plan?tab=waiting`；
     - **待审记忆提案**：对接 `GET /api/memory/proposals?status=pending&limit=20&offset=0`，展示待审计数与前几条摘要，点击直达 `/ai/memory` 审核，离线/空态优雅降级；
     - **Orca 只读摘要（`TodayOrcaFollowUpSection`，层级 2）**：对接 `GET /api/orca/snapshot`，仅在 `configured === true`、`snapshot !== null` 且（`items.length > 0` 或 `summary.activeWorkers > 0`）时渲染；分区头展示 `Orca` + 待确认数（`needsYou > 0` 轻高亮 `待确认 N`）+ 运行中概况（`进行中 M` / `运行中 W`）+ 过期轻标签（`stale === true` 显示 `已过期`）；列表按 `status === "needs_you"` / `needsDecision === true` 优先、其余按 `updatedAt` 降序单行紧凑截断（`机器人名 · 标题 · 状态标签`），内部轻滚动；底部仅保留只读轻提示 `操作请前往 Orca`，严禁任何伪操作按钮或误导点击。未启用、`404`、离线、`configured === false`、`snapshot === null` 或无开放项且无运行 worker 时完全隐藏不占位、绝不报错。

### 3. Orca 层级 2 只读接口契约与降级策略（`GET /api/orca/snapshot`）

工作台通过 `apps/workspace/src/features/orca/orcaSnapshotApi.ts` 复用 `personaUrl("/api/orca/snapshot")` 以 `cache: "no-store"` 只读拉取 Orca 摘要，前端执行防御性归一化 `normalizeOrcaSnapshotResponse(raw)` 与优先级排序 `sortOrcaItems(items)`：

| 状态 / 场景 | 首页 `/`「待跟进」表现 | 「系统」页 `/system`「Orca 同步」表现 | 安全与红线 |
| --- | --- | --- | --- |
| 正常有效（`configured: true`, `stale: false`, 有开放项或运行 worker） | 通过 `extraSlot` 渲染只读 Orca 分区，`needs_you` / `needsDecision` 优先排序，底角轻提示 `操作请前往 Orca` | 徽标 `已接入`（`tone-ok`），显示最近同步时间（`receivedAt`/`generatedAt`）、`botsTotal` 个机器人 / `itemsOpen` 项开放、待确认/运行中计数 | 零按钮/零链接，不展示 `sourceHost`、token、密钥或内网路径 |
| 快照过期（`configured: true`, `stale: true`, `snapshot !== null`） | 若有开放项或运行 worker 仍渲染，分区头增加轻标签 `已过期` | 徽标 `数据已过期`（`tone-warn`），附最近同步时间与等待重新上报提示，不影响系统总态 | 不报致命错误，不弹红条 |
| 正常但空闲（`items.length === 0` 且 `activeWorkers === 0`） | 完全隐藏不占位，保持原两分区布局 | 正常展示 `已接入`（或 `数据已过期`）与计数摘要 | 零布局抖动 |
| 降级态（`404`、网络离线、非 2xx、非 JSON、`configured: false`、`snapshot: null`、脏数据） | 完全隐藏不占位，不报 console/page error，不弹错误条 | 徽标 `未启用`（`tone-unknown`）与轻提示，绝不白屏 | 强防御静默降级 |

### 4. 多视口 Headless Chrome 实测数据（首页 `/` 方案 A + Orca 层级 2）

| 视口 | 场景 | `today-dashboard` | 上半工作区 (`1.2fr`) | 下半收口区 (`1fr`) | `extraSlot` 高度 | 底边对齐（vs 左右栏） | 整页 `overflowY` |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `1366×768` | Orca 有效 / 过期态 | `698px` (`top 56 → bottom 754`) | `334px` | `278px` | `88px`（单行不换行） | 底部留白 `14px`（对齐 `768px`） | `0` |
| `1440×900` | Orca 有效态 | `830px` (`top 56 → bottom 886`) | `406px` | `338px` | `112px` | 底部留白 `14px`（对齐 `900px`） | `0` |
| `1920×1080` | Orca 有效态 | `1010px` (`top 56 → bottom 1066`) | `504px` | `420px` | `145px` | 底部留白 `14px`（对齐 `1080px`） | `0` |
| `1366×768` / `1440×900` / `1920×1080` | `404` / `configured: false` 降级态 | `698px` / `830px` / `1010px` | `334px` / `406px` / `504px` | `278px` / `338px` / `420px` | 未挂载（`0px`） | 底部留白 `14px`，零报错 | `0` |

`/system` 实测同步确认「Orca 同步」在有效态显示 `已接入`、过期态显示 `数据已过期`、降级态（`404` / `configured: false`）显示 `未启用`，控制台与页面错误均为 `0`；移动端 `390×844` 自动回退为单列纵向堆叠。

## Sprint 2 前台核心闭环（全局随手记、AI 对话确认卡片与一屏晚间复盘）

严格对齐 [Sprint 2 接口草案](../04-application/sprint-2-api-draft.md)，在不改变 `44px` 顶栏高度与首页 `/` 三视口 `overflowY = 0` 基线的前提下，新增三项核心前台能力：

### 1. 顶部全局 Quick Capture（`GlobalQuickCapture.tsx`）

- **跨页面入口与快捷键**：在 `ApplicationFrame` 顶栏新增 `28px` 高的极简「随手记」触发按钮与轻量浮层，支持 `Alt+N` 唤起（通过 `shouldTriggerQuickCaptureShortcut` 严格屏蔽 `input` / `textarea` / `select` / `contentEditable` 聚焦态，避免输入时误触）；`Ctrl/Cmd+Enter` 快速提交，`Escape` 或点击外部关闭。
- **类型与幂等重试**：默认 `note`，可轻量切换 `note / idea / journal`；复用 `POST /api/captures` 提交 `{ type, text, requestId }`，通过 `createCaptureRequest` 在提交失败重试时复用完全相同的 `requestId`，仅在提交成功后重置新 `requestId` 并清空输入。
- **无刷新联动**：保存成功后自动派发 `CAPTURES_CHANGED_EVENT`，首页「今日随手记」卡片（`TodayCapturesCard`）与 `/ai/review` 晚间复盘页即时刷新。

### 2. AI 对话可确认动作卡片（`chatActionsApi.ts` + `ChatActionCards.tsx`）

- **双入口同步**：抽取共享组件同时接入 `/ai`（`AiChatPage`）与右侧常驻 `ChatDock`（含浮层与侧栏模式），并通过轻量客户端状态事件在两个对话界面之间同步确认/冲突/忽略状态。
- **防御性归一化与零占位**：`useWorkspaceChat` 对 `POST /api/chat` 返回的可选 `actions[]` 执行 `normalizeChatActions`，仅保留 `todo`（`title`、`dueDate`、`projectId`）、`calendar`（`title`、`tagId`、全天 exclusive `endDate` 或带时区 `schedule`）与 `memoryProposal`（`key`、`proposedValue`）白名单业务字段，剥离内部分析字段；无 `actions` 时返回 `null`，完全不占位。
- **确认幂等、防重入、409 冲突与零写入忽略**：
  - 点击「确认」：按 `actionId` 维护幂等 `requestId`，仅提交 `{ requestId }` 至 `POST /api/chat/actions/:actionId/confirm`，提交中禁用按钮并由 `inFlightRef` 防重入；网络/5xx 失败重试复用同一 `requestId`。
  - 确认成功（含服务端返回 `duplicate: true`）：切换为简洁「已添加」态，并派发 `RUNTIME_WORK_CHANGED_EVENT`（以及 `MEMORY_PROPOSALS_CHANGED_EVENT`）即时刷新首页待办、日历、侧栏计数与「待跟进」区。
  - 返回 `409`：展示清晰冲突提示（`该建议已失效、冲突或已被处理（409）。`），不崩溃、不隐藏原因，提供「收起」按钮。
  - 点击「忽略」：仅本地收起建议卡片，不发送任何写入请求。

### 3. 一屏「晚间复盘」聚合页（`/ai/review` & `/review`）

- **主接口与 404 优雅降级**：通过 `dailyReviewApi.ts` 调用 `GET /api/reviews/daily?date=YYYY-MM-DD&limit=50`；当后端尚未合入返回 `404`（或 `405` / `501`）时，自动并行降级调用 `/api/captures?limit=100&offset=0` + `/api/daily-summaries?limit=30&offset=0` + `/api/memory/proposals?status=pending&limit=100&offset=0`，按选定日期过滤、升序整理并拼装出同结构的 `DailyReviewData`（顶栏轻标 `兼容聚合`），绝不报错白屏。
- **一屏三列紧凑布局**：桌面端（`min-width: 1181px` 且 `min-height: 680px`）采用 `height: calc(100dvh - 130px)` 两行网格（顶部单行控制条 + 主体三列等高卡片，卡片内 `min-height: 0; overflow-y: auto` 局部轻滚动）：
  - **顶部单行控制条**：`晚间复盘` 标题 + 当日统计计数 + 日期切换（前一天 / 日期选择器 / 后一天 / 今天，接入 `useLocalNow` 跨午夜自动跟进）+ 刷新按钮。
  - **列 1 当日随手记**：按所选日期展示随手记，明确标注 `Telegram` / `Web` 来源标签与本地时间，监听 `CAPTURES_CHANGED_EVENT` 实时更新。
  - **列 2 每日总结**：只读读取不自动触发生成；支持一键按需「生成 / 重新生成」与「归档 / 更新归档」，正文、重点与主题分布填满卡片高度并局部轻滚动。
  - **列 3 当日待审记忆提案**：展示待审计数、置信度、拟写入值与来源片段，支持页内填写简短原因（必填校验）并一键「接受 / 拒绝」（调用 `POST /api/memory/proposals/:id/review`），操作后即时更新列表、计数并同步刷新首页待跟进区。

### 4. Sprint 2 Headless Chrome 三视口与交互实测结果

| 视口 | 页面 / 场景 | 顶栏 / 布局指标 | 整页 `docOverflowY` | 滚动区 `scrollOverflowY` | 控制台 / 页面错误 |
| --- | --- | --- | --- | --- | --- |
| `1366×768` | 首页 `/`（含顶栏随手记按钮） | 顶栏 `44px`，按钮 `28px`，底边留白 `14px`（对齐 `768px`） | `0` | `0` | `0 / 0` |
| `1440×900` | 首页 `/`（含顶栏随手记按钮） | 顶栏 `44px`，按钮 `28px`，底边留白 `14px`（对齐 `900px`） | `0` | `0` | `0 / 0` |
| `1920×1080` | 首页 `/`（含顶栏随手记按钮） | 顶栏 `44px`，按钮 `28px`，底边留白 `14px`（对齐 `1080px`） | `0` | `0` | `0 / 0` |
| `1366×768` / `1440×900` / `1920×1080` | `/ai/review` 正常态（`200`） | 3 列一屏铺满，显示 `Telegram` / `Web` 标签 | `0` / `0` / `0` | `0` / `0` / `0` | `0 / 0` |
| `1366×768` / `1440×900` / `1920×1080` | `/ai/review` 降级态（`404`） | 自动拼装 3 列完整数据并显示 `兼容聚合` | `0` / `0` / `0` | `0` / `0` / `0` | `0 / 0` |

交互链路同步在 Headless Chrome 实测通过：顶栏 `Alt+N` 在搜索框聚焦时不误触、失焦可唤起、首次 `503` 失败后重试复用完全相同的 `requestId` 并在 `202` 成功后即时刷新首页「今日随手记」；`/ai` 与右侧 `ChatDock` 在无 `actions` 时零占位、返回 3 类 `actions[]` 时双端同步渲染、确认 `todo` 切「已添加」并触发运行态刷新、确认 `calendar` 返回 `409` 展示清晰冲突提示、忽略 `memoryProposal` 零写入双端收起；`/ai/review` 日期前一天/今天切换、空白原因本地拦截及页内接受/拒绝均通过。

## 客户端下载入口（`/system#client-downloads` 与顶栏快捷入口）

为支持 Android 与 Windows 桌面端（`Today`）从工作台网站直接下载安装包（配合 Cloudflare Access 登录态直链附件下载，不依赖 GitHub 外链），在不新增第 6 个侧边栏入口、维持 `44px` 顶栏高度与首页 `/` 三视口 `overflowY = 0` 基线的前提下，新增以下前台能力：

### 1. 顶栏快捷入口（`ApplicationFrame.tsx`）

- 在顶栏右侧工具区新增 `28×28` 轻量下载图标按钮（`title="下载客户端"`、`aria-label="下载客户端"`），与搜索框、随手记按钮及既有 `28px` 图标按钮保持垂直居中对齐，不撑高 `44px` 顶栏，不新增侧边栏项。
- 点击直达 `/system#client-downloads`；若当前正处于 `/system` 的其他 Tab（如 `models` / `settings`），触发 `CLIENT_DOWNLOADS_FOCUS_EVENT` 自动切回 `overview` Tab 并平滑滚动定位到 `#client-downloads`（遵循 `motion` 与 `prefers-reduced-motion` 设置）。

### 2. `/system#client-downloads`「客户端下载」区块（`ClientDownloadsSection.tsx`）

- 位于 `/system`「运行总览」顶部首屏（锚点 `#client-downloads`），区块头提供标题 **「客户端下载」** 与手动 **「刷新版本」** 轻量按钮（带加载中状态）。
- 桌面端双列并排展示 **Android（Today）** 与 **Windows 桌面端（Today）** 卡片（`ClientDownloadsSection.tsx` 经 `formatReleaseAppName` 对外统一展示 `Today`，同时向下兼容后端协议值 `appName: "today"`），窄屏（`≤ 720px`）自动单列堆叠：
  - **已上架（`available: true`）**：展示版本号（单前缀 `v1.0.9`，不重复 `vv`）、体积（MB/KB）、发布时间；长更新说明默认 2 行折叠并提供「展开 / 收起」切换；展示 SHA256 短指纹（前 8 + `…` + 后 8）与一键复制完整 64 位小写 hex 按钮（含 Clipboard API 不可用时的 `execCommand` 安全回退与「已复制」状态反馈）；主按钮「下载安装包」使用 `<a href={personaUrl(item.downloadPath)} download={item.fileName}>` 触发直链下载；Android 卡片附注「安装后可在 App 设置页内直接检查并覆盖更新」。
  - **未上架（`available: false`）**：展示占位文案「尚未上架安装包，将在下次发版构建后自动可用」，下载按钮置灰禁用（`<button type="button" disabled>`）。

### 3. `GET /api/releases/latest` 契约与防御性降级（`releasesApi.ts`）

- 适配层 `apps/workspace/src/features/releases/releasesApi.ts` 通过 `personaUrl('/api/releases/latest')` 以 `cache: "no-store"` 拉取双端元数据，由 `normalizeLatestReleasesResponse(raw)` 对 `android` / `windows` 逐端校验：
  - 仅当 `available === true`、平台匹配且核心下载字段（`version`、`fileName`、`downloadPath`）合法时视为已上架；`downloadPath` 仅允许站内安全相对路径（以单 `/` 开头，拒绝 `//`、`javascript:`、`https:`、`..` 路径穿越及反斜杠/控制字符），`fileName` 拒绝路径分隔符与控制字符。
  - 遇到 `404`、非 2xx、网络离线、非 JSON 或字段缺失/非法时，安全降级为 `{ available: false, platform }`（`degraded: true`），页面温和展示未上架占位与禁用按钮，绝不报错白屏。

### 4. Headless Chrome 三视口与交互实测结果（客户端下载）

| 视口 | 页面 / 场景 | 关键实测指标 | 横/纵溢出 | 控制台 / 页面错误 |
| --- | --- | --- | --- | --- |
| `1366×768` / `1440×900` / `1920×1080` | 首页 `/`（含顶栏下载图标） | 顶栏 `44px`，按钮 `28×28`（垂直偏差 `0px`），侧栏维持 `5` 项，底边留白 `14px` | `overflowX = 0` / `overflowY = 0` | `0 / 0` |
| `1366×768` / `1440×900` / `1920×1080` | `/system#client-downloads` 双端已上架 | 双卡并排，字号 `12.5px / 12px`，`href` 与 `download` 精确匹配，长更新说明展开/收起、SHA256 复制与手动刷新均通过 | `overflowX = 0` | `0 / 0` |
| `1366×768` / `1440×900` / `1920×1080` | `/system#client-downloads` 单端上架 + 单端未上架 | Android 直链可点、Windows 展示未上架占位且按钮禁用 | `overflowX = 0` | `0 / 0` |
| `1366×768` / `1440×900` / `1920×1080` | `/system#client-downloads` 接口 `404` 降级态 | 双端温和降级为未上架占位与禁用按钮，无错误弹窗/白屏 | `overflowX = 0` | `0 / 0` |
| `390×844` | 移动端 `/system#client-downloads` | 双卡纵向单列堆叠，顶栏与正文无横向溢出 | `overflowX = 0` | `0 / 0` |

顶栏跳转实测同步通过：在首页 `/` 点击顶栏下载按钮直达 `/system#client-downloads`；在 `/system?tab=models` 点击顶栏下载按钮自动切回「运行总览」Tab 并定位到 `#client-downloads`。

## 移动设备扫码快速配对（`/system?tab=settings`，100% 前端本地生成）

为支持手机 `Today` App 扫码快速配对（无需手动抄录 12 位配对码与服务端基址），在 `/system` →「外观与服务」→「移动设备」（`MobileDevicesPanel.tsx`）保留既有「生成配对码」与手动复制能力的基础上，新增 **100% 前端本地生成** 的高对比度配对二维码：

### 1. 统一二维码 URI 契约（`mobilePairingQr.ts`）

生成的二维码载荷严格遵循跨端统一自定义 URI：

```text
today://pair?v=1&code=<PAIRING_CODE>&api=<URL_ENCODED_API_BASE_URL>
```

- `v`：固定 `1`。
- `code`：后端 `POST /api/mobile/pairing-code` 返回的配对码原样经 `encodeURIComponent` 编码（完整兼容 `+`、`/`、`=`、`&`、`?`、`%` 等特殊字符，往返无损）。
- `api`：经 `normalizeMobilePairingApiBase(apiBaseUrl, origin)` 规范化为带单一末尾 `/` 的绝对 `http(s)://.../` 地址后再 URL 编码；默认以 `personaUrl('/')` 配合当前站点来源（`window.location.origin`）解析，例如在 `https://workbench.knotcloud.me` 下将相对路径 `/persona-api/` 规范化为 `https://workbench.knotcloud.me/persona-api/`。
- 纯函数导出：`buildMobilePairingQrPayload`、`normalizeMobilePairingApiBase`、`parseMobilePairingQrPayload`、`formatPairingCountdown`、`getPairingCountdownState`、`isPairingCodeExpired`。

### 2. 100% 本地 QR 渲染、静区规范与过期态交互（`qrCodeEncoder.ts` + `MobileDevicesPanel.tsx`）

- **零依赖、零外链本地编码**：`apps/workspace/src/features/ai-console/qrCodeEncoder.ts` 实现零外部依赖的 ISO/IEC 18004 QR Code Model 2 编码器（Byte Mode，纠错等级 M，支持 Version 1–12，覆盖长域名与编码参数载荷），直接渲染内联 `<svg>`（`<rect fill="#ffffff" />` + 单路径 `<path fill="#000000" />`），严禁任何外部二维码服务请求或 `<img>` 外链。
- **白底黑码 + 充足静区（深/浅主题一致）**：QR SVG 固定渲染为 `180×180px`（外框 `.mobile-pairing-qr-frame` 为 `188×188px`，落在 `168–192px` 紧凑区间内），内置 `≥ 4 modules` 纯白静区并叠加 `4px` 纯白边框留白；无论浅色或深色主题（`data-theme="dark"`），外框强制保持 `background: #ffffff`（`rgb(255, 255, 255)`）与纯黑 `#000000` 模块，绝不反色或变灰。
- **紧凑并排信息区与实时倒计时**：二维码旁清晰展示可读等宽配对码、基于 `expiresAt` 每秒实时刷新的倒计时（`MM:SS`），以及「复制配对码」（含 Clipboard API 与安全回退）和「重新生成」按钮（配套手机 `Today` App 扫码快速配对，`today://pair` 协议前缀保持小写以兼容已发布客户端）。
- **过期遮罩防误扫**：到达 `expiresAt` 后，二维码区域自动叠加温和清晰的 **「二维码已过期」** 遮罩并突出主按钮 **「重新生成」**，同时禁用旧配对码复制，防止用户扫过期码失败；点击「重新生成」即可重新请求 `POST /api/mobile/pairing-code` 并立即恢复新鲜二维码与倒计时。

### 3. 契约单测与 Headless Chrome 三视口 + 深/浅主题实测结果

- **前端单测与 ISO/IEC 18004 解码校验（`entry-contract.ts`）**：验证 `buildMobilePairingQrPayload` 对生产域名 `/persona-api/`、末尾斜杠归一化与特殊字符的往返一致；验证倒计时未过期 / 刚好到期 / 已过期 / 非法时间边界；验证零外部图片 URL 依赖；并通过独立 ISO/IEC 18004 解码器对多长度载荷（覆盖 V2–V10+，含 V7+ Version Info BCH 与 V10+ 16-bit 字节计数）从生成的 SVG `<path>` 重建矩阵、校验 Finder / Alignment / Timing / Format / Version / Reed-Solomon 零伴随式并无损解码还原原 URI。
- **Headless Chrome 三视口 × 深/浅主题实测 + OpenCV 像素扫码解码**：

| 视口 | 主题 | QR 外框 / SVG 尺寸 | 外框计算背景 / 静区 | 倒计时 → 过期遮罩 → 重新生成 | 横向溢出 / 裁剪 | 外部请求 / 控制台 / 页面错误 |
| --- | --- | --- | --- | --- | --- | --- |
| `1366×768` | 浅色 / 深色 | `188×188px` / `180×180px` | `rgb(255, 255, 255)` / `4 modules` | 实时递减 → 显示「二维码已过期」+ 主按钮「重新生成」→ 点击恢复新鲜码 | `overflowX = 0` / 无裁剪 | `0 / 0 / 0` |
| `1440×900` | 浅色 / 深色 | `188×188px` / `180×180px` | `rgb(255, 255, 255)` / `4 modules` | 实时递减 → 显示「二维码已过期」+ 主按钮「重新生成」→ 点击恢复新鲜码 | `overflowX = 0` / 无裁剪 | `0 / 0 / 0` |
| `1920×1080` | 浅色 / 深色 | `188×188px` / `180×180px` | `rgb(255, 255, 255)` / `4 modules` | 实时递减 → 显示「二维码已过期」+ 主按钮「重新生成」→ 点击恢复新鲜码 | `overflowX = 0` / 无裁剪 | `0 / 0 / 0` |

OpenCV `cv2.QRCodeDetector` 对 `1440×900` 浅色与深色主题下的真实浏览器 PNG 截图执行像素级扫码解码，均分毫不差还原为 `today://pair?v=1&code=K7M9P2Q4W8X3&api=http%3A%2F%2F127.0.0.1%3A3001%2F`。

## 独立表面（多端口拓扑保持不变）

| 表面 | 端口 | 状态 | 说明 |
| --- | --- | --- | --- |
| Workspace 主工作台 | `:5173` | 活跃 | Next.js 主应用，5 入口导航与纯 SQLite 运行态 |
| Persona Application API | `:3001` | 活跃 | 后端 API、SQLite、Hermes/DeepSeek、Telegram、调度与队列 |
| 公开博客 | `:5175` | 冻结 | 独立 Next.js 应用（`/`、`/[slug]`、`/tags`），代码与构建保留 |
| 私人内容站 | `:5174` | 冻结 | VitePress 渲染 Obsidian Vault，仅供本机私人浏览 |
| 视频知识提炼器 | `:43827` | 独立服务 | 通过 `NEXT_PUBLIC_VIDEO_NOTES_URL` 配置，保留于「系统」页入口 |

## 桌面端 UI 方案 B 重构规范（温润鼠尾草 + 同色一体化外壳 + Agent C 位 + 小字紧凑）

基于最新 `develop` 基线 `0172632`，在独立话题分支 `feat/desktop-ui-redesign-plan-b` 上落地桌面端工作台 **方案 B（Claude 温润现代风 × 手机端 `Today` 同源鼠尾草绿 + 顶栏左栏同色一体化外壳 + Agent 放中间 C 位 + 小字紧凑排版）**。

### 1. 视觉 Token 规范（浅色默认 / 深色一键切换）

| 语义 Token | 浅色主题（默认，`data-theme="light"`） | 深色主题（`data-theme="dark"`） | 说明 |
| --- | --- | --- | --- |
| 统一外壳 `--shell-bg`（左栏 + 顶栏） | `#F2EDE4`（`rgb(242, 237, 228)`） | `#191816`（`rgb(25, 24, 22)`） | 左栏与顶栏计算背景色 100% 一致，消除生硬色彩割裂线 |
| 内嵌圆角主画布 `--canvas-bg` | `#FCFAF6`（`rgb(252, 250, 246)`） | `#21201D`（`rgb(33, 32, 29)`） | `border-radius: 10px`、`1px` 极细边框内嵌于外壳中 |
| 柔和次级表面 `--surface-2` / `--surface-3` | `#F7F3EB` / `#EFEAE0` | `#272521` / `#2E2C27` | 卡片、输入框与次级容器背景，去重阴影与深蓝底色 |
| 极细分割线 `--line` / 强边框 `--line-strong` | `rgba(66, 58, 45, 0.09)` / `0.15` | `rgba(244, 236, 222, 0.08)` / `0.14` | 1px hairline border |
| 文本层级 `--ink` / `--muted` / `--faint` | `#26231D` / `#6C665A` / `#9A9386` | `#EFEAE1` / `#A8A093` / `#756E63` | 温润低对比刺眼度，正文清晰耐看 |
| 克制点缀色 `--accent`（鼠尾草绿） | `#4A6349`（柔和底 `rgba(74, 99, 73, 0.12)`，选中字色 `#2D422C`） | `#7DA17B`（柔和底 `rgba(125, 161, 123, 0.16)`，选中字色 `#C8DFC7`） | 与手机端 `Today` 同源；深色主按钮字色 `#161A15` 保持高对比 |
| 紧凑尺寸与排版 | 顶栏 `42px`、左栏 `168px`、正文 `12–12.5px`、辅助/计数/时间 `11px`（`tabular-nums`）、页面标题 `14.5–15px` | 同左 | 所有顶栏控件垂直居中不撑高，左栏 `Today` 几何品牌图标 + 5 主导航 + 底部连接状态 |

### 2. 核心空间架构（「Agent 放中间 C 位」与非首页收起策略）

1. **首页 `/`（`WorkspaceOverview.tsx` + `TodayAgentCanvas.tsx`）**：
   - **左栏（`168px`，同色外壳）**：`Today` 几何品牌图标 + 5 主入口（`计划` 实时展示 Persona SQLite 待办计数）+ 底部精简 `Persona 在线/离线` 状态条。
   - **中间主画布（`flex: 1`，圆角 `10px` 内嵌画布 — Companion Agent 独占 C 位）**：
     - 顶部单行轻量头（`38px`）：`今日`（`14.5px`）+ 日期 + 运行待办/项目紧凑摘要 + 轻量 `TodayFocus` 胶囊 + `对话已同步/离线` 标识 + 刷新按钮；
     - 主体对话流（最大读宽 `720px`）：直接复用 `useWorkspaceChat` + `ReactMarkdown` + `ChatActionCards`，用户消息采用圆角鼠尾草浅底气泡，AI 回复无多余外框干净排版并内嵌可执行动作确认卡片；
     - 底部单层轻盈圆角输入框：去除杂乱快捷按钮堆砌，支持 `Enter` 发送 / `Shift+Enter` 换行，保留模型状态与发送按钮。
   - **右侧今日紧凑上下文栏（`324px`，圆角 `10px` 内嵌面板，支持顶栏「今日栏」与面板右上按钮一键收起/展开）**：
     1. 顶行极简快速新建待办输入框（输入即回车创建）；
     2. **今日待办**：紧凑勾选行 + 截止日小胶囊 + 实时完成计数，条目多时内部轻滚动；
     3. **迷你日历与今日日程**：紧凑 7 列迷你日历 + 时间块日程条（纯 Persona SQLite 日程）；
     4. **底部折叠/紧凑双卡**：**每日总结**（`DailySummaryPanel compact`，单行抬头集成一键「生成」「归档」「复盘 ›」与左置折叠箭头）与 **待跟进 / Orca 摘要**（`TodayFollowUpCard` 含等待中任务 + 待审记忆提案 + `extraSlot` 挂载的只读 `TodayOrcaFollowUpSection`），支持单卡折叠，`1366×768` 下完整清晰、零外层滚动。
   - 首页 `/` 不额外挂载重复的右侧 `ChatDock`。
2. **其他页面（`/plan`、`/calendar`、`/ai`、`/ai/memory`、`/ai/review`、`/system` 等）**：
   - 保持完全一致的「同色一体化外壳 + 中间圆角内嵌画布 + 小字紧凑排版」；
   - **非首页右侧 `ChatDock` 默认收起**（`desktopAssistantOpen` 初始 `false`），可通过顶栏右上轻量 `Companion` 按钮随时一键展开/收起；
   - **`/ai` 页面不挂载右侧 `ChatDock`**，彻底避免双聊天栏重复；
   - `/system#client-downloads` 双端下载卡片、SHA256 一键复制与 `/system?tab=settings` 100% 本地 SVG 扫码配对二维码（浅/深主题均严格保持 `rgb(255, 255, 255)` 纯白静区 + `#000000` 黑码）全部完整保留并通过实测。

### 3. Headless Chrome 三视口 × 深/浅主题实测数据（方案 B）

| 视口 | 页面 / 主题 | 顶栏 & 左栏计算背景色 | 顶栏高 / 左栏宽 / 主标题 / 正文 | 中间 Agent 宽 / 右侧栏宽 | 横/纵溢出（`overflowX / docY / scrollY`） | 控制台 / 页面错误 |
| --- | --- | --- | --- | --- | --- | --- |
| `1366×768` | `/` 浅色 / 深色 | `rgb(242, 237, 228)` / `rgb(25, 24, 22)`（100% 一致） | `42px` / `168px` / `14.5px` / `12.5px` | `852px` / `324px`（高 `718px`） | `0 / 0 / 0` | `0 / 0` |
| `1440×900` | `/` 浅色 / 深色 | `rgb(242, 237, 228)` / `rgb(25, 24, 22)`（100% 一致） | `42px` / `168px` / `14.5px` / `12.5px` | `926px` / `324px`（收起后 Agent 展宽至 `1258px`） | `0 / 0 / 0` | `0 / 0` |
| `1920×1080` | `/` 浅色 / 深色 | `rgb(242, 237, 228)` / `rgb(25, 24, 22)`（100% 一致） | `42px` / `168px` / `14.5px` / `12.5px` | `1406px` / `324px`（高 `1030px`） | `0 / 0 / 0` | `0 / 0` |
| `1366×768` / `1440×900` / `1920×1080` | `/system` 浅色 & 深色 | `rgb(242, 237, 228)` / `rgb(25, 24, 22)`（100% 一致） | `42px` / `168px` / `15px` / `12.5px` | 右侧 `ChatDock` 默认收起（`false → true → false` 切换通过） | `overflowX = 0`、`docY = 0` | `0 / 0` |
| `1366×768` / `1440×900` / `1920×1080` | `/system?tab=settings` QR 浅色 & 深色 | 外框 `188×188px` / SVG `180×180px` | 外框计算背景严格 `rgb(255, 255, 255)` | `clipped = false`（无裁剪） | `overflowX = 0` | `0 / 0` |
| `1440×900` | `/plan`、`/calendar`、`/ai`、`/ai/review` | `rgb(242, 237, 228)`（100% 一致） | `42px` / `168px` / `15px` / `12.5px` | 非首页 dock 默认收起；`/ai` 不挂载重复 dock | `0 / 0 / 0` | `0 / 0` |

## 方案 B 二轮精修（左栏三段重规划 + 全站清净去冗余小字 + 统一多端对话同步）

基于合并本地 `develop@16e2e89` 后端多端对话同步能力后的 `feat/desktop-ui-redesign-plan-b` 分支，完成三项核心改造：

### 1. 左栏三段 + 沉底单行重规划（`180px` 紧凑宽，盘活网页端真实内容）

- **段 1 · 日常核心**（无冗长组标题）：`今日`（`/`）、`计划`（`/plan`，带 SQLite 实时未完成待办数）、`日历`（`/calendar`）、`复盘与记忆`（`/ai/review`，存在待审提案时展示角标数）。
- **段 2 · 活跃项目（`项目` + 右侧 `+` 按钮）**：动态展示真实 SQLite 中最多 5 条 `active` 项目（单行截断、当前选中高亮），点击直达 `/plan?project=<id>` 筛选该项目待办，页内同步提供轻量项目筛选胶囊与「全部项目」一键清除；点击 `+` 直达 `/plan?tab=projects&new=1` 自动展开新建表单；无活跃项目时仅显示单行 `+ 新建项目`。
- **段 3 · 设备（`设备`）**：`客户端下载`（直达 `/system#client-downloads`）与 `扫码配对`（直达 `/system?tab=settings#mobile-pairing`，自动切换 Tab 并滚动定位至二维码配对区）。
- **底部沉底单行**：紧凑单行整合 `● 在线 / 离线` 状态与 `系统` 设置入口（`/system`），与 `#F2EDE4` / `#191816` 外壳自然融合。

### 2. 全站彻底清理冗余/解释性小字规范

- **首页 `/`**（`TodayAgentCanvas` / `WorkspaceOverview` / `TodayFocus`）：移除输入框底部 `服务端模型 · Enter 发送 · Shift+Enter 换行` 教学长句；移除中间顶栏重复的统计堆砌，仅保留简洁日期 + 有内容时才占位的专注胶囊 + 极简同步状态；移除右侧「今日上下文」顶栏重复的 `计划 日历` 文字链接。
- **系统页 `/system`**（`ClientDownloadsSection` / `systemStatus.ts` / `SystemWorkspacePage` / `MobileDevicesPanel` / `AiModelsPage`）：
  - 客户端下载卡移除 `安装后可在 App 设置页内直接检查并覆盖更新` 与正文内重复的版本号；
  - 服务拓扑 6 张卡删除所有架构科普与重复副文案，每卡仅保留「服务名 + 状态徽标 + 1 行实时事实」；
  - 后台队列移除重复的 `队列空闲，无积压`；
  - 移动设备配对区保留纯白静区二维码（`#ffffff` + `#000000`）+ 配对码 + 倒计时 + 复制/重新生成，删除教学长段。
- **其余页面（`/plan`、`/calendar`、`/ai`、`/ai/review`、`/ai/memory`）**：同步清净空态长段指南、解释性副标题与重复标签。

### 3. 统一多端对话同步契约（对齐 `develop@16e2e89`）

- **单一全局 `WorkspaceChatProvider`**（`apps/workspace/src/features/chat/WorkspaceChatProvider.tsx` + `chatSyncApi.ts`）：挂载于 `ApplicationFrame.tsx` 顶层，首页 `TodayAgentCanvas`、`/ai` 页面与非首页 `ChatDock` 全部消费同一全局状态与发送锁；`useWorkspaceChat.ts` 重构为薄 Hook。
- **统一个人对话 `personal:main`**：废弃 `localStorage` 随机 UUID 真相源，Web / 桌面端与 Android 共享同一份个人历史与上下文（保留 `createChatRequestId` 幂等键生成能力）。
- **严格水位线与翻页规则**：
  - 首屏调用 `GET /api/chat/sync?conversationId=personal:main&limit=30`，记录 `latestSyncSeq`、`hasMoreBefore`、`nextBeforeCursor`；
  - 对话顶部按需展示「加载更早记录」（并支持滚顶触发），携带 `before=<nextBeforeCursor>` 拉取更早轮次并保持滚动锚点，**绝不用 `before` 分页或 `POST /api/chat` 返回值推进 `latestSyncSeq`**；
  - 在 `focus`、`visibilitychange`、`online`、可见态 `15s` 低频轮询及跨标签页 `BroadcastChannel`（降级 `storage`）触发时，循环拉取 `GET /api/chat/sync?conversationId=personal:main&afterSeq=...` 直至 `hasMoreAfter === false` 才推进 `latestSyncSeq`；按 `jobId`（及 `clientRequestId` / `sourceEventId` 对齐乐观发送）合并，同 `jobId` 始终保留更高 `syncSeq` 版本，移除旧 `.slice(-50)` 与按文本合并；非 Web 来源（如 Android / Telegram）展示极轻的 `手机` / `Telegram` 来源徽标。
- **动作卡片服务端权威四态与 `dismiss`**：点击「忽略」调用 `POST /api/chat/actions/:actionId/dismiss`（带幂等 `{ requestId }`，失败重试复用同一 `requestId`）；完整渲染 `pending`（结合 `canConfirm`/`canDismiss` 展示可操作按钮或只读「待原设备确认」）、`confirmed`（「已添加」）、`dismissed`（「已忽略」）、`expired`（「已过期」）；客户端 `sharedActionStateMap` 降级仅存瞬态 UI 状态。

### 4. Headless Chrome 二轮实测数据（`feat/desktop-ui-redesign-plan-b`）

| 视口 | 页面 / 主题 | 顶栏 & 左栏背景色 | 左栏宽 / 顶栏高 | 关键功能与布局验证 | 横/纵溢出（`overflowX / docY / scrollY`） | 控制台 / 页面错误 |
| --- | --- | --- | --- | --- | --- | --- |
| `1440×900` | `/` 浅色 / 深色 | `rgb(242, 237, 228)` / `rgb(25, 24, 22)` | `180px` / `42px` | 三段左栏（3 活跃项目 + 设备双入口 + 沉底在线/系统）、`/api/chat/sync` 首屏 + `加载更早记录`（不推进水位）+ `afterSeq` 增量同步 + `手机` 徽标 + `POST /dismiss` + 四态卡片全通过 | `0 / 0 / 0` | `0 / 0` |
| `1366×768` | `/` 浅色 | `rgb(242, 237, 228)` | `180px` / `42px` | 首页零外层滚动，输入框无教学小字 | `0 / 0 / 0` | `0 / 0` |
| `1440×900` / `1366×768` | `/system` 浅色 & 深色 | `rgb(242, 237, 228)` / `rgb(25, 24, 22)` | `180px` / `42px` | 下载卡无重复版本/提示，拓扑 1 行事实，后台队列无「队列空闲，无积压」 | `overflowX = 0` | `0 / 0` |
| `1440×900` | `/plan?project=proj-alpha` | `rgb(242, 237, 228)` | `180px` / `42px` | 点击左栏活跃项目即时筛选待办（2 条）并支持「全部项目」清除恢复（3 条） | `overflowX = 0` | `0 / 0` |
| `1440×900` | `/system?tab=settings#mobile-pairing` | `rgb(242, 237, 228)` / `rgb(25, 24, 22)` | `180px` / `42px` | 左栏「扫码配对」直达配对区，浅/深主题 QR 外框严格 `rgb(255, 255, 255)`（`188px`） | `overflowX = 0` | `0 / 0` |
| `1440×900` | `/calendar`、`/ai/review` | `rgb(242, 237, 228)` | `180px` / `42px` | 回归无溢出、无报错 | `overflowX = 0` | `0 / 0` |

## 方案 B 三轮精修（多会话 / 新建对话与历史弹窗 + 1440×900 右侧栏零裁切）

基于合并本地 `develop@ee08983` 后端多会话管理与搜索接口（`chat_conversations`、`GET/POST/PATCH/DELETE /api/chat/conversations`、多会话上下文隔离与自动标题）后的 `feat/desktop-ui-redesign-plan-b` 分支，完成两项核心改造：

### 1. 多会话数据层与按 `conversationId` 隔离的水位线管理（`chatSyncApi.ts` + `WorkspaceChatProvider.tsx`）

- **真实接口全对齐（`develop@ee08983`）**：
  - `GET /api/chat/conversations?includeArchived=0|1&limit=50&q=<关键词>`（归一化 `defaultConversationId` 与 `ChatConversationSummary`）；
  - `POST /api/chat/conversations`（新建 `personal:<uuid>` 会话）；
  - `PATCH /api/chat/conversations/:conversationId`（重命名 `{ title }` 或恢复 `{ archived: false }`）；
  - `DELETE /api/chat/conversations/:conversationId`（软归档，`personal:main` 客户端与服务端双重保护返回 `400 default_conversation_protected`）；
  - `GET /api/chat/sync?conversationId=<id>&...` 与 `POST /api/chat`（支持 `personal:main` 与任意 `personal:<uuid>`）。
- **按 `conversationId` 独立隔离的 `syncStateMap` 与严格水位线红线**：
  - `WorkspaceChatProvider` 统一管理活跃会话列表 `conversations`、`activeConversationId`（`localStorage` 仅存偏好，不存在或 `404 conversation_not_found` 时自动回退 `personal:main`），并为每个会话独立维护 `turns`、`latestSyncSeq`、`hasMoreBefore`、`nextBeforeCursor`、`hydrated`、翻页态、草稿与发送锁；
  - **绝不**用会话列表元数据返回的 `latestSyncSeq` 覆盖或初始化 `/api/chat/sync` 水位线；
  - **绝不**用向上翻页（`before`）或单次 `POST /api/chat` 响应推进该会话的 `latestSyncSeq`；
  - 仅在 `GET /api/chat/sync` 首屏拉取或 `afterSeq` 增量循环续拉至 `hasMoreAfter === false` 时推进对应 `conversationId` 的 `latestSyncSeq`。
- **自动标题刷新、跨标签同步与已归档只读保护**：
  - 发送消息成功后顺手刷新会话列表，立即显示后端自动生成的标题（`titleSource: "auto"`）与最新预览；
  - 跨标签页 `BroadcastChannel` / `storage` 同步覆盖 `chat_updated`、`conversation_created`、`conversation_updated`、`conversation_archived`、`conversation_restored`、`action_updated`；
  - 打开已归档会话（`archivedAt != null`）时自动禁用输入框并在底部展示轻量「已归档 · 恢复对话」条（点击一键 `PATCH { archived: false }` 恢复并解除禁用）；发送时如遇 `409 conversation_archived`，自动回滚乐观占位、保留输入文本、标记已归档并提示恢复。

### 2. 极简紧凑多会话 UI 与 `1440×900` 右侧栏零裁切修整

- **左栏「对话」分区**（位于「日常核心」与「项目」之间，保持 `180px` 同色一体化外壳）：
  - 分组头 `对话` + 右侧无边框微图标按钮 `🔍`（打开历史对话弹窗）与 `+`（一键新建并切换）；
  - 紧凑单行展示最近 5 条活跃对话（激活项鼠尾草高亮，悬停/聚焦显示 `⋯` 菜单提供内联「重命名」与「归档」，其中 `personal:main` / `isDefault` 仅显示重命名、隐藏归档），底部提供轻入口 `历史`。
- **「历史对话」弹窗（`ConversationHistoryModal.tsx`）**：
  - 支持 `220ms` 实时防抖全文与标题搜索（带 `AbortController` 防乱序）、**「显示已归档」** 开关、一键 `+ 新对话`、内联重命名、归档（保护 `personal:main`）与一键恢复，点击条目立即切入并关闭弹窗。
- **首页 C 位 `TodayAgentCanvas`（及 `/ai`）单行顶栏**：
  - 在简洁日期旁轻量展示当前会话标题（点击内联重命名）、历史入口微按钮与 **`+ 新对话`** 微按钮，不堆砌解释性小字。
- **`1440×900` 右侧上下文栏底沿裁切修整**：
  - 适度收紧右侧栏顶栏/快建输入/分区内边距与行距，收紧 `每日总结` 紧凑摘要至 2 行预览，调整 `.today-rail-stack` 与 `.today-rail-bottom` 弹性比例并将 `.today-orca-section` 改为自然高度（`flex: 0 0 auto`），彻底消除 `待跟进` 卡片内 Orca 汇总行与底角提示的底沿裁切及多余 1px 滚动条。

### 3. Headless Chrome 三轮实测数据（`feat/desktop-ui-redesign-plan-b`）

| 视口 | 页面 / 主题 | 顶栏 & 左栏计算背景色 | 右侧 `待跟进` Orca 行定量检测（`getBoundingClientRect`） | 横/纵溢出（`overflowX / docY / scrollY`） | 控制台 / 页面错误 |
| --- | --- | --- | --- | --- | --- |
| `1440×900` | `/` 浅色 | `rgb(242, 237, 228)`（100% 一致） | `body: 641.5→879`，`orcaRow: 786.4→806.4`（底距 `+72.6px`），`orcaHint: 808.4→820.4`（底距 `+58.6px`），`followUpBodyOverflowY = 0`，**零裁切** | `0 / 0 / 0` | `0 / 0` |
| `1440×900` | `/` 深色 | `rgb(25, 24, 22)`（100% 一致） | `orcaRow` 底距 `+72.6px`，`orcaHint` 底距 `+58.6px`，`followUpBodyOverflowY = 0`，**零裁切** | `0 / 0 / 0` | `0 / 0` |
| `1366×768` | `/` 浅色 | `rgb(242, 237, 228)`（100% 一致） | `body: 558.9→747`，`orcaRow: 703.8→723.8`（底距 `+23.2px`），`orcaHint: 725.8→737.8`（底距 `+9.2px`），`followUpBodyOverflowY = 0`，**零裁切** | `0 / 0 / 0` | `0 / 0` |
| `1920×1080` | `/` 浅色 | `rgb(242, 237, 228)` | `orcaRowClippedByBody = false`，`orcaHintClippedByBody = false` | `0 / 0 / 0` | `0 / 0` |
| `1440×900` | `/system` 浅色 | `rgb(242, 237, 228)`（100% 一致） | 左栏新「对话」区与系统总览卡片完整展示 | `overflowX = 0`、`docY = 0` | `0 / 0` |

多会话交互实测全通过：点击 `+ 新对话` 创建 `personal:<uuid>` → 发送首条消息后后端自动标题（`titleSource: "auto"`）即时刷新至顶栏与左栏 → 打开「历史对话」弹窗确认 `personal:main` 无归档按钮、防抖关键词搜索精准命中 → 勾选「显示已归档」并归档新会话 → 点击已归档条目确认输入框禁用与底部「已归档 · 恢复对话」条 → 点击恢复后解除禁用 → 切回 `personal:main` 验证原历史与独立水位线（`afterSeq=12`）完全隔离不串台。

## Windows 桌面壳无边框顶栏控制与左下角个人头像（`feat/workspace-desktop-titlebar-controls`）

基于 `develop` 基线 `492916f`，在独立话题分支 `feat/workspace-desktop-titlebar-controls` 上落地两项配套桌面前台能力：

### 1. 桌面壳无边框顶栏窗口控制与独立拖动区（`desktopWindowControls.ts` + `ApplicationFrame.tsx`）

- **仅在 Tauri v2 桌面壳环境激活（SSR / 普通浏览器 100% 零渲染、零报错）**：
  - `apps/workspace/src/features/workspace/desktopWindowControls.ts` 安全探测 `window.__TAURI__.window.getCurrentWindow()`，**严格仅依赖 5 个已授权无参方法**：`isMaximized()`、`minimize()`、`toggleMaximize()`、`close()`、`startDragging()`（不调用未授权内部命令，最大化状态通过初始读取、`toggleMaximize()` 后即时刷新及原生 `window.addEventListener("resize", ...)` 同步）。
  - 客户端 `useEffect` 探测成功后于 `document.documentElement` 与 `.demo-shell` 设置 `data-desktop-shell="tauri"`（首帧 / SSR 保持普通态，零 hydration mismatch）。
- **独立空白拖动区（严格 `mousedown detail=1/2`，禁用 `data-tauri-drag-region` 与 `dblclick`）**：
  - 顶栏与组件 DOM 中**不包含**任何 `data-tauri-drag-region` 属性或 `onDoubleClick`/`dblclick` 处理器（避免触发 5 项授权之外的 Tauri 内部命令）。
  - 通过 `resolveTopbarMouseDownAction` 与 `isInteractiveTopbarTarget` 精确识别独立空白拖动区（`.topbar-drag-spacer` 与非交互空白区域）：左键 `mousedown`（`button === 0`）下 `detail === 1` 触发 `startDragging()`、`detail === 2` **仅调用一次 `toggleMaximize()`** 并刷新 `isMaximized()`（不触发 `startDragging()`）；严格放行并隔离搜索框、随手记、下载/通知/主题/今日栏/Companion 与三键等所有交互子元素（`button`、`a`、`input`、`form`、`[role="button"]`、`[data-no-drag="true"]` 等）。
- **最右侧贴边 Windows 风格三键（仅 `isTauriDesktop() === true` 渲染）**：
  - 位于顶栏最右侧（`1px` 极轻竖向分隔线之后），顶栏在桌面态设 `padding-right: 0`，三键尺寸精确 `38×42px` 全贴顶边与右边齐平：
    - 最小化（`aria-label="最小化窗口"`、`title="最小化"`）
    - 最大化 / 还原（`aria-label="最大化窗口"` / `"还原窗口"`，`title="最大化"` / `"还原"`，随 `isMaximized` 自动切换单/双框极细 SVG）
    - 关闭（`aria-label="关闭窗口"`、`title="关闭"`，hover 呈经典红底 `#C42B1C` 白字 `#FFFFFF`）
  - 普通浏览器打开时三键与分隔线完全不渲染。

### 2. 右上角「我」迁至左下角替代「在线」并支持更换头像（`profileAvatarApi.ts` + `WorkspaceSidebar.tsx`）

- **位置迁移**：
  - 彻底移除顶栏右上角原 `mini-avatar`（`我`）按钮，顶栏右侧仅保留工具按钮与桌面态三键；
  - 左栏底部沉底单行移除 `● 在线` / `● 离线` 文字，左侧改为 `24×24px` 圆形个人头像按钮（默认鼠尾草柔底 `我` 字，已设自定义头像时展示 `object-cover` 圆形图片），右下角叠加 `7×7px` 微型在线状态圆点（绿/灰随 Persona 连接态切换，外圈采用左栏底色描边增加清晰度，`aria-label` 与 `title` 反映在线/离线状态）；同行右侧保留 `系统` 设置入口。
- **更换头像与极简向上 Popover（`profileAvatarApi.ts`）**：
  - 对接同构接口 `GET/PUT/DELETE /api/profile/avatar`：
    - `GET` 遇 `404` / 离线 / 非 JSON 优雅降级读取 `localStorage["persona.workspace.avatar"]`，绝不报错白屏；
    - 「更换头像」限制 `accept="image/png,image/jpeg,image/webp"`，前端显式拒绝 SVG 等非支持格式并提示简短中文错误；使用 Canvas 自动居中正方形裁剪并缩放至 `160×160`，动态调整 WebP/PNG/JPEG 质量确保解码字节严格 `< 128 KiB` 后调用 `PUT /api/profile/avatar`；若后端暂未上线返回 `404`，平滑回退写入 `localStorage["persona.workspace.avatar"]` 并给出轻量提示、即时生效，并通过 `BroadcastChannel` + `storage` + 自定义事件跨标签页同步；
    - 「恢复默认」仅在已设自定义头像时显示，调用 `DELETE /api/profile/avatar`（404/离线同样清理本地缓存）并恢复默认 `我` 字头像。

### 3. Headless Chrome 实测数据（普通态 & Mock `__TAURI__` 桌面态）

| 模式 / 视口 / 主题 | `data-desktop-shell` / `data-tauri-drag-region` | 顶栏三键与几何 | 顶栏无 `我` / 左下角头像与状态点 | 横/纵溢出（`overflowX / docY / scrollY`） | 控制台 / 页面 / Hydration 错误 |
| --- | --- | --- | --- | --- | --- |
| 普通浏览器 `1440×900` 浅/深 & `1366×768` 浅 | `null` / `0` | `0` 个按钮、`0` 条分隔线；顶栏 `42px` 同色一体化 | 顶栏 `mini-avatar = 0`；左下角 `24×24px` 头像 + `7×7px` 在线点 + `系统` | `0 / 0 / 0` | `0 / 0 / 0` |
| Mock `__TAURI__` `1440×900` 浅色 | `tauri` / `0` | `3` 键均 `38×42px`、`top=0`、关闭键 `right=1440` | 顶栏 `mini-avatar = 0`；左下角自定义头像 `24×24px` + `7×7px` 绿点 | `0 / 0 / 0` | `0 / 0 / 0` |
| Mock `__TAURI__` `1440×900` 深色 | `tauri` / `0` | `3` 键均 `38×42px`、`top=0`、关闭键 `right=1440`，顶栏与左栏同色 `rgb(25, 24, 22)` | 顶栏 `mini-avatar = 0`；左下角自定义头像 `24×24px` + `7×7px` 绿点 | `0 / 0 / 0` | `0 / 0 / 0` |
| Mock `__TAURI__` `1366×768` 浅色 | `tauri` / `0` | `3` 键均 `38×42px`、`top=0`、关闭键 `right=1366` | 顶栏 `mini-avatar = 0`；左下角自定义头像 `24×24px` + `7×7px` 绿点 | `0 / 0 / 0` | `0 / 0 / 0` |

交互实测全通过：点击最小化触发 `minimize()`（1 次）、点击最大化触发 `toggleMaximize()` 并自动切为 `aria-label="还原窗口"`、独立空白拖动区左键 `mousedown(detail=1)` 触发 `startDragging()`（1 次且不触发 `toggleMaximize`）、左键 `mousedown(detail=2)` 仅触发一次 `toggleMaximize()` 并切回 `aria-label="最大化窗口"`（不触发 `startDragging`）、点击搜索框/随手记/下载/左下角头像均不触发 `startDragging()`、关闭按钮 hover 背景 `rgb(196, 43, 28)` 白字 `rgb(255, 255, 255)` 且点击触发 `close()`；左下角头像菜单实测通过 SVG 拒绝提示、`240×180` PNG 居中裁剪为 `160×160` WebP 并 `PUT /api/profile/avatar` 即时生效、以及「恢复默认」调用 `DELETE /api/profile/avatar` 清缓存恢复 `我`。

## 桌面端本地静态包、独立设备配对与自更新差异化 UI（`feat/workspace-desktop-local-bundle`）

基于 `develop` 基线 `a59cdfa`，在独立话题分支 `feat/workspace-desktop-local-bundle` 上落地 Windows 桌面端本地静态包前端支持与 Web/桌面差异化体验：

### 1. 条件静态导出与路径归一化（Web SSR 100% 不变）

- **`apps/workspace/app/manifest.ts`**：声明 `export const dynamic = "force-static"`。
- **`apps/workspace/next.config.mjs`**：仅当 `NEXT_EXPORT=1` 时启用 `output: "export"`、`trailingSlash: true`、`images: { unoptimized: true }` 并条件省略 `rewrites()` / `headers()`；未设 `NEXT_EXPORT=1` 时保留既有 Web SSR 配置 100% 不变。
- **`apps/workspace/scripts/export-desktop-static.mjs`**（暴露于 `apps/workspace/package.json` 的 `export:desktop`）：在临时 staging 目录安全排除 `app/api` / `.next` / `out` / `node_modules`，通过 Windows junction 复用 monorepo `node_modules`，注入 `NEXT_EXPORT=1`、`NEXT_PUBLIC_DESKTOP_BUNDLE=1`、`NEXT_PUBLIC_PERSONA_RUNTIME_MODE=external` 执行静态构建并输出至 `--out-dir`（默认 `apps/workspace/out`），内置校验 `index.html`、`plan/index.html`、`calendar/index.html`、`ai/index.html`、`ai/review/index.html`、`system/index.html` 均存在且零 `api/` 残留，随后清理 staging。
- **路由归一化与 SW 隔离**：新增 `src/shared/navigation/pathname.ts`（`normalizeWorkspacePathname`）覆盖全部 `usePathname()` 与 `window.location.pathname` 调用处，确保 `/plan/`、`/system/`、`/ai/review/` 与无斜杠路由高亮一致；`PwaRegister.tsx` 在 `isDesktopBundle()` 为真时跳过 `sw.js` 注册，杜绝桌面端更新后的旧缓存粘滞。

### 2. Tauri IPC 桥接层与统一 API 代理（JS 零接触明文 Token）

- **`apps/workspace/src/shared/desktop/desktopBridge.ts`**：
  - 导出 `isDesktopBundleBuild()`、`isLocalDesktopOrigin()`、`isDesktopBundle(win?, options?)` 与 `isLegacyRemoteDesktopShell(win?, options?)`：
    - `isDesktopBundle()` **仅在**编译期 `NEXT_PUBLIC_DESKTOP_BUNDLE === "1"`，或运行于本地 Tauri 打包源（`location.hostname === "tauri.localhost"` / `*.tauri.localhost` / `location.protocol === "tauri:"`）且存在 Tauri IPC 时才返回 `true`；远程域名 Web SSR（如 `https://workbench.knotcloud.me`、`http://127.0.0.1:5173`）即使被旧版 `v1.0.12` 远程 Tauri 壳加载（存在 `window.__TAURI__`）也严格返回 `false`。
    - `isLegacyRemoteDesktopShell()` 定义为存在 Tauri 运行时且 `!isDesktopBundle()`，仅在客户端 `useEffect` 后激活展示，确保零 React hydration mismatch。
  - 严格对齐 7 个锁定 Rust IPC 命令与 `feat/desktop-local-bundle-shell`（`4a78c1f7`）接缝：所有 IPC 均传顶层 camelCase 参数（绝不套 `payload` / `input` 外层对象）——`desktop_get_app_info`、`desktop_session_status`、`desktop_pair({ apiBaseUrl, pairingCode, deviceName })`（白名单归一化返回，JS 永远不接触、不存储明文 Token）、`desktop_unpair`、`desktop_api_request({ method, path, query?, headers?, body? })`（强制 `/api/mobile/v1/...` 相对路径、剥离 JS `Authorization` 头，收到 `401` 自动触发失效事件回退配对页）、`desktop_check_update`、`desktop_download_and_install_update` 及 `listenDesktopUpdateProgress`（严格监听 `desktop-update-progress` 全部 5 态 `downloading` / `verifying` / `installing` / `error` / `cancelled`，SSR 与普通浏览器安全降级为空函数）；全桌面可达交互组件（含解除配对与日历标签删除）均禁用原生 `window.confirm` / `window.alert` / `window.prompt`。
- **`apps/workspace/src/shared/api/personaApi.ts` & `orcaSnapshotApi.ts`**：
  - Web 模式 100% 保持既有 `personaUrl('/api/...') + fetch()` 不变；
  - 桌面模式统一经 `desktop_api_request` 发出，纯函数 `mapWorkspacePathToDesktopMobilePath` 严格对齐核心后端 `feat/windows-device-workspace`（`d0268cab`）：所有 `/api/...` 路由（含 `/api/todos/:id/state`、`/api/todos/:id/project`、`/api/projects/:id/details|state`、`/api/memory/proposals/:id/review`、`/api/daily-summaries*`、`/api/reviews/daily`、`/api/working-state`、`/api/calendar/tags*`、`/api/calendar/events/bulk`、`/api/profile/avatar`、`/api/orca/snapshot`、`/api/status`、`/api/ai/test`、`/api/events/:id`）全部 **1:1 同路径、原方法与原请求体透传**至 `/api/mobile/v1/...` 并拆解 query；`/health` 与 `/ready` 映射至 `/api/mobile/v1/health`（兼容 `{ ok: true, timeZone, serverVersion }`，`SystemWorkspacePage` 在桌面态跳过单独 `/ready` 调用以零 404）；
  - Web-only 管理与本机接口（`/api/background-jobs*`、`/api/analysis-jobs*`、`/api/conversation-jobs*`、`/api/mobile/devices*`、`/api/mobile/pairing-code`、`/api/blog*`、`/api/persona/runtime`）经 `isWebOnlyDesktopApiPath` 标识，在 `SystemWorkspacePage`、`ToolsPage`、`AiSettingsPage`、`BlogPublishingPage` 桌面态中跳过请求/隐藏管理按钮或优雅降级为空列表，绝不弹红错；
  - `orcaSnapshotApi.ts` 收口至 `getPersonaJson("/api/orca/snapshot")`，消除散落 `fetch`。

### 3. 桌面端 vs Web 端差异化 UI（温润鼠尾草 + 无冗余小字）

- **未配对态（`DesktopPairingGate.tsx`）**：挂载于 `ApplicationFrame.tsx` 外层（同时将 `AiConsoleShell.tsx` 的 `<ApplicationFrame>` 提至 `<AiConsoleProvider>` 外层），守卫全部 3 个路由组，未配对前不挂载 `WorkspaceDataProvider` / `WorkspaceChatProvider` / `AiConsoleProvider`（实测配对前 `desktop_api_request = 0`）；保留 `42px` 同色一体化无边框顶栏（`mousedown(detail=1/2)` 拖拽/双击最大化 + `－ □ ×` 三键，零 `data-tauri-drag-region` / `dblclick`）；居中极简配对卡片支持输入 12 位配对码或直接粘贴 `today://pair?v=1&code=...&api=...` 自动填表、可折叠服务端地址（默认 `https://workbench.knotcloud.me/persona-api/`）与防重入「连接工作台」主按钮。
- **已配对桌面态**：
  - **顶栏**：隐藏下载客户端图标按钮，保留独立拖拽区与最右侧 `－ □ ×` 三键；
  - **左栏「设备」区**：隐藏 `客户端下载` 与 `扫码配对`，改为单行展示当前版本号（如 `v1.1.0`）并在启动后静默检查更新一次，有新版时展示轻巧鼠尾草 `有更新` 角标直达 `/system#desktop-update`；
  - **`/system#desktop-update`（`DesktopUpdateSection.tsx`）**：替代 Web 态 `ClientDownloadsSection`，展示当前版本、`检查更新`、`已是最新版本` / `发现新版本 vX.Y.Z`、体积/发布时间、可折叠更新说明、实时下载进度条（已下/总大小与百分比）、`SHA-256 校验中…`、`正在安装并重启…`、以及取消 UAC（`cancelled`）或错误（`error`）中文提示与重试按钮；
  - **`/system?tab=settings`（`AiSettingsPage.tsx`）**：隐藏 Web 管理员发码面板 `MobileDevicesPanel` 与本地启停控件，替代展示「本机连接」（设备名 + 服务端地址）与内联二次确认「解除本机配对」（无原生 `window.confirm`，调用 `desktop_unpair()` 即时退回 `DesktopPairingGate`）。
- **Web 模式零退化**：普通浏览器完整保留顶栏下载图标、左栏 `客户端下载` / `扫码配对`、`/system#client-downloads` 与 `MobileDevicesPanel`。

### 4. Headless Chrome 桌面包实测与 Web 回归数据（`1440×900`）

| 模式 / 场景 | 关键实测指标 | 溢出指标（`overflowX / docY / scrollY`） | 控制台 / 页面 / Hydration 错误 |
| --- | --- | --- | --- |
| 桌面包未配对 `DesktopPairingGate` | 顶栏 `42px`（`rgb(242, 237, 228)`），三键 `38×42px`（`top=0, right=1440`），`dragRegion=0`，`mousedown(1/2)` 触发 `startDragging/toggleMaximize`，配对前 `apiCalls=0`；粘贴 `today://pair?...` 自动提取 `K7M9P2Q4W8X3` 并成功配对 | `0 / 0 / -` | `0 / 0 / 0` |
| 桌面包已配对首页 `/` | 顶栏下载图标 `0`，左栏无下载/扫码并展示 `v1.1.0` + `有更新`，三键 `38×42px` 齐平，经 `desktop_api_request` 完成数据拉取 | `0 / 0 / 0` | `0 / 0 / 0` |
| 桌面包 `/system/#desktop-update` & `settings` | 显示 `#desktop-update`（无 `#client-downloads`）、`发现新版本 v1.2.0` 与流式进度条 `14.1 MB / 23.5 MB · 60%`；`cancelled` 提示与内联二次确认「解除本机配对」退回配对页均通过 | `overflowX = 0` | `0 / 0 / 0` |
| Web SSR 回归（无 `__TAURI__`）`/` & `/system#client-downloads` | 无配对拦截、顶栏下载图标 `1`、窗口三键 `0`、左栏保留 `客户端下载` 与 `扫码配对`、`/system` 保留 `#client-downloads`（无 `#desktop-update`） | `0 / 0` | `0 / 0 / 0` |

### 5. 旧版远程桌面壳兼容（`feat/workspace-legacy-desktop-compat`，基于 `53014ce`）

为解决 `v1.2.0` 上线后，未覆盖安装新包的用户仍用旧版 `v1.0.12` 远程桌面壳打开线上 Web SSR 时被误判进入 `DesktopPairingGate` 的问题：

- **判定边界（`desktopBridge.ts`）**：
  - `isDesktopBundle(win?, options?)` 仅在 `NEXT_PUBLIC_DESKTOP_BUNDLE === "1"` 或本地打包源（`tauri.localhost` / `*.tauri.localhost` / `tauri:`）且存在 Tauri 运行时下返回 `true`，杜绝旧版远程 Tauri 壳误触发桌面本地包路径。
  - `isLegacyRemoteDesktopShell(win?, options?)` 识别远程域名下的旧版 Tauri 壳（存在 Tauri 运行时且 `!isDesktopBundle()`）；`PwaRegister.tsx` 同步在任意 Tauri 壳下跳过 `sw.js` 注册以防 WebView2 缓存粘滞。
- **旧壳体验与温润鼠尾草引导条（`ApplicationFrame.tsx` + `demo-workspace.css`）**：
  - 旧壳访问线上 Web SSR 时**绝不进入 `DesktopPairingGate`**，零 `desktop_*` IPC 调用，完整按正常 Web SSR（Cloudflare Access Cookie + `/api/*`）工作，并保留顶栏/左栏 `/system#client-downloads` 下载入口与无边框窗口三键控制。
  - 客户端 `useEffect` 检测到旧壳且本会话未关闭（`sessionStorage["persona.workspace.legacyDesktopBannerDismissed"] !== "1"`）时，在顶栏下方展示一条 `30px` 单行紧凑方案 B 温润鼠尾草升级引导条（含「前往下载」直达 `/system#client-downloads` 与「关闭」按钮，点击写入 `sessionStorage` 本会话不再弹出）；普通浏览器与真 `v1.2.0+` 本地桌面包均不渲染该引导条。
- **纵深兜底（`desktopPairingHelpers.ts`）**：`formatDesktopPairError()` 对 Tauri 缺失命令或权限/ACL 拒绝类英文错误（`not found`、`unknown command`、`not allowed`、`permission`、`acl`，不区分大小写）明确映射为中文升级提示 `当前桌面客户端版本过旧，请前往工作台「客户端下载」安装新版`，并完整保留原有配对码失效（`401`）、限流（`429`）与网络错误映射。
- **Headless Chrome 三态实测（`1440×900` & `1366×768`）**：

| 状态 | 视口 | 关键实测指标 | 溢出指标（`overflowX / docY / scrollY`） | 控制台 / 页面 / Hydration 错误 |
| --- | --- | --- | --- | --- |
| 态 1 · 普通 Web SSR（无 `__TAURI__`） | `1440×900` / `1366×768` | `pairingGate=0`，`banner=0`，`topbarDownloadBtn=1`，`#client-downloads=1` | `0 / 0 / 0` | `0 / 0 / 0` |
| 态 2 · 旧版远程 Tauri 壳（Web SSR 注入 `__TAURI__`） | `1440×900` / `1366×768` | `pairingGate=0`，`legacyIpcCalls=0`，单行引导条 `30px` 含 `/system#client-downloads` 与关闭按钮；关闭后 `sessionStorage=1` 且刷新保持关闭，`#client-downloads=1` | `0 / 0 / 0` | `0 / 0 / 0` |
| 态 3 · 本地打包桌面端（`export:desktop` + mock `__TAURI__`） | `1440×900` / `1366×768` | 未配对进入 `DesktopPairingGate`（`连接工作台`），已配对进首页且隐藏下载；全程 `banner=0` | `0 / 0 / 0` | `0 / 0 / 0` |

## 多级记忆全生命周期治理与对话可解释性（Memory v2，`feat/memory-v2-workspace`）

基于后端 P0+P1 多级记忆契约（[memory-v2.md](../04-application/memory-v2.md)，基线 `feat/memory-v2-backend` @ `2f102c55`），在温润鼠尾草（方案 B）视觉体系下完成工作台全链路升级：

### 1. `/ai/memory` 全生命周期治理页重构与死代码清理
- **删除死代码**：移除零引用的 `apps/workspace/src/features/memory/MemoryPanel.tsx`，并在 `entry-contract.ts` 中显式断言其不再存在或被引用。
- **独立适配层 `memoryApi.ts`**：统一走 `personaApi.ts`（桌面态自动 1:1 映射 `/api/mobile/v1/memory/*`），精准对齐后端 JSON 字符串 `value` 解析/编辑往返、`pinned`（响应 `0|1` / 写入 `boolean`）、`state` 枚举与真实 `total` 分页。
- **紧凑 6 Tab 治理布局**：`画像` | `主题` | `时间线` | `待审核`（实时角标计数） | `已审历史`（已通过 / 已拒绝分页回溯） | `短期专注`（复用 `<WorkingStatePage embedded />`，原 `/focus` 路由保持 100% 兼容）。
- **顶部工具栏与完整治理**：
  - **服务端防抖跨层搜索**（`GET /api/memory/search?q=...&state=...&limit=...&offset=...`），展示跨层级命中与真实 `total`，清空恢复当前 Tab；
  - **状态筛选胶囊**（`活跃` / `已归档` / `已抑制` / `全部`）与 **`+ 新增`** 内联创建表单（支持新增画像 / 主题 / 时间线）；
  - **全生命周期操作（零原生弹窗）**：画像与主题支持置顶/取消置顶与行内编辑纠错；画像、主题与时间线均支持通过页内轻原因确认条执行归档 / 抑制 / 恢复（严禁 `window.confirm` / `alert` / `prompt`），以及点击「来源」按需展开 `GET /api/events/:id` 隐私安全溯源摘要与真实 `total` 分页控件。
- **提案审核减负**：`待审核` Tab 支持审前直接内联修订 `key` / `proposedValue`（修订后显示 `已修订` 轻标签）、一键快捷原因胶囊（`符合事实` / `临时情绪` / `不准确`）与可选 `reason`（留空不传，不再拦截），审核后派发 `notifyMemoryProposalsChanged()` 实时同步左栏与首页角标。

### 2. `/ai/review` 置信度与来源原文修复
- `dailyReviewApi.ts` 与 `AiReviewPage.tsx` 正确解析并展示 `GET /api/reviews/daily` 返回的真实 `confidence` 百分比、`sourceText` 来源原文及已解码 `proposedValue`（同步兼容 404 降级聚合分支）；
- 同步接入快捷原因胶囊（`符合事实` / `临时情绪` / `不准确`）与可选 `reason` 一键接受/拒绝。

### 3. 对话动作卡 `directApply` 与 `injectedMemories` 引用记忆可解释性
- **`ChatActionCards.tsx` + `chatActionsApi.ts`**：仅对 `kind === "memoryProposal"` 在 `pending` 可操作态展示 **`直接记住`**（`{ requestId, directApply: true }`）与 **`加入待审`**（`{ requestId, directApply: false }`）+ **`忽略`**；成功后分别展示 **`已记住`** / **`已加入待审`** 回执并触发 `notifyMemoryProposalsChanged()`；`todo` / `calendar` 严格只传 `{ requestId }` 并保持原有「确认 / 忽略」与「已添加」态不变。
- **`InjectedMemoriesBadge.tsx` + `chatSyncApi.ts` + `WorkspaceChatProvider.tsx`**：白名单归一化 6 类引用来源（`profile` 画像、`topic` 主题、`timeline` 时间线、`conversation` 对话、`study` 考研、`workspace` 工作台），在 `POST /api/chat`（及桌面 `/api/mobile/v1/chat`）首发响应即挂载至当轮助手气泡并与 `GET /api/chat/sync` 合并保持同构，在首页 `TodayAgentCanvas`、`/ai`（`AiChatPage`）与 `ChatDock` 渲染轻巧折叠标签 **`本次引用 N`**（空数组或未返回时零占位）。

### 4. `/system` Web-only 随手记分析失败任务重试
- Web 模式下（`!isDesktop && !isDesktopBundle()`）自动读取 `GET /api/analysis-jobs?status=failed&limit=20&offset=0`，在「运行总览」展示紧凑单行「随手记分析失败」列表（含本地化错误摘要、尝试次数与时间），点击「重试」提交 `POST /api/analysis-jobs/:id/retry`（正文 `{}`，兼容 `202` 响应后刷新）；
- 桌面模式（`isDesktopBundle()`）安全跳过请求并隐藏该区块，绝不发出 `404`。

### 5. Headless Chrome 实测结果（`1440×900`，Memory v2）
| 页面 / 场景 | 主题 | 关键实测验证 | `overflowX` | 控制台 / 页面错误 |
| --- | --- | --- | --- | --- |
| `/ai/memory` 画像 Tab | 浅色 & 深色 | 6 Tab、服务端搜索命中 `1` 条、状态筛选、置顶/编辑/软治理/来源按钮、真实 `total=25` 分页（浅 `rgb(242, 237, 228)` / 深 `rgb(25, 24, 22)`） | `0` | `0 / 0` |
| `/ai/memory` 待审核 / 已审历史 / 短期专注 | 浅色 | 审前内联编辑 `proposedValue` + `已修订` 标签 + 3 个快捷原因胶囊 + 空 `reason` 一键接受通过；历史与短期专注 Tab 正常渲染 | `0` | `0 / 0` |
| 首页 `/` `TodayAgentCanvas` | 浅色 | `引用记忆 3` 折叠/展开列出画像/主题/时间线；`直接记住`（`directApply: true` → `已记住`）与 `加入待审`（`directApply: false` → `已加入待审`）全通过 | `0` | `0 / 0` |
| `/ai/review` 晚间复盘 | 浅色 | 真实置信度 `64%`、来源原文与快捷原因胶囊展示正常，空 `reason` 接受通过 | `0` | `0 / 0` |
| `/system` Web 态 & 桌面态 | 浅色 | Web 态加载 2 条失败 `analysis_jobs` 并 `202` 重试成功（余 `1` 条）；桌面态 `analysis-jobs` 请求数 `0` 且区块隐藏 | `0` | `0 / 0` |

## 对话自动加待办卡片、一键撤销与桌面来源徽标修正（`feat/chat-auto-todo-workspace`）

基于核心后端 `feat/chat-auto-todo-fix`（`e4058d2e`），完成工作台 Web 与 Windows 桌面端自动生效待办卡片、一键撤销及消息来源徽标精准区分：

### 1. 自动加待办状态优先级与一键撤销（`chatActionsApi.ts`、`ChatActionCards.tsx`、`WorkspaceChatProvider.tsx`）
- **新增字段归一化**：`normalizeChatActions` 保留并白名单归一化 `autoApplied?: boolean`、`canUndo?: boolean`、`undone?: boolean` 及 `result.autoApplied?: boolean`。
- **严格渲染优先级（仅作用于 `kind === "todo"`；`calendar` 与 `memoryProposal` 保持既有交互 100% 不变）**：
  1. `undone === true`（或本地撤销成功瞬态 `transient.status === "undone"`）→ 展示 **「已撤销」**（无按钮）；
  2. `status === "confirmed"` 且 `autoApplied === true` → 展示 **「已加入待办」**；当 `canUndo === true` 时显示轻巧 **「撤销」** 按钮（零 `window.confirm`/`alert`/`prompt`，一键撤销并防重入）；
  3. 手动 `confirmed` 待办（`!autoApplied`）→ 展示 **「已添加」**；当 `canUndo === true` 时同样显示 **「撤销」** 按钮；
  4. `status === "pending"` → 保持 **「确认 / 忽略」**（非原设备 `!canConfirm && !canDismiss` 保持 **「待原设备确认」**）；
  5. 普通 `dismissed`（`undone !== true`）保持 **「已忽略」**，`expired` 保持 **「已过期」**。
- **一键撤销接口与幂等重试**：`undoChatAction(actionId, requestId)` 严格向 `POST /api/chat/actions/:actionId/undo` 仅发送 `{ requestId }`（桌面打包态由 `personaApi.ts` 自动 1:1 映射至 `/api/mobile/v1/chat/actions/:actionId/undo`）；网络/5xx 失败重试经 `getOrCreateActionRequestId(actionId, "undo", store)` 复用同一 `requestId`；`sharedActionStateMap` 同步支持 `undoing` / `undone` 跨面板瞬态同步（`TodayAgentCanvas`、`/ai`、`ChatDock`）；收到 `409` 时展示简短中文冲突提示并触发会话增量同步与待办刷新。
- **右侧「今日待办」实时联动**：`WorkspaceChatProvider` 通过 `collectUnseenAutoAppliedTodoActionIds` / `collectUnseenUndoneTodoActionIds` 对 `POST /api/chat` 回执及 `GET /api/chat/sync` 增量同步到的新增自动待办（未撤销）与他端撤销事件去重触发一次 `notifyRuntimeWorkChanged()`（初始化与翻页历史仅记入已见集合、不重复触发），撤销成功后即时切换为「已撤销」、调用 `notifyRuntimeWorkChanged()` 并广播跨标签同步。

### 2. 消息来源徽标修正（`chatSyncApi.ts`）
- `formatOriginBadge` 在 `origin.channel === "mobile"` 时按 `origin.label` 精准区分：`Windows`（兼容大小写与 `desktop`）显示 **「桌面」**，`Android`（及其他手机端）显示 **「手机」**；`Web`（`null`）与 `Telegram`（`Telegram`）保持原逻辑不变，覆盖 `TodayAgentCanvas`、`AiChatPage`、`ChatDock` 与 `ConversationHistoryModal`（`lastOrigin`）。

### 3. Headless Chrome 实测结果（`1440×900`）
| 场景 | 关键实测验证 | 溢出（`overflowX / docOverflowY`） | 控制台 / 页面 / Hydration 错误 |
| --- | --- | --- | --- |
| 消息来源徽标 & 历史卡片 | `origin: { channel: "mobile", label: "Windows" }` 渲染 `桌面`、`Android` 渲染 `手机`；`undone: true` 渲染 `已撤销`（`0` 按钮），普通 `dismissed` 渲染 `已忽略` | `0 / 0` | `0 / 0 / 0` |
| 自动加待办 & 一键撤销 | 发送消息返回 `autoApplied: true, canUndo: true` 卡片显示 `已加入待办` + `撤销` 且右侧 `今日待办` 即时刷新出现新待办（`1 → 2`）；点击 `撤销` 发出 `POST /api/chat/actions/:id/undo` 仅带 `{ requestId }`，卡片切为 `已撤销`（`0` 按钮）且右侧 `今日待办` 即时移除（`2 → 1`） | `0 / 0` | `0 / 0 / 0` |
| `409` 冲突撤销 | 模拟 `409` 返回，卡片展示中文提示 `该待办已撤销或已完成，无法撤销（409）。` 并自动触发 `/api/chat/sync` 刷新收起已失效的 `撤销` 按钮 | `0 / 0` | `0 / 0 / 0` |

## 2028 考研强时间盒视图、课表/日历叠加与复盘联动（`feat/study-plan-timetable-workspace`）

基于核心后端 `feat/study-plan-timetable-backend`（`9a73e256`）及权威契约 [study-plan.md](../04-application/study-plan.md)，延续方案 B 温润鼠尾草审美（浅 `#F2EDE4` / `#FCFAF6` / `#4A6349`，深 `#191816` / `#21201D` / `#7DA17B`），零 `window.confirm` / `alert` / `prompt`，严格禁止任何课表导入/课程新建/编辑/删除 UI：

### 1. `/study` 28 考研强时间盒主视图（`StudyWorkspacePage.tsx` + `studyApi.ts`）
- **侧栏与导出对齐**：桌面左栏（`WorkspaceSidebar.tsx`）与移动端抽屉（`MobileWorkspaceNav`）在「日历」正下方新增紧凑入口 **`考研`**（`/study`）；`export-desktop-static.mjs` 纳入 `study/index.html` 产物校验；`personaApi.ts` 保留 `PersonaApiError.payload` 并对 `/api/study/*` 自动 1:1 透传桌面态 `/api/mobile/v1/study/*`。
- **顶部紧凑总览条**：展示 `2028 考研` + `距初试 XXX 天`、三段备考阶段胶囊（`基础` / `强化` / `冲刺`，点击直调 `PATCH /api/study/plan`）、目标院校（默认 `择校中`）/ 初试日期 / 每日目标分钟轻量内联编辑，以及 `tabular-nums` 本周完成/已排时长与连续天数 `streakDays`。
- **4 科进度卡**（`数学一 / 英语一 / 政治 / 控制工程`）：4 列并排（窄屏自适应 2/1 列），含左侧柔和科目色条、偏好时段短标签（`上午 / 下午 / 晚间`）、本周分钟进度条、单元进度 `completedUnits / totalUnits`、`+1` 快捷步进与内联编辑（调 `PATCH /api/study/subjects/:id`）。
- **强时间盒日程与排程**：
  - `一键排今日` / `一键排本周` 配合 `replaceAuto`（「替换未完成自动块」）开关，先请求 `POST /api/study/schedule/generate`（`dryRun: true`）展开页内轻量预览条展示拟生成块数、时长、替换数与本周剩余缺口，点击 **`确认排入`** 才以 `dryRun: false` 落库；
  - `+ 新增时间块`（调 `POST /api/study/blocks`，亦支持点选 `freeSlots` 空档自动填表）：收到 `409` 时原地列出冲突的课程/日程/学习块（类型、名称、时段），支持修改时段或点击 **`仍强制重叠写入`**（`allowOverlap: true`）；
  - 日 / 周混排时间轴：后端投影课次 `courses[]` 标以柔和 **`课程`** 徽标且严格只读（无课表时仅显示 **`课表待写入`**）；学习块 `blocks[]` 支持页内 **`完成`** / **`+1`** / **`跳过`** / **`重开`** / **`删除`**，并派发 `STUDY_DATA_CHANGED_EVENT` 联动全站。

### 2. 日历 `/calendar`、首页右侧栏与 `/ai/review` 复盘联动
- **`/calendar`（`CalendarWorkspace.tsx`）**：监听 `STUDY_DATA_CHANGED_EVENT` 拉取 `GET /api/study/blocks?startDate=...&endDate=...`，在月 / 周 / 日视图及右侧议程按时间自然叠加只读课次（带 `课程` 徽标、无编辑/删除按钮）与交互式学习块（带科目色点，支持直接完成 / 跳过 / 重开 / 删除），绝不向 `calendar_events` 重复写入，兼容离线/空态静默降级。
- **首页 `/` 右侧今日上下文栏（`WorkspaceOverview.tsx`）**：新增极简可折叠条 **`28 考研 · 距初试 X 天`**（标题点击直达 `/study`，右侧展示今日课程数 `课 N` 与今日完成比 `成 X/Y`），列出 `todayBlocks` 支持页内一键勾选完成并触发 `STUDY_DATA_CHANGED_EVENT`；精细重平衡右侧栏五段比例，确保 `1440×900` 下 **今日待办 + 日程 + 28 考研条 + 每日总结 + 待跟进（含 Orca 行与底部提示）** 全部清晰可见、零底沿裁切、零外层滚动。
- **每日复盘 `/ai/review`（`dailyReviewApi.ts` + `AiReviewPage.tsx`）**：归一化 `GET /api/reviews/daily` 可选字段 `studySummary`，有考研数据时在三列卡片上方渲染单行紧凑 `review-study-strip`（展示阶段、倒计时、完成块数、投入/目标分钟及各科完成明细）；旧后端或无考研数据时完全隐藏不占位，不破坏一屏三列紧凑布局。

### 3. Headless Chrome 实测结果（`1440×900`，浅色 & 深色）
| 页面 / 场景 | 主题 | 关键实测验证 | 布局与溢出指标 | 控制台 / 页面 / Hydration 错误 |
| --- | --- | --- | --- | --- |
| `/study` 主视图与交互 | 浅色 & 深色 | 浅 `rgb(242, 237, 228)` / `rgb(252, 250, 246)`，深 `rgb(25, 24, 22)` / `rgb(33, 32, 29)`；4 科卡片完整、课程按钮数 `0`、无任何课表导入文案；`一键排今日` dryRun 预览→确认排入（`3 → 4` 块）、`409` 冲突提示含 `自动控制原理`→`仍强制重叠写入`（`4 → 5` 块）、打卡完成（`doneBlocks: 2`）全通过 | `overflowX = 0` | `0 / 0 / 0` |
| 首页 `/` 右侧上下文栏 | 浅色 | 全部 5 区块完整落于视口：`rail 42→892 (850px)`、`todos 110→210`、`calendar 210→388`、`study 388→486 (98px)`、`summary 492→625 (133px)`、`followup 630→885 (255px)`、`orcaRow 802→822`、`orcaHint 844→856`（距底沿留白 `29px`，`followupScrollOverflow = 0`、`orcaBottomClipped = false`） | `docOverflowY = 0`、`scrollOverflowY = 0`、`overflowX = 0` | `0 / 0 / 0` |
| `/calendar` 月/周视图叠加 | 浅色 | 议程与周视图同时展示只读课次（`agendaCourses = 2`、`agendaCourseButtons = 0`、`timeCourses = 2`）与学习块（`agendaBlocks = 5`、`timeBlocks = 5`） | `overflowX = 0` | `0 / 0 / 0` |
| `/ai/review` `studySummary` 联动 | 浅色 | 有 `studySummary` 时展示单行紧凑摘要条与 4 科明细；省略 `studySummary` 时 `stripPresent = false` 零占位 | `docOverflowY = 0`、`scrollOverflowY = 0`、`overflowX = 0` | `0 / 0 / 0` |

## Web 工作台对外应用显示名统一为 `Today`（`feat/rename-app-today-workspace`）

基于本地 `develop` 基线 `fde462c`，在独立话题分支 `feat/rename-app-today-workspace` 完成工作台全部面向用户应用显示名统一为首字母大写的 **`Today`**，同时严格保持协议与技术标识符向后兼容：

- **PWA 与路由元数据**：`apps/workspace/app/manifest.ts`（`name: "Today 工作台"`、`short_name: "Today"`、`description`）、`apps/workspace/src/features/pwa/pwaMetadata.ts`（`applicationName: "Today"`、`appleWebApp.title: "Today"`）、三大路由组布局 `app/(workspace)/layout.tsx` / `app/(modules)/layout.tsx` / `app/(ai)/layout.tsx` 与 `app/(modules)/system/page.tsx` 统一采用 `Today` 品牌标题与描述。
- **品牌标识与离线页**：`WorkspaceSidebar.tsx`、`MobileWorkspaceNav.tsx`（`Today 工作台`）与 `app/(workspace)/offline/page.tsx`（`Today`）统一展示 `Today`。
- **客户端下载卡片兼容渲染**：`releasesApi.ts` 新增纯函数 `formatReleaseAppName()`，在 `ClientDownloadsSection.tsx` 中将未上架兜底与后端返回的大小写 `today` 均统一展示为 **Android（Today）** 与 **Windows 桌面端（Today）**，同时保留 `releasesApi.ts` 协议层 `appName` 字段解析与既有测试契约不变。
- **严格保兼容边界（零改动）**：`today://pair` 扫码与深度链接协议前缀（`mobilePairingQr.ts`、`desktopPairingHelpers.ts`、`DesktopPairingGate.tsx`）、后端 API 路径与字段值、`.today-*` CSS 类名、环境变量、storage key 与路由路径均原样保留；相关断言已纳入 `apps/workspace/scripts/entry-contract.ts`。

## 会话严格隔离、POST 即时引用与 6 类引用来源徽标（`feat/chat-isolation-workspace`）

基于核心后端 `feat/chat-isolation-ondemand-recall`（`4553929d`）完成工作台 Web 与 Windows 桌面端对接：

### 1. 显式 `personal:*` `conversationId` 校验与防越界收口（`conversationId.ts`、`chatSyncApi.ts`、`WorkspaceChatProvider.tsx`）
- 新增 `isValidPersonalConversationId` 与 `normalizePersonalConversationId`，严格限定会话标识仅为 `personal:main` 或 `personal:<uuid>`，拒绝并兜底收口空值、裸 UUID、`workspace:*`、`mobile:*`、`telegram:*` 等非个人命名空间；
- 覆盖本地存储恢复（`readStoredConversationPreference` / `persistConversationPreference`）、会话切换（`selectConversation`）、列表归一化（`normalizeConversationSummary` / `resolveActiveConversationId`）、请求构造（`createChatRequest`、`buildChatSyncPath`、`updateChatConversation`、`archiveChatConversation`）及 `POST /api/chat`（桌面端 1:1 映射 `POST /api/mobile/v1/chat`），确保发送与同步始终显式携带合法 `personal:*`。

### 2. 动作卡片 `409 conversation_archived` 归档只读联动（`chatActionsApi.ts`、`ChatActionCards.tsx`、`WorkspaceChatProvider.tsx`）
- `classifyChatActionError` 对 `confirm`、`dismiss`、`undo` 任一操作收到的 `409 conversation_archived`（兼容 `message` 与 `payload.error`）统一归类为 `conversationArchived: true` 并展示清晰中文提示 **「当前对话已归档，请先恢复后再操作」**（`memoryProposal` 直接记住亦优先保留该归档提示，不被覆盖为不支持直接记住）；
- `ChatActionCards.tsx` 在三类操作命中 `409 conversation_archived` 时统一触发 `WorkspaceChatProvider.handleConversationArchived()`：立即将该会话标记为已归档只读态（显示底部「已归档 · 恢复对话」条并禁用输入框）、广播跨标签页同步，并刷新活跃会话列表、含归档会话元数据及当前会话增量同步，全程零 `window.confirm` / `window.alert` / `window.prompt`。

### 3. 6 类 `injectedMemories` 来源徽标与 `POST /api/chat` 首发即渲染（`chatSyncApi.ts`、`InjectedMemoriesBadge.tsx`、`demo-workspace.css`、`WorkspaceChatProvider.tsx`）
- **`chatSyncApi.ts`**：`InjectedMemoryTier` 扩展为 `"profile" | "topic" | "timeline" | "conversation" | "study" | "workspace"`，白名单严格解析并去重（过滤未知或残缺 tier）；`injectedMemoryTierLabel` 精确映射为 `画像` / `主题` / `时间线` / `对话` / `考研` / `工作台`。
- **`InjectedMemoriesBadge.tsx` & `demo-workspace.css`**：折叠按钮文案升级为 **「本次引用 N」**；空数组 `[]` 或未返回时返回 `null` 零占位；为新增 `conversation`（温润灰蓝）、`study`（温润灰紫）、`workspace`（温润陶褐）补齐方案 B 浅/深色低饱和胶囊样式，与既有 `profile` / `topic` / `timeline` 协调统一。
- **`WorkspaceChatProvider.tsx`**：新增 `buildTurnFromPostChatResponse`，发送 `POST /api/chat`（含桌面 `/api/mobile/v1/chat`）收到顶层 `injectedMemories` 后立即归一化并挂载至当轮助手回复气泡（无需等待下一次 `GET /api/chat/sync`，且不提前推进 `latestSyncSeq` 水位线），后续 `GET /api/chat/sync` 增量合并保持同构一致，`TodayAgentCanvas`、`/ai` 与 `ChatDock` 均即时呈现。

## 28 考研英语 5 段跨午夜排程与墨墨背单词实时进度（`feat/maimemo-english-schedule-workspace`）

基于核心后端 `feat/maimemo-english-schedule-backend`（`5cbb95cc`），在严格保持方案 B 温润鼠尾草紧凑简约风格、零课表导入 UI、零前端直连 `open.maimemo.com` / 零 Token 读写的前提下，完成 Today 首页右侧面板、`/study` 主视图与 `/calendar` 日历叠加的全链路适配：

### 1. 跨午夜强时间盒保序与 `durationMinutes` 精确汇总（`studyApi.ts`、`WorkspaceOverview.tsx`、`StudyWorkspacePage.tsx`、`CalendarWorkspace.tsx`）
- **保序与跨午夜标识**：`normalizeStudyOverview` 与 `normalizeStudyBlocksResponse` 严格保留后端返回顺序，完整解析（及缺省推导）`dayOffset`；当 `dayOffset === 1` 时统一经 `formatStudyBlockTimeRange` 渲染为 **`次日 00:30–00:40`** 并正常支持一键勾选打卡。
- **三处视图一致防重排**：
  - **Today 首页右侧 28 考研条（`OverviewStudyStrip`）**：按后端返回顺序直接展示 5 段英语时间盒，标题栏紧凑显示按 `durationMinutes` 汇总的计划分钟数（如 `185分` / `95分`）与完成比（`成 1/5`）；
  - **`/study` 主视图（`StudyWorkspacePage.tsx`）**：混排时间轴通过 `getStudyEntrySortKey`（`date | dayOffset | HH:MM`）保证 `dayOffset === 1` 始终排在同学习日晚间之后，日/周分组头清晰显示按 `durationMinutes` 汇总的计划/完成分钟数（例如 `19:30–20:00` 计 `25` 分钟，周一至周六 5 段共 `185` 分钟、周日纯复习 3 段共 `95` 分钟）；
  - **`/calendar` 日历叠加（`CalendarWorkspace.tsx`）**：右侧议程改用 `getStudyEntrySortKey` 排序并展示当日 `考研计划 XXX 分钟`，周/日小时网格新增按需呈现的底沿 **`次日`** 独立条（`.calendar-overnight-row`），彻底杜绝 `00:30–00:40` 被错误挪至早间时段。

### 2. 墨墨背单词实时进度紧凑条与四态降级（`MaimemoProgressStrip.tsx` + `studyApi.ts`）
- **冷启动零误判**：Today 右侧 28 考研条与 `/study` 均先渲染 `overview.todayBlocks`，同时**独立发起 `GET /api/study/maimemo`** 拉取实时进度（仅当 `overview.maimemo?.configured === true` 时可作为初始占位，**绝不用 `overview.maimemo` 为 `null` 或缺省判定未配置**）；提供轻量「刷新」按钮触发 `GET /api/study/maimemo?refresh=1`。
- **桌面静态导出兼容**：`personaApi.ts` 自动将 `/api/study/maimemo` 与 `/api/study/maimemo?refresh=1` 1:1 映射至 `/api/mobile/v1/study/maimemo` 并原样保留 `query.refresh = "1"`。
- **四态展示规范（严禁未配置/异常态输出 `0/0`）**：
  - **正常态（`ok`）**：紧凑展示 `墨墨 41/100 词（41%）· 6 分钟` + 极细鼠尾草绿进度条（`/study` 同行附 `剩 59 词`）；
  - **陈旧态（`stale: true`）**：保留进度数值与进度条，轻标 `缓存`、更新时间及后端脱敏说明；
  - **未配置态（`configured === false` 或 `status === "unconfigured"`）**：轻显 `墨墨未配置`，零进度条、零 `0/0`；
  - **异常/限流/鉴权失效态（`error` / `rate_limited` / `unauthorized` 且 `progress === null`）**：展示脱敏中文提示与「重试」按钮（触发 `?refresh=1`），不阻塞 Today 主视图且绝不输出 `0/0`。
- **静默 404 治理**：`WorkspaceDataProvider.tsx` 仅在冻结知识路由（`/knowledge`、`/inbox`、`/tags`）按需拉取静态 `/data/knowledge.json`，消除主工作台在未同步 Vault 静态索引环境下的无意义 404 控制台噪音。

### 3. Headless Chrome 实测结果（`1440×900`，浅色 & 深色）

| 页面 / 主题 | 视觉与布局指标 | 业务与交互验证 | `overflowX / docY / scrollY` | `console / page / hydration` 错误 |
| --- | --- | --- | --- | --- |
| Today `/` 浅色（`1440×900`） | 浅 `rgb(242, 237, 228)`，右侧栏 `850px`，28 考研区 `162px` 同屏可见墨墨条 + 全部 5 段英语块，`orcaHintBottom = 862` vs `followUpBottom = 885`（底沿零裁切，`followUpBodyOverflowY = 0`） | `185分` / `成 1/5`、`墨墨 41/100 词（41%）· 6 分钟`、第 5 段 `次日 00:30–00:40`；点击刷新触发 `?refresh=1` 更新至 `45/100`；勾选 `次日 00:30–00:40` 打卡成功 | `0 / 0 / 0` | `0 / 0 / 0` |
| Today `/` 深色（`1440×900`） | 深 `rgb(25, 24, 22)`，右侧栏 5 区块完整无裁切（`orcaClipped = false`） | 同上，深色鼠尾草进度条与 `次日 00:30–00:40` 高亮清晰 | `0 / 0 / 0` | `0 / 0 / 0` |
| `/study` 浅色 & 深色（`1440×900`） | 浅 `rgb(242, 237, 228)` / 深 `rgb(25, 24, 22)` | 墨墨实时卡 + 4 科卡 + `已完成 30 / 185 分钟 · 1/5 块` + 5 段按序排列（末项 `次日 00:30–00:40`）；实测 `stale` / `unconfigured` / `unauthorized` 三态均正确脱敏且零 `0/0` | `0 / 0 / 0` | `0 / 0 / 0` |
| `/calendar` 浅色（`1440×900`） | 浅 `rgb(242, 237, 228)` | 右侧议程顶部显示 `考研计划 185 分钟 · 已完成 1/5 块`，5 段保序排列末项 `次日 00:30` | `0 / 0 / 0` | `0 / 0 / 0` |

## 方案一墨墨节奏 + 考研未完成弹性结转（`feat/study-flexible-carryover-workspace`，对应架构师 item 103）

基于核心后端基线 `feat/study-flexible-carryover-backend`（`90055f6a`），移除静态 315 条灌库假设，在严格延续方案 B 温润鼠尾草紧凑简约风格、零 `window.confirm`/`alert`/`prompt`、零课表导入 UI、零前端直连 `open.maimemo.com` / 零 Token 读写的前提下，落地 Today、`/study` 与 `/ai/review` 全链路弹性结转与墨墨参考节奏：

### 1. 桌面静态导出 API 映射与错误体对齐（`personaApi.ts` + `studyApi.ts`）
- `mapWorkspacePathToDesktopMobilePath` 在桌面静态导出态下 1:1 映射全部新增与既有学习/复盘接口至 `/api/mobile/v1/*`：
  - `GET /api/study/maimemo` 与 `GET /api/study/maimemo?refresh=1` → `/api/mobile/v1/study/maimemo`（保留 `query.refresh = "1"`）；
  - `POST /api/study/blocks/:id/carryover` → `/api/mobile/v1/study/blocks/:id/carryover`；
  - `POST /api/study/carryover/reschedule` → `/api/mobile/v1/study/carryover/reschedule`；
  - `GET /api/reviews/daily?date=YYYY-MM-DD` → `/api/mobile/v1/reviews/daily`（保留 `query.date`）。
- `personaApi.ts` 与 `extractStudyCarryoverErrorMessage` 统一兼容非 2xx JSON 错误体中的 `error` 与 `message` 字段，确保 409 中文提示原样呈现在对应结转区域内。

### 2. 墨墨进度主条、昨日余词弹性提示与可折叠参考节奏（`MaimemoProgressStrip.tsx` + `studyApi.ts`）
- **冷启动 `{ carryover }` 防误判**：`hasMaimemoStatusPayload` 与 `normalizeMaimemoResponse` 识别后端冷启动 `overview.maimemo` 仅含 `{ carryover: {...} }`（缺失 `configured`/`status`/`progress`）的场景，保持 `overview.maimemo = null`、绝不误判为 `墨墨未配置` 或 `0/0`，同时将初始 `maimemoCarryover` 传入展示，并由独立 `GET /api/study/maimemo` 驱动实时进度与最新 `carryover` 刷新。
- **昨日余词弹性提示**：通过 `formatMaimemoCarryoverHint` 在 `carryover.yesterdayRemaining > 0` 时轻巧展示 **`昨日余 {N} 词可弹性补学`**（若 `recentUnfinishedDays > 1` 且 `recentRemainingTotal > 0`，同步附加 **`近7天余 {M} 词`** 与完整 `title`）；`yesterdayRemaining <= 0` 或缺失时完全隐藏零占位。
- **默认收起「参考节奏」（零写库、零复选框、纯文本）**：通过纯函数 `getMaimemoReferenceRhythm(dateKey)` 按当前学习日期（或 `Asia/Shanghai` 当日）判断星期，点击轻量「参考节奏」按钮展开：
  - 周一至周六 5 段参考：`10:00 基础新学 · 14:30 核心新学 · 19:30 基础复习 · 21:30 核心复习 · 次日 00:30 错词快刷`；
  - 周日纯复习 3 段：`19:30 基础复习 · 21:30 核心复习 · 次日 00:30 错词快刷`。

### 3. 考研未完成学习块弹性结转（Today 右侧面板 + `/study` 主视图）
- **空态零占位**：当 `carryover.unfinishedCount === 0`（或无 `carryover`）时，Today 与 `/study` 结转区均完全隐藏不占空间。
- **Today 右侧 `28 考研` 条（`WorkspaceOverview.tsx`）**：
  - 默认收起为单行紧凑条 **`待弹性补学 · {count} 项（{minutes}分）`**，不破坏 `1440×900` 桌面首屏高度与底部 Orca 提示卡完整度；
  - 展开后列出近 7 天过期未完成项（原日期、科目、标题、时长及 `dayOffset === 1` 的 **`次日`** 轻标签），每项提供 **`顺延今日`**、**`补完`**、**`放下`** 紧凑按钮与可关闭的 409 区域内中文错误条，成功后经 `STUDY_DATA_CHANGED_EVENT` 即时刷新概览、今日学习块与日历状态。
- **`/study` 主视图（`StudyWorkspacePage.tsx`）**：
  - 在今日计划上方展示紧凑弹性结转面板（标题计数 + 按科目小胶囊 + 一键 **`全部顺延今日`** 按钮，调用 `POST /api/study/carryover/reschedule` 传入当前目标日期 `targetDate`）；
  - 单条支持 **`顺延今日`** / **`补完`** / **`放下`**；批量部分顺延时经 `formatCarryoverBatchSummary` 明确展示 **`已顺延 X 项，Y 项空档不足保留待补`** 并在每条未顺延项下直接展示 **`unplaced[].reason`**。

### 4. 晚间复盘 `/ai/review` 轻联动（`dailyReviewApi.ts` + `AiReviewPage.tsx`）
- `normalizeDailyReviewStudySummary` 解析 `GET /api/reviews/daily?date=YYYY-MM-DD` 返回的 `studySummary.carryover`（`{ unfinishedCount, unfinishedMinutes, yesterdayRemaining }`）；
- 通过 `formatDailyReviewStudyCarryoverLine` 在 `unfinishedCount > 0` 或 `yesterdayRemaining > 0` 时于考研复盘摘要条内轻巧渲染单行（如 `待弹性补学 3 项（100分） · 墨墨昨日余 59 词`）；两者均为 0 或缺失时完全隐藏零占位。

### 5. Headless Chrome 实测结果（`1440×900`，浅色 & 深色）

| 页面 / 主题 | 视觉与布局指标 | 业务与交互验证 | `overflowX / docOverflowY` | `console / page / hydration` 错误 |
| --- | --- | --- | --- | --- |
| Today `/` 冷启动 + 浅色（`1440×900`） | 冷启动仅含 `{ carryover }` 时保持 `mode="loading"`（`墨墨同步中…`）且即时展示 `昨日余 59 词可弹性补学 · 近7天余 64 词`；加载完成后右侧栏底沿 Orca 提示卡完整可见（`orcaBottomClipped = false`，底距 `30px`） | 默认收起 `参考节奏`（展开显示 5 段纯文本、0 复选框）与 `待弹性补学 · 3 项（100分）`；展开显示 `次日` 标签，实测单条 `409` 原地展示中文提示与点击 `补完` 计数实时 `3 → 2` | `false / 0` | `0 / 0 / 0` |
| Today `/` 深色（`1440×900`） | `data-theme="dark"`，右侧栏 5 区块完整，Orca 提示卡零裁切（`orcaBottomClipped = false`） | 同上，温润深色鼠尾草对比清晰 | `false / 0` | `0 / 0 / 0` |
| `/study` 浅色 & 深色（`1440×900`） | 浅/深主题卡片层级紧凑一致，结转区位于今日计划正上方 | 墨墨昨日余词胶囊 + 折叠 `参考节奏`（周四显示 5 段、切换至周日显示 3 段纯复习）；点击 `全部顺延今日` 验证部分顺延提示 `已顺延 1 项，2 项空档不足保留待补`、行内 `unplaced[].reason` 与已顺延块即时落入今日计划 | `false` | `0 / 0 / 0` |
| `/ai/review` 浅色 & 深色（`1440×900`） | 一屏三列紧凑布局完好 | 考研复盘摘要条轻展示单行 `待弹性补学 3 项（100分） · 墨墨昨日余 59 词` | `false` | `0 / 0 / 0` |

## 首页双模式布局切换（「今日居中 / Agent 居中」，`feat/workspace-home-layout-toggle`）

基于本地 `develop@6d6c567bf07369fb0e7e49dba2e8630b1d3f9dc9` 在独立分支 `feat/workspace-home-layout-toggle` 完成首页纯前端双模式布局切换（不改动后端接口，Web 与 Windows 桌面端本地静态包同时生效）。

### 1. 持久化与实时同步（`appearance.ts` + `ApplicationFrame.tsx`）
- 在 `WORKSPACE_APPEARANCE_KEY`（`persona-workspace-appearance`）新增 `homeLayout: "today-center" | "agent-center"`，**默认值 `"today-center"`**（今日居中 + Agent 在右）。
- `parseWorkspaceAppearance` / `normalizeWorkspaceHomeLayout` 对缺失、旧版无 `homeLayout` 字段、非法值或损坏 JSON 均安全回退为 `"today-center"`；`saveWorkspaceAppearance` / `updateWorkspaceHomeLayout` 写入后派发 `WORKSPACE_APPEARANCE_CHANGE_EVENT`（`"persona-appearance-change"`），配合 `storage` 事件实现首页 `/` 与 `/system?tab=settings` 组件间与跨标签页即时双向同步。
- 首帧 SSR 与客户端初始 state 保持一致，在客户端 `useEffect` 中同步 `localStorage`，确保零 React hydration mismatch。

### 2. 双模式真自适配列宽与双入口切换
- **模式 A（默认：`today-center` — 今日居中 / Agent 在右）**：
  - **中间宽主画布（`#today-main-stage`，`flex: 1`，内嵌圆角画布 `#FCFAF6` / `#21201D`）**：顶部 `38px` 单行抬头（`今日` + 日期 + `TodayFocus` 胶囊 + 一键换位微按钮 + 刷新）+ 精简快速新建待办条；下方采用 2 列紧凑平衡网格（左列 `今日待办` + `28 考研条` + `待跟进（含 Orca）`，右列 `日程（7 列迷你日历 + 今日/近期日程）` + `每日总结`），全部卡片 `min-height: 0` 与克制卡内轻滚动。
  - **右侧紧凑 Agent 伴随栏（`#today-agent-rail`，`364px`，`placement="rail"`）**：`38px` 单行会话头（截断标题 + 历史图标 + `+` 新对话微按钮 + 圆点同步状态 + 换位微按钮 + 收起按钮），气泡、来源徽标（`手机`/`桌面`）、`本次引用 N` 轻折叠标签、紧凑动作卡（`compact`，`flex-wrap: wrap` 防止多按钮挤出）及底部圆角输入框均零横向溢出。
- **模式 B（`agent-center` — Agent 居中 / 今日在右）**：
  - 100% 完整保留既有布局：中间宽主画布（`#today-agent-center`，`flex: 1`）为 `TodayAgentCanvas(placement="center")`，右侧紧凑伴随栏（`#today-context-rail`，`324px`）为今日总览面板，视觉与零裁切效果零退化。
- **双入口与顶栏自适应收起开关**：
  - **首页一键互换**：居中与右侧面板头均提供极简双栏互换 SVG 图标按钮（`HomeLayoutSwapIcon`，`title`/`aria-label` 为「换位：Agent 居中」/「换位：今日居中」），无确认弹窗、无冗余文案；
  - **`/system?tab=settings` 联动**：外观卡片内新增「首页布局」二选一分段控件（`今日居中` / `Agent 居中`），与首页一键互换实时双向同步；
  - **首页顶栏右侧栏收起开关**：根据当前模式自动切换为 `Agent 栏`（控制 `#today-agent-rail`）或 `今日栏`（控制 `#today-context-rail`），两种模式收起后中间主画布均自动展宽铺满。
- **移动端响应式（`≤ 960px` / `390×844`）**：两种模式均自动优雅纵向堆叠，`overflowX = 0`。

### 3. Headless Chrome 多视口实测数据（`feat/workspace-home-layout-toggle`）

| 视口 | 页面 / 模式 / 主题 | 中间主栏宽 / 右侧栏宽 | 收起右侧栏后主栏宽 | 溢出指标（`overflowX / docY / scrollY`） | 关键校验与错误（`console / page / hydration`） |
| --- | --- | --- | --- | --- | --- |
| `1440×900` | `/` `today-center` 浅色（默认） | `874px / 364px`（底边差 `0px`） | `1246px` | `0 / 0 / 0` | 顶栏与左栏同色 `rgb(242, 237, 228)`，右侧 Agent 栏头高 `38px` 无溢出，3 张动作卡/`手机`/`桌面`/`本次引用 3` 零裁切，`0 / 0 / 0` |
| `1440×900` | `/` `today-center` 深色 | `874px / 364px`（底边差 `0px`） | — | `0 / 0 / 0` | 顶栏与左栏同色 `rgb(25, 24, 22)`，温润深色对比清晰，`0 / 0 / 0` |
| `1366×768` | `/` `today-center` 浅色 | `800px / 364px`（底边差 `0px`） | — | `0 / 0 / 0` | 首屏双列零溢出，右侧 Agent 栏零横向溢出，`0 / 0 / 0` |
| `1440×900` | `/` `agent-center` 浅色（点击换位并刷新保持） | `914px / 324px`（底边差 `0px`） | `1246px` | `0 / 0 / 0` | `localStorage` 持久化写入且刷新后保持，右侧今日栏含 28 考研条与 Orca 行零底沿裁切，`0 / 0 / 0` |
| `1366×768` | `/` `agent-center` 浅色 | `840px / 324px`（底边差 `0px`） | — | `0 / 0 / 0` | 既有 Mode B 零退化，`0 / 0 / 0` |
| `1440×900` | `/system?tab=settings` 浅色 | — | — | `overflowX = 0` | 「首页布局」准确高亮 `Agent 居中`，点击 `今日居中` 即时切回并同步回首页 `/`，`0 / 0 / 0` |
| `390×844` | `/` 移动端（`today-center` & `agent-center`） | `374px / 374px` & `369px / 369px`（纵向堆叠） | — | `overflowX = 0` | 双模式优雅堆叠，无横向溢出，`0 / 0 / 0` |

## 左栏方向 A 极简改造（去设备与对话列表 + 可折叠项目 + 一键 `56px` 图标窄栏，`feat/workspace-home-layout-toggle`）

在分支 `feat/workspace-home-layout-toggle`（增量于 `8c1e880`）上完成左栏方向 A（极致干净 + 可收窄）纯前端改造，延续方案 B 暖灰米色顶栏与左栏一体化同色（浅 `#F2EDE4` / 深 `#191816`），零原生弹窗、零 React hydration mismatch：

### 1. 左栏结构精简与功能 0 损失保障
- **彻底移除左栏「设备」整组**：移除左栏 `客户端下载`、`扫码配对` 与独立 `设备` 分组；Web 顶栏右上下载图标、`/system#client-downloads` 下载卡片与 `/system?tab=settings#mobile-pairing` 移动设备配对卡片全部完整可达；Windows 桌面本地包模式下检测到有新版本时，仅在底部 `系统` 入口叠加 `6×6px` 鼠尾草微圆点（`title="系统 · 有新版本"`），点击直达 `/system#desktop-update` 并派发 `DESKTOP_UPDATE_FOCUS_EVENT`。
- **彻底移除左栏「对话」列表**：左栏不再渲染会话列表、`日常主对话`、`历史` 或会话搜索/新建按钮；同时保障 `TodayAgentCanvas`（宽中栏与 `364px` 窄右侧栏）、`/ai`（`AiChatPage`）与非首页内联 `ChatDock` 顶部均完整提供 **历史会话弹窗（含搜索/切换/归档/恢复/重命名）** + **`+` 新建对话** + **内联重命名当前会话**，实现多会话操作零损失。
- **保留极致干净的主干结构**：
  - **顶部品牌行（`42px`）**：`Today` 几何图标与字标 + 右侧一键收起按钮（`title="收起侧栏"`）；
  - **5 个核心主导航**：`今日`（`/`）、`计划`（`/plan`，含未完成待办计数角标）、`日历`（`/calendar`）、`考研`（`/study`）、`复盘与记忆`（`/ai/review`，含待审提案鼠尾草角标）；
  - **可折叠「项目」组**：分组头带极简折叠箭头（点击折叠/展开活跃 SQLite 项目列表，持久化至 `appearance.ts` 的 `sidebarProjectsCollapsed`）+ `+` 新建项目按钮（直达 `/plan?tab=projects&new=1`）；
  - **底部固定区**：`我`（`24×24px` 个人头像 + `7×7px` 在线点 + 头像弹出菜单）+ `系统`（`/system` 或桌面更新态 `/system#desktop-update`）。

### 2. 一键收起为 `56px` 极简图标窄栏与状态持久化
- **`appearance.ts` 扩展**：新增 `sidebarCollapsed: boolean`（默认 `false`）与 `sidebarProjectsCollapsed: boolean`（默认 `false`），兼容缺失或非法字段的旧本地存储，支持跨标签同步（`WORKSPACE_APPEARANCE_CHANGE_EVENT` + `storage`）且 SSR 首帧与客户端同步零 hydration mismatch；移动端抽屉经 `SidebarExpandedScope` 强制保持展开态，互不干扰。
- **`56px` 图标窄栏视觉细节**：
  - 顶栏严格保持 `42px` 同色一体化：窄栏顶部仅居中显示 `Today` 几何图标，紧邻其右的顶栏左端呈现克制的展开图标按钮（`title="展开侧栏"`）；
  - 5 个核心主导航全部以 `34×32px` 居中图标呈现，保留鼠尾草激活高亮、`title`/`aria-label` tooltip 及右上角紧凑微型数字角标（不撑宽、不截断）；
  - 「项目」收敛为居中项目文件夹图标（点击直达 `/plan?tab=projects`，`title="项目"`）；
  - 底部 `我` 头像与 `系统` 齿轮图标垂直居中堆叠对齐；点击头像时弹出菜单向右展开（`left: calc(100% + 10px)`、`width: 176px`），零裁切；
  - 收起左栏后中间主画布平滑展宽 **`+124px`**（`180px → 56px`）。

### 3. Headless Chrome 实测数据（左栏方向 A，浅/深主题 × `1440×900` & `1366×768`）

| 视口 | 模式 / 主题 / 左栏态 | 左栏宽 / 顶栏高 | 中间主画布宽 / 右侧栏宽 | 溢出与对齐（`overflowX / docY / scrollY / bottomDiff`） | 关键校验与错误（`console / page / hydration`） |
| --- | --- | --- | --- | --- | --- |
| `1440×900` | `today-center` 浅色 展开态 | `180px / 42px` | `874px / 364px` | `0 / 0 / 0 / 0` | 顶栏/左栏同色 `rgb(242, 237, 228)`，无设备组/无对话列表，项目组折叠跨刷新保持，Agent 顶栏历史弹窗/切换/新建/重命名全通，`0 / 0 / 0` |
| `1440×900` | `today-center` 浅色 窄栏态 | `56px / 42px` | `998px`（`+124px`）`/ 364px` | `0 / 0 / 0 / 0` | 跨刷新保持 `56px`，项目收敛为 `/plan?tab=projects` 图标，头像弹出菜单 `left=60..236, top=795..892` 视口内零裁切，`0 / 0 / 0` |
| `1440×900` | `today-center` 深色 展开态 | `180px / 42px` | `874px / 364px` | `0 / 0 / 0 / 0` | 顶栏/左栏同色 `rgb(25, 24, 22)`，鼠尾草高亮清晰，`0 / 0 / 0` |
| `1440×900` | `agent-center` 浅色 展开 / 窄栏 | `180px → 56px` | `914px → 1038px`（`+124px`）`/ 324px` | `0 / 0 / 0 / 0` | 双态平滑展宽，零溢出，`0 / 0 / 0` |
| `1366×768` | `today-center` 浅色 展开 / 窄栏 | `180px → 56px` | `800px → 924px`（`+124px`）`/ 364px` | `0 / 0 / 0 / 0` | 首屏双列零溢出，`0 / 0 / 0` |
| `1366×768` | `agent-center` 浅色 展开 / 窄栏 | `180px → 56px` | `840px → 964px`（`+124px`）`/ 324px` | `0 / 0 / 0 / 0` | 首屏零溢出，`0 / 0 / 0` |
| `1440×900` | `/plan` `ChatDock` + `/system` 锚点 | `56px / 42px` | — | `overflowX = 0` | `ChatDock` 顶栏完整具备重命名/历史/新建按钮，Web 顶栏下载图标直达 `/system#client-downloads`，`/system?tab=settings#mobile-pairing` 可达，`0 / 0 / 0` |

## 服务拓扑增强、4 层记忆全景与项目 Bot 自动进展（Item 109）

基于本地 `develop@297c795a` 在独立纯前端话题分支 `feat/topology-memory-bot-progress-workspace` 对接后端权威契约（`b435e499`，`docs/04-application/management.md`），保持 Plan B 温润鼠尾草紧凑小字风格与零原生弹窗（严禁 `window.confirm` / `alert` / `prompt`），Web SSR 与 `export:desktop` 双通：

### 1. `/system` 服务拓扑（墨墨 / Orca）与后台队列排障
- **服务拓扑 8 节点**：在原有 6 节点基础上新增 **墨墨背单词**（读取 `topology.maimemo`，展示 `ok / configured / unconfigured / error` 徽标、来源 `db / env / none`、`maskedKey`、最近同步时间与今日摘要）与 **Orca 协同**（读取 `topology.orca`，展示 `fresh / stale / unsynced / unconfigured / error` 徽标、`needsYou` / `inProgress` / `activeWorkers`、最近同步时间与错误摘要，桌面或旧后端缺失字段时优雅降级不白屏）。
- **Web-only 墨墨 Key 热更新**：仅在 `!isDesktopBundle()` 渲染配置按钮与展开面板（桌面端隐藏且不发 404）；API Key 采用密码输入框提交 `PUT /api/integrations/maimemo/config`，保存后立即清空输入、绝不回显明文；支持可选本地摘要参数 `book` / `dailyGoal` / `cacheSeconds`、页内二次确认清空 DB Key（`{ clearApiKey: true }`）、一键「测试连通」（`POST /api/integrations/maimemo/test`）与「立即同步」（`GET /api/study/maimemo?refresh=1`）。
- **后台队列可排查、可重试、可清理**：3 条队列（`background` / `analysis` / `conversation`）均无失败项时默认紧凑折叠（仍可手动展开查看）；存在失败项时醒目标注失败数并展开 `GET /api/system/queues/failures?queue=all&limit=30` 明细，支持按队列筛选、单条与批量重试（`POST /api/system/queues/:queue/retry`）以及页内二次确认单条/批量清理（`POST /api/system/queues/:queue/clear-failed`），不可从 Web 重试的条目禁用重试按钮并标注原因。

### 2. 「复盘与记忆」4 层全景概览与直接编辑
- **顶栏与全景概览条**：统一 `/ai/review` 与 `/ai/memory` 一级导航（`每日复盘` / `四层记忆` / `对话`）并共享顶部 5 卡 `MemoryOverviewStrip`（`GET /api/memory/overview`，404 时并行聚合降级），直观展示 `L1 核心画像 / L2 主题记忆 / L3 时间线 / L4 工作态 / 待审提案` 计数，点击任意卡片直接跳转/切换至对应层级。
- **4 层完整直编（Web & 桌面 1:1 `/api/mobile/v1/`）**：
  - L1 核心画像 & L2 主题记忆：查看、新增、就地编辑、置顶/取消置顶、状态软治理（`active / archived / suppressed`）；
  - L3 时间线事件：新增支持 `pinned`、就地编辑（`PATCH /api/memory/timeline/:id` 编辑 `date / type / summary / pinned / reason`）、置顶/取消置顶（`POST /api/memory/timeline/pin`）、状态切换；
  - L4 活跃工作态（`WorkingStatePage`）：展示并编辑 `currentProjectId / activeTopics / currentQuestions / mode / pinned / state`（`PATCH /api/memory/working-state`），并提供页内二次确认「清空重置」（`DELETE /api/memory/working-state` 传 `reason`）；
  - 完整保留「每日复盘与待审提案」（置信度、`sourceText`、快捷原因、审前修改、接受/拒绝与考研 `studySummary`）。

### 3. 项目页「Bot 自动补全项目进展」
- **项目列表卡**：紧凑展示 `stage`、`progressPercent` 进度条、`latestProgress`（含作者徽标）与 `Bot 自动 / Bot 已关` 轻标记，点击「进展」或在左侧栏点击项目（`/plan?project=<id>`）直达项目进展详情。
- **项目进展面板（`ProjectProgressSection`）**：
  - 详情头提供 **「允许 Bot 自动补全进展」** 开关（`PATCH /api/projects/:id` 传 `{ allowBotAutoProgress }`）；
  - 进展时间线（`GET /api/projects/:id/progress`）支持「生效中 / 显示已撤回」切换；Bot 条目清晰展示 `Bot · 架构师` / `Bot · 考研规划师` 徽标与纯文本 `sourceRef`；支持人工新增（`POST /api/projects/:id/progress`，不传 `authorName`）、就地编辑（`PATCH /api/projects/:id/progress/:entryId`）与页内确认一键撤回（`POST /api/projects/:id/progress/:entryId/revert`），实时回刷项目阶段与进度。

### 4. Headless Chrome `1440×900` 实测结果（Item 109）

| 页面 / 场景 | 关键实测交互 | `overflowX` | `console / page / hydration` 错误 |
| --- | --- | --- | --- |
| `/system` 服务拓扑 + 墨墨配置 + 队列排障 | 展开墨墨配置保存 Key（密码框清空且零明文回显、来源切 `DB 托管`）、测试连通通过、单条重试 `background`、页内二次确认清理 `conversation` 后失败归零 | `0` | `0 / 0 / 0` |
| `/ai/review` → `/ai/memory` 4 层全景与直编 | 点击概览条直达 L3 时间线、就地 `PATCH` 编辑并保存、切 L4 工作态页内确认 `DELETE` 清空重置后概览计数归 `0` | `0` | `0 / 0 / 0` |
| `/plan?tab=projects&project=proj-109` 项目 Bot 进展 | 开关切换 `allowBotAutoProgress`、展示 `Bot · 架构师` / `Bot · 考研规划师` 与 `sourceRef`、新增进展（95%）→ 编辑（98%）→ 页内确认撤回（回算 80%）→ 切「显示已撤回」可见 | `0` | `0 / 0 / 0` |

## 考研 `/study` 一体化重构（三步大纲树与阶段聚焦 + 墨墨深度诊断，Item 111 + Item 114）

基于基线 `58834dea` 在独立纯前端话题分支 `feat/study-outline-diagnosis-workspace` 严格对齐后端契约（`26c2f930:docs/04-application/study-plan.md`），延续 Plan B 温润鼠尾草风格、紧凑小字层级（`11–12.5px`）与零原生弹窗（严禁 `window.confirm` / `alert` / `prompt`），Web SSR 与 `export:desktop` 双通：

### 1. 去 `+1`、阶段聚焦与可编辑两级大纲树（Item 111）
- **移除机械 `+1` 计数器**：科目卡片与学习块彻底移除 `0/36 讲 [+1]` 与 `incrementUnits` 交互，改为呈现由大纲树聚合的 `weightedProgressPercent`、听课/刷题/二刷统计（`lectureDoneCount / practiceDoneCount / reviewDoneCount / totalNodes`）与 `needsReviewCount` 薄弱标记。
- **科目选择**按 `activationState` 分组。首次进入优先选中首个进行中科目（`active`）。顶栏浮层可预览待开启（`planned`）和已完成（`completed`）科目，也可通过 `PATCH /api/study/subjects/:id` 开启或恢复学习。
- **知识大纲**（`StudyOutlinePanel.tsx`）按科目显示加权进度（`weightedProgressPercent`）。科目下的模块可折叠，节数取 `children.length`。知识点缩进到所属模块下，按接口返回顺序展示。
  - **名称与归属**取自节点标题（`title`）、所属科目（`subjectId`）和父模块（`parentId`，模块自身为 `null`）。有备注时显示 `notes`，`source === 'bot'` 时标注规划师来源。
  - **学习步骤**可分别勾选听课（`lectureDone`）、刷题（`practiceDone`）和二刷（`reviewDone`），无强制顺序。模块与知识点各自记录，点击模块只更新该模块。
  - **复习标记**「需二刷」（`needsReview`）独立于「二刷」完成状态。顶部清单读取 `needsReview[]`，支持定位和取消标记。墨墨自动追踪节点（`autoTrackedBy === "maimemo"`）显示 `autoProgress` 或同步提示，行内隐藏三步打卡和复习标记按钮。
  - **管理操作**可用行尾的「…」按钮或右键菜单打开。支持新增模块或在指定模块下新增子章节（`POST /api/study/outline/nodes`）、就地编辑标题与备注（`PATCH /api/study/outline/nodes/:id`）和页内确认删除（`DELETE /api/study/outline/nodes/:id`）。删除仍有子章节的模块时显示 `409` 冲突提示。
- **学习块大纲绑定与跨页兼容**：
  - 新建/编辑学习块支持可选绑定同科 `outlineNodeId` 与 `outlineStep`（`lecture | practice | review`），时间轴与补学条目展示绑定徽标，完成打卡后同步刷新大纲树与总览；
  - 首页 `/` `28 考研` 紧凑条、`/calendar` 与 `/ai/review` 兼容新字段且无旧 `+1` 残留。

### 2. 墨墨深度诊断面板（Item 114）
- **接入与刷新重试（`MaimemoDiagnosisPanel.tsx` + `studyApi.ts`）**：
  - 面板位于 `/study` 的「墨墨背词」标签页，紧接今日背词任务，对接 `GET /api/study/maimemo/diagnosis` 与 `?refresh=1`；
  - 遇 `409 configuration_changed` 自动丢弃本地旧诊断状态并**自动重试一次**（最多重试 1 次防死循环）。
- **严谨状态降级**：
  - `unconfigured` 简洁引导前往 `/system` 配置墨墨 Key，**绝不渲染 `0` 指标**；
  - `stale === true` 或 `partial === true` 显示温润提示条并保留原 `asOf` 缓存诊断内容；
  - `error` / `unauthorized` / `rate_limited` 展示脱敏 `errorMessage` 与重新刷新按钮。
- **4 块高信息密度诊断视图**：
  1. **真生词 vs 总词量**：对比 `finished/total · studyMinutes` 与 `trueNewCount` / `knownRate` / `trueNewDensity` 及双色占比条；
  2. **批次密度对比**：按 `batches[]` 区分 `高熟词快筛批 (screening)` / `高密度生词批 (high_density)` / `混合批 (mixed)` 与熟词率、生词密度；
  3. **未来 3 天复习负载与预警**：展示 `next3Days`（D+1/D+2/D+3）负载条、`next7dTotal`、`stickingCount` 与分级徽标（`安全` / `控速警戒` / `雪崩红线`）；
  4. **可展开同根词串记芯片 + 控速建议**：支持点击展开 `cognateClusters` 词族标签详情，并附 `recommendations[]` 分级建议。

### 3. Headless Chrome `1440×900` 实测结果（Item 111 + Item 114）

| 页面 / 主题 | 关键实测验证 | `overflowX` | `console / page` 错误 |
| --- | --- | --- | --- |
| `/study` 浅色（大纲主视图） | 英语一激活聚焦（无 `+1` 按钮）、待开启 3 科默认折叠条、两级大纲树（6 节点含 `规划师 · 考研规划师` 徽标）、薄弱待二刷清单（2 项）、学习块大纲绑定徽标（2 项） | `0` | `0 / 0` |
| `/study` 浅色（墨墨深度诊断展开态） | 4 块诊断视图完整渲染（真生词 48 / 熟词率 63% / 3 批次胶囊 / D+1–D+3 负载条与 `控速警戒` / 可展开同根词芯片 + 3 条控速建议）；实测 `409 configuration_changed` 单次自动重拉恢复（`refreshCalls = 2`）与删父节点 `409` 页内中文冲突提示 | `0` | `0 / 0` |
| `/study` 深色（`data-theme="dark"`） | 深色鼠尾草对比清晰、大纲与 4 块诊断视图完整无裁切；首页 `/`、`/calendar`、`/ai/review` 跨页回归均零错误 | `0` | `0 / 0` |

## 多栏可拖拽自由拉伸、窄窗防裁切与今日卡片空间自适应（Item 122）

基于基线 `fcb3065a` 在独立纯前端话题分支 `feat/workspace-resizable-panes` 交付，严格延续 Plan B 温润鼠尾草风格、零 SSR hydration mismatch、全站零 `window.confirm` / `alert` / `prompt`，Web SSR 与 Windows 桌面本地静态包（`export:desktop`）双通：

### 1. 可持久化尺寸模型与拖拽交互规范（`appearance.ts` + `PaneResizeHandle.tsx`）

| 拖拽区域 | 方向 | 持久化字段 | 范围 | 默认值 | 重置方式 |
| --- | --- | --- | --- | --- | --- |
| 左栏 ↔ 中栏（左栏展开态显示，收起 `56px` 时隐藏） | `vertical`（`col-resize`） | `sidebarWidth` | `156px – 280px` | `180px` | 双击 / `Home` / 设置页「恢复外观默认」 |
| 中栏 ↔ 右栏（`today-center` Agent 栏） | `vertical`（`col-resize`） | `rightRailWidthToday` | `260px – 560px` | `364px` | 双击 / `Home` / 设置页「恢复外观默认」 |
| 中栏 ↔ 右栏（`agent-center` 今日栏 & 非首页 Companion Dock） | `vertical`（`col-resize`） | `rightRailWidthAgent` | `260px – 560px` | `324px` | 双击 / `Home` / 设置页「恢复外观默认」 |
| 「今日居中」左列 ↔ 右列 | `vertical`（`col-resize`） | `todayCenterSplitPercent` | `35% – 65%` | `50%` | 双击 / `Home` / 设置页「恢复外观默认」 |
| 「今日居中」列内相邻卡片（待办 / 28 考研 / 日程） | `horizontal`（`row-resize`） | `todayCardHeights.{todos,study,calendar}` | `todos 56–460` / `study 96–540` / `calendar 176–560` | `auto`（省略键，不写硬编码 px） | 双击 / `Home` 恢复 `auto` / 设置页「恢复外观默认」 |

- **交互与无障碍**：默认隐形热区（`6–10px`），hover 或拖拽时平滑浮现 `2px` 鼠尾草细线；拖拽中通过 `requestAnimationFrame` 直写 CSS 变量并在 `body` 添加 `workspace-pane-resizing` 锁定光标与禁止文字误选，`pointerup` 一次性落盘到 `WORKSPACE_APPEARANCE_KEY`；完整暴露 `role="separator"`、`aria-orientation`、`aria-label`、`aria-valuemin/max/now`、`tabIndex={0}` 与方向键步进（`8px` / `2%` / `12px`）。
- **空待办自适应空间分配**：`今日待办` 按未完成条目数自动标记 `data-todo-density="empty | sparse | normal"`——为空（`0` 条）时自动收紧至内容贴合高度（`~62px`），极少条目（`1–3` 条）时按需紧凑占位，将纵向空间自然让给下方 `28 考研` 卡片。

### 2. 窄桌面窗口动态夹紧防裁切（`computeEffectiveShellWidths`）

- 客户端挂载后由 `ResizeObserver` + `window.resize` 追踪实时容器宽度（SSR 首帧使用默认尺寸，零 hydration mismatch），经纯函数 `computeEffectiveShellWidths` 动态计算生效左右栏宽，确保中栏在 `1024 / 1180 / 1280 / 1366 / 1440px` 任意桌面宽度下均保有 `>= 420px` 且总宽不超视口。
- `.demo-shell` 改用 `width: 100%; max-width: 100%`，并全面约束主区、右侧 Agent 栏、输入框与发送按钮的 `min-width: 0; max-width: 100%; box-sizing: border-box`，彻底消除右栏与输入框被裁出视口的问题；窄列内卡片标题同步启用 `flex-wrap: wrap` + `white-space: nowrap` 防止竖排折行。

### 3. Headless Chrome 真机指针拖拽与多视口实测结果（Item 122）

| 场景 / 视口 | 关键实测数值 | `overflowX / overflowY` | `console / page` 错误 |
| --- | --- | --- | --- |
| `1440×900` 默认态（空待办 + 6 条 28 考研块） | 左栏 `180px`、中栏 `874px`（左/右列 `419px / 419px` = `50/50`）、右 Agent 栏 `364px`；空 `今日待办` 紧缩为 `61.8px`，`28 考研` 舒展至 `408.2px` 且 `studyScrollOverflowY = 0` | `0 / 0` | `0 / 0` |
| `1440×900` 真实指针拖拽 + `reload()` 持久化态 | 右 Agent 栏 `364px → 468px → 刷新后 468px`；左/右列 `419px/419px (50%) → 440.4px/293.6px (60%) → 刷新后 440.4px/293.6px (60%)`；纵向拖拽待办卡 `61.8px → 162px`，双击复位 `61.8px`（`todayCardHeights: {}`）；左栏收起 `56px` 后左分割线彻底隐藏 | `0 / 0` | `0 / 0` |
| `1180×820` 偏窄窗（保留拉宽后 `468px` 持久化偏好） | 中栏 `510px`、右 Agent 栏 `468px`（`right = 1172 <= 1180`）、输入框 `right = 1161 <= 1180`、发送按钮 `right = 1153 <= 1180` 全部完整可见 | `0 / 0` | `0 / 0` |
| `1024×768` 极限窄窗压力态（`sidebarWidth=260` + `rightRailWidthToday=540`） | 自动动态夹紧至左栏 `201px`、中栏 `420px`、右 Agent 栏 `381px`（`right = 1016 <= 1024`）、输入框 `right = 1005 <= 1024`、发送按钮 `right = 997 <= 1024` | `0` | `0 / 0` |

## v1.5.0 交互拓扑与桌面平权 + Obsidian 快捷键 + 左栏会话与全可排置顶（Items 119 / 124 / 126）

基于基线 `1af214c` 在独立前端分支 `feat/workspace-v150-ux-and-topology` 交付：

### 1. 服务拓扑交互控制面、Windows 桌面平权与 `03:00` 切日（Item 119）

- **Windows 桌面端 100% 管理平权**：`personaApi.ts` 移除 `/api/integrations/*`、`/api/system/schedulers*`、`/api/system/queues/*` 的 Web-only 限制，经 `/api/mobile/v1/*` 1:1 透传至已配对 Windows 桌面端；`systemStatus.ts` 完整消费 `GET /status` 的 `topology: { maimemo, orca, queues, schedulers, telegram, llm }`，消除桌面端「未上报」占位与队列明细隐藏。
- **点击即可调的服务拓扑（`/system`）**：拓扑中 6 个可控节点（`LLM / Agent`、`Telegram`、`墨墨背单词`、`Orca 协同`、`定时任务`、`后台队列`）均支持点击选中/展开内联控制面板（零原生弹窗，客户端严格拒绝提交 `********` 掩码）：
  - **墨墨背单词**：API Key 更新/页内确认清空、词书/目标/缓存、`测试连通`、`立即同步`；
  - **定时任务**：`daily_summary` 与 `obsidian_snapshot` 启停开关、触发时间 `HH:mm` 编辑、`立即运行`（遇 `409 scheduler_busy` 展示明确中文提示）及上次运行状态/报错/下次运行时间；
  - **Orca 协同**：启用开关、新鲜度阈值 `staleAfterSeconds`、`syncToken` 更新/清空；
  - **Telegram Bot Gateway**：启用开关、`botToken` 更新/清空、`allowedChatIds` 非零整数解析校验、`测试连通`（显示 `@username`）与 `requiresRestart` 柔和提示；
  - **LLM / Agent**：只读 `provider`、在线调整 `model`/`baseUrl`/`apiKey` 与连通测试（显示 `latencyMs`）；
  - **后台队列**：点击节点直接展开/定位失败明细面板，支持按队列筛选、单条/批量重试与页内确认清理。
- **`03:00` 切日对齐**：`/study`、首页 `28 考研` 条与 `/calendar` 优先读取后端 `GET /api/study/overview` 返回的 `currentStudyDate` 与 `dayCutoffHour`，`/study` 与 `/calendar` 顶部标注克制微徽标 `03:00 切日`。

### 2. Obsidian 风格快捷键、命令面板与 `/system?tab=hotkeys`（Item 124）

- **统一注册表与平台化渲染（`src/features/hotkeys/hotkeys.ts`）**：Windows/Linux 渲染 `Ctrl` / `Alt` / `Shift`（顶栏搜索框修正为 `Ctrl K`），macOS 渲染 `⌘` / `⌥` / `⇧`；SSR 首帧使用平台中性/默认态并于客户端挂载后同步，零 hydration mismatch。
- **内置 16 项高频命令**：`Mod+P`（命令面板）、`Mod+K`（全局搜索）、`Mod+,`（系统设置）、`Mod+\`（左栏收起/展开）、`Mod+Shift+\`（右栏收起/展开）、`Mod+Shift+L`（互换首页双模式）、`Mod+Shift+D`（切换深浅主题）、`Alt+1..5`（直达今日/计划/日历/考研/复盘与记忆）、`Alt+N`（快速随记）、`Mod+Shift+N`（聚焦新建待办）、`Mod+Shift+O`（聚焦 Agent 输入框）、`Mod+/`（快捷键速查浮层）。
- **防误触铁律**：中文输入法合成态（`isComposing || keyCode === 229`）不触发；焦点在输入框内时普通键不拦截，仅放行 `Mod+K`/`Mod+P`/`Mod+,`/`Mod+/` 等全局修饰键；按键录制态自动暂停全局快捷键分发。
- **命令面板与调节页**：`CommandPaletteModal` 支持中英文模糊检索、键盘上下选择与回车执行；`/system?tab=hotkeys` 支持搜索、筛选（`全部` / `已自定义` / `有冲突`）、实时按键录制（`Esc` 取消）、冲突高亮与一键「覆盖并解除旧绑定」、单条清空/恢复默认及「恢复全部默认」，顶栏搜索框与随手记徽标实时同步。

### 3. 左栏可折叠「对话」+ 分组/条目置顶排序 + 今日卡片换位与折叠（Item 126）

- **左栏恢复可折叠「对话」分组（绝不放「设备」组）**：保留 `+` 新建对话与「历史」入口并持久化折叠态，`56px` 窄栏态以极简图标直达对话历史与项目，零溢出裁切。
- **分组与条目全可排/可置顶**：`appearance.ts` 持久化 `sidebarSectionOrder`（「对话」↔「项目」支持拖拽与按钮互换）、`pinnedSessionIds` / `sessionOrder` / `pinnedProjectIds` / `projectOrder`；`sortWithPinAndOrder()` 确保已置顶条目固定在顶部，置顶区与普通区各自支持拖拽调序且新条目自然追加不丢失。
- **首页「今日居中」卡片拖拽换位与折叠**：持久化 `todayColumnCards`（默认左列 `todos / study / followup`，右列 `calendar / summary`）与 `collapsedTodayCards`，全部 5 张卡片支持同列/跨列拖放换位、键盘「移至左/右列」兜底与折叠态记忆，并与列内纵向高度拉伸无缝协同；`/system?tab=settings`「恢复外观默认」同步重置。

## v1.5.0 收官：项目详情页 Orca 群组/Bot 绑定、Needs you 回复与派单（Item 125）

基于基线 `8c88b61` 在独立纯前端分支 `feat/workspace-project-orca-bridge` 交付，严格对齐核心后端契约 `ed7dd273:docs/04-application/orca-bridge.md`（不合并后端提交），延续 Plan B 温润鼠尾草紧凑风格（浅 `#F2EDE4` / `#FCFAF6` / `#4A6349`，深 `#191816` / `#21201D` / `#7DA17B`），全站零 `window.confirm` / `alert` / `prompt`，Web SSR 与 Windows 桌面本地静态包（`export:desktop`）100% 平权：

### 1. API 映射与类型契约（`runtimeWorkApi.ts` + `projectOrcaApi.ts` + `personaApi.ts`）
- **Web / Windows 桌面端 1:1 平权透传**：`GET /api/projects`、`GET /api/projects/:id`、`PATCH /api/projects/:id`、`GET /api/projects/:id/orca`、`GET /api/projects/:id/orca/commands`、`POST /api/projects/:id/orca/commands` 在桌面打包态经 `mapWorkspacePathToDesktopMobilePath` 1:1 映射至 `/api/mobile/v1/*` 且绝不划为 Web-only。
- **绑定与白名单动作**：
  - `RuntimeProject.orcaBinding` 归一化 `{ targetType: "group" | "bot", targetName, botNames?, autoWriteProgress? } | null`，通过 `PATCH /api/projects/:id` 保存、更新或解绑（`{ orcaBinding: null }`）；
  - `POST /api/projects/:id/orca/commands` 严格构造并校验 3 类白名单动作：`answer_needs_you`（`{ itemNumber, answerText }`）、`dispatch_task`（`{ subject, body, botName? }`）与 `request_sync`（`{}`），客户端先行拦截换行、路径斜杠、CLI 开关与命令连接符。
- **优雅降级**：旧服务端 `404`、离线或未配置/过期 Orca 快照时静默降级展示柔和提示，零崩溃、零控制台报错。

### 2. 项目卡片与详情页交互面板（`ProjectOrcaBridgeSection.tsx`）
- **绑定徽标与内联配置条**：项目卡片（`RuntimeProjectsPanel`、`PlanWorkspacePage`）与项目详情头（`ProjectProgressSection`）统一展示紧凑徽标（如 `Orca 群组 · person agent`、`Orca Bot · 泽矩官网开发`）；点击「绑定 / 调整 Orca」展开内联配置区，支持切换 `Orca 群组` / `单个 Bot`、从快照列表下拉或手动输入目标名、群组成员范围多选、`结项自动回写项目进展`（`autoWriteProgress`）勾选、保存及**页内二次确认解绑**。
- **实时 Orca 任务与可交互 `Needs you` 决策卡**：展示连接状态（在线/新鲜度/同步时间）与 `matchedItems`（`Needs you` 优先置顶），每张 `Needs you` 卡片展示所属 Bot、编号、`waitsOn`、`askQuestion`、`askOptions` 快捷回复按钮与自定义回复表单，提交后立即展示入队反馈并刷新 `GET /projects/:id/orca`。
- **页内派单、请求同步与回执文案铁律**：
  - 紧凑派单表单支持标题 `subject`、单行正文 `body` 与绑定群组可选成员 `botName`（留空默认群主控）；提供「请求 Orca 同步」按钮（`request_sync`）；
  - `recentCommands` 明确区分 5 态徽标：`pending`（排队中）/ `claimed`（执行中）/ `succeeded`（**已投递**，绝不写作「已完成」，真实状态以刷新后 `matchedItems` 为准）/ `failed`（失败）/ `expired`（已过期），展示来源端、脱敏 `resultSummary` / `errorMessage` 与时间戳。

### 3. Headless Chrome `1440×900` 实测结果（Item 125）

| 主题 / 场景 | 关键实测验证 | `overflowX` | `console / page` 错误 |
| --- | --- | --- | --- |
| 浅色 `1440×900`（`rgb(242, 237, 228)`） | 项目详情头与 Orca 协同条均显示 `Orca 群组 · person agent`；2 张 `Needs you` 决策卡含 5 个快捷选项按钮与自定义回复框；派单表单与 `已投递` / `执行中` 命令回执完整渲染 | `0` | `0 / 0` |
| 实时交互闭环（浅色） | 依次触发快捷选项回复（`#7`）、自定义回复（`#11`）、派单提交（清空标题/内容）与「请求 Orca 同步」（4 条 `POST /api/projects/:id/orca/commands` 均命中精确契约），并验证页内二次确认解绑条（零 `window.confirm`） | `0` | `0 / 0` |
| 深色 `1440×900`（`rgb(25, 24, 22)`） | 深色温润鼠尾草对比清晰、`Orca 群组 · person agent` 与 `已投递` 回执完整无裁切 | `0` | `0 / 0` |

## 多端架构分工与 Web SSR 极简门户规范（Item 121）

基于本地 `develop@41284fe4`（`v1.5.0` 主干）在独立前端分支 `feat/web-minimal-portal` 交付，正式确立三端架构分工并实现构建期 + 运行期双保险隔离：

### 1. 三端架构分工定案

| 端形态 | 构建/运行态 | 定位与职责 | 核心路由与能力 |
| --- | --- | --- | --- |
| **Web SSR（生产域名 / 默认 `npm run build`）** | `NEXT_PUBLIC_WORKSPACE_RUNTIME="web-portal"` | 极简设备分发、扫码配对与系统急救门户（`WebMinimalPortal.tsx`） | 访问 `/` 或任意旧日常路由（`/plan`、`/study`、`/calendar`、`/ai*`、`/system` 等）均收口至居中 `1040px` 极简门户（`/system` 与 `#rescue` 自动展开急救控制面），不再暴露日常工作台侧栏、Agent 画布、命令面板或待办/考研编辑页 |
| **Windows 桌面本地静态包（`export:desktop`）** | `NEXT_EXPORT=1` 自动锁定 `NEXT_PUBLIC_WORKSPACE_RUNTIME="desktop"` + `NEXT_PUBLIC_DESKTOP_BUNDLE="1"` | 完整全功能主工作台（零裁减、零误伤） | 完整保留全部路由与能力：首页双模式、多栏自由拉伸、Obsidian 快捷键与命令面板、左栏对话/项目置顶排序、计划/日历/考研大纲与墨墨诊断/四层记忆与复盘/项目 Orca 协同/交互式系统控制面 |
| **Android 统一包** | 原生 Kotlin/Compose（Mobile API v1） | 手机 + 平板大屏自适应客户端 | 扫码配对（`today://pair?v=1&...`）、移动日常工作台与离线体验 |

### 2. 双构建态隔离与旧版壳兼容（`next.config.mjs` + `workspaceRuntime.ts` + `ApplicationFrame.tsx`）

- **构建期锁定**：`apps/workspace/next.config.mjs` 在 `process.env.NEXT_EXPORT === "1"` 时强制注入 `env: { NEXT_PUBLIC_WORKSPACE_RUNTIME: "desktop", NEXT_PUBLIC_DESKTOP_BUNDLE: "1" }`（`export-desktop-static.mjs` 同步注入）；非静态导出默认注入 `"web-portal"`，允许外部显式传 `NEXT_PUBLIC_WORKSPACE_RUNTIME=desktop` 覆盖用于本地调试。
- **运行期纯函数校验**：`resolveWorkspaceRuntimeMode({ envRuntime, isDesktopBundleEnv, isLocalDesktopOrigin })` 在命中本地桌面源（`tauri.localhost` / `*.tauri.localhost` / `tauri:`）、桌面打包标记或显式 `desktop` 环境变量时一律返回 `"desktop"`，其余一律返回 `"web-portal"`；`ApplicationFrame.tsx` 首帧仅读编译期 `getBuildWorkspaceRuntimeMode()`，客户端 `useEffect` 同步 `detectClientWorkspaceRuntimeMode()`，实现 **零 React SSR hydration mismatch**。
- **旧版远程 Tauri 桌面壳兼容（item 77）**：`WebMinimalPortal.tsx` 顶部继续保留 `isLegacyRemoteDesktopShell()` 检测与可关闭单行鼠尾草升级引导条（「前往下载」直达 `#client-downloads`），保障旧版远程套壳用户平滑升级。

### 3. Web 极简门户结构与 3 大核心区（Plan B 温润鼠尾草）

- **极简顶栏（`46px`）**：左侧 `Today` 几何品牌图标 + 字标 + `设备与急救门户` 胶囊标签；右侧 `Persona API` 在线/降级/离线状态点（点击刷新全部健康与版本数据）+ 浅/深色主题切换按钮；零导航噪音、零搜索框、零侧边栏。
- **核心区 1 · 客户端下载分发（`#client-downloads`）**：复用 `releasesApi.ts` 读取 `GET /api/releases/latest`，并排展示 **Windows 桌面端（Today · 完整本地工作台）** 与 **Android 端（Today · 手机 + 平板自适应）** 最新版本号、构建号（`Build #N`）、体积/发布时间/文件名、可展开更新说明、SHA-256 短指纹一键复制与直链下载按钮；无包或接口异常时优雅降级提示。
- **核心区 2 · 扫码配对与设备安全中心（`#mobile-pairing`）**：复用 `MobileDevicesPanel`、`qrCodeEncoder.ts` 与 `mobilePairingQr.ts`，支持一键生成 5 分钟配对码 + 100% 本地 SVG 二维码（深浅主题均保持纯白 `#ffffff` 静区 + `#000000` 黑码、`today://pair?v=1&...` 协议不变）+ 倒计时/过期遮罩；设备清单展示 `Windows` / `Android` 平台徽标与图标、版本、最近活跃时间，支持就地重命名与**页内二次确认立即吊销设备令牌**（零 `window.confirm`）。
- **核心区 3 · 服务健康底线与系统急救控制面（`#rescue`）**：
  - 始终一览 8 项核心服务健康摘要卡片（`Persona API`、`SQLite` 含项目/待办/记忆计数、`LLM / Agent`、`Telegram`、`墨墨背单词`、`Orca 协同`、`定时任务`、`后台队列` 含失败数告警）；
  - 默认折叠，访问 `/system`、`#rescue` 或点击任意服务节点 / 「展开急救控制面」即刻展开并完整复用 `TopologyControlPanel.tsx`（LLM / 墨墨 / Orca / Telegram / 定时任务在线配置、测试连通、立即同步与页内确认清密钥）、`SchedulersControlPanel` 与后台队列失败明细筛选/单条与批量重试/页内确认清理。

### 4. Headless Chrome `1440×900` 双构建态真机实测结果（Item 121）

| 构建态 / 页面 / 主题 | 关键实测验证 | `overflowX / overflowY` | `console / page` 错误 |
| --- | --- | --- | --- |
| Web SSR `/` 浅色 `1440×900`（`rgb(242, 237, 228)`） | `data-workspace-runtime="web-portal"`，零左侧栏与 Agent 画布；Windows & Android 双端下载卡（含 `v1.5.0` / `Build #150` / SHA256 复制）、100% 本地 SVG 二维码（纯白 `rgb(255, 255, 255)` 静区）+ 3 台已配对设备（Windows / Android 徽标）与 8 项核心服务健康卡片一屏呈现；访问 `/plan` 与 `/study` 均落入 `web-portal` 且零日常工作台暴露 | `0 / -` | `0 / 0` |
| Web SSR `/system` 深色急救展开态 `1440×900`（`rgb(25, 24, 22)`） | 自动展开急救控制面（`data-rescue-expanded="true"`），8 服务节点状态在线、墨墨 OpenAPI 在线配置表单、定时任务启停/时间/立即运行与后台队列 `2 项失败` 明细完整可用 | `0 / -` | `0 / 0` |
| 桌面端静态导出包（`export:desktop`）`/` 浅色 `1440×900` | `data-desktop-shell="tauri"`，绝不进入 `web-portal`；左栏（`180px`）+ 今日卡片组 + 右侧 Agent 栏（`364px`）+ 无边框窗口三键 100% 完整零回归 | `0 / 0` | `0 / 0` |

## 墨墨接入与智能背词自动规划规范（Item 133、208）

基于 `feat/pointer-drag-reorder`（`7bbbc2e`）在独立前端分支 `feat/workspace-maimemo-oidc-and-smart-vocab` 交付，严格对齐后端 `28ab3115` 契约，Web SSR 急救门户与 Windows 桌面本地静态包（`export:desktop`）1:1 平权透传、零 `window.confirm` / `alert` / `prompt`：

### 1. `/system` 与 Web 急救门户共用墨墨接入面板（`TopologyControlPanel.tsx`）

- **个人接入**。明确为 `static_key` 或 `none` 时直接录入静态 API Key，无模式切换或 OIDC 加密提示。Windows 可在本机更新授权或复制领 Token 地址，Web 保留直链。DB Key 可二次确认清空。测试可使用未保存的 Key，同步使用已保存的授权。
- **已有 OIDC**。仅在 `oidc_refresh` 下显示加密状态、令牌掩码、到期时间、上次续期和错误。缺少 `MAIMEMO_TOKEN_ENCRYPTION_KEY` 时保留告警并禁用令牌输入。可更新 Refresh Token、立即刷新、测试、同步，或二次确认清除 OIDC。清除后按服务端返回状态显示静态入口。Web 快捷入口不切换授权。
- **写入保护**。面板核对 `authMode`、`configured`、`source` 和 `hasRefreshToken`。无法确认时暂停操作。密码框留空只保存变更的普通参数，拒绝掩码。提交凭据、清除或启动桌面更新前再次读取配置，模式或来源变化、核实失败均停止。静态 Key 写入会替换原授权，复核与写入之间没有跨端事务锁，请避免同时在其他客户端修改。

### 2. `/study` 智能背词自动规划卡与大纲自动追踪（`SmartVocabPlanCard.tsx` + `StudyOutlinePanel.tsx`）

- **停用态优先保护**：优先判断 `config.enabled === false`，停用时仅展示「背词自动规划已暂停」与一键「开启自动规划」按钮，绝不渲染虚假完成度。
- **启用态零手动勾选**：展示今日规划一句话指令 `todayPlan.headline`、5 态模式胶囊（`normal_dual_track 双轨推进` / `sunday_review_only 周日纯复习` / `avalanche_protect 雪崩保复习` / `goal_completed 今日已达标` / `unconfigured 待配置墨墨`）、风险预警条 `riskBanner`、系统自动结算进度区（`percent`、`finishedWords / totalPlannedWords`、`trueNewCount / trueNewCap`、`studyMinutes`、`estimatedRemainingMinutes`；`degraded`/`stale`/`partial` 时克制标注数据滞后且绝不虚报已完成）以及 4 条系统自动轨道卡片（`auto_done 已自动达标` / `in_progress 推进中` / `pending 待开始` / `paused_by_risk 风险暂停`）。
- **可展开「规划参数微调」抽屉**：支持开关 `enabled`、切换阶段（`1A_screening_and_start` / `1B_maintain_and_boost` / `custom`，切换预设阶段自动联动预览默认新词目标）、调整真生词上限、高中快筛分钟、考研新增词目标、周日纯复习、入睡截止与阶段目标里程碑，保存经 `PUT /api/study/vocab-plan` 即时重算。
- **大纲树告别词汇手动勾选**：`StudyOutlinePanel.tsx` 对 `autoTrackedBy === "maimemo"` 节点隐藏「听课 / 刷题 / 二刷 / 需二刷」手动按钮，改为「墨墨自动追踪」进度条与自动打卡摘要（消费 `node.autoProgress`）；非词汇节点与其它科目完整保留三步手动勾选。
- **首页 `28 考研` 紧凑条联动**：`WorkspaceOverview.tsx` 兼容读取 `overview.vocabPlan` 与 `checkedInToday` / `checkedInDays`，直观呈现今日背词模式、自动达成率与「今日已自动打卡」/「连卡 N 天」徽标，旧服务端缺省字段时静默兼容。

## v1.6.0 前端大减法与桌面原生手感规范（Items 138 + 139 + 140）

基于本地 `develop@1502f8cc`（`v1.5.1`）在独立前端分支 `feat/v160-ux-subtraction-and-context-menu` 交付，严格限定 `apps/workspace/**` 与 `docs/01-workspace/**`，前向兼容后端新字段（`weekSummary.activeTargetMinutes?`、`autoCompletion.maimemoTotalWords?`、`orca.source.syncToken: "db" | "env" | "none"`），延续 Plan B 温润鼠尾草浅/深双主题、零 SSR hydration mismatch、全站零 `window.confirm` / `alert` / `prompt`：

### 1. 全局单 Portal 桌面原生级右键上下文菜单（Item 140）

- **架构与交互（`WorkspaceContextMenu.tsx` + `clipboardUtils.ts`）**：`ApplicationFrame.tsx` 唯一挂载 `WorkspaceContextMenuProvider`（单 Portal 渲染至 `document.body`）；通过 `clampContextMenuPosition` 实现四边视口防裁切夹紧；支持 `Escape`、点击外部、滚轮/滚动、窗口失焦/resize 与路由切换自动关闭，支持 `ArrowDown`/`ArrowUp`/`Home`/`End`/`Enter`/`Space` 键盘导航（自动跳过禁用与分割线项）。
- **受控输入剪贴板同步**：写剪贴板优先 `navigator.clipboard.writeText` 并保留 `textarea` + `execCommand("copy")` 降级；读剪贴板优先 `navigator.clipboard.readText`；对 React 受控 `<input>`/`<textarea>` 的剪切/粘贴经 `Object.getOwnPropertyDescriptor(HTMLInputElement.prototype | HTMLTextAreaElement.prototype, "value")?.set` + `setRangeText` + 冒泡 `input` 事件真实同步受控状态与光标位置。
- **全局兜底与业务对象**：`<input>`/`<textarea>`/`[contenteditable]` 默认提供剪切/复制/粘贴/全选（按 `readOnly`/`disabled`/选区动态禁用）；选中文本提供复制/全选；空白画布屏蔽浏览器默认丑陋菜单且不弹空菜单，保留 `Shift+右键` 作为开发者逃生口；业务右键菜单全面覆盖左栏对话与 `ConversationHistoryModal`、左栏项目与 `RuntimeProjectsPanel`、首页「今日居中」卡片、待办条目、考研大纲节点（删除走页内确认）与 Companion 消息气泡，绝不干扰既有 Pointer Events 拖拽。

### 2. 首页「今日居中」独立双列布局与 `28 考研` 卡片去重（Item 139 Home）

- **独立双列 Flex 栈**：`.today-center-grid[data-independent-cols="true"]` 改为独立左右双纵向 Flex 列，左列卡片与右列卡片各自紧贴堆叠、彻底消灭跨列高度差导致的大片空白，完整保留中间列宽拖拽分割线（`PaneResizeHandle`）、列内卡片高度拖拽与同列/跨列 Pointer Events 拖拽重排。
- **空态瘦身与单一进度条**：`今日待办`、`待跟进`（`data-followup-empty="true"`）、`日程` 为空时收紧为紧凑单行空态；`28 考研` 卡片将原两条重复叠放的墨墨进度条合并为唯一一条清爽进度摘要条（`data-overview-vocab-summary="true"`），列表舒展且底部零半行裁切。

### 3. 考研 `/study` 顶栏与标签导航（Item 139 后续调整）

- **共用顶栏**保留初试倒计时、切日时间、科目切换、待开启科目、连续天数和本周进度（目标优先取 `weekSummary.activeTargetMinutes`）。阶段可按日期自动定位，点击阶段名手动切换会暂停自动定位。
- **标签导航**依次为「知识大纲」「墨墨背词」「排程与课表」「错题与复习」「学习统计」「真题与模考」。默认打开「知识大纲」。前五项支持左右方向键、`Home`、`End` 切换和刷新恢复。仅末项灰显禁用，鼠标、触摸和键盘均无法打开。
- **进度角标**仅在未选中「墨墨背词」时显示。读取今日自动结算的 `autoCompletion.percent`，缺少规划时可用墨墨实时进度。加载中、规划暂停、数据降级或没有有效目标时隐藏角标。
- **墨墨背词**上方为今日背词任务，保留四步任务、双轨进度、参考节奏、规划参数和刷新入口。`buildSmartVocabSingleAlert` 将风险与降级提示合并为一条。点击「深度诊断」直接定位到下方诊断面板，查看词量、批次、复习负载及同根词和建议。
- **排程与课表**展示日周视图、弹性补学队列和一键排程，有待补学项时显示数量。
- **错题与复习**跟随顶栏科目，可关联本科目知识点。新题默认在当前学习日复习。「已到期」包括今天及逾期的待复习题。完成复习后可从「已掌握」恢复，沿用原复习日期。错题仅以明文保存在本机 `localStorage`，按计划和科目分区，桌面端还区分配对设备。必要标识缺失时不读写。错题不跨端同步，重新配对后不共享，清除站点数据会丢失。
- **学习统计**按需读取截至当前学习日的 30 天学习块，可在面板内独立选择全部或单科（含已归档科目），查看近 7、14、30 天。按服务端 `block.date` 归日，同一 ID 只计一次，跨日不拆分。完成率按已完成块数除以计划块数计算，计划含 `scheduled` 和 `done`，排除 `skipped`。总计划时长和已完成块的计划时长均累加对应块的 `durationMinutes`，不代表实测用时。改期、补勾或删除会影响历史结果。

### 4. `/system` 与 Web 急救面板 Orca 协同修缮与一键傻瓜化（Item 138）

- **状态消歧**：`buildOrcaNode` 在 `!configured` 时清晰展示「未配置 syncToken」；`OrcaControlPanel` 前向兼容 `source.syncToken: "db" | "env" | "none"`（`"none"` 渲染「未配置凭据」，绝不误标「环境变量」）并妥善处理 `400 sync_token_required`；未配置时开关旁提示「配置 syncToken 后自动生效」，空 token 点击保存明确提示「请先点击「一键生成」或输入至少 16 字节的 syncToken」。
- **一键随机生成与本机桥接指引**：新增基于 `crypto.getRandomValues(new Uint8Array(32))` 的 64 位小写十六进制「一键随机生成」按钮与保存前「复制」按钮（保存后清空、绝不回显或复制掩码 `********`）；面板下方新增可折叠「本机桥接启动指引（PowerShell）」，支持一键复制含 `ORCA_BRIDGE_ROOT`、`ORCA_SYNC_TOKEN`、`ORCA_BRIDGE_CONFIG` 与 `node apps/persona/scripts/orca-bridge.mjs --poll 30` 的启动命令模板。

## v1.7.0 智能提醒中心、日历提醒选择器与 Windows 桌面控制面规范（Items 152 + 153）

基于本地 `develop@2476280b`（`v1.6.1`）在独立前端分支 `feat/v170-bell-reminder-center-and-desktop-controls` 交付，严格限定 `apps/workspace/**` 与 `docs/01-workspace/**`，双主题（中性炭黑暗色 `#111214` / `#16171A` / `#1B1D21` / `#22252B` / `#202227` / `#10B981` + Plan B 浅色 `#F2EDE4` / `#FCFAF6` / `#4A6349`）自适应、零 `window.confirm` / `alert` / `prompt`、零 SSR hydration mismatch、Web/桌面/旧服/旧壳前向兼容：

### 1. 顶栏铃铛「智能提醒中心」（Item 153，`remindersApi.ts` + `ReminderBellPopover.tsx`）

- **双端平权与降级**：`GET /api/reminders?windowHours=48`、`POST /api/reminders/:encodedKey/action`（强制 `encodeURIComponent(key)`）与 `PUT /api/reminders/preferences` 在桌面本地包自动 1:1 映射 `/api/mobile/v1/reminders*`，绝不当作 Web-only 隐藏；旧服务端 `404` 静默降级为兼容空态并保留「待办行动」与「提醒偏好」入口。
- **浮层结构与实时同步**：替换顶栏静态铃铛 `<Link>`，支持未读角标数字与静音图标切换；点击展开防溢屏浮层（外部点击 / `Esc` 关闭），顶部提供「免打扰 1 小时 / 今晚免打扰 / 取消免打扰」与「提醒偏好」「待办行动」直达链接；主体分「待处理提醒（due）」与「即将到来（upcoming）」两组展示 7 类来源徽标（`日程` / `待办` / `考研` / `课表` / `墨墨` / `停笔` / `Orca`）、相对时间与「标已读」「稍后 15m」「直达」按钮；桌面端监听 `desktop-reminders-updated` 与 `desktop-reminder-notify` 实时刷新/安全跳转（绝不重复弹浏览器 `new Notification`），Web 端页面可见时每 60 秒轮询并在 `visibilitychange` 回前台时刷新。

### 2. 日历提醒选择器与 `/system?tab=settings` 智能提醒偏好（Item 153）

- **日历编辑弹窗（`CalendarWorkspace.tsx`）**：完整读写 `calendar_events.reminder` 字段——定时日程可选 `无提醒 / 准时 / 提前 5 分钟 / 提前 15 分钟 / 提前 30 分钟 / 提前 1 小时 / 提前 1 天`，全天日程可选 `无提醒 / 指定时刻（HH:MM）`，新建与编辑均无损回显并在日程卡片展示轻量提醒微标，保存后派发 `REMINDERS_CHANGED_EVENT` 同步刷新顶栏铃铛。
- **智能提醒偏好卡片（`AiSettingsPage.tsx`）**：位于 `/system?tab=settings`，提供总开关（`enabled`）、免打扰快捷控制（`1 小时` / `今晚` / `取消免打扰`）与 7 项分源精细开关及时间/提前量配置（日程、待办到期时刻、考研学习块提前分钟、课表提前分钟、墨墨晚间未打卡时刻、01:00 停笔、Orca `Needs you`），调用 `PUT /api/reminders/preferences` 实时保存并联动刷新顶栏提醒中心。

### 3. Windows 桌面原生体验控制面（Item 152）

- **IPC 与事件桥接（`desktopBridge.ts`）**：新增 `desktopGetPreferences()` / `desktopUpdatePreferences(patch)`（顶层 camelCase 传参，非 Tauri 或旧桌面壳优雅返回 `null`）及 `listenDesktopQuickCapture`、`listenDesktopRemindersUpdated`、`listenDesktopReminderNotify`；修复 `normalizeUpdateCheckResult()` 在 `available === false` 时完整保留 `message` 字段。
- **托盘快速随手记与窗口行为**：`ApplicationFrame` 监听 `desktop-quick-capture` 直接派发 `HOTKEY_QUICK_CAPTURE_EVENT` 弹出随手记并聚焦输入框；`/system?tab=settings` 桌面端新增「关闭窗口时最小化到系统托盘」（`closeToTray`）开关与保存反馈；`DesktopUpdateSection` 在 `available === false && updateCheck.message` 时清晰渲染受限提示（如 `UNTRUSTED` 网关提示）。
- **系统级全局唤起快捷键（`HotkeysSettingsPanel.tsx`）**：桌面端 `/system?tab=hotkeys` 顶部新增「桌面端全局唤起快捷键（系统级）」区块，复用按键录制支持修改 / 禁用 / 恢复默认，并直观呈现 `已生效` / `已自动回退至 ...` / `已被其他程序占用` / `已禁用` 状态徽标与冲突/回退内联提示。

## 回退基线与一键回退记录

- **桌面端 UI 方案 B 重构话题分支（当前预览分支）**：`feat/desktop-ui-redesign-plan-b`（已无冲突合并本地 `develop@ee08983`，**未合并回 `develop` / `master`，未推送远端，未打 tag**）：
  - 一轮提交：`1e42303`、`11f5652`、`61517cb`
  - 合并后端多端同步基线：`develop@16e2e89`
  - 二轮提交：`6343813`、`51c8c9e`、`071e94d`
  - 合并后端多会话管理与搜索基线：`develop@ee08983`
  - 三轮提交：`d7f1bc1`（多会话数据层与 `WorkspaceChatProvider` 按会话隔离水位线）、`da5339d`（左栏对话区 + 历史搜索/归档/恢复弹窗 + C 位顶栏控制 + `1440×900` 右侧栏裁切修整）及随后的契约/文档同步提交
- **历史阶段基线记录**：
  - Sprint 1：`develop` @ `1ccc1b3` → `feat/sprint1-workspace-simplify` @ `44664c9`
  - Orca 层级 2：`feat/orca-snapshot-frontend`（`c118294` → `dcfb83c` 合入 `develop`）
  - Sprint 2：`feat/sprint2-capture-actions-review`（`dfd4e8f` / `87347a9` / `2756bc5`）
  - 客户端下载：`feat/workspace-client-downloads`（`86cc6c4` → `4a29b65` 合入 `develop`）
  - 移动设备本地二维码配对：`feat/workspace-qr-pairing`（`730bd6c` → `1346cf3` 合入 `develop`）
- **文件改动边界**：严格限定在 `apps/workspace/**` 与 `docs/01-workspace/**`，未改动任何后端源码、数据库 schema、根目录 `package.json` 或公开博客代码。

### 一键回退命令（方案 B 回退至 `0172632`）

1. **预览验收前放弃话题分支、回到基线（`develop` 保持在 `0172632`）**：

```bash
git checkout develop
git branch -D feat/desktop-ui-redesign-plan-b
```

2. **若已合入 `develop` 后需要整体回退方案 B 改动**：

```bash
git checkout develop
git reset --hard 0172632
```

3. **若仅需在当前分支内回滚方案 B 改动并保留提交历史（安全 revert）**：

```bash
git revert --no-commit 0172632..HEAD
git commit -m "revert(workspace): rollback Plan B desktop UI redesign to 0172632"
```
