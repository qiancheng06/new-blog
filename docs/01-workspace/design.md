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
- **契约优雅降级**：`systemStatus.ts` 同时兼容旧版 `/health`、`/ready`、`/api/status` 与 Sprint 1 扩展字段（`runtime`、`llm`、`telegram`、`schedulers`、`queues`），字段缺失时展示「未上报 / 等待后端扩展」；`orcaSnapshotApi.ts` 已收口至 `personaApi.ts`（Web 走 `personaUrl("/api/orca/snapshot")`、桌面端走 Tauri IPC Bearer 代理），对 `GET /api/orca/snapshot` 执行防御性归一化并在 `404`、离线、非 JSON、`configured: false`、`snapshot: null` 或脏数据下静默降级，首页完全隐藏不占位、`/system` 显示「未启用」，且绝不展示任何密钥、token 或内网路径；`dailyReviewApi.ts` 在 `GET /api/reviews/daily` 返回 `404` 时自动并行聚合 `/api/captures` + `/api/daily-summaries` + `/api/memory/proposals?status=pending`，保障晚间复盘页在后端未合入前仍完整可用；`chatActionsApi.ts` 对 `POST /api/chat` 可选 `actions[]` 执行白名单归一化，无动作时完全不占位；`releasesApi.ts` 对 `GET /api/releases/latest` 执行防御性归一化与站内安全相对路径校验（拒绝 `javascript:`、`//` 等非法协议与路径穿越），在 `404`、离线、非 JSON 或字段缺失/非法时安全降级为双端未上架态（`available: false`）；`desktopWindowControls.ts` 安全探测 Tauri v2 全局窗口对象（仅调用 5 个授权无参方法 `isMaximized / minimize / toggleMaximize / close / startDragging` + 原生 `resize`），普通浏览器与 SSR 零渲染、零报错；`desktopBridge.ts` 统一封装与桌面端锁定的 7 个 Tauri IPC 命令及 `desktop-update-progress` 流式事件监听（JS 零接触、零存储明文 Token，普通浏览器与 SSR 安全返回 `null`/空取消函数），并严格区分 `isDesktopBundle()`（仅在编译期 `NEXT_PUBLIC_DESKTOP_BUNDLE=1` 或运行于本地打包源 `tauri.localhost` / `*.tauri.localhost` / `tauri:` 且存在 Tauri IPC 时为 `true`）与 `isLegacyRemoteDesktopShell()`（远程域名 Web SSR 被旧版 Tauri 壳如 `v1.0.12` 加载时为 `true`，绝不误入 `DesktopPairingGate`，保留正常 Web SSR Cookie 路径并在 `ApplicationFrame` 客户端 `useEffect` 后展示单行可关闭温润鼠尾草升级提示条直达 `/system#client-downloads`）；`profileAvatarApi.ts` 对接 `GET/PUT/DELETE /api/profile/avatar` 并在 `404`/离线/非 JSON 时平滑降级读写 `localStorage["persona.workspace.avatar"]`，绝不报错白屏。
- **条件静态导出（Web SSR 零变更 + 桌面端本地静态包）**：`apps/workspace/next.config.mjs` 仅在 `NEXT_EXPORT=1` 时启用 `output: "export"`、`trailingSlash: true`、`images: { unoptimized: true }` 并省略 `rewrites()` / `headers()`；未设 `NEXT_EXPORT=1` 时保持原有 Web SSR 配置 100% 不变。`apps/workspace/scripts/export-desktop-static.mjs`（暴露为 `apps/workspace/package.json` 的 `export:desktop`）在临时 staging 目录安全排除 `app/api`、通过 Windows junction 复用 monorepo `node_modules` 并注入 `NEXT_EXPORT=1`、`NEXT_PUBLIC_DESKTOP_BUNDLE=1`、`NEXT_PUBLIC_PERSONA_RUNTIME_MODE=external` 产出纯静态目录且自动校验核心路由 HTML（含 `study/index.html`）与零 `api/` 残留；`src/shared/navigation/pathname.ts` 提供 `normalizeWorkspacePathname` 统一归一化 `trailingSlash` 路由（含 `/study/` → `/study`），`PwaRegister.tsx` 在桌面模式跳过 `sw.js` 注册以防缓存粘滞。

## 目录地图

