# Workspace 设计（Design）

本文描述 Sprint 1 改版后的 Workspace 前端架构。旧的 VitePress-only、独立 HTML 笔记与
14 入口混合静态 JSON 仪表盘均已作为历史背景，不应覆盖本文。

## 当前形态

Workspace 保留多端口架构：Next.js 主工作台（`:5173`）+ Persona API（`:3001`）+
独立公开博客（`:5175`，冻结）+ VitePress 私人内容站（`:5174`，冻结）。

```text
用户
  |
  v
Next.js Workspace 主应用 (:5173)  ── 5 入口：今日 / 计划 / 日历 / 复盘与记忆 / 系统
  |
  +-- Persona Application API 客户端 (personaApi.ts / runtimeWorkApi.ts / calendarApi.ts)
        |
        +-- Persona 后端 (:3001)
              |
              +-- SQLite 唯一运行态事实源 (data/persona-os.db)
              +-- LLM / Agent 适配器 (DeepSeek / Hermes / Mock)
              +-- Telegram Bot & 定时调度器 & 持久化后台队列

独立冻结表面（代码保留，不占主侧栏）：
  - 独立 Next.js 公开博客 (:5175) ← public/data/blog-posts.json & blog/*.md
  - VitePress 私人内容站 (:5174) ← sync-projects.js 同步 Obsidian Vault
  - 视频知识提炼器 (:43827) ← 独立 Docker 服务
```

关键架构边界：

- **运行态唯一事实源为 SQLite（经 Persona API）**：首页 `/`、侧栏计数、`计划`、`日历`、`复盘与记忆`、`系统` 全部经 `:3001` Application API 读写，不再读取 `todos.json` / `projects.json`。
- **Obsidian 隔离**：React 页面不直接读写 Obsidian Vault；Daily Note / Snapshot 归档由 Persona 后端受管导出；博客本机管理页保留 loopback-only Node route（冻结）。
- **契约优雅降级**：`systemStatus.ts` 同时兼容旧版 `/health`、`/ready`、`/api/status` 与 Sprint 1 扩展字段（`runtime`、`llm`、`telegram`、`schedulers`、`queues`），字段缺失时展示「未上报 / 等待后端扩展」；`orcaSnapshotApi.ts` 对 `GET /api/orca/snapshot` 执行防御性归一化，在 `404`、离线、非 JSON、`configured: false`、`snapshot: null` 或脏数据下静默降级，首页完全隐藏不占位、`/system` 显示「未启用」，且绝不展示任何密钥、token 或内网路径；`dailyReviewApi.ts` 在 `GET /api/reviews/daily` 返回 `404` 时自动并行聚合 `/api/captures` + `/api/daily-summaries` + `/api/memory/proposals?status=pending`，保障晚间复盘页在后端未合入前仍完整可用；`chatActionsApi.ts` 对 `POST /api/chat` 可选 `actions[]` 执行白名单归一化，无动作时完全不占位；`releasesApi.ts` 对 `GET /api/releases/latest` 执行防御性归一化与站内安全相对路径校验（拒绝 `javascript:`、`//` 等非法协议与路径穿越），在 `404`、离线、非 JSON 或字段缺失/非法时安全降级为双端未上架态（`available: false`）。

## 目录地图

