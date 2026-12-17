# 工作台页面规范（Workspace Pages）

> 当前工作台是 Next.js 应用 `apps/workspace/`，运行于 `http://127.0.0.1:5173/`。
> 独立公开博客位于 `apps/blog/`（`:5175`，Sprint 1 冻结），VitePress 私人内容站位于
> `apps/workspace/.vitepress/`（`:5174`，Sprint 1 冻结）。

## 核心 5 入口导航架构（Sprint 1）

主侧栏（桌面端与移动端抽屉完全一致）精简为 5 项核心入口，计数与展示全部基于 Persona SQLite 运行数据：

| 序号 | 侧栏入口 | 主路由 | 核心内容 | 高亮匹配路由 |
| --- | --- | --- | --- | --- |
| 1 | **今日** | `/` | 总览 + `TodayFocus` + 页内可新建/勾选的今日待办 + 今日/即将开始日程 + 活跃运行项目 + 每日总结与快捷访问 | `/`、`/focus` |
| 2 | **计划** | `/plan` | 页内 Tab 切换：项目（`projects`）/ 行动（`actions`）/ 等待中（`waiting`）/ 已完成（`done`）；侧栏徽标实时显示 SQLite 待处理待办数 | `/plan`、`/projects`、`/actions`、`/waiting`、`/archive` |
| 3 | **日历** | `/calendar` | 纯 Persona SQLite 日程（月/周/日视图、事件 CRUD、周重复、标签管理、搜索过滤）；不再混入只读 Obsidian 待办 | `/calendar` |
| 4 | **复盘与记忆** | `/ai` | 页内顶栏切换：对话（`/ai`，调参面板默认折叠至二级抽屉）/ 记忆与提案（`/ai/memory`）/ 每日复盘（`/ai/review`、`/review`） | `/ai`、`/ai/memory`、`/ai/review`、`/review` |
| 5 | **系统** | `/system` | 页内 Tab 切换：运行总览与多端口拓扑（`overview`）/ 模型连接（`models`）/ 外观与服务（`settings`） | `/system`、`/tools`、`/ai/models`、`/ai/settings` |

## 变更前 vs 变更后对照表（Sprint 1）

### 1. 侧栏与路由对照

| 变更前（基线 `1ccc1b3`） | 变更后（`feat/sprint1-workspace-simplify`） | 兼容 / 冻结策略 |
| --- | --- | --- |
| 侧栏 14 项入口 + 固定入口区块 | 精简为 5 项核心入口（`今日` / `计划` / `日历` / `复盘与记忆` / `系统`） | 桌面端与移动端 `MobileWorkspaceNav` 共用同一组件，体验一致 |
| `/`（依赖 `todos.json` / `projects.json` + 知识卡片） | `/`（纯 Persona SQLite 运行数据 + `TodayFocus` + 页内新建/勾选待办 + 活跃项目 + 日历） | 彻底解除对静态 `todos.json`/`projects.json` 依赖，解决 NAS Docker 空数据问题 |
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

## 独立表面（多端口拓扑保持不变）

| 表面 | 端口 | 状态 | 说明 |
| --- | --- | --- | --- |
| Workspace 主工作台 | `:5173` | 活跃 | Next.js 主应用，5 入口导航与纯 SQLite 运行态 |
| Persona Application API | `:3001` | 活跃 | 后端 API、SQLite、Hermes/DeepSeek、Telegram、调度与队列 |
| 公开博客 | `:5175` | 冻结 | 独立 Next.js 应用（`/`、`/[slug]`、`/tags`），代码与构建保留 |
| 私人内容站 | `:5174` | 冻结 | VitePress 渲染 Obsidian Vault，仅供本机私人浏览 |
| 视频知识提炼器 | `:43827` | 独立服务 | 通过 `NEXT_PUBLIC_VIDEO_NOTES_URL` 配置，保留于「系统」页入口 |

## 回退基线与一键回退记录

- **基线分支 / SHA**：`develop` @ `1ccc1b3`（`1ccc1b370cbcbd2008f4bc42845b032a0b7bf46b`）
- **开发话题分支**：`feat/sprint1-workspace-simplify`（未合并至 `develop` / `master`，未推送远端）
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