```text
apps/workspace/
  app/                         Next.js App Router 路由外壳
    (workspace)/               首页 /（今日）与 /offline
    (modules)/                 /plan、/calendar、/study、/system + 兼容旧路由 /projects /actions /waiting /archive /tools + 冻结路由 /knowledge /blog /inbox /tags /focus
    (ai)/                      /ai、/ai/memory、/ai/review、/review + 系统兼容路由 /ai/models /ai/settings
    api/                       loopback-only /api/blog 与本地运行时控制 /api/persona/runtime
  src/features/
    workspace/                 主外壳 ApplicationFrame（同色一体化外壳 + 外层 DesktopPairingGate 守卫全部 3 路由组 + Tauri v2 桌面壳无边框顶栏拖拽区与最右侧三键 + 旧版远程 Tauri 壳单行可关闭升级引导条 + 顶层单一 WorkspaceChatProvider + 全局 ConversationHistoryModal + 非首页默认收起 Companion 抽屉）、
                               DesktopPairingGate.tsx & desktopPairingHelpers.ts（桌面端未配对守卫、无边框 42px 顶栏三键与 mousedown 拖拽、today://pair?... 粘贴自动解析填表、缺失命令/ACL 错误中文升级兜底映射、DesktopSessionContext 共享版本/静默检查更新/流式安装/解除配对状态）、
                               desktopWindowControls.ts（Tauri v2 桌面壳安全探测与 5 个授权无参窗口方法封装 + mousedown(detail=1/2) 拖拽/双击最大化分发 + 交互节点隔离）、
                               profileAvatarApi.ts（GET/PUT/DELETE /api/profile/avatar 适配、PNG/JPG/WebP 校验与 SVG 拒绝、Canvas 160×160 居中正方形裁剪与 <128 KiB 压缩、404 本地降级缓存与跨标签同步）、
                               极简可收窄左栏 WorkspaceSidebar（方向 A：默认 `180px`，一键收起为 `56px` 图标窄栏；顶部 `Today` 几何品牌图标与收起按钮 + 5 个核心主导航「今日 / 计划 / 日历 / 考研 / 复盘与记忆」+ 可折叠「项目」组与 `+` 新建项目 + 底部固定「我」24px 头像含 7px 在线点/向上弹出菜单与 `系统` 入口；彻底移除左栏「设备」与「对话」列表，桌面本地包有新版本时仅在底部 `系统` 入口叠加极轻鼠尾草微圆点并直达 `/system#desktop-update`）、
                               首页双模式布局总览 WorkspaceOverview & 对话画布 TodayAgentCanvas（`appearance.ts` 持久化 `homeLayout: "today-center" | "agent-center"`，默认「今日居中 + 右侧 364px Agent 伴随栏」，一键换位或经 `/system?tab=settings` 实时切换至「Agent 居中 + 右侧 324px 今日上下文栏」，两种模式均满足 1440×900 & 1366×768 零外层滚动与零底沿裁切；TodayAgentCanvas、/ai 与 ChatDock 顶部均完整保留历史会话搜索/归档/恢复弹窗、`+` 新建对话与内联重命名）、
                               appearance.ts（`WORKSPACE_APPEARANCE_KEY` 持久化 `theme` / `accentHue` / `motion` / `homeLayout` / `sidebarCollapsed` / `sidebarProjectsCollapsed` 及多栏自由拉伸尺寸 `sidebarWidth` / `rightRailWidthToday` / `rightRailWidthAgent` / `todayCenterSplitPercent` / `todayCardHeights`，提供确定性窄窗动态夹紧纯函数 `computeEffectiveShellWidths`，旧版缺失或非法字段均安全回退默认值，通过 `persona-appearance-change` + `storage` 事件实现组件间与跨标签页实时同步且零 SSR hydration mismatch）、
                               PaneResizeHandle.tsx（通用无障碍 60fps 指针拖拽分割线组件，支持 `vertical` / `horizontal`、Pointer Capture + `window` 兜底监听、`requestAnimationFrame` 防抖、拖拽期间 `body.workspace-pane-resizing` 锁定选区与光标、键盘方向键步进与 `Home`/双击一键重置）、
                               usePointerReorder.ts（纯 Pointer Events 指针重排 Hook 与命中计算纯函数，彻底替代 HTML5 Drag-and-Drop 以根治 Windows Tauri WebView2 原生文件拖放拦截；严格主按键 `button === 0`、`4px` 位移阈值防误触点击、全局 `window` 指针与 `Esc` 取消、松手防误点、跟手浮层预览与 `2px` 鼠尾草绿插入指示线，统一服务左栏「对话」↔「项目」分组互换、左栏条目同区排序与首页今日卡片同列/跨列换位）、
                               TodayFocus、TodayCapturesCard、TodayFollowUpCard、followUpApi.ts、
                               WorkspaceDataProvider（含待审提案实时计数）、runtimeWorkApi.ts、dateUtils.ts、useLocalNow.ts
    captures/                  随手记 API 适配器 capturesApi.ts（GET/POST /api/captures、幂等 requestId 复用与 CAPTURES_CHANGED_EVENT）与顶栏浮层 GlobalQuickCapture.tsx
    review/                    晚间复盘聚合适配层 dailyReviewApi.ts（GET /api/reviews/daily 解析含真实 confidence/sourceText、studySummary 与 studySummary.carryover 单行格式化、404 并行降级拼装、按需生成/归档与可选 reason 提案审核）
    memory/                    多级记忆适配层 memoryApi.ts（GET /api/memory/overview 含 404 降级、/api/memory/profile|topics|timeline|working-state|search|proposals 分页与服务端搜索、L1–L4 增改/置顶/软治理、L3 PATCH /api/memory/timeline/:id 与 /pin、L4 PATCH/DELETE /api/memory/working-state 清空重置、审前修订与可选 reason 审核；已删除零引用死代码 MemoryPanel.tsx）与四层全景概览条 MemoryOverviewStrip.tsx
    orca/                      Orca 层级 2 只读摘要适配层 orcaSnapshotApi.ts（经 personaApi.ts 统一请求、防御性归一化与优先级排序）与首页扩展槽分区 TodayOrcaFollowUpSection.tsx
    releases/                  客户端下载适配层 releasesApi.ts（GET /api/releases/latest 归一化、安全路径校验与格式化，兼容后端协议 appName="today" 并通过 formatReleaseAppName 对外统一渲染为 Today）、Web 态 /system#client-downloads 卡片区块 ClientDownloadsSection.tsx（Android（Today） / Windows 桌面端（Today））与桌面态 /system#desktop-update 版本/流式进度更新区块 DesktopUpdateSection.tsx
    plan/                      统一计划工作区 PlanWorkspacePage（项目/行动/等待中/已完成 Tab，支持 ?project=<id> 项目筛选与项目进展面板联动、?tab=projects&new=1 快捷新建）
    system/                    系统状态总览 SystemWorkspacePage（含 #client-downloads 锚点联动、8 节点服务拓扑含墨墨与 Orca 节点、Web-only 墨墨 Key 配置/清空/测试连通/立即同步、后台队列紧凑折叠与失败明细排障/单条与批量重试/页内二次确认清理）、管理接口封装 systemManagementApi.ts 与状态归一化 systemStatus.ts
    calendar/                  纯 SQLite 日历 CalendarWorkspace（只读叠加后端投影课次 `courses[]` 与交互式考研时间块 `blocks[]`，通过 `dayOffset` 保持跨午夜 `次日 00:30–00:40` 排在晚间之后并在周/日视图底沿独立 `次日` 条呈现、按 `durationMinutes` 汇总计划时长，绝不向 `calendar_events` 重复写入）与 calendarApi.ts
    study/                     2028 考研大纲与强时间盒工作区 StudyWorkspacePage（顶部目标/阶段总览条、按 `activationState` 分区聚焦：突出 `active` 激活科目大纲三步进度 `weightedProgressPercent` / 听课·刷题·二刷·薄弱数并彻底移除旧 `+1` 盲计数器、默认折叠 `planned` 待开启科目与 `completed` 已完成科目支持预览大纲与一键切换激活态、一体化墨墨背单词进度与深度诊断卡、两级大纲树与薄弱清单 `StudyOutlinePanel`、弹性结转区、学习块支持绑定同科 `outlineNodeId` 与 `outlineStep` 并在完成打卡时同步刷新大纲树与总览、`dryRun` 排程预览与 `409` 冲突强制重叠、只读课次投影，全站零原生弹窗与严禁课表导入 UI）、StudyOutlinePanel.tsx（两级大纲树增改删、页内二次确认删除与 `409` 有子章节冲突中文提示、「听课 / 刷题 / 二刷」三步勾选胶囊 + 「需二刷」薄弱标记、`source === 'bot'` 规划师来源徽标、顶部薄弱待二刷清单支持定位与取消标记）、MaimemoDiagnosisPanel.tsx（接入 `GET /api/study/maimemo/diagnosis` 含 `?refresh=1` 与 `409 configuration_changed` 丢弃旧态单次自动重试、`unconfigured/stale/partial/error/unauthorized/rate_limited` 严谨降级绝不捏造 0 指标，4 块高信息密度视图：真生词 vs 总词量、批次密度对比、未来 3 天复习负载条与风险预警、可展开同根词串记芯片 + 控速建议）、MaimemoProgressStrip.tsx 与 studyApi.ts（统一走 personaApi.ts 并在桌面态 1:1 透传 `/api/mobile/v1/study/*` 含 `/api/study/outline*` 与 `/api/study/maimemo/diagnosis*`，派发 STUDY_DATA_CHANGED_EVENT）
    ai-console/                复盘与记忆外壳 AiConsoleShell、单栏对话+二级参数抽屉 AiChatPage、
                               六标签全生命周期记忆治理页 AiMemoryPage（画像/主题/时间线/待审核/已审历史/短期专注 + 服务端防抖搜索 + 状态筛选 + 置顶/编辑/软治理/分页 + 审前修订与快捷原因胶囊）、一屏三列晚间复盘 AiReviewPage（真实 confidence/sourceText + 快捷原因胶囊与可选 reason）、模型连接与设置页、
                               移动设备管理 MobileDevicesPanel（含 100% 本地 ISO/IEC 18004 QR 编码器 qrCodeEncoder.ts 与配对 URI/倒计时纯函数 mobilePairingQr.ts）
    chat/                      多会话全局状态 WorkspaceChatProvider（按 conversationId 独立隔离 syncStateMap 水位线 + 显式 personal:main / personal:<uuid> 校验收口 + POST /api/chat 顶层 injectedMemories 首发即挂载 + 跨标签页广播 + 409 conversation_archived 归档保护覆盖发送与动作 confirm/dismiss/undo + 新增/增量同步自动待办自动触发 notifyRuntimeWorkChanged）、
                               多会话与水位线同步适配 chatSyncApi.ts（/api/chat/conversations CRUD/搜索 + /api/chat/sync 翻页/增量续拉 + 6 类 injectedMemories 白名单归一化 profile/topic/timeline/conversation/study/workspace 与 buildTurnFromPostChatResponse + 水位线隔离纯函数 + formatOriginBadge 精准区分 Windows 桌面端「桌面」与 Android「手机」）、
                               本次引用来源轻折叠标签 InjectedMemoriesBadge.tsx（折叠文案「本次引用 N」，6 类温润克制浅/深胶囊配色，TodayAgentCanvas / AiChatPage / ChatDock 共用，空数组零占位）、
                               历史搜索/归档/恢复弹窗 ConversationHistoryModal.tsx、薄消费 Hook useWorkspaceChat、右侧常驻 Companion ChatDock、动作归一化与确认/忽略/一键撤销 API chatActionsApi.ts（todo 自动生效 autoApplied / canUndo / undone 与 POST /api/chat/actions/:actionId/undo、memoryProposal 专属 directApply 一步生效/入待审、confirm/dismiss/undo 遇 409 conversation_archived 中文提示与归档态刷新）、多态确认与撤销卡片 ChatActionCards.tsx
    daily-summary/             每日总结与 Obsidian 归档面板 DailySummaryPanel
    projects/                  RuntimeProjectsPanel（含阶段/进度条/最新进展摘要/Bot 自动标记与 Orca 群组或 Bot 绑定徽标）、ProjectProgressSection（按项目 Bot 自动补全开关 + 集成 ProjectOrcaBridgeSection + 进展时间线增改撤回 + Bot 来源徽标与 sourceRef 只读标签）、ProjectOrcaBridgeSection（项目级 Orca 群组/Bot 绑定配置与页内二次确认解绑、实时 matchedItems 与交互式 Needs you 选项/自定义回复、派发新任务与请求同步、5 态命令回执严格映射 `succeeded -> 已投递`）与 projectOrcaApi.ts（Web 与桌面端 `/api/mobile/v1` 100% 平权透传、404/离线优雅降级），以及保留冻结的 ProjectsPanel
    todos/                     RuntimeTodosPanel（+ 保留冻结的 TodosPanel）
    knowledge/ blog/ tools/    保留底层实现（冻结或被 /system 整合）
  src/shared/
    api/personaApi.ts          Persona Application API 客户端（Web 态直连 no-store，默认 127.0.0.1:3001；桌面态经 desktop_api_request 走 Rust Bearer 代理，全部 `/api/...` 1:1 透传至 `/api/mobile/v1/...`，`/health` 与 `/ready` 映射至 `/api/mobile/v1/health`）
    desktop/desktopBridge.ts   桌面端统一 Tauri IPC 桥接层（isLocalDesktopOrigin、isDesktopBundle、isLegacyRemoteDesktopShell、7 个锁定 IPC 命令、desktop-update-progress 事件监听与 401 失效广播，JS 零接触明文 Token）
    runtime/workspaceRuntime.ts 双构建态与运行态隔离模块（resolveWorkspaceRuntimeMode、getBuildWorkspaceRuntimeMode、detectClientWorkspaceRuntimeMode，严格隔离桌面本地包 `"desktop"` 完整工作台与 Web SSR 默认 `"web-portal"` 极简门户）
    navigation/pathname.ts     normalizeWorkspacePathname（trailingSlash 静态导出路径归一化）
    data/workspaceData.ts      保留给冻结期知识索引与博客读模型
    data/workspaceSources.ts   内容站 URL 与来源说明
  scripts/
    entry-contract.ts          Workspace 入口契约与全量单测自检
    export-desktop-static.mjs  条件静态导出脚本（Staging 排除 app/api + Windows junction + 自动校验 HTML 产物）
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
  +-- chatSyncApi.ts & WorkspaceChatProvider.tsx (多会话 GET/POST/PATCH/DELETE /api/chat/conversations、显式 personal:main / personal:<uuid> 校验与防非法前缀回退、按 conversationId 独立隔离的 syncStateMap、POST /api/chat 顶层 6 类 injectedMemories 首发即挂载、GET /api/chat/sync 首屏/before 翻页/afterSeq 增量循环续拉、jobId 高 syncSeq 合并、发送与动作 409 conversation_archived 归档只读态自动刷新、新增/增量自动待办去重触发 notifyRuntimeWorkChanged、formatOriginBadge 区分「桌面 / 手机 / Telegram」、BroadcastChannel 跨标签同步)
  +-- chatActionsApi.ts (POST /api/chat 与 /api/chat/sync actions[] 归一化含 autoApplied/canUndo/undone、POST /api/chat/actions/:actionId/confirm & /dismiss & /undo 幂等重试、409 conversation_archived 统一中文提示与归档态刷新、桌面态 1:1 映射 /api/mobile/v1/chat/actions/:actionId/*)
  +-- memoryApi.ts (/api/memory/profile|topics|timeline|search|proposals 分页/服务端搜索/增改/置顶/软治理/审前编辑审核)
  +-- dailyReviewApi.ts (GET /api/reviews/daily?date=... 真实 confidence/sourceText 与可选 studySummary / studySummary.carryover 归一化与单行格式化、404 并行降级拼装)
  +-- studyApi.ts (GET /api/study/overview 含科目 `activationState` 与三步聚合进度 `weightedProgressPercent` / 听课·刷题·二刷·薄弱计数 + 严格保序 todayBlocks 含 `outlineNodeId`/`outlineStep` 与 `dayOffset` + 7 日 `carryover` + 冷启动 `overview.maimemo` 拆解；GET/POST/PATCH/DELETE `/api/study/outline*` 两级大纲树 CRUD 与 409 子章节冲突提取；GET `/api/study/maimemo/diagnosis` 含 `?refresh=1` 与 `409 configuration_changed` 单次自动重拉及五段归一化；独立 GET `/api/study/maimemo` 实时进度；弹性结转与排程预览/落库及 STUDY_DATA_CHANGED_EVENT 联动，桌面态经 personaApi.ts 1:1 透传 `/api/mobile/v1/study/*`)
  +-- orcaSnapshotApi.ts (GET /api/orca/snapshot 只读摘要防御性归一化、needs_you 优先排序与静默降级)
  +-- releasesApi.ts (GET /api/releases/latest 双端发布元数据防御性归一化、安全下载路径校验与 404/离线降级)
  +-- desktopWindowControls.ts (Tauri v2 桌面壳探测、仅 5 个授权无参方法 isMaximized/minimize/toggleMaximize/close/startDragging、mousedown detail=1/2 分发与交互目标隔离)
  +-- profileAvatarApi.ts (GET/PUT/DELETE /api/profile/avatar、160×160 裁剪压缩 <128 KiB、SVG 拒绝、localStorage["persona.workspace.avatar"] 404 降级与 BroadcastChannel 跨标签同步)
  +-- mobilePairingQr.ts & qrCodeEncoder.ts (today://pair?v=1&code=...&api=... 规范化、倒计时/过期判定与 100% 本地 SVG QR 编码)
  +-- dateUtils.ts & useLocalNow.ts (本地日期键、全天 exclusive 边界修正、跨午夜自动刷新)
  +-- systemStatus.ts (/api/status + /ready + /health + /api/background-jobs + Web-only /api/analysis-jobs + Orca 同步状态归一化)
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
2. **桌面端方案 B 三轮：温润鼠尾草 + 同色一体化外壳 + 多会话管理与历史弹窗 + 1440×900 右侧栏零裁切（`feat/desktop-ui-redesign-plan-b`，合并 `develop@ee08983`）**：
   - **同色一体化外壳、无边框桌面顶栏控制与四段左栏（`180px`）**：左栏与顶栏（`42px`）统一使用 `#F2EDE4`（浅色默认）/ `#191816`（深色），左上角采用鼠尾草绿几何徽章 + `Today` 字标；在 Tauri v2 桌面壳环境（客户端 `useEffect` 探测并设置 `data-desktop-shell="tauri"`，避免 SSR hydration mismatch）下，顶栏最右侧贴边融入 `38×42px` Windows 风格最小化 / 最大化（随状态切还原）/ 关闭（hover `#C42B1C` 白字）三键，独立空白拖动区仅通过左键 `mousedown`（`detail=1` 触发 `startDragging()`、`detail=2` 仅触发一次 `toggleMaximize()` 并刷新 `isMaximized()`，严禁叠加 `data-tauri-drag-region` 或 `dblclick`）支持拖拽与双击最大化，普通浏览器完全不渲染三键；顶栏移除右上角 `我` 头像，左栏底部沉底单行以 `24×24px` 个人头像按钮（右下角叠 `7×7px` 在线/离线状态点，点击弹出极简向上菜单支持 `160×160` 居中裁剪上传与恢复默认）替代原 `● 在线` 文字并与右侧 `系统` 入口并排；主画布以 `border-radius: 10px` 内嵌为 `#FCFAF6` / `#21201D`，全站清净无冗余解释小字。
   - **多会话隔离同步与四态动作卡片**：`ApplicationFrame` 顶层挂载单一 `WorkspaceChatProvider` 与全局 `ConversationHistoryModal`，对接 `GET/POST/PATCH/DELETE /api/chat/conversations` 与 `GET /api/chat/sync?conversationId=...`，按 `conversationId` 独立维护 `syncStateMap` 水位线（严格禁止用会话列表 `latestSyncSeq`、`before` 翻页或 `POST /api/chat` 返回值推进 `/sync` 水位线，仅 `afterSeq` 循环续拉至 `hasMoreAfter=false` 才推进），保护 `personal:main` 不可归档，已归档会话自动切只读并支持底部一键恢复与 `409 conversation_archived` 兼容；接入 `POST /api/chat/actions/:actionId/dismiss` 与服务端权威四态动作卡片。
   - **紧凑小字层级、右侧栏底沿零裁切与首页零外层滚动**：全局 UI 正文 `12–12.5px`，辅助标签/时间/计数 `11px`（启用 `font-variant-numeric: tabular-nums`），页面主标题 `14.5–15px`；首页中央 `TodayAgentCanvas` 独占 C 位并在顶栏轻量展示当前会话标题、历史入口与 `+ 新对话`，右侧 `324px` 面板支持一键收起，在 `1366×768`、`1440×900`、`1920×1080` 下均满足零外层滚动（`overflowY = 0`、`overflowX = 0`）且右侧 `待跟进` 卡片内 Orca 汇总行底沿零裁切。
   - **非首页按需唤起与零重复**：`/plan`、`/calendar`、`/ai/memory`、`/ai/review`、`/system` 等页面右侧 `ChatDock` 默认收起，顶栏一键展开/收起；`/ai` 页面不挂载重复的右侧 `ChatDock`。
3. **单一运行态事实源**：工作台核心视图只消费 Persona SQLite API，杜绝 NAS Docker 缺静态 JSON 导致的空屏与双套数据割裂。
4. **专注交互**：对话页默认全宽干净展示，低频调参折叠至二级抽屉；今日页支持单行快速新建与行内勾选完成待办。
5. **时间与长度边界零缺陷**：严格使用本地日历键与午夜刷新 Hook，全天事件遵循 exclusive `endDate` 语义，审计原因确保不超过 500 字且完整保留用户等待说明。
6. **可逆演进**：桌面端方案 B UI 重构隔离在独立话题分支 `feat/desktop-ui-redesign-plan-b`（基线 `develop` @ `0172632`，原子提交 `1e42303`、`11f5652` 及契约/文档同步提交，未合入 `develop`/`master`、未推送远端、未打 tag），完整规格、视觉 Token、三视口深/浅主题实测数据与一键回退命令见 [dashboard-spec.md](dashboard-spec.md)。
7. **对外应用显示名统一为 `Today`（`feat/rename-app-today-workspace`，基线 `develop@fde462c`）**：PWA `app/manifest.ts`（`name: "Today 工作台"`、`short_name: "Today"`）、`pwaMetadata.ts`（`applicationName` / `appleWebApp.title`）、三大路由组布局 `app/(workspace)/layout.tsx` / `app/(modules)/layout.tsx` / `app/(ai)/layout.tsx`、离线页 `offline/page.tsx`、移动端导航 `MobileWorkspaceNav.tsx`、侧栏 `WorkspaceSidebar.tsx` 及客户端下载卡片 `ClientDownloadsSection.tsx`（`Android（Today）`、`Windows 桌面端（Today）`）统一使用首字母大写的 **`Today`**；严格保持 `today://pair` 扫码/深度链接协议前缀、`releasesApi.ts` 后端接口协议字段值（`appName: "today"` 与安装包文件名）、`.today-*` CSS 类名、环境变量与 storage key 等全部技术标识符不变以保向后兼容。
8. **首页双模式布局自由切换与左栏方向 A 极简可收窄改造（`feat/workspace-home-layout-toggle`，基线 `develop@6d6c567`）**：纯前端改造，不改动后端接口，Web 与 Windows 桌面端本地静态包同时生效。`appearance.ts` 统一持久化 `homeLayout: "today-center" | "agent-center"`（默认 `"today-center"`）、`sidebarCollapsed: boolean`（默认 `false`）与 `sidebarProjectsCollapsed: boolean`（默认 `false`），兼容旧本地存储且零 SSR hydration mismatch；首页双模式支持一键互换与 `/system?tab=settings` 同步；左栏彻底移除「设备」组与「对话」列表（Web 顶栏下载图标、`/system#client-downloads`、`/system?tab=settings#mobile-pairing` 完整可达；桌面端有更新时仅在底部 `系统` 入口叠加鼠尾草微圆点直达 `/system#desktop-update`；`TodayAgentCanvas`、`/ai` 与 `ChatDock` 顶部均完整提供历史会话弹窗、`+` 新建对话与内联重命名），保留 5 核心导航 + 可折叠 SQLite 项目组 + 底部 `我` / `系统` 固定区，并支持一键在 `180px` 展开态与 `56px` 极简图标窄栏间切换（主画布平滑展宽 `+124px`，头像弹出菜单向右展开不裁切）。
9. **服务拓扑增强、4 层记忆全景编辑与项目 Bot 自动进展（`feat/topology-memory-bot-progress-workspace`，基线 `develop@297c795a`，item 109）**：严格对齐后端权威契约（`docs/04-application/management.md`，提交 `b435e499`），纯前端实现、Web SSR 与 `export:desktop` 桌面本地静态包双通、全站零 `window.confirm`/`alert`/`prompt`：
   - `/system` 8 节点服务拓扑接入 `topology.maimemo` 与 `topology.orca`（缺失/离线/桌面端优雅降级），Web-only 提供墨墨 API Key 密码框更新（保存后立即清空、绝不回显）、词书/目标/缓存参数设置、页内确认清空 DB Key、测试连通与立即同步；后台队列在 0 失败时默认紧凑折叠，存在失败项时高亮并展开统一失败明细（`GET /api/system/queues/failures`），支持按队列筛选、单条/批量重试与页内确认清理；桌面端经 `isWebOnlyDesktopApiPath` 识别 `/api/integrations/maimemo` 与 `/api/system/queues` 并安全隐藏管理操作、不发 404；
   - 「复盘与记忆」（`/ai/review` 与 `/ai/memory`）统一顶栏一级导航（`每日复盘 / 四层记忆 / 对话`）与顶部 4 层全景概览条（`GET /api/memory/overview`，兼容 404 降级），点击计数直达对应层级，支持 L1 画像、L2 主题、L3 时间线（新增 `PATCH /api/memory/timeline/:id` 就地编辑与 `/pin` 置顶）与 L4 活跃工作态（`PATCH/DELETE /api/memory/working-state` 含 `pinned`/`state` 与页内确认清空重置）全量直编；
   - 项目页（`RuntimeProjectsPanel`、`PlanWorkspacePage` 与 `ProjectProgressSection`）接入 `allowBotAutoProgress`、`stage`、`progressPercent`、`latestProgress` 与 `/api/projects/:id/progress*`，提供按项目「允许 Bot 自动补全进展」开关、Bot 来源徽标（`Bot · 架构师` / `Bot · 考研规划师`）与纯文本 `sourceRef`、人工新增/就地编辑/页内确认撤回及「显示已撤回」切换。

10. **考研 `/study` 一体化重构（去 `+1` 三步大纲树与阶段聚焦 + 墨墨深度诊断面板，item 111 + item 114，`feat/study-outline-diagnosis-workspace`，基线 `58834dea`）**：严格对齐后端权威契约（`26c2f930:docs/04-application/study-plan.md`），纯前端改造、Web SSR 与 `export:desktop` 桌面本地静态包双通、全站零原生 `window.confirm/alert/prompt`：
   - **去 `+1` 与按阶段聚焦（item 111）**：科目卡片彻底移除 `0/36 讲 [+1]` 机械累加交互与学习块 `+1` 按钮，改为展示大纲聚合的 `weightedProgressPercent`、听课/刷题/二刷与薄弱数；按 `activationState`（`active` / `planned` / `completed`）分区展示，首屏聚焦 `active` 进行中科目，`planned` 待开启科目（如数学一/政治/控制工程）默认折叠为单行紧凑条，展开可预览大纲或一键切换激活态；
   - **可编辑两级大纲树与学习块绑定（item 111）**：`StudyOutlinePanel` 支持新增父模块/子章节、就地编辑标题与备注、页内二次确认删除与 `409` 有子章节冲突中文提示、「听课 / 刷题 / 二刷」三步勾选胶囊 + 「需二刷」薄弱标星、`source === 'bot'` 规划师来源徽标与顶部「薄弱待二刷清单」；新建/编辑学习块支持可选绑定同科 `outlineNodeId` 与 `outlineStep`，完成打卡同步刷新大纲树与总览；首页 `/` `28 考研` 条、`/calendar` 与 `/ai/review` 同步兼容新字段；
   - **墨墨深度诊断面板（item 114）**：`MaimemoDiagnosisPanel` 融入 `/study` 英语一主区墨墨卡，对接 `GET /api/study/maimemo/diagnosis`（含 `?refresh=1`），遇 `409 configuration_changed` 自动丢弃旧诊断并单次重试（防死循环）；严谨处理 `unconfigured`（引导 `/system` 配置且绝不渲染 `0` 指标）、`stale`/`partial`（保留 `asOf` 缓存诊断并提示）与 `error`/`unauthorized`/`rate_limited` 降级；以 4 块紧凑视图呈现真生词 vs 总词量、批次密度对比、未来 3 天复习负载条与风险预警（安全/控速警戒/雪崩红线）以及可展开同根词串记芯片与可执行控速建议。

11. **工作台多栏自由拖拽拉伸、窄窗防裁切与今日卡片空间自适应（item 122，`feat/workspace-resizable-panes`，基线 `fcb3065a`）**：纯前端改造，不改动后端接口，延续 Plan B 温润鼠尾草风格、零 SSR hydration mismatch、全站零原生弹窗、Web SSR 与 `export:desktop` 桌面本地静态包双通：
   - **统一持久化模型与无障碍拖拽组件**：`appearance.ts` 新增 `sidebarWidth`（`156–280px`，默认 `180px`）、`rightRailWidthToday`（`260–560px`，默认 `364px`）、`rightRailWidthAgent`（`260–560px`，默认 `324px`，兼供 `agent-center` 右栏与非首页 Companion Dock）、`todayCenterSplitPercent`（`35–65%`，默认 `50%`）与 `todayCardHeights`（仅在手动拉伸后落盘，空/自动态不写硬编码像素）；通用 `PaneResizeHandle.tsx` 封装 Pointer Capture + `window` 兜底、`requestAnimationFrame` CSS 变量 60fps 直写、`role="separator"` / `aria-orientation` / 键盘方向键步进与 `Home`/双击重置；`/system?tab=settings`「恢复外观默认」一键重置全部自定义栏宽、列宽比例与卡片高度；左栏收起为 `56px` 时彻底隐藏左拖拽条；
   - **窄窗防裁切动态夹紧**：`computeEffectiveShellWidths` 结合 `ResizeObserver` / `window.resize` 在渲染期按实时视口宽动态夹紧生效左/右栏宽，确保中栏始终保有 `>= 420px` 最小可用宽度且总宽绝不超视口；全面收敛 `.demo-shell` / `.today-agent-canvas` / `.today-agent-composer` / `.assistant-sidebar` 的 `min-width: 0`、`max-width: 100%` 与 `box-sizing: border-box`，保障 `1024 / 1180 / 1280 / 1366 / 1440px` 全视口 `overflowX === 0` 且输入框与发送按钮完整可见；
   - **「今日居中」空待办空间自适应与列内上下拉伸**：左列 `今日待办` 按条目密度自动切换 `is-empty`（`0` 条时收紧至 `~62px` 贴合内容）与 `is-sparse`（`1–3` 条按内容自适应），将剩余纵向空间自然让渡给 `28 考研`（`408px` 零挤压滚动）；左/右列相邻卡片间均提供极简横向 `row-resize` 把手，双击即可清空硬编码像素恢复 `auto` 自适应。

12. **v1.5.0 前台大改：交互式服务拓扑与桌面管理平权 + Obsidian 快捷键体系 + 左栏会话回归与全可排置顶（item 119 + item 124 + item 126，`feat/workspace-v150-ux-and-topology`，基线 `1af214c`）**：严格对齐后端 `4f58646` 管理契约，纯前端改造、零 SSR hydration mismatch、全站零原生弹窗、Web SSR 与 `export:desktop` 桌面本地静态包双通：
   - **服务拓扑全交互化、Windows 桌面端管理平权与 `03:00` 切日对齐（item 119）**：`personaApi.ts` 与 `systemManagementApi.ts` 彻底解除桌面本地包对 `/api/integrations/*`、`/api/system/schedulers*`、`/api/system/queues/*` 的 Web-only 限制，1:1 透传至已配对 Windows 设备的 `/api/mobile/v1/*`；`/system` 服务拓扑升级为「点击即可调」全交互控制面（`TopologyControlPanel.tsx`），覆盖墨墨背单词、定时任务（`daily_summary` / `obsidian_snapshot` 启停开关、触发时间、`立即运行` 及 `409 scheduler_busy` 提示）、Orca 协同、Telegram Bot Gateway（含 `allowedChatIds` 解析与 `requiresRestart` 柔和提示）、LLM / Agent（只读 `provider` + 在线调参 + 连通延迟测试）与后台队列失败明细（Web 与 Windows 桌面端 100% 一致，所有密钥框严格拒绝提交掩码 `********`）；`/study`、首页 `28 考研` 条与 `/calendar` 优先对齐后端 `currentStudyDate` 与 `dayCutoffHour`（`03:00 切日` 微徽标）。
   - **Obsidian 风格快捷键体系、命令面板与 `/system?tab=hotkeys`（item 124）**：新增 `src/features/hotkeys/`（`hotkeys.ts`、`CommandPaletteModal.tsx`、`HotkeysHelpModal.tsx`、`HotkeysSettingsPanel.tsx`），支持平台感知键位渲染（Windows/Linux 渲染 `Ctrl`/`Alt`/`Shift`，修正顶栏搜索框为 `Ctrl K`；macOS 渲染 `⌘`/`⌥`/`⇧`）、16 项高频内置命令、中文输入法合成态（`isComposing || keyCode === 229`）与输入框防误触、`Mod+P` 命令面板、`Mod+/` 速查浮层及 `/system?tab=hotkeys` 独立调节页（实时按键录制、冲突高亮与一键「覆盖并解除旧绑定」、单条清空/恢复默认、顶栏搜索与随手记徽标实时同步）。
   - **左栏可折叠「对话」回归、分组/条目置顶排序与今日卡片换位折叠（item 126）**：`WorkspaceSidebar.tsx` 恢复可折叠「对话」分组（继续绝不放低频「设备」组，56px 窄栏态零溢出），经 `appearance.ts` 持久化 `sidebarSectionOrder`（支持拖拽/按钮互换「对话」↔「项目」）、`pinnedSessionIds`/`sessionOrder`/`pinnedProjectIds`/`projectOrder`（纯函数 `sortWithPinAndOrder()` 保障置顶区与普通区独立拖拽排序且新条目不丢失）；首页「今日居中」5 张卡片（`todos`/`study`/`followup`/`calendar`/`summary`）全部支持同列/跨列拖放换位、键盘「移至另列」兜底与折叠态持久化（`todayColumnCards`、`collapsedTodayCards`），并在 `/system?tab=settings`「恢复外观默认」时一并重置。

13. **v1.5.0 收官：项目详情页接入 Orca 群组/Bot 绑定、Needs you 交互回复与派单 UI（item 125，`feat/workspace-project-orca-bridge`，基线 `8c88b61`）**：严格对齐后端权威契约（`ed7dd273:docs/04-application/orca-bridge.md`），纯前端改造、Web SSR 与 Windows 桌面本地静态包（`export:desktop`）100% 平权透传、延续 Plan B 温润鼠尾草紧凑风、全站零 `window.confirm` / `alert` / `prompt`：
   - **API 与类型平权适配（`runtimeWorkApi.ts` + `projectOrcaApi.ts`）**：`GET /api/projects`、`GET /api/projects/:id` 与 `PATCH /api/projects/:id` 完整支持 `orcaBinding`（`{ targetType: "group" | "bot", targetName, botNames?, autoWriteProgress? } | null`）；`GET /api/projects/:id/orca`、`GET /api/projects/:id/orca/commands` 与 `POST /api/projects/:id/orca/commands`（`answer_needs_you`、`dispatch_task`、`request_sync` 三类白名单动作）在桌面本地包自动 1:1 映射至 `/api/mobile/v1/*`，旧服务端 `404` 或离线静默降级不崩溃。
   - **项目详情页 Orca 协同交互面板（`ProjectOrcaBridgeSection.tsx`）**：集成至项目卡片（`RuntimeProjectsPanel`、`PlanWorkspacePage`）与项目详情区（`ProjectProgressSection`），提供绑定徽标（`Orca 群组 · ...` / `Orca Bot · ...`）、内联绑定配置与成员范围筛选、结项自动回写开关与页内二次确认解绑、高亮 `Needs you` 决策卡（含 `askOptions` 快捷回复按钮与自定义回复表单，提交后即时入队反馈并刷新）、页内直接派单表单与「请求 Orca 同步」按钮，以及 5 态命令回执列表（文案铁律：`succeeded` 一律展示为 **「已投递」**，绝不写成「已完成」，实际状态以刷新后的 `matchedItems` 为准）。

14. **多端架构分工定案：Web SSR 收缩为极简下载/配对/急救门户，桌面本地包完整保留主工作台（item 121，`feat/web-minimal-portal`，基线 `41284fe4`）**：
   - **三端职责定案**：
     - **Web SSR（`:5173` / 生产域名）**：收缩为清爽克制的 **Today 设备与急救门户（`WebMinimalPortal.tsx`）**，仅承担 3 项不可替代的高价值职能——① 客户端分发（Windows 桌面端 & Android 手机/平板统一包，版本号/构建号/SHA-256 一键复制/更新说明/直链下载）、② 扫码配对与设备安全中心（5 分钟配对码 + 100% 本地 SVG 二维码 `today://pair?v=1&...` + 已配对设备 Windows/Android 徽标清单、就地重命名与页内二次确认立即吊销令牌）、③ 服务健康底线与系统急救控制面（8 项核心服务状态卡片一览，点击节点或「展开急救控制面」完整复用 `TopologyControlPanel`、`SchedulersControlPanel` 与后台队列失败明细重试/清理，作为桌面端失联时的最后后门）；访问 `/` 或任何旧日常路由（`/plan`、`/study`、`/calendar`、`/ai*`、`/system` 等）均干净落入极简门户（`/system` 与 `#rescue` 自动展开急救控制面），顶部保留 `isLegacyRemoteDesktopShell()` 旧版远程 Tauri 桌面壳升级引导条（item 77 兼容不破）。
     - **Windows 桌面本地静态包（`export:desktop`）**：完整保留全功能主工作台（首页双模式、多栏拉伸、快捷键、左栏对话/项目、计划/日历/考研/复盘记忆/项目 Orca 协同/系统控制面），零裁减、零误伤。
     - **Android 客户端**：统一 APK，手机与平板大屏自适应客户端。
   - **构建期 + 运行期双保险严格隔离（`next.config.mjs` + `src/shared/runtime/workspaceRuntime.ts` + `ApplicationFrame.tsx`）**：
     - `next.config.mjs` 在 `NEXT_EXPORT === "1"` 时强制注入 `env: { NEXT_PUBLIC_WORKSPACE_RUNTIME: "desktop", NEXT_PUBLIC_DESKTOP_BUNDLE: "1" }`（`export-desktop-static.mjs` 同步注入）；默认 Web SSR 构建注入 `"web-portal"` 并支持外部显式传 `NEXT_PUBLIC_WORKSPACE_RUNTIME=desktop` 覆盖；
     - `resolveWorkspaceRuntimeMode({ envRuntime, isDesktopBundleEnv, isLocalDesktopOrigin })` 保证凡满足本地 Tauri 源（`tauri.localhost` / `tauri:`）、静态桌面包标记或显式 `desktop` 环境变量一律返回 `"desktop"`，否则返回 `"web-portal"`；
     - `ApplicationFrame.tsx` 首帧仅消费编译期 `getBuildWorkspaceRuntimeMode()` 并于客户端 `useEffect` 同步 `detectClientWorkspaceRuntimeMode()`，确保零 React SSR hydration mismatch、全站零 `window.confirm` / `alert` / `prompt`。

15. **根治 Windows Tauri WebView2 拖拽失效：左栏与今日卡片全面切换纯 Pointer Events 指针重排（item 133，`feat/pointer-drag-reorder`，基线 `ec542106`）**：
   - **根因与架构收口**：Windows Tauri v2 WebView2 默认挂载原生文件拖放监听，会吞掉 HTML5 `draggable` / `onDragStart` / `onDragOver` / `onDrop` 事件；本次彻底清除 `WorkspaceSidebar.tsx` 与 `WorkspaceOverview.tsx` 全部 HTML5 Drag-and-Drop 代码，抽离通用纯指针重排模块 `usePointerReorder.ts`（复刻已验证在 WebView2 100% 稳定的 Pointer Events 模式），契约单测严格禁止两文件再出现 HTML5 DnD 关键字。
   - **交互与视觉规范**：仅响应主按键（`e.button === 0`），内置 `4px` 位移阈值（`< 4px` 视为普通点击，绝不干扰折叠、打开、置顶图钉、按钮或 `PaneResizeHandle` 拉伸；`>= 4px` 进入拖拽态并在 `body.workspace-pointer-reordering` 锁定 `user-select: none` 与 `cursor: grabbing`，松手自动抑制误触发 `click`）；全局监听 `window` 的 `pointermove` / `pointerup` / `pointercancel` / `keydown(Escape)`（按 `Esc` 立即取消并还原、不提交任何改动）；依据实时 `getBoundingClientRect()` 计算 `before` / `after` / 空列落点，呈现 Plan B 温润鼠尾草浅/深双主题半透明源项、跟手轻量浮层预览与 `2px` 鼠尾草绿水平插入指示线（跨空列时呈现清晰虚线落点框）。
   - **三处场景统一覆盖与持久化**：① 左栏「对话」与「项目」两个分组抬头统一渲染对齐一致的六点拖拽把手（`data-sidebar-section-grip`），拖拽跨越另一分组松手即互换 `sidebarSectionOrder` 并持久化至 `WORKSPACE_APPEARANCE_KEY`；② 左栏「对话」与「项目」每条记录左侧统一配置六点把手（`data-sidebar-item-grip`），严格隔离置顶区与普通区（跨区悬停显示明确提示且不提交），松手持久化 `sessionOrder` / `projectOrder`；③ 首页「今日居中」5 张卡片（`todos` / `study` / `followup` / `calendar` / `summary`）头部六点把手（`data-today-card-grip`）支持同列上下换位与跨左右列拖放换位（含空列落点），松手持久化 `todayColumnCards`，并完整保留键盘/按钮换位兜底。

16. **墨墨 OIDC 自动续期控制面 + 英语一智能背词自动规划与自动结算 UI（item 133，`feat/workspace-maimemo-oidc-and-smart-vocab`，基线 `7bbbc2e`）**：严格对齐后端权威契约（`28ab3115:docs/04-application/management.md` 与 `study-plan.md`），纯前端改造、Web SSR 与 Windows 桌面本地静态包（`export:desktop`）1:1 平权透传、延续 Plan B 温润鼠尾草浅/深双主题、全站零 `window.confirm` / `alert` / `prompt`：
   - **墨墨 OIDC 自动续期双端控制面（`systemStatus.ts` + `systemManagementApi.ts` + `TopologyControlPanel.tsx`）**：`/system` 与 `WebMinimalPortal` 急救控制面共用同一 `TopologyControlPanel`；完整读写 `authMode`（`oidc_refresh` / `static_key` / `none`）、`encryptionConfigured`、`hasRefreshToken`、`maskedRefreshToken`、`refreshTokenExpiresAt`、`accessTokenExpiresAt`、`lastRefreshAt`、`lastRefreshError`，兼容旧服务端缺省字段；顶部清晰展示认证模式徽标、加密保护标识（`encryptionConfigured === false` 时提示「需先在 VM 配置 `MAIMEMO_TOKEN_ENCRYPTION_KEY`」并保护 OIDC 写入）与 Token 过期/续期诊断信息；提供「OIDC 自动续期（推荐 · 90 天自动换新）」与「静态 API Key」双模式切换录入（密码框提交即清空、绝不提交掩码 `********`），新增 `POST /api/integrations/maimemo/refresh`（「立即刷新 Token」，优雅处理 `400 unconfigured` 与 `409 configuration_changed`），清除 OIDC 授权（`{ clearRefreshToken: true }`）与清空静态 Key 一律采用页内二次确认。
   - Web 门户「服务健康与系统急救」可直链打开墨墨领 Token 页（`https://open.maimemo.com/open/api/v1/tokens/openapi`）或点「更新墨墨 Key」聚焦密码框；Web 态静态 Key 面板保留「直达领取新 Token ↗」与 API 文档外链（有效期以官网显示为准）及 App 端查找路径。
   - **桌面端本机「更新墨墨授权」交互与原生契约（item 192 / 194，`desktopBridge.ts` + `maimemoQuickRefreshNotice.ts` + `TopologyControlPanel.tsx`）**：`desktopBridge.ts` 导出 `DesktopMaimemoQuickRefreshResult` 与无参 `desktopMaimemoQuickRefresh()`，调用 Tauri IPC `desktop_maimemo_quick_refresh`（原生打开系统浏览器，用户在墨墨官网领取 Token 后于本机粘贴确认，由原生完成保存与连接测试并返回脱敏结果，前端不读取/记录真实 Token 且不重复 PUT；非 Tauri 或旧桌面壳缺命令/ACL 未授权返回 `null`，真实运行时错误透传中文报错）；`TopologyControlPanel` 在「静态 API Key」区仅于桌面壳运行态（`isDesktopBundle()`）展示主按钮「更新墨墨授权」（等待态禁用并显示「等待本机提交…」，与其余操作互斥），因桌面壳拦截 `target="_blank"` 而不渲染新窗口外链，改提供「复制官网领 Token 地址」按钮与可选中 `https://open.maimemo.com/open/api/v1/tokens/openapi` 手动路径；Web SSR 极简门户隐藏桌面按钮并完整保留直链。返回语义经 `resolveDesktopMaimemoQuickRefreshOutcome` 严格分层：`cancelled` 优先于 `ok` 且不改配置或输入；`ok === true` 表示已保存，无论 `testOk` 真假均清空输入框并触发 `onReloadAll()` 刷新配置、拓扑与状态（隔离重载异常确保提示不被覆盖）；`testOk` 独立判断——仅 `ok && testOk` 提示已测通且完整展示原生脱敏 `message`（保障计划刷新失败提示不被通用文案吞没），`ok && !testOk` 以 `warn` 态明确提示已保存但连接测试未通过（绝不显示已测通）；`expiresAt` 保持 `null` 不推算，有效期以官网显示为准；旧壳返回 `null` 或保存失败时明确指引复制官网地址到系统浏览器领取并粘贴保存。
   - **背词智能自动规划与自动结算（`studyApi.ts` + `SmartVocabPlanCard.tsx` + `StudyOutlinePanel.tsx` + `WorkspaceOverview.tsx`）**：双端 1:1 适配 `GET/PUT /api/study/vocab-plan`（支持 `?refresh=1`、旧服 `404` 静默降级、`409 configuration_changed` 单次重试）；`/study` 英语一激活主区新增 `SmartVocabPlanCard`，优先判断 `config.enabled === false` 呈现简洁暂停态与一键「开启自动规划」（绝不展示虚假进度），启用态展示今日一句话指令、5 态模式胶囊、风险预警条、`degraded/stale/partial` 降级保护（绝不虚报已完成）、零手动复选框的自动结算进度区与 4 条系统自动轨道状态徽标（`auto_done`/`in_progress`/`pending`/`paused_by_risk`），并内置可展开「规划参数微调」抽屉支持阶段切换（`1A`/`1B`/`custom`）与参数即时重算；`StudyOutlinePanel` 对 `autoTrackedBy === "maimemo"` 词汇节点隐藏「听课 / 刷题 / 二刷 / 需二刷」手动勾选，改为「墨墨自动追踪」进度条与自动打卡摘要（其余非词汇节点与科目保持三步手动勾选）；首页 `28 考研` 紧凑条（`WorkspaceOverview.tsx`）兼容读取 `overview.vocabPlan` 与 `checkedInToday`/`checkedInDays`，联动展示今日自动背词进度与「今日已自动打卡」/「连卡 N 天」徽标。

17. **v1.6.0 前端大减法与桌面原生手感（item 138 + item 139 + item 140，`feat/v160-ux-subtraction-and-context-menu`，基线 `1502f8cc`）**：严格限定 `apps/workspace/**` 与 `docs/01-workspace/**`，前向兼容后端新字段（`weekSummary.activeTargetMinutes?`、`autoCompletion.maimemoTotalWords?`、`orca.source.syncToken: "db" | "env" | "none"`），延续 Plan B 温润鼠尾草浅/深主题、零 hydration mismatch、全站零 `window.confirm` / `alert` / `prompt`：
   - **桌面原生级全局单 Portal 右键上下文菜单（item 140，`WorkspaceContextMenu.tsx` + `clipboardUtils.ts`）**：在 `ApplicationFrame.tsx` 挂载唯一 `WorkspaceContextMenuProvider`（单 Portal 至 `document.body`），支持四边防裁切视口夹紧、`Escape`/点击外部/滚轮/失焦/resize 自动关闭与 `ArrowUp`/`ArrowDown`/`Home`/`End`/`Enter`/`Space` 键盘导航；共享剪贴板工具优先使用 `navigator.clipboard` 并保留 `execCommand("copy")` 降级，对受控 `<input>` / `<textarea>` 使用 prototype value setter + `setRangeText` + 冒泡 `input` 事件同步 React 状态与光标；全局文本/输入框自动提供剪切/复制/粘贴/全选兜底，空白画布优雅屏蔽默认菜单并保留 `Shift+右键` 开发者逃生口；全面接入左栏对话与 `ConversationHistoryModal`、左栏项目与 `RuntimeProjectsPanel`、首页「今日居中」卡片、待办条目、考研大纲节点与 Companion 消息气泡，绝不干扰既有 Pointer Events 拖拽。
   - **首页「今日居中」独立双列 Flex 布局、空态瘦身与 `28 考研` 卡片去重（item 139，`WorkspaceOverview.tsx` + `TodayFollowUpCard.tsx`）**：将 `.today-center-grid` 从 CSS Grid 同行对齐改为两条独立纵向 Flex 列（`data-independent-cols="true"`），根治左右列高度差扯出大片空白的问题，同时完整保留列宽拖拽分割线、卡片高度拖拽与同列/跨列 Pointer Events 拖拽重排；「今日待办」「待跟进」「日程」空态全面收紧为紧凑单行；首页 `28 考研` 卡片将顶部重复叠放的两条墨墨进度条合并为唯一一条清爽进度摘要条（`data-overview-vocab-summary="true"`）并消除底部半行裁切。
   - **考研 `/study` 信息架构大减法与 3 Tab 拆分（item 139，`StudyWorkspacePage.tsx` + `SmartVocabPlanCard.tsx` + `StudyOutlinePanel.tsx`）**：将 7 条全宽横幅重塑为「1 行极简顶栏 + 1 张 3 合 1 首屏焦点主卡 + 3 个次级 Tab」——顶栏移除全宽学科卡与全宽待开启横条，收口为行内科目切换胶囊 + `+N 待开启` 轻量浮层与唯一口径 `本周 X / Y`（优先 `activeTargetMinutes`）；3 合 1 主卡合并原智能背词卡与独立墨墨横条，以 `buildSmartVocabSingleAlert` 强制全卡最多 1 条单行提示条杜绝黄框轰炸；下方分设 `知识大纲`（默认，精简冗余头统计并修齐墨墨自动追踪进度条排版）、`深度诊断`（主卡一键直达）与 `排程与课表`（含弹性补学数字角标）。
   - **`/system` 与 Web 急救面板 Orca 协同状态消歧与一键傻瓜化（item 138，`systemStatus.ts` + `systemManagementApi.ts` + `TopologyControlPanel.tsx`）**：`buildOrcaNode` 在 `!configured` 时清晰展示「未配置 syncToken」，`OrcaControlPanel` 完整兼容 `source.syncToken: "db" | "env" | "none"`（`"none"` 渲染「未配置凭据」）与 `400 sync_token_required`，未配置态提供「配置 syncToken 后自动生效」与明确保存引导；新增基于 `crypto.getRandomValues(new Uint8Array(32))` 的「一键随机生成」64 位小写 hex 按钮 + 保存前复制按钮（绝不回显或复制掩码 `********`），下方提供可折叠「本机桥接启动指引（PowerShell）」并支持一键复制启动命令模板。
   - **深度诊断 Tab 与双轨小卡接入词表精准分轨（item 144，`studyApi.ts` + `SmartVocabPlanCard.tsx` + `MaimemoDiagnosisPanel.tsx`）**：前向可选兼容后端 3 个接口（`GET /study/vocab-plan` → `todayPlan.lexiconBreakdown`、`GET /study/overview` → `vocabPlan.lexiconBreakdown`、`GET /study/maimemo/diagnosis` → 顶层 `lexiconBreakdown`）及双轨 `foundation_3500` / `exam_core` 可选统计字段（`todayTotal`、`completedWords`、`knownCount`、`trueNewCount`、`cumulativeMastered`、`lexiconTotal`），所有分母严格读取后端返回的 `lexiconTotal`（绝不硬编码词表总数），旧服务端缺省时保持 `undefined` 静默降级零占位；`SmartVocabPlanCard` 在 `foundation_3500` 与 `exam_core` 小卡底部追加单行紧凑累计进度角标（`累计已扫 X / lexiconTotal`、`累计已攻克 Y / lexiconTotal`）；`MaimemoDiagnosisPanel` 在 2×2 诊断网格上方新增单行「词表精准分轨」三段紧凑摘要条（`高中 3500`、`纯考研核心`、`拓展词`），浅/深双主题自适应。

18. **桌面/Web 暗色模式重塑为「中性炭黑极简（Linear / Cursor 风）」（item 148，`feat/dark-mode-neutral-charcoal-workspace`，基线 `6033daae`）**：严格限定 `apps/workspace/**` 与 `docs/01-workspace/**`，**浅色模式（Light Theme）100% 保持原样、零改动、零回归**，彻底清除原发闷暖暗黄/橄榄灰/暗棕暗色底色（`#191816` / `#21201D` / `#272521` / `#2E2C27` / `#7DA17B` / `rgba(125,161,123,...)` 等）：
   - **纯正中性炭黑背景与表面层级**：主画布/页面底色 `#111214`（`--bg` / `--canvas-bg`）、侧栏/顶栏外壳 `#16171A`（`--shell-bg` / `--assistant-bg`）、卡片表面 Surface 1 `#1B1D21`（`--surface` / `--panel`）、嵌套子卡/输入框/次级表面 Surface 2 `#22252B`（`--surface-2` / `--surface-strong`）、浮层/右键菜单/下拉弹窗 `#202227`（`--popover-bg`，配 `0 12px 32px rgba(0, 0, 0, 0.48)` 深阴影）；
   - **边框与文字层级**：常规发丝边框 `#2A2D35`（`--line`）、强调/悬浮/聚焦边框 `#373B46`（`--line-strong`）；主文字 `#F3F4F6`、次级文字 `#A1A7B3`、辅助/占位文字 `#707785`；
   - **强调色与语义色（WCAG AA >= 4.5:1）**：主强调翡翠绿 `#10B981`（文字/图标提亮 `#34D399`，浅背景 `rgba(16, 185, 129, 0.14)`，实心按钮前景色 `#091310` 达成 `7.61:1` 对比度）、信息/考研核心蓝 `#60A5FA`（浅背景 `rgba(96, 165, 250, 0.14)`）、警告/控速琥珀 `#F59E0B`（浅背景 `rgba(245, 158, 11, 0.12)`，文字 `#FBBF24`）、危险/报错红 `#F87171`（浅背景 `rgba(248, 113, 113, 0.13)`）；
   - **全域死角与首屏对齐**：同步更新三大路由组布局（`app/(workspace)/layout.tsx`、`app/(modules)/layout.tsx`、`app/(ai)/layout.tsx`）、`pwaMetadata.ts`、`ApplicationFrame.tsx` 与 `WebMinimalPortal.tsx` 的暗色 `theme-color` 为 `#111214`；统一覆盖滚动条滑块、文本选区 `::selection`、输入框占位符、`WorkspaceContextMenu`、`study-planned-popover`、`CommandPaletteModal`、`HotkeysHelpModal`、`PaneResizeHandle` 翡翠绿悬浮态与 `WebMinimalPortal`（二维码容器继续强锁纯白 `#FFFFFF` 确保可扫）。

19. **v1.7.0 顶栏铃铛「智能提醒中心」、日历提醒选择器与 Windows 桌面原生体验控制面（item 152 + item 153，`feat/v170-bell-reminder-center-and-desktop-controls`，基线 `2476280b`）**：严格限定 `apps/workspace/**` 与 `docs/01-workspace/**`，前向兼容旧服务端（`404` 静默降级）与旧桌面壳（缺失 `desktop_get_preferences` / `desktop_update_preferences` 返回 `null`），完美适配中性炭黑暗色与 Plan B 浅色双主题，全站零 `window.confirm` / `alert` / `prompt`、零 SSR hydration mismatch：
   - **智能提醒适配层与顶栏铃铛中心（item 153，`src/features/reminders/remindersApi.ts` + `ReminderBellPopover.tsx` + `ApplicationFrame.tsx`）**：Web `/api/reminders*` 与 Windows 桌面 `/api/mobile/v1/reminders*` 1:1 平权映射（`GET /api/reminders?windowHours=48`、`POST /api/reminders/:encodedKey/action` 强制 `encodeURIComponent(key)`、`PUT /api/reminders/preferences`），旧服务端 `404` 静默降级并保留 `/plan?tab=actions` 与 `/system?tab=settings` 入口；`ReminderBellPopover` 替换 `ApplicationFrame` 静态铃铛 `<Link>`，实时展示未读角标与静音态，点击展开防溢屏浮层（点击外部/`Esc` 关闭），支持「免打扰 1 小时 / 今晚免打扰 / 取消免打扰」快捷切换、按「待处理提醒（due）」与「即将到来（upcoming）」分组展示 7 类来源中文徽标与相对时间，提供「标已读」「稍后 15m」「直达」快捷操作；桌面端订阅 `desktop-reminders-updated` 与 `desktop-reminder-notify` 实时刷新/安全导航（严禁重复弹浏览器 `new Notification`），Web 端采用页面可见态 60 秒轮询与 `visibilitychange` 同步；
   - **日历提醒选择器与智能提醒偏好（item 153，`CalendarWorkspace.tsx` + `AiSettingsPage.tsx`）**：日历新建/编辑弹窗完整读写后端 `calendar_events.reminder` 字段——定时日程支持 `无提醒 / 准时 / 提前 5 分钟 / 提前 15 分钟 / 提前 30 分钟 / 提前 1 小时 / 提前 1 天`（`{ kind: "before", minutes }`），全天日程支持 `无提醒 / 指定时刻 HH:MM`（`{ kind: "allDayAt", time }`），并在日程列表展示轻量提醒微标且保存后同步刷新顶栏铃铛；`/system?tab=settings` 新增「智能提醒偏好」卡片，提供总开关、免打扰快捷控制与 7 类分源开关及时间/提前量配置，经 `PUT /api/reminders/preferences` 实时落盘并联动铃铛；
   - **Windows 桌面原生体验控制面（item 152，`desktopBridge.ts` + `ApplicationFrame.tsx` + `HotkeysSettingsPanel.tsx` + `AiSettingsPage.tsx` + `DesktopUpdateSection.tsx`）**：`desktopBridge.ts` 新增 `desktopGetPreferences()` / `desktopUpdatePreferences(patch)`（顶层 camelCase 传参，非 Tauri 或旧桌面壳优雅返回 `null`）及 `listenDesktopQuickCapture` / `listenDesktopRemindersUpdated` / `listenDesktopReminderNotify` 事件订阅助手，并修复 `normalizeUpdateCheckResult()` 在 `available === false` 时完整保留 `message`（不丢弃 Rust 侧 `UNTRUSTED` 网关阻断原因）；`ApplicationFrame` 订阅 `desktop-quick-capture` 派发 `HOTKEY_QUICK_CAPTURE_EVENT` 直开随手记并聚焦输入框；`/system?tab=hotkeys` 桌面端顶部新增「桌面端全局唤起快捷键（系统级）」区块，复用按键录制支持修改/禁用/恢复默认并直观呈现 `已生效 / 已自动回退至 ... / 已被其他程序占用 / 已禁用` 四态与内联提示；`/system?tab=settings` 桌面端新增「关闭窗口时最小化到系统托盘」开关；`DesktopUpdateSection` 在 `available === false && updateCheck.message` 时清晰渲染受限提示信息。

## 验证

```bash
npm.cmd run check:workspace
npm.cmd run build
npm.cmd run verify:local
```
