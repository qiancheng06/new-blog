# Persona Mobile API v1

Workspace 的设备管理和 Android、Windows 配对设备数据同步使用两组独立路由。开发时默认连接本机 Persona API，部署时路径前加网关前缀 `/persona-api`。

## Workspace 设备管理

这些路由沿用单用户工作台的访问边界。默认只监听本机。远端部署必须由 Cloudflare Access 或等价的上游认证保护管理路由，且不可直接暴露 Persona API 端口。服务端拒绝持有移动端 Bearer 的管理请求。浏览器来源检查不能代替用户认证。

| 路由 | 行为 |
| --- | --- |
| `POST /api/mobile/pairing-code` | 返回一次性 `code` 和 `expiresAt`，有效期 5 分钟 |
| `GET /api/mobile/devices` | 列出设备名称、平台、版本、时间与撤销状态，响应不含令牌或哈希 |
| `PATCH /api/mobile/devices/:id` | 提交 `{name}` 重命名，最多 80 字符 |
| `DELETE /api/mobile/devices/:id` | 撤销设备，同时使该设备的访问和刷新令牌失效 |

## Android 与 Windows 设备会话

以下路径均相对于 `/api/mobile/v1`。会话不读取浏览器 Cookie。移动端需要能访问这些路由的受信网络或符合部署要求的网关，设备令牌无法替代网关认证。

1. `POST /pair` 提交 `{code, name?, appVersion?, platform?}`。平台仅接受小写 `android`、`windows`，省略沿用 Android，非法值含 null 返回 400 且不消费配对码。每个连接来源在 5 分钟内最多尝试 10 次。成功后返回 `deviceId`、`accessToken`、`accessExpiresAt`、`refreshToken` 和 `refreshExpiresAt`。
2. 数据接口使用 `Authorization: Bearer <accessToken>`。访问令牌有效期 15 分钟。
3. `POST /token/refresh` 通过 `{refreshToken, appVersion?}` 更新会话。完整路径别名为 `/api/mobile/v1/auth/refresh` 和 `/api/mobile/auth/refresh`，共用相同的来源校验和轮换逻辑。刷新令牌有效期 90 天，轮换成功后前一对令牌均失效。客户端应串行刷新，并保存整体响应。
4. `POST /session/revoke` 使用访问令牌撤销本机。已过期、已使用或已撤销的凭据返回 401。

服务端只在 SQLite 持久化凭据的 SHA-256 哈希。一次性配对码的消费、设备创建与令牌签发在同一事务中完成。令牌轮换与撤销也分别在事务内执行。

### 设备版本与活跃时间

配对、刷新和常规 Bearer 请求可发送单个 `X-Persona-App-Version`（头名不区分大小写）。已有设备跨域预检允许此头。配对和刷新在头缺失、重复或无效时回退到 JSON 的 `appVersion`。只接受无控制字符的字符串，去除首尾空白后须匹配 `^[0-9A-Za-z._+-]{1,64}$`。省略或非法值不影响鉴权和刷新，保留已有版本。版本仅供展示，不能决定权限。

成功签发或轮换立即记录 UTC `lastSeenAt`。常规鉴权（如 `GET /status`、`/reminders`、`/todos`）按凭据绑定的设备在进程内每 60 秒更新一次。版本变化立即同时更新 `appVersion` 和 `lastSeenAt`，工作台可从 `GET /api/mobile/devices` 读回。进程重启或缓存淘汰后可提前记录。元数据写入失败仅记录固定告警，下一次请求可重试，不影响已成功的鉴权或令牌事务。

`/reviews/daily` 与整个 `/study/*` 路由组的鉴权不写设备信息，也不占用心跳窗口，以保留日报、课表查询和排程预演的零写入契约。学习业务自身的写入规则不变。仅调用这些路径时，版本等到下一次普通请求或刷新时再上报。

`mobile_devices.platform` 随配对持久化，旧库缺列时默认补为 Android。认证直接读取设备 ID 和平台，后续请求中的自报身份不改平台或权限。聊天输入仍经现有 Web Event 管道，服务端以设备平台写入 page，`mobile:<deviceId>` 记录拥有者，`chat_scope` 独立记录所选个人会话。Web 拒绝设备 page、platform、deviceId、mobileDeviceId 和外部 metadata。工作台网页和加载网页的 WebView 仍使用 Web 来源。

动作表升级在同一事务中保留旧卡、确认、忽略和撤销审计、终态、索引与触发器，复制时不重复推进同步序号。同步的 `origin` 和摘要的 `lastOrigin` 均用 channel=mobile，label 为 Windows 或 Android。旧移动记录无平台时按 Android 展示，无设备 ID 的旧记录不授予设备操作权。摘要不含设备 ID。跨 Web、跨平台或不同设备的确认、忽略、撤销和重放均返回 404，`canConfirm`、`canDismiss`、`canUndo` 均为 false。

## 工作台与设备路由对照表

[学习计划与课表契约](study-plan.md) 提供双端完整 JSON、时区与空档规则、打卡去重和管理写入样例。学习接口与每日复盘校验设备令牌时不更新最近访问时间，预览和复盘不写库。

W = `/api`，M = `/api/mobile/v1`，表中路径分别拼接对应前缀，标注根路径的除外。代理在转给 Persona 前剥离外部前缀 `/persona-api`。例如外部 `GET /persona-api/api/mobile/v1/health` 对应后端 `GET /api/mobile/v1/health`。W 沿用工作台网关与各路由的来源限制。除配对、刷新和 CORS 预检外，M 先验设备访问令牌，缺失、错误、过期、已撤销均为 `401`，有效令牌带不受信任的 Origin 为 `403`。Web 管理面拒绝设备凭据，M 未列出的方法或路由为 `404`。新增管理权限仅对已配对 Windows 设备开放，见下节。