```text
apps/workspace/
  app/                         Next.js App Router 路由外壳
    (workspace)/               首页 /（今日）与 /offline
    (modules)/                 /plan、/calendar、/system + 兼容旧路由 /projects /actions /waiting /archive /tools + 冻结路由 /knowledge /blog /inbox /tags /focus
    (ai)/                      /ai、/ai/memory、/ai/review、/review + 系统兼容路由 /ai/models /ai/settings
    api/                       loopback-only /api/blog 与本地运行时控制 /api/persona/runtime
  src/features/
    workspace/                 主外壳 ApplicationFrame、5 入口侧栏 WorkspaceSidebar、今日总览 WorkspaceOverview、
                               TodayFocus、TodayCapturesCard、TodayFollowUpCard、followUpApi.ts、
                               WorkspaceDataProvider、runtimeWorkApi.ts、dateUtils.ts、useLocalNow.ts
    captures/                  随手记 API 适配器 capturesApi.ts（GET/POST /api/captures、幂等 requestId 复用与 CAPTURES_CHANGED_EVENT）与顶栏浮层 GlobalQuickCapture.tsx
    review/                    晚间复盘聚合适配层 dailyReviewApi.ts（GET /api/reviews/daily 解析、404 并行降级拼装、按需生成/归档与页内提案审核）
    orca/                      Orca 层级 2 只读摘要适配层 orcaSnapshotApi.ts（防御性归一化与优先级排序）与首页扩展槽分区 TodayOrcaFollowUpSection.tsx
    releases/                  客户端下载适配层 releasesApi.ts（GET /api/releases/latest 归一化、安全路径校验与格式化）与 /system#client-downloads 卡片区块 ClientDownloadsSection.tsx
    plan/                      统一计划工作区 PlanWorkspacePage（项目/行动/等待中/已完成 Tab）
    system/                    系统状态总览 SystemWorkspacePage（含 #client-downloads 锚点联动与多端口拓扑）与状态归一化 systemStatus.ts
    calendar/                  纯 SQLite 日历 CalendarWorkspace 与 calendarApi.ts
    ai-console/                复盘与记忆外壳 AiConsoleShell、单栏对话+二级参数抽屉 AiChatPage、
                               记忆与提案 AiMemoryPage、一屏三列晚间复盘 AiReviewPage、模型连接与设置页、
                               移动设备管理 MobileDevicesPanel（含 100% 本地 ISO/IEC 18004 QR 编码器 qrCodeEncoder.ts 与配对 URI/倒计时纯函数 mobilePairingQr.ts）
    chat/                      右侧常驻 Companion ChatDock、useWorkspaceChat、动作归一化 chatActionsApi.ts 与共享确认卡片 ChatActionCards.tsx
    daily-summary/             每日总结与 Obsidian 归档面板 DailySummaryPanel
    projects/                  RuntimeProjectsPanel（+ 保留冻结的 ProjectsPanel）
    todos/                     RuntimeTodosPanel（+ 保留冻结的 TodosPanel）
    knowledge/ blog/ tools/    保留底层实现（冻结或被 /system 整合）
  src/shared/
    api/personaApi.ts          Persona Application API 客户端（no-store，默认 127.0.0.1:3001）
    data/workspaceData.ts      保留给冻结期知识索引与博客读模型
    data/workspaceSources.ts   内容站 URL 与来源说明
  scripts/
    entry-contract.ts          Workspace 入口契约与 P1-01~P1-05 / 系统状态自测
    sync-projects.js           Obsidian/博客静态读模型同步脚本（冻结/独立表面使用）
  .vitepress/                  VitePress 私人内容站（:5174，冻结）
  legacy/                      历史 HTML 资产（仅参考）
apps/blog/                     独立公开博客（:5175，冻结）
```

## 运行时入口

| 入口 | 命令 | 角色 |
| --- | --- | --- |
| `http://127.0.0.1:5173/` | `npm.cmd run dev` | 主 Workspace 应用（5 入口 + 纯 SQLite 运行态） |
| `http://127.0.0.1:3001/` | `npm.cmd run dev:backend` 或 `dev:backend:mock` | Persona Application API |
| `http://127.0.0.1:5175/` | `npm.cmd run dev:blog` | 独立公开博客（Sprint 1 冻结） |
| `http://127.0.0.1:5174/` | `npm.cmd run dev:content` | VitePress 私人内容站（Sprint 1 冻结） |
| `apps/workspace/legacy/*.html` | 无 | 历史参考资产 |

## 核心数据流

### 运行态工作流（首页 / 侧栏 / 计划 / 日历 / 复盘 / 系统）

```text
WorkspaceOverview / TodayFocus / WorkspaceSidebar / PlanWorkspacePage / CalendarWorkspace / SystemWorkspacePage
  |
  +-- WorkspaceDataProvider (监听 RUNTIME_WORK_CHANGED_EVENT + focus/visibilitychange)
  +-- runtimeWorkApi.ts (fetchAllRuntimePages 全量分页 + 500 字安全审计原因)
  +-- capturesApi.ts & followUpApi.ts (GET/POST /api/captures 幂等重试 + CAPTURES_CHANGED_EVENT、GET /api/memory/proposals?status=pending + MEMORY_PROPOSALS_CHANGED_EVENT)
  +-- chatActionsApi.ts (POST /api/chat 可选 actions[] 归一化、POST /api/chat/actions/:actionId/confirm 幂等确认与 409 冲突处理)
  +-- dailyReviewApi.ts (GET /api/reviews/daily?date=... 解析与 404 并行降级拼装)
  +-- orcaSnapshotApi.ts (GET /api/orca/snapshot 只读摘要防御性归一化、needs_you 优先排序与静默降级)
  +-- releasesApi.ts (GET /api/releases/latest 双端发布元数据防御性归一化、安全下载路径校验与 404/离线降级)
  +-- mobilePairingQr.ts & qrCodeEncoder.ts (today://pair?v=1&code=...&api=... 规范化、倒计时/过期判定与 100% 本地 SVG QR 编码)
  +-- dateUtils.ts & useLocalNow.ts (本地日期键、全天 exclusive 边界修正、跨午夜自动刷新)
  +-- systemStatus.ts (/api/status + /ready + /health + /api/background-jobs + Orca 同步状态归一化)
  |
  v
apps/workspace/src/shared/api/personaApi.ts
  |
  v
Persona Application API (:3001) → SQLite (data/persona-os.db)
```

