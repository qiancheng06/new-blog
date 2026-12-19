# Application

Application 是 Workspace 与 Persona OS 之间的编排层。

## 本域职责

- Conversation Flow（对话流程）
- Capture（笔记/想法/日记摄入）
- Project / Todo / Working State / Calendar 的业务流程（Todo 等待状态包含审计原因）
- Memory 编排：写回、提案、检索、治理入口
- Daily Summary 与 Obsidian Snapshot 调度
- 后台任务（Background Job）与事件查询出口
- Workspace 可观测面板所需的只读查询出口
- 工作台网页与 Windows WebView2 共享的[个人头像设置](api-smoke-test.md#个人头像)

## 本域不负责

- 不实现具体 UI
- 不定义 Prompt 细节
- 不拥有数据库适配
- 不把领域规则写成基础设施逻辑
- 不把可观测面板展示状态当成新的写入通道

## 常读文档

- [HTTP 契约与冒烟测试](api-smoke-test.md) 说明项目与待办分页、长标题审计、只读系统状态和 [Orca 快照](api-smoke-test.md#orca-快照)。
- [Sprint 2 接口与示例](sprint-2-api-draft.md) 说明顶部随手记、对话动作确认和晚间复盘的后端契约与可直接试用的 mock 消息。
- [mobile-api-v1.md](mobile-api-v1.md) 和 `npm.cmd run contract:mobile` 覆盖 Android 配对、令牌轮换、设备撤销、个人会话管理与同步、对话动作确认与待办读写。

- [../00-overview/current-architecture.md](../00-overview/current-architecture.md)
- [../03-memory/event-schema.md](../03-memory/event-schema.md)
- [../03-memory/data-model.md](../03-memory/data-model.md)
- [../02-persona/prompt-pack.md](../02-persona/prompt-pack.md)

## 相关代码位置

- `apps/persona/src/application/`（业务流程与用例）
- `apps/persona/src/application/chat-conversations.ts`、`chat-sync.ts`（个人会话管理和按会话同步）
- `apps/persona/src/domain/conversation-job/personal.ts`（可见轮次、列表搜索和近期上下文）
- `apps/persona/src/application/chat-actions.ts`（建议校验、来源绑定与幂等确认）
- `apps/persona/src/application/profile-avatar.ts`（工作台头像校验与存取）
- `apps/persona/src/application/daily-review.ts`（本地自然日只读聚合）
- `apps/persona/src/interface/api/server.ts`（HTTP API）
- `apps/persona/src/interface/telegram/bot.ts`（Telegram 适配）
- `apps/persona/src/ai-runtime/operators/process-message.ts`（消息处理）

## AI 修改前检查项

- 所有外部输入必须先转换为 Event。
- 编排层只组织流程，不吞掉 Persona、Memory、Infra 的职责。
- 失败时保留 Event，不应丢失用户输入。
- 新增异步能力优先考虑持久化任务，而不是跨域直接调用。
- 新增 Workspace 可观测能力时，优先复用或扩展只读 API；所有会改变系统状态的操作仍必须走 Event。

## 跨域协作规则

- Presentation/Interface 只进入 Application，不直接进入 Memory。
- Application 可以调用 Persona、Memory、Infra，但不能拥有它们的规则。
- 复杂能力必须等 MVP 闭环稳定后再引入。

## 当前状态

Conversation Flow 已抽到 `apps/persona/src/application/conversation.ts`。Web
API 与 Telegram 的事件写入与事件查询统一从 Application 出口进入。普通消息
共用 `handleConversationEvent`，会先保存 Event 再调用 `processMessage`。
命令类 Telegram 事件通过 `shouldReply: false` 只记录 Event，不触发
Companion，也不发送确认回复。

Telegram 文本到 Event 的纯转换逻辑位于
`apps/persona/src/interface/telegram/events.ts`，由 `npm.cmd run contract:telegram`
离线验证。该 contract 覆盖 `/n`、`/t`、`/i`、`/j` 命令映射、命令内容清洗、
普通消息应回复，以及 `PERSONA_EVALUATION_RUN_ID` 写入 Event metadata 的
真实模式标记。

本地 Workspace 的 Companion chat 入口默认连接 Application API
`http://127.0.0.1:3001`。在线检查使用 `GET /health`，聊天请求使用
`POST /api/chat`；`/api/chat` 会进入 Conversation Flow，并可能按当前 LLM
配置触发真实模型调用。工作台、桌面和已配对 Android 省略 `conversationId` 时使用 `personal:main`，也可用服务端创建的 `personal:<UUID>` 跨端续聊。近期对话、Hermes 会话键和发送重试按会话隔离。全局记忆、待办、日历和项目继续共享。个人聊天的提示词排除能追溯到私密或 Telegram 输入的 Profile、时间线和记忆检索项，不改变记忆写入和审核流程。

工作台的 [个人会话列表与管理](api-smoke-test.md#个人会话列表与管理) 使用 `/api/chat/conversations`，沿用网关与来源限制。[Mobile v1](mobile-api-v1.md#个人会话列表与管理) 使用 `/api/mobile/v1/chat/conversations`，先验证设备 Bearer。双端均支持创建、按标题及可见正文搜索、改名、软归档与恢复。归档保留历史，发送返回 `409`，主对话禁止归档。列表、搜索与 [个人聊天同步](api-smoke-test.md#个人聊天同步) 共用可见轮次边界。列表摘要包含元数据修订，客户端按 ID 独立保存 `/sync` 首屏水位和增量 `nextAfterSeq`，不能用摘要序号推进轮次进度。

SQLite 初始化幂等补建 `chat_conversations` 与主对话，保留原 Event。无服务端范围标记的旧工作台、移动设备及无会话 ID 的可见聊天沿用主对话兼容读取。Web 显式传裸 UUID 或 `workspace:<UUID>` 的新消息仍选择独立范围，通过 `GET /api/conversations?source=web&conversationId=workspace:<UUID>` 查询。

工作台与 Windows 桌面壳通过 `GET/PUT/DELETE /api/profile/avatar` 共用一份显示设置，沿用 Cloudflare Access 和工作台来源限制，不接受 Mobile Bearer。
头像存入 `persona-os.db` 的单行表 `user_avatar`，随库备份恢复。写入只校验 PNG、JPEG、WebP 的声明类型、Base64、大小（解码后至多 256 KiB）和文件头，不做完整图像解码。
设置与清除头像不产生业务 Event，不进入 Memory、AI Profile 或 Companion。

Workspace 可观测面板如果需要展示后端在线状态、事件概览或运行摘要，应通过
Application 的只读接口读取。`GET /health` 用于进程存活与计数检查，`GET /ready` 检查 SQLite 与 LLM 配置，
`GET /api/events` 用于隐私安全的最近事件列表和筛选，`GET /api/events/:id`
用于安全详情，`GET /api/conversations` 与 `GET /api/conversations/:id` 用于
持久化对话回放，`GET /api/status` 用于状态摘要。Event Feed 和 Conversation
History 都只返回安全投影，不暴露原始 payload、metadata、页面/评估上下文或
Telegram 标识。Application 负责收敛查询边界，不让 Workspace 直接读取
Memory、DB 或 Infra 适配器。

Orca 层级 2 只展示本机脚本已脱敏的摘要。脚本可直连后端或经受保护的反向代理向
`POST /api/orca/snapshot` 推送，两种方式都须携带 `ORCA_SYNC_TOKEN` 作为 Bearer
凭据，且不带浏览器 `Origin`。SQLite 只保留最后一次成功接收的快照。
工作台通过 `GET /api/orca/snapshot` 读取，无需同步令牌。默认接收满 900 秒
标记过期。该缓存不属于业务输入，不产生 Event、Memory、Profile 更新或后台
任务，不触发 Companion、Orca 操作或 Obsidian 导出。

Working State 通过 `GET/POST /api/working-state` 进入 Application。写入必须
携带原因并先追加审计 Event；Project 进入 done/archived 时，Application 会在
同一事务内清除对应的当前 Project。该状态只作为私有 Prompt 工作上下文，
不进入长期 Memory。

Note、Idea、Journal 通过 `POST /api/captures` 或 Telegram 命令进入同一
Capture 编排。Application 原子保存 Event 和 Analysis job，不调用 Companion；
Workspace 可通过只读 Capture API 查看安全字段和后台分析状态。失败任务继续
使用现有 `POST /api/analysis-jobs/:id/retry` 恢复。

Web 与已配对 Android 的 `actions` 只包含用户可核对的日程、待办和偏好草稿。Bearer 鉴权确定移动设备身份，输入事件分别保存设备归属和所选会话范围。
`chat_actions` 绑定不可变输入、成功的 Companion 回复、来源和设备。旧库原有记录迁移为 Web，原 Event 保持不变。
提取与主回复并行，分别限时 15 秒和 30 秒。同一 Hermes 会话逐回合执行，预算从各回合开始调用模型时算起。
提取失败只返回空动作，动作请求跳过两条自动 Memory 写入路径。普通聊天和 Telegram 保留原流程。

工作台使用 `POST /api/chat/actions/:actionId/confirm`，Android 使用 `POST /api/mobile/v1/chat/actions/:actionId/confirm`。
两端也可用相应路径的 `/dismiss` 忽略卡片。同步接口展示完整状态，旧待确认列表和所有操作（含重放）均核对来源和设备。确认在同一事务中追加 Event、写入目标和保存结果。
偏好仅生成待审提案，保留原输入来源，仍需另行人工审核。
Mobile 的 `GET/POST /api/mobile/v1/todos` 与 `PATCH /api/mobile/v1/todos/:id` 复用工作台待办用例、筛选分页与原因校验。

`GET /api/reviews/daily` 复用 Capture 来源、Daily Summary 日期边界和已有 Daily Note。
它按来源日期读取可见的待审提案，两个列表分别分页。私有来源及其衍生内容不展示，
查询不会生成、定稿或归档。以上接口由 `contract:api` 和 `contract:db-schema` 离线验证。

## Telegram 重投递契约

`handleConversationEvent` 通过 insert-once 边界持久化输入。第一次 Telegram
投递继续走 Companion 与异步 Memory；后续同一 `(chat_id, message_id)` 的
投递返回 `duplicate: true`，不会再次调用模型、追加回复、应用 Memory 或发送
第二条 Telegram 响应。命令 Event 使用同一边界。

## 有序异步 Memory 提交

每条消息在等待 Companion 前先保留一个 Memory 提交位次。Companion 返回后，
Analysis 可与后续消息并发执行，而结果 patch 按保留顺序提交。失败的
Analysis 与失败的 Companion 路径会释放位次，因此单个请求不会永久阻塞队列。
队列是进程内的；持久化的来源溯源仍是每条写入 Memory 行的不可变 Event id。

Analysis 执行状态本身持久化在 `analysis_jobs`。Workspace 可通过
`GET /api/analysis-jobs` 检查，并通过有审计的 `POST /api/analysis-jobs/:id/retry`
重试失败任务。API 只暴露状态、时间戳、计数器、来源 Event id 与受限错误码；
私有来源或厂商内容不属于该读模型。

## 验证

```bash
npm.cmd run contract:db-schema
npm.cmd run contract:api
npm.cmd run contract:mobile
npm.cmd run contract:runtime-health
npm.cmd run smoke:api
npm.cmd run verify:local
```
