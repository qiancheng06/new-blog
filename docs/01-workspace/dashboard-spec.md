# 工作台页面规范（Workspace Pages）

> 当前工作台是 Next.js 应用 `apps/workspace/`，运行于 `http://127.0.0.1:5173/`。
> 独立公开博客位于 `apps/blog/`（`:5175`，Sprint 1 冻结），VitePress 私人内容站位于
> `apps/workspace/.vitepress/`（`:5174`，Sprint 1 冻结）。

## 核心 5 入口导航架构（Sprint 1）

主侧栏（桌面端与移动端抽屉完全一致）精简为 5 项核心入口，计数与展示全部基于 Persona SQLite 运行数据：

| 序号 | 侧栏入口 | 主路由 | 核心内容 | 高亮匹配路由 |
| --- | --- | --- | --- | --- |
| 1 | **今日** | `/` | 方案 A 弹性整屏总览：顶部单行抬头 + 快速新建待办 & `TodayFocus` 专注条 + 上半工作 B 主区 3 列（今日待办 / 纯 SQLite 日程 / 活跃项目，`1.2fr`）+ 下半生活 A 收口区 3 列（今日随手记 / 每日总结 / 待跟进，`1fr`） | `/`、`/focus` |
| 2 | **计划** | `/plan` | 页内 Tab 切换：项目（`projects`）/ 行动（`actions`）/ 等待中（`waiting`）/ 已完成（`done`）；侧栏徽标实时显示 SQLite 待处理待办数 | `/plan`、`/projects`、`/actions`、`/waiting`、`/archive` |
| 3 | **日历** | `/calendar` | 纯 Persona SQLite 日程（月/周/日视图、事件 CRUD、周重复、标签管理、搜索过滤）；不再混入只读 Obsidian 待办 | `/calendar` |
| 4 | **复盘与记忆** | `/ai` | 页内顶栏切换：对话（`/ai`，调参面板默认折叠至二级抽屉）/ 记忆与提案（`/ai/memory`）/ 每日复盘（`/ai/review`、`/review`） | `/ai`、`/ai/memory`、`/ai/review`、`/review` |
| 5 | **系统** | `/system` | 页内 Tab 切换：运行总览与多端口拓扑（`overview`）/ 模型连接（`models`）/ 外观与服务（`settings`） | `/system`、`/tools`、`/ai/models`、`/ai/settings` |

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

## 独立表面（多端口拓扑保持不变）

| 表面 | 端口 | 状态 | 说明 |
| --- | --- | --- | --- |
| Workspace 主工作台 | `:5173` | 活跃 | Next.js 主应用，5 入口导航与纯 SQLite 运行态 |
| Persona Application API | `:3001` | 活跃 | 后端 API、SQLite、Hermes/DeepSeek、Telegram、调度与队列 |
| 公开博客 | `:5175` | 冻结 | 独立 Next.js 应用（`/`、`/[slug]`、`/tags`），代码与构建保留 |
| 私人内容站 | `:5174` | 冻结 | VitePress 渲染 Obsidian Vault，仅供本机私人浏览 |
| 视频知识提炼器 | `:43827` | 独立服务 | 通过 `NEXT_PUBLIC_VIDEO_NOTES_URL` 配置，保留于「系统」页入口 |

## 回退基线与一键回退记录

- **Sprint 1 基线分支 / SHA**：`develop` @ `1ccc1b3` → `feat/sprint1-workspace-simplify` @ `44664c9`（三轮方案 A 改造提交 `bf1e07a` + 文档提交 `44664c9`）
- **Orca 层级 2 前端话题分支**：`feat/orca-snapshot-frontend`（基于 `feat/sprint1-workspace-simplify` `44664c9` 拉出，功能实现提交 `c118294`，未合并至 `develop` / `master`，未推送远端）
- **文件改动边界**：严格限定在 `apps/workspace/**` 与 `docs/01-workspace/**`，未改动任何后端源码、数据库 schema 或公开博客代码。

### 一键回退命令

1. **预览验收前放弃话题分支、回到基线（`develop` 保持在 `1ccc1b3`）**：

```bash
git checkout develop
git branch -D feat/sprint1-workspace-simplify
```

2. **若已合入 `develop` 后需要整体回退 Sprint 1 工作台改动**：

```bash
git checkout develop
git reset --hard 1ccc1b3
```

3. **若仅需在当前分支内回滚工作台代码并保留提交历史（安全 revert）**：

```bash
git revert --no-commit 1ccc1b3..HEAD
git commit -m "revert(workspace): rollback Sprint 1 workspace simplify changes to 1ccc1b3"
```