| W 方法与路径 | M 方法与路径 | 参数、结果及边界 |
| --- | --- | --- |
| POST /mobile/pairing-code | — | 仅 Web，201 一次性码，5 分钟 |
| GET /mobile/devices · PATCH、DELETE /mobile/devices/:id | — | 仅 Web，列表含 platform，改名传 name，撤销使两种令牌失效 |
| — | POST /pair · POST /token/refresh | 配对传 code、name?、appVersion?、platform?，仅 android（默认）或 windows。201 签发，刷新传 refreshToken，200 轮换，均返回 deviceId、两种令牌与过期时间 |
| — | POST /session/revoke · GET /bootstrap | 仅撤销本机。启动可传 from、to，返回 deviceId、calendar、captures |
| 根路径 GET /health · GET /ready | GET /health | 根探针保留原行为，M 仅 200 {ok:true,timeZone,serverVersion}，版本取运行包 package.json，M 无 ready |
| GET /status · GET /orca/snapshot | GET /status · GET /orca/snapshot | 脱敏状态聚合，M 最近事件仅列可见来源且预览为空。Orca 仅最新快照与时效 |
| GET /projects/:id/orca，GET、POST /projects/:id/orca/commands | 同 Web | [绑定、待答、派单、重同步和回执](orca-bridge.md)，含 Android 平板 |
| PATCH /projects/:id 带 orcaBinding | 仅 Windows | Android 混合更新整体拒绝，403 |
| GET /orca/commands/pending，POST /orca/commands/:id/ack | — | 专用脚本，拒绝 Origin |
| POST /orca/snapshot | — | 仅无 Origin 的同步脚本，专用同步 Bearer，设备不能上传 |
| POST /ai/test | POST /ai/test | W 支持原 ai 参数，M 传 {} 或空正文，仅探测服务端配置，拒绝外部连接参数、指令和密钥，成功返回固定 reply=OK 与实测 latencyMs |
| GET、PUT、DELETE /profile/avatar | GET、PUT、DELETE /profile/avatar | 共用 user_avatar。GET 默认 {hasAvatar,contentType,updatedAt,dataUrl}，raw=1 取原图，无图 404。PUT {dataUrl} 校验 PNG/JPEG/WebP 文件头、规范 Base64、350 KiB JSON 和 256 KiB 解码上限，DELETE 清空 |
| GET、POST /projects · GET /projects/:id | GET、POST /projects · GET /projects/:id | status、topic、limit、offset → {items,total,limit,offset}。创建 name、summary?、topics? → 201 {eventId,project}，详情 {project} |
| POST /projects/:id/details · POST /projects/:id/state | POST /projects/:id/details · POST /projects/:id/state | 必传 reason，详情至少一项 name、summary、topics。状态 status 为 active、paused、done、archived，返回 {eventId,project,workingStateEventId?} |
| PATCH /projects/:id | PATCH、DELETE /projects/:id | PATCH 传 reason 加详情或 status，或单独修改[自动进展开关与阶段](management.md)。DELETE 仅 {reason}，等价于 status=archived，保留记录。有未解决待办或转换非法为 409，完成或归档同步清空当前项目 |
| GET、POST /projects/:id/progress，PATCH /projects/:id/progress/:entryId，POST 同条目 /revert | 同 Web | [项目进展](management.md)，设备仅以用户身份写入 |
| GET、POST /working-state | GET、POST /working-state | GET {workingState}。实际写法 POST，reason 加 currentProjectId、activeTopics、currentQuestions、mode 的部分更新，仅 S1，返回 eventId 与 workingState |
| GET、POST /todos · GET /todos/:id | GET、POST /todos · GET /todos/:id | status、projectId、dueBefore、dueAfter、limit、offset，分页同项目。创建 title、dueDate?、projectId? → 201 {eventId,todo}，详情 {todo} |
| POST /todos/:id/state · POST /todos/:id/project | POST /todos/:id/state · POST /todos/:id/project | reason 加 status 或 projectId，null 解除项目关联，返回 {eventId,todo} |
| 复用上述两个 POST | PATCH /todos/:id · PATCH /todos/:id/project | 前者仅 reason 加 status、projectId 二选一，后者仅 reason 加 projectId |
| GET /calendar | GET /calendar · GET /calendar/tags | 日历 from、to → {events,tags,timeZone}。M 省略范围默认前 30 天到后 90 天。W 从日历读标签，M 可单读 {tags} |
| GET /reminders · POST /reminders/:key/action · PUT /reminders/preferences | GET /reminders · POST /reminders/:key/action · PUT /reminders/preferences | 统一智能提醒投影、单条动作（dismiss/snooze/mute）与偏好设置；Windows 与 Android 均可读写，Tauri 来源允许访问 M 侧提醒及出行路径，全量 `Cache-Control: no-store` |
| POST /calendar/events · POST /calendar/events/bulk | POST /calendar/events · POST /calendar/events/bulk | 单条 title、tagId、schedule、reminder? 等 → 201 {event}。批量 {events} 1–104 项，同事务、同 seriesId → 201 {events} |
| PATCH、DELETE /calendar/events/:id | PATCH、DELETE /calendar/events/:id | version 加变更字段或删除范围 scope，版本冲突 409 |
| POST /calendar/tags · PATCH、DELETE /calendar/tags/:id | POST /calendar/tags · PATCH、DELETE /calendar/tags/:id | 创建 label、tone、sortOrder?，更新带 version，均返回 {tag}。删除须 version、不同且有效的 fallbackTagId，返回 movedEventCount 等 |
| GET /study/overview · PATCH /study/plan | GET /study/overview · PATCH /study/plan | 先读概览初始化四科，date、weekStart 可选。返回 dayCutoffHour=3、实际 currentStudyDate 与 `vocabPlan`（零上游请求，与 `GET /study/vocab-plan` 共享 `autoCompletion`、`tracks` 及 `lexiconBreakdown`），streakDays 自动合并墨墨达标或 ≥15 分钟打卡日并按学习日去重。计划修改返回 {plan}。计划增量字段 `stages/stageId/autoStage` 与旧 `stage` 并存，读写规则见[共享阶段导航](study-plan.md#共享阶段导航) |
| GET、PUT /study/vocab-plan | GET、PUT /study/vocab-plan | 200 `{config,todayPlan}`，支持 `?refresh=1`，两端与 Tauri 均支持 PUT 预检。`mode` 恒为 5 种枚举之一（停用时 `enabled:false` + `mode:"unconfigured"` + `dataStatus:"disabled"`）；`todayPlan` 附带 `tracks`（含高中 3500 / 纯考研词结构化实测计数）与 `lexiconBreakdown`。进度变化、过期、失败或明细不全时按 `dataStatus`、`degraded` 和原采样时间显示，禁止按新鲜达标解释。详见[英语一自动词汇规划与结算](study-plan.md#英语一自动词汇规划与结算) |
| POST /study/subjects · PATCH /study/subjects/:id | POST /study/subjects · PATCH /study/subjects/:id | 新增 201、修改 200，返回 {subject}。进度和分钟均为整数 |
| GET /study/outline?subjectId=... · PUT /study/subjects/:id/outline | GET /study/outline?subjectId=... · PUT /study/subjects/:id/outline | 200 {subjectId,activationState,nodes,progress,needsReview}，整科写支持 replace 和 merge |
| POST /study/outline/nodes · PATCH、DELETE /study/outline/nodes/:id | POST /study/outline/nodes · PATCH、DELETE /study/outline/nodes/:id | 201/200 {node}，删除 200 {id,deleted}。详见[三步大纲](study-plan.md#科目聚焦与三步大纲) |
| GET /study/blocks/:id | GET /study/blocks/:id | 200 {block}。可选绑定 outlineNodeId 和 outlineStep，完成回包统一为 done |
| GET、POST /study/blocks · PATCH、DELETE /study/blocks/:id | GET、POST /study/blocks · PATCH、DELETE /study/blocks/:id | 区间返回 {blocks,courses,freeSlots}。新增 201、变更 200 返回 {block}。冲突 409。删除返回 {id,deleted} |
| POST /study/schedule/generate | POST /study/schedule/generate | 默认 dryRun=true，replaceAuto=false。预览的块 ID 和创建、更新时间为 null |
| GET /study/timetable | GET /study/timetable | {activeSemester,courses,overrides}，课程为规则。日历显示使用 /study/blocks 的实例 |
| PUT /study/timetable · POST /study/timetable/overrides | — | 仅 Web 管理。有效设备令牌在 M 请求这两种写入也明确返回 403 |
| GET /reviews/daily | GET /reviews/daily | date、limit、captureOffset、proposalOffset → 当地自然日的 captures、pendingProposals、dailySummary 和可选 studySummary，不触发生成 |
| GET、POST /daily-summaries | GET、POST /daily-summaries · POST /daily-summaries/generate | GET limit、offset → {items}。两个 M POST 均传 {date?} → {note,summaryEventId,eventCount}，日期 YYYY-MM-DD |
| GET /daily-summaries/:date · POST /daily-summaries/:date/archive | GET /daily-summaries/:date · POST /daily-summaries/:date/archive | 详情 {note}，归档传 {} → {note,archiveEventId,status}，M 隐去 relativePath 和 archivePath，来源不可见为 404，未配置 Vault 为 503 |
| GET /memory · GET /memory/sources | GET /memory · GET /memory/sources | topicLimit、profileLimit、timelineLimit → stats、topics、profile、timelineEvents。sources 仅来源计数 |
| GET /memory/topics · GET /memory/profile · GET /memory/timeline | GET /memory/topics · GET /memory/profile · GET /memory/timeline | limit、offset、state → {items,total,limit,offset}。依次可筛 name、key、type/date/sourceEventId |
| GET /memory/search | GET /memory/search | q、state、limit、offset → {items,total,limit,offset} |
| POST /memory/profile、/memory/profile/corrections、/memory/profile/pin、/memory/profile/state | 同 Web | key、value、pinned、confidence 或状态变更 → {eventId,profile} |
| POST /memory/topics、/memory/topics/pin、/memory/topics/state | 同 Web | 名称和摘要、置顶或状态变更 → {eventId,topic} |
| POST /memory/timeline、/memory/timeline/state、/memory/timeline/pin，PATCH /memory/timeline/:id | 同 Web | 日期、类型和摘要或状态与置顶变更 → {eventId,timeline} |
| GET /memory/overview，GET、POST、PATCH、DELETE /memory/working-state | 同 Web | [四层计数和当前工作态治理](management.md) |
| GET /memory/proposals · POST /memory/proposals/:id/review | GET /memory/proposals · POST /memory/proposals/:id/review | status、sourceEventId、limit、offset。审核 decision=accept 或 reject，reason 可选，接受时可修订 key 和 proposedValue → {eventId,proposal,profile}，仅接受时增量更新，重复审核 409 |
| 复用 review | POST /memory/proposals/:id/approve · POST /memory/proposals/:id/reject | 可传 {} 或 {reason}，分别映射 accept、reject，冲突决定 400，隐藏来源 404 |
| GET /events/:id | GET /events/:id | 仅 {event} 安全投影。M 对私密、不可见父来源、Telegram、独立会话及无权项返回 404，不开放原始 payload、metadata |
| GET、POST /chat/conversations · PATCH、DELETE /chat/conversations/:id | GET、POST /chat/conversations · PATCH、DELETE /chat/conversations/:id | includeArchived、limit、q。创建 title?，修改 title 或 archived，删除为软归档，主会话禁止归档 |
| POST /chat · GET /chat/sync | POST /chat · GET /chat/sync | text、requestId?、conversationId? → Companion、actions 与回执。同步 conversationId、limit、before 或 afterSeq，按会话保存水位。M 只选个人会话，无自定义模型 |
| POST /chat/actions/:id/confirm · POST /chat/actions/:id/dismiss | POST /chat/actions/:id/confirm · POST /chat/actions/:id/dismiss | 传 {requestId}，确认记忆时可加 directApply。原来源和原设备可操作，跨端、跨设备含重放均 404，原端重复成功 duplicate=true |
| POST /chat/actions/:id/undo | POST /chat/actions/:id/undo | 只传 {requestId}，仅原端可撤销已创建的对话待办。同键重放 duplicate=true，换键重复撤销 409 |
| GET、POST /captures · GET /captures/:id | GET、POST /captures | type、source、q、limit、offset。创建 type、text、requestId?，W 新建 202，M 新建 201，重复 200。详情仅 W |
| GET /releases/latest | GET /releases/latest | W 返回 {android,windows}。M 按单个 platform 查询，默认 android，Windows 更新须显式传 windows，downloadPath 含对应前缀 |
| GET、HEAD /releases/:platform/download | GET、HEAD /releases/:platform/download | android 或 windows，GET 文件流，HEAD 同响应头，无可用版本 404 |
| GET /background-jobs · POST /background-jobs/:id/retry | — | Web 系统页实际调用，列表仅含受限错误码 lastError，重试会让后台重新分析历史并可能写回记忆，均保留 Web-only |
| GET /analysis-jobs · GET /conversation-jobs · POST /analysis-jobs/:id/retry · POST /conversation-jobs/:id/retry | — | 仅 Web，任务与恢复管理 |
| GET /events · GET /conversations · GET /conversations/:id | — | 仅 Web，完整查询和历史回放 |
| POST /archives/obsidian/snapshot | — | 仅 Web，整库快照 |
| POST /runtime/shutdown · GET、POST、DELETE /persona/runtime | — | 本机进程管理。后者属 Workspace Next.js，均无设备路由 |
| GET、POST /blog · GET、PUT、PATCH /blog/:id | — | Workspace Next.js 本机博客发布，不经 Persona 设备接口 |

写入使用 `application/json`。除头像外正文仍限 64 KiB。项目、待办、工作状态、审核都沿用原用例和审计事务。设备数据接口省略归档路径，含可识别密钥、凭据或本机路径的展示字段会被遮盖。记忆列表先按可见性和状态筛选，再计算 total 和分页。总结列表按原分页窗口剔除不可见来源，可能出现短页。复盘、生成、读取和归档均核对当日可见性，无法安全展示的总结不下发。设备审核别名沿用相同校验、默认理由和审计，只有接受时可以修订键和值。

## Windows 管理入口

以下后缀同时挂 W 和 M，成功 200。M 要求已认证设备记录 platform=windows，Android 访问新增管理路由 403 `{"error":"windows_required"}`，保留学习与脱敏 status。平台头、请求体、UA 和 Origin 都不能改变已配对设备权限。配对码须仅交给可信设备。原生请求可无 Origin。浏览器来源 `http://tauri.localhost` 仅可访问下列 M 管理路径及 M 的 pair、token/refresh、session/revoke、health、study、reminders（`/reminders`、`/reminders/preferences`、`/reminders/:key/action`、`/reminders/weather`、`/reminders/weather/preferences`）和已开放项目路径，OPTIONS 204 允许 Authorization、Content-Type 和相应方法，包括配置、调度与提醒偏好 PUT。没有设备管理、脚本上传、进程或发布管理权限。

| 两端方法及后缀 | 请求与响应摘要 |
| --- | --- |
| GET /status | topology 含 maimemo、orca、queues、schedulers、telegram、llm。保留旧字段和 M 最近事件过滤 |
| GET、PUT /integrations/maimemo/config，POST /integrations/maimemo/test、/refresh | PUT 支持 `apiKey`/`refreshToken`/`clearRefreshToken`/`accessToken`/有效期与 `dailyGoal` 等部分更新；写入 OIDC 凭据强制 AES-256-GCM 静态加密（缺有效 `MAIMEMO_TOKEN_ENCRYPTION_KEY`/`PERSONA_SECRET_KEY` 返回 `503 oidc_encryption_key_required`，无静默明文落盘）；GET 与 topology.maimemo 返回 `authMode`/`encryptionConfigured`/`hasRefreshToken`/`maskedRefreshToken`/有效期及刷新元数据；refresh `{}` 强制单飞续期一次返回 `{ok,status,accessTokenExpiresAt,lastRefreshAt,errorMessage}`；测试 `{}` 返回 `{ok,status,errorMessage}` |
| GET、PUT /integrations/orca/config | `{"enabled":false,"staleAfterSeconds":900}`，syncToken 可清除，返回 maskedToken |
| GET、PUT /integrations/telegram/config，POST /integrations/telegram/test | `{"enabled":false,"botToken":null,"allowedChatIds":[]}`，返回实际 status、requiresRestart 和掩码；测试 `{}` 返回 ok、username、errorMessage |
| GET、PUT /integrations/llm/config，POST /integrations/llm/test | `{"model":"deepseek-chat"}`，换 baseUrl 需授权端点及新 apiKey。测试 `{}` 返回 ok、status、latencyMs、model、errorMessage |
| GET /system/schedulers，PUT /system/schedulers/:id，POST /system/schedulers/:id/run | `{"schedulers":[]}` 结构，id 为 daily_summary 或 obsidian_snapshot，PUT `{"scheduleTime":"03:15"}` 重订时器，run `{}` 返回 ok 及任务字段，允许停用时运行 |
| GET /system/queues/failures?queue=all&limit=30，POST /system/queues/:queue/retry 和 /clear-failed | 返回 items 和 limit，操作指定 background、analysis 或 conversation，传 `{"jobId":"j1"}` 或 `{"all":true}`，返回 succeeded、skipped、failed、reasons |

[完整请求与响应、错误码和运行边界](management.md)。DB 逐项优先，省略保留。新集成凭据传 null 屏蔽环境值，墨墨 clearApiKey=true 回退环境。主进程热更新，单独 API 缺少轮询管理器时按 requiresRestart 提示启动完整进程。学习接口的日期规则见[上海学习日](study-plan.md#上海学习日)。

## 数据接口

- `GET /bootstrap?from=YYYY-MM-DD&to=YYYY-MM-DD` 返回 `deviceId`、`calendar` 和最近的 `captures`。
- `GET /calendar?from=...&to=...` 返回 `events`、`tags` 和 `timeZone`。
- `POST /calendar/events`、`PATCH /calendar/events/:id`、`DELETE /calendar/events/:id` 复用 Calendar 应用服务。更新和删除须携带 `version`，冲突返回 409。
- `GET/POST /chat/conversations` 列出、搜索或创建个人会话，`PATCH/DELETE /chat/conversations/:conversationId` 改名、归档或恢复。
- `POST /chat` 获取 Companion 回复与待确认草稿、已加入的待办卡片。`GET /chat/sync` 按会话读取共享历史和变更。使用 `POST /chat/actions/:actionId/confirm` 或 `POST /chat/actions/:actionId/dismiss` 逐条处理待确认项。可撤销的待办用 [undo](#自动待办与撤销)。
- `GET /todos`、`POST /todos`、`PATCH /todos/:id` 和工作台使用同一份待办。待办列表单独请求，`bootstrap` 保持原结构。
- `GET /captures` 支持 `limit` 和 `offset`。`POST /captures` 接收 `{type, text, requestId?}`，类型可为 `note`、`idea` 或 `journal`。聊天和速记均沿用 Event 流程，幂等键按设备和操作隔离。

日程的 `reminder` 默认是 `{"kind":"none"}`。定时事件支持 `{"kind":"before","minutes":15}`，分钟数可选 0、5、15、30、60 或 1440。全天事件支持 `{"kind":"allDayAt","time":"08:15"}`，采用本地 24 小时制。修改日程类型时需同时提交兼容的提醒或显式关闭提醒。

## 客户端发布与下载

查询、下载和 HEAD 均要求已配对设备的 `Authorization: Bearer <accessToken>`。缺失、无效、过期
或已撤销的令牌返回 `401`。设备凭据不能访问工作台的 `/api/releases/` 接口。

- `GET /api/mobile/v1/releases/latest` 默认查 Android。可指定 `?platform=android` 或
  `?platform=windows`，只返回单个平台对象。无效或重复的 `platform` 返回 `400`。
- 可用时返回 `available: true`、`platform`、`appName`、`version`、`versionCode`、`fileName`、
  `contentType`、`sizeBytes`、`sha256`、`publishedAt`、`changelog`、`minSupportedVersionCode` 和
  `downloadPath`。下载路径为 `/api/mobile/v1/releases/<platform>/download`，通过网关时保留
  `/persona-api` 前缀。GET 流式下载，HEAD 只返回相同的响应头。两者均设置 `Cache-Control: no-store`。
- 未上架、清单无效或文件不可访问时，查询返回 `200` 和 `{"available":false,"platform":"android"}`
  或对应的 Windows 结果。下载返回 `404`，GET 错误体为 `{"error":"release_not_found"}`。
  非法下载平台返回 `400`。HEAD 始终没有响应体。

服务端报告磁盘实际大小与清单提供的 SHA-256。客户端应对完整下载重新计算 SHA-256 并核对长度，
丢弃不匹配或中断的文件。详见[清单配置、安全边界与下载响应头](api-smoke-test.md#客户端发布与下载)。
`npm.cmd run contract:mobile` 用临时设备、合成文件和本机 HTTP 覆盖以上契约。

## 个人会话列表与管理

以下路径相对于 `/api/mobile/v1`，与 [Web 会话管理](api-smoke-test.md#个人会话列表与管理) 同构。四个操作先校验配对设备 Bearer，缺失、无效、过期或吊销返回 `401`。响应设 `Cache-Control: no-store`。使用服务端原样返回的会话 ID，路径中的冒号也可编码为 `%3A`。

`GET /chat/conversations?includeArchived=0&limit=50` 响应示例（`200`）如下。

```json
{
  "defaultConversationId": "personal:main",
  "items": [{
    "conversationId": "personal:fcf21813-1d40-4e11-8a36-cc86b5136181",
    "title": "周报", "titleSource": "manual", "isDefault": false,
    "turnCount": 1, "lastMessagePreview": "好的，请核对待办。",
    "lastOrigin": {"channel":"mobile","label":"Android"},
    "createdAt": "2027-03-01T08:00:00.000Z", "updatedAt": "2027-03-01T08:00:02.000Z",
    "archivedAt": null, "latestSyncSeq": 46
  }, {
    "conversationId": "personal:main", "title": "主对话", "titleSource": "default",
    "isDefault": true, "turnCount": 0, "lastMessagePreview": null, "lastOrigin": null,
    "createdAt": "2027-03-01T07:00:00.000Z", "updatedAt": "2027-03-01T07:00:00.000Z",
    "archivedAt": null, "latestSyncSeq": 1
  }]
}
```

- `includeArchived` 默认 0，设 1 包含归档。`limit` 默认 50，范围 1–100。可选 `q` 忽略首尾空白，非空时按标题或完整可见用户、助手正文查找子串。结果按 `updatedAt`、`createdAt` 降序，同值按 ID 升序。无命中返回空数组。计数和预览覆盖会话全部可见轮次。私密输入及其回复、非聊天、Telegram、设备 ID 和内部错误不进入搜索或摘要。
- 每项为 `ConversationSummary`。`isDefault` 仅主对话为真。`turnCount` 包含待处理和失败轮次。预览取最新轮次的可见回复，否则取用户消息，最多 160 个 Unicode 码点。`lastOrigin` 只含输入来源，工作台为 `{"channel":"web","label":"Workspace"}`。空会话预览、来源均为 `null`。时间为 UTC ISO 8601，未归档时 `archivedAt:null`。
- `POST /chat/conversations` 可无正文或发送 `{}`、`{"title":"周报"}`，成功 `201 {conversation:ConversationSummary}`。服务端生成 `personal:<UUID>`，跨端立即可见。省略或空白标题为“新对话”且来源为 `default`。仅非主会话的首次可见输入会将默认标题改为 `auto`，去首尾空白、折叠换行与周围空白后取前 24 个 Unicode 码点。手动标题去首尾空白后为 1–60 个码点，置 `manual`，不会被聊天覆盖。
- `PATCH /chat/conversations/:conversationId` 可传 `{"title":"周报修订","archived":true}` 或只改一个字段。`{"archived":false}` 恢复。成功 `200 {conversation:ConversationSummary}`。非法字段、空更新、空白改名或非法列表参数返回 `400 {"error":"invalid_conversation_parameters"}`。
- `DELETE /chat/conversations/:conversationId` 仅软归档，成功 `200 {"ok":true,"conversationId":"personal:fcf21813-1d40-4e11-8a36-cc86b5136181","archivedAt":"2027-03-01T09:00:00.000Z"}`。重复归档保留原时间和序号，历史、任务和动作保留。主对话可改名，归档返回 `400 {"error":"default_conversation_protected"}`，整次请求不生效。未知个人会话返回 `404 {"error":"conversation_not_found"}`。

## 对话与确认

完整请求、字段类型、示例、默认值和错误见[多级记忆接口](memory-v2.md)。复盘待审项带 confidence 和 sourceText。发送回执（含重放）及同步轮次均返回 `injectedMemories` 数组，例如 `{"injectedMemories":[{"tier":"study","id":"study-plan","label":"28 考研进度"}]}` 和 `{"turns":[{"injectedMemories":[]}]}`（仅列相关字段）。六类引用的标签、实时重验和降级规则与 Web 相同。设备只可写可见个人记忆，不能管理任务。

以下示例使用缩写 ID，客户端实际请求须原样使用服务端返回的 ID。所有数据接口都要求有效的设备 Bearer，缺失、无效、过期或已撤销返回 `401`，发送 JSON 使用 `Content-Type: application/json`。服务端只从鉴权结果取得设备，忽略聊天请求里的 `page`、`platform`、`deviceId` 和自定义模型配置。可传 `ai.memoryEnabled:false` 禁用置顶和记忆搜索，`ai.historyLimit` 为 0 至 10 的整数。刷新令牌保留原设备范围，重新配对产生新范围。

指定会话发送示例为 `{"conversationId":"personal:fcf21813-1d40-4e11-8a36-cc86b5136181","text":"继续写周报","requestId":"weekly-1"}`。未知个人会话返回 `404 {"error":"conversation_not_found"}`，已归档返回 `409 {"error":"conversation_archived"}`，均不创建轮次。发送键按设备和个人会话隔离，重试沿用原会话、原键和原输入。仅省略时默认 `personal:main`。显式空值、裸 UUID、`workspace:`、`mobile:`、Telegram 或其他非个人标识均返回 400。动作确认、忽略、撤销含重放先复核设备归属，越权 404，归档 409 `{"error":"conversation_archived"}`，不会写入。

`POST /chat` 发送 `{"text":"帮我记录下周一晚上有社团大会","requestId":"club"}`。下例为上海时间 2027-03-01 星期一的 mock 响应，HTTP `200`。定时日程的时间戳可为 UTC 或带偏移的 RFC3339，界面按 `timeZone` 显示为 3 月 8 日 19:00–21:00。

```json
{
  "reply":"[mock companion] 帮我记录下周一晚上有社团大会",
  "eventId":"input1","replyEventId":"reply1","duplicate":false,
  "conversationJobId":"job1","conversationJobStatus":"succeeded",
  "conversationId":"personal:main","jobId":"job1","sourceEventId":"input1","syncSeq":41,"injectedMemories":[],
  "actions":[{
    "actionId":"a1","sourceEventId":"input1","kind":"calendar",
    "draft":{"title":"社团大会","tagId":"personal","schedule":{
      "kind":"timed","startsAt":"2027-03-08T11:00:00.000Z",
      "endsAt":"2027-03-08T13:00:00.000Z","timeZone":"Asia/Shanghai"
    }}
  }]
}
```

`actions` 最多 5 项，字段与 [Web 动作](sprint-2-api-draft.md) 一致。全天日程的 `schedule` 示例为 `{"kind":"allDay","startDate":"2027-03-02","endDate":"2027-03-03"}`，结束日期不含在内。`todo` 草稿示例为 `{"title":"交周报","dueDate":"2027-03-02"}`，可省略日期，可带 `projectId`。`memoryProposal` 草稿示例为 `{"key":"preference","proposedValue":"回复简短"}`。闲聊、提取失败或超时均可返回 `actions: []`，正常显示 `reply`。主回复失败返回 `500`，携带 `eventId` 与 `conversationJobId` 时可用原聊天请求重试。

客户端只在用户核对并点击确认后，向 `POST /chat/actions/a1/confirm` 提交 `{"requestId":"confirm-club"}`。仅 memoryProposal 确认可附加布尔 directApply，不传草稿、版本或设备。成功返回 `200`。

```json
{"eventId":"audit1","kind":"calendar","targetId":"calendar1","duplicate":false}
```

- 聊天的 `requestId` 可选，建议每次新消息使用一个 UUID，网络重试保留原键。相同设备、键和内容回读原回复、仍待确认的草稿及已创建待办的最新卡片状态，换内容返回 `409`。确认必须在正文提供独立的 `requestId`。两者均为 1–128 位，首位 ASCII 字母或数字，其后允许 ASCII 字母、数字和 `._:-`。同时发送 `Idempotency-Key` 请求头时值须一致，格式或字段错误返回 `400`。
- 仍处于 pending 的卡片不创建目标。确认响应的 `eventId` 是审计事件，`targetId` 是新日程、待办或待审记忆提案的 ID。默认记忆提案可在两端审核。明确要求记住稳定偏好并由用户确认时可传 directApply=true，响应同时返回 directApply=true，targetId 指生效的画像。
- `actionId` 与来源和设备绑定。其他设备、跨 Web 与移动端、未知动作均为 `404`，包括重复确认。带设备 Bearer 访问工作台管理或 Web 确认接口返回 `403`。待确认动作从回复起有效 24 小时，过期、业务冲突或本设备确认键已用于另一动作返回 `409`。同一动作重试只返回原结果和 `duplicate:true`，已成功的确认不受过期影响。撤销后不能重放确认。

忽略一张仍待处理的卡，向 `POST /chat/actions/a1/dismiss` 仅发送 `{"requestId":"dismiss-club"}`。返回 `200`，只追加一次审计事件，不创建目标。

```json
{"actionId":"a1","status":"dismissed","eventId":"audit2","dismissedAt":"2027-02-28T16:10:00.000Z","duplicate":false}
```

确认、忽略与撤销共用本设备的动作键空间。重复忽略使用原键或未占用的新键，返回原时间和事件，`duplicate:true`。已确认再忽略、已忽略再确认、过期、键已绑定其他动作均返回 `409`。缺键、附加字段或键不匹配返回 `400`。对他端卡片操作或重放返回 `404`。无效凭据在处理正文前返回 `401`。

## 自动待办与撤销

W 为 `/api`，M 为 `/api/mobile/v1`。两端在 `personal:main` 和 `personal:<UUID>` 共用下列行为。WebView 使用 Web 身份，配对 Windows 与 Android 使用 M。会话 ID 只选历史范围，换会话、伪造请求字段或消息正文都不会改变动作归属。

- 明确说「待办：交周报」「记个待办」「加个待办」「加待办」「建待办」「提醒我」「别忘了」或「todo」并给出任务时，只有通过格式、业务、隐私和本轮内容校验且与指令对应的 `todo` 才自动加入。否定、纯疑问、查询清单、泛提和引述不授权写入。混合消息逐项判断，普通草稿仍按上例返回四个字段。日程、闹钟提醒、长期偏好及记忆须点卡确认，创建待办不会设闹钟。
- 正式待办、`chat_action_confirmed` 审计（`auto_applied=true`）和来源关联在同一事务保存。写入失败回滚卡片与目标，主回复仍可成功。仅以回执或同步卡片判断成功。重新发送原聊天键及相同内容不会重复创建。
- 自动卡直接为 `confirmed`，`autoApplied:true` 同时出现在卡片与 `result`。手动确认的对话待办也能撤销，没有 `autoApplied`。只有原端且可撤销时 `canUndo:true`，其他端可同步但三个操作标志都为 false。待确认的 24 小时限制不适用于已创建待办，即使卡片带有 `expiresAt`。
- 撤销仅接受 `{"requestId":"undo-report-second"}` 这种单字段 JSON，键规则与确认相同，须用独立键。服务端把 open 或 waiting 置为 cancelled，记录理由、原目标、确认事件及 `chat_action_undone`。已手动取消时保留原原因，仍可完成卡片撤销。成功后推进该轮和会话的序号，按原 `afterSeq` 拉取变化。完成或重新打开待办也会刷新撤销能力。
- 撤销后投影为 `status:"dismissed"`、`undone:true`、`canUndo:false`。保留 `draft`、`confirmedAt` 和 `result`，`dismissedAt` 是撤销时间。普通忽略不带 `undone` 或 `result`。同键重试返回原 `eventId`、`targetId` 及 `duplicate:true`，不再次变更状态或序号。

| HTTP | 处理 |
| --- | --- |
| 400 | 缺键、格式错误、额外字段或幂等头不匹配 |
| 401 | M 在读正文前验证 Bearer，缺失、无效、过期、已吊销均拒绝 |
| 403 | W 携带设备凭据，或来源不在允许列表 |
| 404 | 动作不存在、非原端或非原设备，重放也先检查归属 |
| 409 | 待确认、已过期、普通忽略、非待办、目标已完成或无效、键冲突、换键重复撤销、撤销后重试确认或忽略 |

### 配对设备实测样例

以下为本机模拟服务的 Windows 配对设备响应，Android 字段相同。发送 `{"text":"提醒我交周报","requestId":"auto-report","conversationId":"personal:8c441fe9-ff50-44cd-a2f6-04e486498dfe"}`。示例 ID 只属于临时库，接入时使用当前响应的真实值。Web 样例见[工作台自动待办](api-smoke-test.md#工作台自动待办)。

首发 `POST /api/mobile/v1/chat` 的 `actions` 数组与撤销前原端 `GET /api/mobile/v1/chat/sync` 的 `turns[].actions` 数组相同（`syncSeq=103`）。

```json
[
  {
    "kind": "todo",
    "draft": {
      "title": "交周报"
    },
    "actionId": "f70a6d5a-21fb-4ccb-a0e7-8060844da91e",
    "sourceEventId": "bcca153c-c75c-5d0e-9237-3f2aef4677e8",
    "expiresAt": "2026-12-21T09:22:19.552Z",
    "status": "confirmed",
    "canDismiss": false,
    "canConfirm": false,
    "canUndo": true,
    "autoApplied": true,
    "confirmedAt": "2026-12-20T09:22:19.553Z",
    "result": {
      "kind": "todo",
      "targetId": "f3d8fc61-3e39-4aa7-9fbe-bd7bae2766ea",
      "autoApplied": true
    }
  }
]
```

`POST /api/mobile/v1/chat/actions/f70a6d5a-21fb-4ccb-a0e7-8060844da91e/undo` 的请求体、首次 200 和同键重放 200 依次如下。

```json
{"requestId":"undo-report-second"}
```

```json
{"eventId":"03d816c7-0452-4605-9140-bf522804f140","kind":"todo","targetId":"f3d8fc61-3e39-4aa7-9fbe-bd7bae2766ea","duplicate":false,"undone":true}
```

```json
{"eventId":"03d816c7-0452-4605-9140-bf522804f140","kind":"todo","targetId":"f3d8fc61-3e39-4aa7-9fbe-bd7bae2766ea","duplicate":true,"undone":true}
```

撤销后同一轮的 `turns[].actions[0]` 如下（`syncSeq=104`）。

```json
{
  "kind": "todo",
  "draft": {
    "title": "交周报"
  },
  "actionId": "f70a6d5a-21fb-4ccb-a0e7-8060844da91e",
  "sourceEventId": "bcca153c-c75c-5d0e-9237-3f2aef4677e8",
  "expiresAt": "2026-12-21T09:22:19.552Z",
  "status": "dismissed",
  "canDismiss": false,
  "canConfirm": false,
  "canUndo": false,
  "autoApplied": true,
  "undone": true,
  "confirmedAt": "2026-12-20T09:22:19.553Z",
  "dismissedAt": "2026-12-20T09:22:19.615Z",
  "result": {
    "kind": "todo",
    "targetId": "f3d8fc61-3e39-4aa7-9fbe-bd7bae2766ea",
    "autoApplied": true
  }
}
```

## 个人聊天同步

`GET /api/mobile/v1/chat/sync` 与工作台、Windows 桌面壳的 `GET /api/chat/sync` 结构相同。每个已配对设备都可按 ID 读取个人会话，包括已归档会话。每次请求使用本机 Bearer，响应设 `Cache-Control: no-store`。刷新令牌后沿用原设备，重新配对后应重新取首屏并刷新卡片权限。

双端发送和同步均默认 `personal:main`。同一会话跨端共享近期对话和 Hermes 会话，不同个人会话各自独立，全局 Persona 记忆、待办、日历和项目仍共享。主对话兼容旧库可见 Web 对话任务（旧工作台、移动设备、无会话 ID）。旧记录仍供界面查看，未明确标注当前范围的消息不进入模型。旧设备历史查询仅返回该设备的旧记录与主会话，其他对话通过对应个人 ID 同步。Telegram、私密和非聊天记录不进入此接口。新发与重放均返回 `sourceEventId = eventId`、`jobId = conversationJobId`、`conversationId`、`replyEventId` 和当前 `syncSeq`。已落库的模型失败同样返回这些标识，`replyEventId:null`，原请求重试可恢复。

首屏示例 `GET /chat/sync?conversationId=personal:main&limit=30`。以下为另一设备的视角。

```json
{
  "turns":[{
    "jobId":"job1","sourceEventId":"input1","replyEventId":"reply1","clientRequestId":"club",
    "conversationId":"personal:main","syncSeq":41,"injectedMemories":[],"status":"succeeded",
    "createdAt":"2027-02-28T16:05:00.000Z","updatedAt":"2027-02-28T16:05:01.000Z",
    "origin":{"channel":"mobile","deviceId":"device1","label":"Android"},
    "userText":"帮我记录下周一晚上有社团大会","replyText":"[mock companion] 帮我记录下周一晚上有社团大会",
    "errorMessage":null,
    "actions":[{
      "actionId":"a1","sourceEventId":"input1","kind":"calendar","canUndo":false,"status":"pending","canConfirm":false,"canDismiss":false,
      "expiresAt":"2027-03-01T16:05:01.000Z",
      "draft":{"title":"社团大会","tagId":"personal","schedule":{
        "kind":"timed","startsAt":"2027-03-08T11:00:00.000Z",
        "endsAt":"2027-03-08T13:00:00.000Z","timeZone":"Asia/Shanghai"
      }}
    }]
  }],
  "latestSyncSeq":41,"hasMoreBefore":false,"nextBeforeCursor":null
}
```

- `conversationId` 可省略，支持 `personal:main` 和 `personal:<UUID>`，不存在返回 `404 {"error":"conversation_not_found"}`。`limit` 默认 30，范围 1–100。非法、未知、重复参数，无效或跨会话游标，或 `before` 与 `afterSeq` 同传均为 `400`。
- `jobId` 是本地合并主键。旧记录及无请求键的 `clientRequestId` 为 `null`。不同端可用相同请求键，乐观消息应按来源和请求键匹配。工作台来源为 `{"channel":"web","label":"Workspace"}`。旧记录缺设备信息时可无 `deviceId`。
- 轮次状态为 `queued | running | succeeded | failed`。无可见回复时 `replyEventId`、`replyText` 为 `null`，无卡片为 `[]`。仅失败时 `errorMessage` 为 `"processing failed"`，其他状态为 `null`。
- 卡片状态为 `pending | confirmed | dismissed | expired`，始终带完整 `draft`。只有原设备可处理自己的待处理卡，Web 卡只允许工作台操作。`canConfirm` 和 `canDismiss` 在终态都为 `false`，撤销按钮单独看 `canUndo`。确认后可带 `confirmedAt` 与 `result:{"kind":"calendar","targetId":"calendar1"}`，忽略后带 `dismissedAt`。不适用的字段省略。过期由服务器结算，无新消息也能通过增量收到。

**客户端接入步骤**

按 `conversationId` 分开保存轮次、游标和进度，每次续拉或上翻都传回同一 ID。序号全局单调、允许跳号。**列表摘要的 `latestSyncSeq` 包含创建和改名等元数据修订，不能当作已消费进度。** `/sync` 的 `latestSyncSeq` 只取本会话可见轮次的最大序号，空会话为 0。其他会话更新、改名、归档或恢复都不推进本会话的轮次水位。

1. 保存首屏及同一快照的 `latestSyncSeq`。上翻时若 `hasMoreBefore` 为真，传 `before=<nextBeforeCursor>`，原样使用游标。每页按输入时间 `createdAt`、`jobId` 正序，首屏后新插入的轮次通过增量到达。上翻不修改同步进度。
2. 轮询 `GET /chat/sync?afterSeq=41`。参数为非负安全整数，0 可从头追赶。返回严格大于该值的当前轮次，按 `syncSeq` 升序。增量页示例为 `{"turns":[],"latestSyncSeq":41,"hasMoreAfter":false,"nextAfterSeq":41}`。有变化时 `turns` 与首屏同构。晚到回复、失败恢复和卡片变更可更新很早的轮次，不能以时间戳代替序号。
3. 按 `jobId` 用较大序号的完整轮次覆盖旧记录，含整个卡片列表，同时保存 `nextAfterSeq`。若 `hasMoreAfter:true`，立即用它续拉（本页最后一轮序号）。取尽时才等于快照水位 `latestSyncSeq`。不要用 POST 返回的序号跳过其间变化。多次变更可合并，序号可跳号。详见 [Web 同步契约](api-smoke-test.md#个人聊天同步)。

## 待办读写

`POST /todos` 至少提交 `{"title":"交周报"}`。带截止日和项目的请求为 `{"title":"交周报","dueDate":"2027-03-02","projectId":"p1"}`。成功返回 `201`。请求使用驼峰字段，响应的 `todo` 沿用 Web 的下划线字段，项目由 `project_id` 标识，不内嵌项目对象。

```json
{"eventId":"e1","todo":{
  "id":"t1","source_event_id":"e1","title":"交周报","due_date":"2027-03-02","status":"open",
  "project_id":"p1","project_event_id":null,"project_reason":"",
  "state_event_id":null,"state_reason":"","created_at":"2027-03-01 01:00:00",
  "updated_at":"2027-03-01 01:00:00","completed_at":null,"cancelled_at":null
}}
```

`GET /todos?status=open&projectId=p1&dueAfter=2027-03-02&dueBefore=2027-03-02&limit=1&offset=0` 返回 `200`。每项与写入响应的 `todo` 同形，未关联项目或没有截止日时对应字段为 `null`。

```json
{"items":[{
  "id":"t1","source_event_id":"e1","title":"交周报","due_date":"2027-03-02","status":"open",
  "project_id":"p1","project_event_id":null,"project_reason":"",
  "state_event_id":null,"state_reason":"","created_at":"2027-03-01 01:00:00",
  "updated_at":"2027-03-01 01:00:00","completed_at":null,"cancelled_at":null
}],"total":1,"limit":1,"offset":0}
```

所有查询参数均可省略。默认 `limit=20`（1–100）、`offset=0`，按全部筛选条件统计 `total`，越界页仍返回总数。日期条件含边界并排除无截止日项。`status` 可取 `open|waiting|done|cancelled`，省略或 `all` 表示全部，排序与[工作台待办](api-smoke-test.md#todo-生命周期-api)一致。

`PATCH /todos/t1` 每次执行一种操作。改状态提交 `{"status":"waiting","reason":"等回信"}`，关联项目提交 `{"projectId":"p1","reason":"归入项目"}`，解除关联传 `{"projectId":null,"reason":"单独跟进"}`。成功返回 `200`，如改为等待状态后返回以下内容。

```json
{"eventId":"e2","todo":{
  "id":"t1","source_event_id":"e1","title":"交周报","due_date":"2027-03-02","status":"waiting",
  "project_id":"p1","project_event_id":null,"project_reason":"",
  "state_event_id":"e2","state_reason":"等回信","created_at":"2027-03-01 01:00:00",
  "updated_at":"2027-03-01 01:05:00","completed_at":null,"cancelled_at":null
}}
```

- `open` 与 `waiting` 可互转，也可改为 `done` 或 `cancelled`。后两者只可重开为 `open`。标题和人工原因均要求非空、最多 500 字符。合法 500 字标题可操作，沿用工作台对精确匹配的自动审计文案的压缩规则，等待原因只接受用户填写的有效文本。
- 待办没有客户端 `version`、`requestId` 或幂等键协议。每次 POST 都创建新项，网络结果不明时先回读，避免盲目重发。PATCH 不接受改标题、日期或同时改状态和项目。无效输入返回 `400`，找不到待办或项目返回 `404`，重复状态、非法转换及项目状态冲突返回 `409`。

仓库根目录的 `npm.cmd run contract:mobile` 使用独立 SQLite 和本机临时端口，覆盖旧库迁移、配对、轮换、撤销、Windows 与 Android 多设备及 Web 隔离、路由权限、写入审计、隐私、头像与临时 Vault 归档。客户端对接还可参考 [HTTP 冒烟测试](api-smoke-test.md)。

## 个人知识库

根路径 `/api/mobile/v1/knowledge`。沿用配对设备 Bearer、撤销和禁止缓存规则，同一 Persona 实例的设备共享个人库，工作区由服务端数据目录决定。客户端不能指定其他用户、数据库或文件路径。Windows 的 Tauri 来源可访问以下接口和只读 `GET /api/mobile/v1/life/videos`。旧客户端无需改动。

| 操作 | 请求和结果 |
| --- | --- |
| 列表 | `GET /items?q=&categoryId=&tag=&date=` 返回 `{items:Card[],categories:Category[]}`。可选条件取交集。分类包含后代，字符串 null 表示待整理。标签精确匹配。date 为归档时刻所属的上海 03:00 学习日 YYYY-MM-DD。无查询按归档倒序，有查询按离线文字匹配排序。 |
| 主动归档 | `POST /items` 传 url 或 videoId，二者同时提供须对应同一视频。可附可编辑字段和 extract。首次 201，重复 200，均回 `{item:Card,created:boolean}`。重复直接返回已有资料，保留编辑且不采集。 |
| 查看与编辑 | `GET /items/{id}` 或 `PATCH /items/{id}` 返回 `{item:Card}`。PATCH 必须传当前 revision，可修改 title、content、note、tags、categoryId，或传 extract 重试。 |
| 删除与导出 | `DELETE /items/{id}?revision=当前版本` 成功 204。过期编辑或删除返回 409，请重读。`GET /items/{id}/markdown` 返回 UTF-8 text/markdown 附件。 |
| 分类 | `POST /categories` 传 `{name,parentId}`，`PATCH /categories/{id}` 传其中一项或两项，均回 200 `{category:Category}`。禁止成环。`DELETE /categories/{id}` 回 204，直属资料转待整理并增加版本，子分类上移一级。 |
| 提问 | `POST /ask` 传 `{question:string}`（最多 512 字符），回 `{answer:string,sources:{id,title,url,quote}[]}`。仅引用正文或字幕中的连续原文。无依据时明确提示且 sources 为空。 |

```ts
type Category = { id: string, name: string, parentId: string | null }
type Card = {
  id: string, revision: number, url: string, videoId: string | null,
  source: "bilibili" | "douyin" | "web", title: string, content: string, note: string,
  summary: string, points: string[], tags: string[], categoryId: string | null,
  status: "link" | "ready" | "failed", createdAt: string, updatedAt: string
}
```

时间为 UTC ISO，缺失文本为空串，待整理及顶层父分类用 null。未知输入字段忽略。请求体上限 512 KiB，网址 2048 字符，标题 200，正文 100000，批注 10000，标签最多 20 个、每个 40 字符，分类名 80，查询词 200。无效输入 400，超大请求 413，已删除或不存在 404。

默认只保存用户提供的内容。仅用户本次明确同意提取公开页面时传 `extract:true`，只在缺正文时调用[网页与字幕提取](../../apps/persona/src/application/knowledge/extract/README.md)。视频只接受公开 WebVTT（直接提供或静态页面同源字幕轨）。失败或未取得正文时保留链接并标记 failed，POST 或 PATCH 响应顶层附可选 `reason:string` 供当次展示，可手动补录。原因不进入摘要、搜索和归档。link 表示未形成摘要，ready 表示已有离线摘录。链接、简介和标题不能代替正文生成摘要。编辑正文重算摘要与要点，已有正文不会被网络重试替换。详细能力见[离线分析说明](../../apps/persona/src/application/knowledge/insight/README.md)。

视频沿用下文待看的身份规则。按身份动态关联 videoId，归档、编辑或删除资料不改变待看和提醒。网页以 HTTP(S) 规范地址去重，移除常见跟踪参数及普通片段，保留路由片段和文章参数。客户端须按不可信纯文本展示，打开原链接由本人触发。隔离验收运行 `npm.cmd run contract:knowledge`。

## 生活事项与待看

以下路径相对 `/api/mobile/v1`，依靠现有配对设备 Bearer，设备共享同一个 Persona 实例的个人数据，不接受客户端指定用户。使用本机原生请求，响应禁止缓存。服务端不主动访问任何视频站点。

| 操作 | 请求和结果 |
| --- | --- |
| 确认生活事项 | `POST /todos` 只传 `{lifeKind,dueDate,requestId}`。类别限 `message / parcel / meal / departure / bill / reading`，日期为 YYYY-MM-DD。服务端生成固定标题。请求标识为不含原文的小写 UUID 或 64 位小写十六进制，手动快捷项使用 `daily` 按初始日期归并。同类别同键重放返回当前状态，变更初始参数返回 409。首次 201、重复 200，均返回 `{todo,eventId,created}`，待办含 `life_kind`。 |
| 顺延 | `POST /todos/:id/defer` 传 `{from,dueDate}`，必须是当前开放生活待办、匹配原日期且新日期更晚。追加不可变审计，原位改期。成功 200 返回 `{todo,eventId}`，状态或原日期过期返回 409，请重读。完成沿用 `/state`。 |
| 晚间回顾 | `GET /reviews/daily?date=YYYY-MM-DD&lifeDate=YYYY-MM-DD` 可按需附带 `life:{date,completed,deferred}`。仅生活回顾按上海 03:00 切日。 |
| 列表 | `GET /life/videos` 返回 `{items:VideoItem[]}`。 |
| 保存 | `POST /life/videos` 直接传 VideoDraft，首次 201、重复 200，均返回 `{item,created}`。同一视频不覆盖、不自动恢复。 |
| 修改 | `PATCH /life/videos/:id` 传当前 `revision` 和至少一个 `title / purpose / remindAt / status` 字段，返回 200 `{item}`。省略时间保持，显式 null 取消。过期版本 409 须重读，非法 400，缺失 404。 |

VideoDraft 为 `{platform:"bilibili"|"douyin",url,title,purpose:"study"|"leisure",remindAt:string|null}`。名称为 1–200 字的非敏感内容，时间为 UTC ISO 8601（Z），客户端按上海时区显示。VideoItem 另有 UUID `id`、`videoKey`、`status:"pending"|"done"`、从 1 开始的 `revision` 和 UTC `completedAt`（未完成为 null）。仅支持官方 HTTPS 视频路径，B 站按 `bilibili:BV号:p整数` 保留大小写，默认 P1，时间定位 t 不影响身份。抖音按 `douyin:数字ID`。短链 `b23.tv` 和 `v.douyin.com` 使用 `short:` 加去跟踪、去片段、去尾斜线的完整地址，保留路径大小写，不展开跳转，不保证长短链互认。

待看不复制为另一个待办或日程。未完成且有提醒时刻的记录投影为 `todo` 来源，受待办开关、全局开关和免打扰控制，目标路由 `/`。通知只显示通用文案。改期、取消、完成停止旧投影，显式恢复沿用原时间或同时指定新时间，修改名称和用途保留原提醒状态。各设备按现有同步周期撤下旧投影，离线时无法保证立即撤消。

本人确认的微信待办复用 `life_kind=message`，含 `reminder_time`（上海 HH:MM），顺延保留时刻，提醒仅用通用标题。本人原消息、附件、凭据均不通过上述接口接收。

设备还可通过 `GET /reminders/weather` 读取配置状态、近期实况、昼夜预报和下一次建议出发。通过 `GET /reminders/weather/preferences` 读取 `{settings,calendar}`，用 `PUT` 传完整 settings 并取得同结构响应。包含 `weatherEnabled,walkingEnabled,city,origin,bufferMinutes,places`，默认两项关闭。城市为手选编码，步行使用用户录入的固定坐标。出发提醒启用后，列表 GET 和日程、课表动作可按需查询高德与维护派生排程，沿用原来源的提醒键、免打扰和动作，开课后不会补发旧出发提示。时间、绑定和失败回退详见[天气与步行](../../apps/persona/src/application/life/weather/README.md)。

## 统一智能提醒（Web / Windows / Android 共享契约）

Web（`W = /api`）与配对设备（`M = /api/mobile/v1`）共用同一套确定性提醒投影、状态与偏好接口，全部响应固定返回 `Cache-Control: no-store`。**Windows 与 Android 配对设备均拥有完整读写权限**（不受管理面 `windows_required` 限制）。M 必须提供单个有效配对 Bearer（缺失、无效、过期或吊销返回 `401`），不受信任的浏览器 Origin 返回 `403`；W 复用工作台网关与 `PERSONA_ALLOWED_ORIGINS` 并拒绝设备 Bearer 与 `http://tauri.localhost`（`403`）。Tauri 仅可通过 `M` 访问 `/reminders`（`GET`）、`/reminders/:key/action`（`POST`）、`/reminders/preferences`（`PUT`）、`/reminders/weather`（`GET`）和 `/reminders/weather/preferences`（`GET, PUT`）及对应 `OPTIONS` 预检。

### 接口摘要

1. **`GET /reminders?windowHours=48`**
   - `windowHours` 可选，默认 `48`，仅接受整数 `1..168`，非法或重复参数返回 `400 {"error":"invalid_reminder_query"}`。
   - 返回 `{now, windowHours, muted, mutedUntil, preferences, unreadCount, due, upcoming}`。
   - 全部时间字段（`now`、`mutedUntil`、`scheduledAt`、`fireAt`、`effectiveFireAt`）为 ISO 8601 UTC（`Z`）；`reminderKey` 保留来源时间格式（如 `calendar:evt-1:2026-12-27T10:00:00+08:00`）。
   - `due` 为有效到期项（`effectiveFireAt <= now`），按 `effectiveFireAt` 降序、`reminderKey` 升序排列，最多 `100` 条；`upcoming` 为即将到来项（`now < effectiveFireAt <= now + windowHours`），按 `effectiveFireAt` 升序、`reminderKey` 升序排列，最多 `100` 条；`unreadCount === due.length`。
   - 过期与来源边界：时间段类来源（`calendar`、`study_block`、`timetable`）在 `effectiveFireAt < now - 24h`（且事件已结束、无 24h 内刚到期的逐条静音）时过期退出 `due`；未解决的逾期 `todo` 与未解决的 `orca_needs_you` 持续保留在 `due`；`vocab_checkin` 与 `sleep_cutoff` 按上海 `03:00` 切日归属当前学习日（`00:00..02:59` 归前一日学习日，次日 `03:00` 自动翻日）。已完成、已删除、已归档、不可见、已取消、已调出、已打卡或已解决的来源均跳过，历史 `reminder_states` 不会生成幽灵提醒。

   每项结构示例（定时日程 `2026-12-27 10:00+08:00`，提前 15 分钟）：

   ```json
   {
     "reminderKey": "calendar:evt-1:2026-12-27T10:00:00+08:00",
     "deliveryKey": "calendar:evt-1:2026-12-27T10:00:00+08:00@2026-12-27T01:45:00.000Z",
     "sourceKind": "calendar",
     "sourceId": "evt-1",
     "title": "架构对齐会",
     "body": "同步提醒契约",
     "scheduledAt": "2026-12-27T02:00:00.000Z",
     "fireAt": "2026-12-27T01:45:00.000Z",
     "effectiveFireAt": "2026-12-27T01:45:00.000Z",
     "status": "active",
     "targetRoute": "/calendar",
     "severity": "normal",
     "muted": false
   }
   ```

   七类 `sourceKind` 与路由：`calendar`（`/calendar`，全天用 `start_date` 拼 key）、`todo`（待办 `/plan?tab=actions`，待看 `/`）、`study_block`（`/study`）、`timetable`（`/study`，含取消与调课）、`vocab_checkin`（`/study`，`!checkedInToday` 时提醒「墨墨今日还未打卡」，打卡立即消失）、`sleep_cutoff`（`/study`，默认 `01:00` 次日凌晨提醒「到达停笔就寝时间，收尾薄弱词准备休息」）、`orca_needs_you`（`/plan?tab=projects`，`fireAt = item.updatedAt || snapshot.generatedAt` 稳定回退）。详细口径见[管理与统一提醒契约](management.md#统一智能提醒wm-共享)。

2. **`POST /reminders/:key/action`**
   - 客户端应对 `:key` 单路径段执行一次 `encodeURIComponent`（服务端准确执行一次 `decodeURIComponent`，支持冒号、`%2F`、`+08:00` / `%2B08%3A00`，非法编码返回 `400 {"error":"invalid_reminder_key"}`）。
   - 服务端按当前真实可见来源核对 `:key`，伪造/已删除/不可见/已解决 key 返回 `404 {"error":"reminder_not_found"}`。
   - 请求体三选一（拒绝额外字段，非法返回 `400 {"error":"invalid_reminder_action"}`）：
     - `{"action":"dismiss"}`
     - `{"action":"snooze","snoozeMinutes":15}`（整数 `1..1440`，省略默认 `15`）
     - `{"action":"mute","muteHours":24}`（整数 `1..168`，省略默认 `24`）
   - 成功返回 `200 {"ok":true,"state":{"reminderKey","status","effectiveFireAt","deliveryKey","snoozedUntil","mutedUntil","dismissedAt","updatedAt"}}`。

3. **`PUT /reminders/preferences`**
   - 非空严格部分更新（未知字段或非法值返回 `400 {"error":"invalid_reminder_preferences"}`）：`enabled` 及各来源开关为布尔，`mutedUntil` 为带偏移有效 ISO 时间或 `null`，`todoReminderTime`/`vocabCheckinTime` 为 `HH:MM`，`studyBlockLeadMinutes`/`timetableLeadMinutes` 为整数 `0..1440`。
   - 成功返回 `200 {"ok":true,"preferences":{...},"muted":false,"mutedUntil":null}`。

### 客户端去重与多端同步取消指南

- **按 `deliveryKey` 去重**：`deliveryKey = "${reminderKey}@${effectiveFireAt}"`。本地已弹出/已播报的 `deliveryKey` 不应重复触发；用户执行 `snooze` 后 `effectiveFireAt` 变为 `snoozed_until`，产生全新的 `deliveryKey`，到期时客户端可自然再次提醒。
- **跨端同步取消本地闹钟**：某端执行 `dismiss` 或条目 `mute`（未过期），或底层事件已完成/删除/取消/打卡/解决后，该条目会立即从所有端的 `due` 与 `upcoming` 集合消失。客户端每次轮询/同步 `GET /reminders` 后，应将本地已排程的提醒/闹钟与服务端最新 `due ∪ upcoming` 的 `deliveryKey` 集合对账，自动取消不再存在于服务端活跃集合中的本地闹钟与通知。
- **全局免打扰（`muted: true`）**：当全局 `mutedUntil > now` 时，顶层 `muted` 与每条提醒的 `muted` 均为 `true`，条目仍保留在 `due`/`upcoming` 并计入 `unreadCount`；前端铃铛中心正常展示，桌面/Android 端应抑制 OS 弹窗与提示音，直至 `mutedUntil` 到期或被置为 `null`。

## 英语一与墨墨今日进度

Web 使用既有受保护网关和可信 Origin，不接受设备凭据。Mobile v1 必须使用单个有效设备 Bearer，缺失、无效、撤销均返回 401，不回退 Web。两端学习接口 no-store。概览首次初始化四科。两端支持 `POST /study/blocks/:id/carryover` 与 `POST /study/carryover/reschedule`，相对路径分别加 /api 和 /api/mobile/v1。详见[动作、响应和冲突规则](study-plan.md#弹性补学)。时间盒按 date 归属，dayOffset 为实际开始日期相对 date 的天数（0 或 1）。统计使用 durationMinutes，冲突看实际起止。建议背词节奏仅供展示。

`GET /api/study/maimemo` 与 `GET /api/mobile/v1/study/maimemo` 均支持 `?refresh=1`。概览冷启动时 maimemo 仅有 carryover，不读凭据文件或等待上游，客户端另发专用 GET，刷新后概览附带内存结果。墨墨始终指当前学习日，与概览 date 参数无关。专用 GET 成功和业务降级均 HTTP 200。跨学习日或切换配置的在途请求返回 409 configuration_changed。进度与诊断按采样开始顺序更新同一进度缓存。

- configured 表示读到非空凭据，source 为 db、env 或 none，优先级及管理权限见[服务拓扑契约](management.md)。未配置时 status=unconfigured，progress、fetchedAt、errorMessage 为 null。
- status=ok 时 errorMessage 为 null。finished、total、studyTimeMs 为非负整数，remaining 最低为 0，completionPercent 四舍五入到整数、最高 100、总量为零时为 0。studyMinutes 为毫秒除 60000 后四舍五入。fetchedAt 是最近成功的 UTC ISO 时间。
- cached 表示复用快照或缓存结果。TTL 默认 90 秒，强刷与失败均有 15 秒冷却。过期或跨日快照 status=stale，stale=true。跨日提示“非今日”，不可当作今日进度。失败时 status 为 unauthorized（上游 401/403）、rate_limited（429）或 error，errorMessage 为脱敏中文。保留上次进度时 stale=true，无快照时 progress 和 fetchedAt 为 null、stale=false。无服务端凭据下发。

专用 GET 与 overview.maimemo 都含 carryover。按 Asia/Shanghai 从每日 03:00 起算，00:00–02:59:59.999 归前一天。昨日缺快照时 yesterdayDate 为 null，昨日三项为 0。过去七天只累计有快照且余词为正的日期，不含当前学习日。两端回环示例摘录如下。

```json
{"carryover":{"yesterdayDate":"2026-12-23","yesterdayFinished":41,"yesterdayTotal":100,"yesterdayRemaining":59,"recentUnfinishedDays":2,"recentRemainingTotal":64}}
```

## 墨墨深度诊断

按[墨墨深度诊断 Skill](skills/maimemo-study-diagnosis/SKILL.md)计算。Web 使用 `GET /api/study/maimemo/diagnosis`，Mobile 使用 `GET /api/mobile/v1/study/maimemo/diagnosis`。均支持 `?refresh=1`，返回 `Cache-Control: no-store`。Web 沿用网关和来源限制，携带设备凭据返回 403。Mobile 先验配对 Bearer，缺失、错误、过期或撤销均返回 401 `{"error":"valid mobile bearer token is required"}`。来源不允许返回 403。诊断不写学习计划或聊天事件，不修改墨墨数据。

### 响应与降级

以下为完整的 HTTP 200 示例。asOf 为 UTC 采样时间。

```json
{
  "configured": true,
  "status": "ok",
  "cached": false,
  "stale": false,
  "errorMessage": null,
  "asOf": "2026-12-24T12:00:00.000Z",
  "partial": false,
  "summary": {"finished":0,"total":2,"studyMinutes":2,"newCount":2,"reviewCount":0,"unstartedCount":1,"inProgressCount":1,"trueNewCount":1,"knownRate":0,"trueNewDensity":1},
  "batches": [{"addedAt":"2026-12-24T08:00:00.000Z","total":2,"finished":0,"wellFamiliar":0,"familiar":0,"vague":1,"forget":0,"unstarted":1,"knownRate":0,"trueNewDensity":1,"kind":"high_density"}],
  "forecast": {"next3Days":[{"date":"2026-12-25","due":2},
    {"date":"2026-12-26","due":0},
    {"date":"2026-12-27","due":0}],"next3dTotal":2,"next7dTotal":2,"stickingCount":1,"riskLevel":"safe"},
  "cognateClusters": [["generate","generation"]],
  "recommendations": [{"code":"cap","level":"info","title":"按真生词控量","detail":"两轨合计每天以模糊和忘记 80–100 词为上限，达到上限就停新。"},
    {"code":"screen","level":"info","title":"熟词筛选","detail":"每天限时 45–60 分钟，熟词快速标记太简单或认识。筛选时每分钟 3–4 词不能外推到密集批次。"},
    {"code":"dense","level":"info","title":"密集轨轻量首轮","detail":"纯生词每词 1–2.5 分钟属常见节奏。每天 60 分钟、30–50 新词，首轮每词 40–60 秒，只记发音和一个核心考义，拼写与偏义留给复习。"},
    {"code":"sleep","level":"info","title":"守住就寝时间","detail":"按作息截止，最后 10 分钟回忆薄弱词，未开始的词移到明天。"}],
  "lexiconBreakdown": {
    "highschool3500": {"lexiconTotal":3674,"todayTotal":1,"todayFinished":0,"todayKnown":0,"todayTrueNew":1,"cumulativeMastered":0},
    "kaoyanCore": {"lexiconTotal":2470,"todayTotal":1,"todayFinished":0,"todayKnown":0,"todayTrueNew":0,"cumulativeMastered":0},
    "extended": {"todayTotal":0,"todayFinished":0}
  }
}
```

未配置与上游失败且无可用快照也返回 HTTP 200，省略 asOf、partial 和五段数据。

```json
{"configured":false,"status":"unconfigured","cached":false,"stale":false,"errorMessage":"尚未配置墨墨凭据"}
```

```json
{"configured":true,"status":"error","cached":false,"stale":false,"errorMessage":"墨墨进度暂时不可用，请稍后重试"}
```

超时、传输、格式错误或上游 HTTP 200 但 errors 非空或 success=false 时使用 error。上游 401/403 使用 unauthorized（墨墨 API Key 无效或已过期，请检查后重试），上游 429 或本地超限使用 rate_limited（墨墨请求过于频繁，请稍后重试）。同配置当天有完整快照时，在上述失败状态下返回原 asOf、partial=false 和原五段，cached 与 stale 均为 true。须展示旧数据提示，不能按当前安全状态解释。请求中切换配置或跨上海 03:00 学习日界返回 HTTP 409 `{"error":"configuration_changed"}`，重新读取。

### 落地口径

- 每次按 DB 优先、MAIMEMO_API_TOKEN 兜底。凭据摘要、配置修订及上海学习日隔离内存快照与在途请求。完整结果缓存 90 秒，命中时 cached=true、stale=false。强刷跳过 TTL，同一在途请求合并。成功读取的进度复用现有每日快照与 03:00 余词口径。原始响应不落盘，仅保存派生快照与有证据的规范词头。
- Today 对外保持 GET。后端只读调用墨墨 POST JSON RPC，默认路径前缀为 `https://open.maimemo.com/open/api/v1/memo/study/`。get_study_progress 发送空对象，取 progress 或直接返回的三个字段。get_today_items 取 today_items，query_study_records 取 records，两者均传空 voc_ids、spellings 和 limit=1000。记录默认 as_count=false，标签缺失或记录不完整时在预算内用 tags=["STICKING"] 和 as_count=true 补查 count。三路均优先读取 data，缺失或为 null 时读取外层。
- 官方 SDK 1.3.1 未声明 offset。仅在响应明确提供 next_offset 或回显 offset 时续页，按 voc_id 去重。满页无法确认完整性、缺行或仅有非零计数而无明细时提示 partial。一次诊断限 8 秒、进度外合计 16 页。进度、配置测试与诊断每次发出前共用 SQLite 滑动窗口，同凭据 10 秒 20 次、60 秒 40 次、5 小时 2000 次，含失败、强刷和分页，窗口左开右闭。
- 按 voc_id 去重，保留首条有效记录。安全去重后仍覆盖完成数且仅未完成词缺记录时不降级。无效行、缺页、页数截断、无法覆盖完成数或已完成词缺关联均标 status=partial、partial=true、errorMessage=墨墨数据不完整，仅供参考，cached 和 stale 为 false。只统计有效行，缺关联词计入今日汇总但不分批，预计到期和顽固词数可能低估，不缓存为完整结果。
- finished、total 来自 progress，studyMinutes 为 study_time 毫秒除以 60000 后四舍五入。is_new 区分新增和复习。未完成按首次未答和已答拆分。整体和按 add_date 精确时刻升序的各批均以 WELL_FAMILIAR、FAMILIAR、VAGUE、FORGET 四类首次回答之和作分母，前两类合计为熟词，后两类合计为真生词。未答不入分母，分母零时两率为零。熟词率 ≥65% 为 screening，真生词密度 ≥65% 且 WELL_FAMILIAR 占已答 <5% 为 high_density，其余 mixed。
- D 为 asOf 所在的上海学习日（03:00 换日），上游 next_study_date 仍按其上海公历日期归桶，排除超过 365 天的 WELL_FAMILIAR。next3Days 补齐明日起三天，累计分别覆盖 D+1 至 D+3 和 D+1 至 D+7。优先判 avalanche_risk（前三天任一天 ≥250 或今日未完成复习词 ≥250），先停新保复习。其次判 watch（七天任一天 ≥150，包括后四天 ≥250，或今日真生词 >100，或 screening 后任一批真生词密度 ≥65%，或部分数据），其余 safe。
- 从当日模糊、忘记及未完成词中以词缀和不规则词族启发式匹配，按组大小和字母顺序取最多八组，每组 2–3 词，允许空数组。建议 level 为 info、watch 或 alert。诊断与建议均由 TypeScript 计算，不调用模型。
- 响应附带确定性 `lexiconBreakdown`（与 `GET /study/vocab-plan` 的 `todayPlan.lexiconBreakdown` 及 `GET /study/overview` 的 `vocabPlan.lexiconBreakdown` 严格同构），内置两份可溯源大纲纯词头并静态编译进产物（高中 `highschool-3500.txt` 3,674 词来自 MIT 许可的 `skywind3000/ECDICT` `gk` 标签；考研 `kaoyan-5500.txt` 5,523 词来自 CC BY-NC-SA 4.0 许可的 `exam-data/NETEMVocabulary` 主词表；两表交集 3,053 词优先归入 `highschool_3500`，纯考研差集 `kaoyanCore.lexiconTotal` 为 2,470）。仅持久化账户维度已达熟悉或完成的高中/纯考研规范词头至 `study_vocab_mastered_words`，不落盘拓展词或私密内容，同 OIDC 账户轮换保留、换账号隔离。兼容字段 `cumulativeMastered` 表示累计熟悉或已完成（仅含已记录，规范词头去重）。仅以带时区、可归属此前学习日的逐词上次熟悉反馈补记熟悉，无法覆盖的历史保持未知。详见[大纲词表分类、累计掌握与编译保障](study-plan.md#大纲词表分类累计掌握与编译保障)。
- 仅可信个人会话按本轮墨墨速度、背词进度、复习压力或高中 3500 / 纯考研词分轨与累计掌握等线索按需开放 `get_maimemo_diagnosis({})`。工具按不可信引用提供紧凑数据（含与 `GET /study/maimemo/diagnosis` 同构的 `lexiconBreakdown`（`highschool3500` / `kaoyanCore` / `extended`），严格控在 1500 字符预算内且不截断 JSON），普通聊天和 get_workspace_status 的 all 不读取诊断。自定义端点和 Hermes 不开放。只有实际提供时，双端聊天 POST、重放及 sync 的 injectedMemories 才可含 `{"tier":"study","id":"maimemo-diagnosis","label":"墨墨背词诊断"}`，按固定 id 与 label 复核。查询不可用时不添加引用。

离线验收使用 `node apps/persona/scripts/sync-wordlists.mjs --check`、`node apps/persona/scripts/run-contract.mjs apps/persona/src/application/lexicon-contract.ts`、`node apps/persona/scripts/run-contract.mjs apps/persona/src/application/maimemo-contract.ts`、`node apps/persona/scripts/run-contract.mjs apps/persona/src/application/maimemo-oidc-contract.ts`、`node apps/persona/scripts/run-contract.mjs apps/persona/src/application/vocab-plan-contract.ts`、`node apps/persona/scripts/run-contract.mjs apps/persona/src/application/reminders-contract.ts` 与 `npm.cmd run contract:api`。