### 冻结期静态读模型（仅独立博客与 VitePress 使用）

```text
Obsidian vault blog/*.md / knowledge/**
  |
  v
apps/workspace/scripts/sync-projects.js
  |
  +-- apps/workspace/public/data/blog-posts.json + blog/<slug>.md → apps/blog (:5175)
  +-- apps/workspace/public/data/knowledge.json → VitePress (:5174) / 冻结 /knowledge 路由
```

## 设计原则

1. **5 入口克制信息架构**：核心高频流聚焦在「今日 / 计划 / 日历 / 复盘与记忆 / 系统」，冻结模块移出主侧栏但不删底层代码。
2. **一屏紧凑、弹性铺满、精简文案、视觉轻松（Sprint 1 二轮/三轮方案 A 精修）**：
   - **紧凑小字层级**：页面主标题 `19px`（`line-height: 1.2`）、模块/卡片标题 `13.5–14px`、正文与列表项 `12.5–13px`、时间/计数/标签元数据 `11–11.5px`。
   - **首页 `/` 方案 A 弹性整屏网格**：顶栏 `44px`，左右侧栏默认 `200px / 310px`（可拖拽调节），桌面端（`min-width: 1181px` 且 `min-height: 680px`）通过 `.today-home-frame` 使中间主栏按 `grid-template-rows: auto minmax(0, 1.2fr) minmax(0, 1fr)` 铺满可用视口高度：顶部紧凑抬头 + 快速新建与 `TodayFocus` 并排，上半工作 B 主区 3 列（今日待办 / 纯 SQLite 日程 / 活跃项目），下半生活 A 收口区 3 列（今日随手记 / 每日总结 / 待跟进，移除与左侧栏重复的快捷入口卡片）。在 `1366×768`、`1440×900` 与 `1920×1080` 下均满足整页 `overflowY = 0`、底边与左右侧栏自然对齐；超出内容在卡片内局部轻滚动（`min-height: 0; overflow-y: auto`），移动端/窄屏自动回退为纵向堆叠。
   - **去冗余表述**：清理空洞 `eyebrow / kicker`、重复抬头、教学/说教副标题（如「一步一步，完成计划」「先把注意力留给这件事」「个人工作区」与说明段落），模块抬头仅保留简洁名词 + 关键计数 / 必要操作。
   - **视觉减重**：减少卡片套卡片嵌套，弱化阴影，采用柔和浅底色（`#f7f8fa` / `#0e1217`）与细边框（hairline border `#e6e9ef` / `#232b36`），提高信息密度的同时保持呼吸感。
3. **单一运行态事实源**：工作台核心视图只消费 Persona SQLite API，杜绝 NAS Docker 缺静态 JSON 导致的空屏与双套数据割裂。
4. **专注交互**：对话页默认全宽干净展示，低频调参折叠至二级抽屉；今日页支持单行快速新建与行内勾选完成待办。
5. **时间与长度边界零缺陷**：严格使用本地日历键与午夜刷新 Hook，全天事件遵循 exclusive `endDate` 语义，审计原因确保不超过 500 字且完整保留用户等待说明。
6. **可逆演进**：Sprint 1 变更隔离在 `feat/sprint1-workspace-simplify`（基线 `develop` `1ccc1b3`，三轮方案 A 完结提交 `44664c9`）；Orca 层级 2 前端只读接入随 `dcfb83c` 合入 `develop`；Sprint 2 前台功能（顶栏全局随手记、AI 对话确认卡片与一屏晚间复盘页）在 `feat/sprint2-capture-actions-review` 完成后合入；客户端下载入口（顶栏快捷入口、`/system#client-downloads` 与 `releasesApi.ts`）随 `4a29b65` 合入 `develop`；移动设备本地二维码配对展示（`qrCodeEncoder.ts`、`mobilePairingQr.ts` 与 `MobileDevicesPanel.tsx` 改造，100% 前端本地生成白底静区 SVG + 实时倒计时与过期遮罩）隔离在独立话题分支 `feat/workspace-qr-pairing`（基线 `develop` `e029700`，功能与契约提交 `730bd6c`，未合入 `develop`/`master`、未推送远端、未打 tag），详见 [dashboard-spec.md](dashboard-spec.md) 的规格说明、三视口深/浅主题实测数据与回退记录。

## 验证

```bash
npm.cmd run check:workspace
npm.cmd run build
npm.cmd run verify:local
```
