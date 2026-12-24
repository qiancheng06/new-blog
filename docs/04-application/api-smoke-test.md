# API 契约与冒烟测试边界

只要测试保持在启动、健康检查和事件读取边界内，该 API 层就能在不调用真实 LLM 的情况下支持冒烟测试。

## 当前 HTTP 契约

[工作台与设备完整路由对照表](mobile-api-v1.md#工作台与设备路由对照表) 按方法列出 W（`/api`）与 M（`/api/mobile/v1`）的参数、返回差异、设备别名、管理面和仅 Web 例外。下文根路径及 W 示例继续使用原工作台权限。Windows 配对设备使用 M，访问工作台网页的 Windows WebView 仍使用 W。外部网关剥离 `/persona-api`，设备访问令牌不替代网关登录。

### `GET /health`

响应 `200`:

```ts
{
  status: "ok",
  uptime: number,
  events_today: number,
  background_tasks: {
    pending: number
  },
  analysis_jobs: {
    pending: number,
    running: number,
    succeeded: number,
    failed: number
  }
}
```

`/health` 是进程存活探针。即使依赖检查失败，它也保持 `200` 并返回稳定的旧版结构；依赖的就绪状态属于 `/ready`。

### `GET /ready`

当 SQLite schema 访问和所选 LLM 配置可用时，返回 `200` 及 `status: "ready"`。当任一核心组件失败时，返回 `503` 及 `status: "not_ready"`。Telegram、Obsidian、Daily Summary 调度、失败的 Analysis 任务和待处理的后台工作仍保持可见，但不会阻塞就绪状态。

```ts
{
  status: "ready" | "not_ready",
  components: RuntimeComponents
}
```

### 个人头像

工作台网页和 Windows WebView2 使用同一份 `/api/profile/avatar` 设置。远程访问沿用工作台的 Cloudflare Access 网关保护。
允许无 `Origin` 的请求，提供时必须精确匹配 `PERSONA_ALLOWED_ORIGINS`。不受信任的来源、携带 Mobile Bearer 的读写请求均返回 `403`。
受信任来源的 `OPTIONS` 预检支持 `PUT` 和 `DELETE`，其他路由的预检权限保持不变。头像没有 Mobile v1 入口。

| 请求 | 响应 |
| --- | --- |
| `GET /api/profile/avatar` | `200` 和当前四字段 JSON，未设置时也可查询 |
| `GET /api/profile/avatar?raw=1` | 未设置时返回 `404`，已设置时返回 `200`、原始字节和对应的 `Content-Type` |
| `PUT /api/profile/avatar` | 保存或替换成功返回 `200`，正文与随后的默认 GET 一致 |
| `DELETE /api/profile/avatar` | 每次均返回 `200` 和未设置状态，再读原图返回 `404` |

未设置时返回 `{"hasAvatar":false,"contentType":null,"updatedAt":null,"dataUrl":null}`。
已设置时 `updatedAt` 为服务端写入的 ISO 8601 UTC 时间。以下示例使用一张 1×1 PNG。

```json
{
  "hasAvatar": true,
  "contentType": "image/png",
  "updatedAt": "2026-12-19T08:00:00.000Z",
  "dataUrl": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII="
}
```

JSON 响应使用 `Cache-Control: no-store`。原图成功响应使用 `Cache-Control: no-cache` 和 `X-Content-Type-Options: nosniff`。
`ETag` 取原图字节的 SHA-256 摘要，重复上传相同字节值不变，替换内容后会变化。

PUT 要求 `Content-Type: application/json`，对象只含 `dataUrl` 字符串，如 `{"dataUrl":"data:image/png;base64,..."}`。
仅该 PUT 允许最多 350 KiB（358400 字节）的完整请求体，含 JSON、空白和编码后的内容，分块传输按累计字节数限制。普通 JSON 路由仍为 64 KiB。
数据 URL 必须使用下表中的前缀和规范 Base64（标准字符集、正确填充、不含空白），解码后为 1 至 262144 字节，含两端，且须满足对应的文件头要求。

| 前缀 | 从偏移 0 开始的文件头 |
| --- | --- |
| `data:image/png;base64,` | `89 50 4E 47 0D 0A 1A 0A` |
| `data:image/jpeg;base64,` | `FF D8 FF` |
| `data:image/webp;base64,` | ASCII `RIFF`，随后 4 个任意字节，再接 ASCII `WEBP` |

不做完整图像解码，不检查尺寸或保证图片可渲染。SVG、声明与文件头不符、非法编码、空内容、超限及其他无效 PUT 输入统一返回 `400 {"error":"invalid_avatar_image"}`，保留原头像及时间戳。
SQLite 初始化幂等创建 `user_avatar`，只保留当前设置，随 `persona-os.db` 备份恢复。头像不会进入 Event、Memory、AI Profile 或 Companion。

### 个人会话列表与管理

工作台与 Windows 桌面壳使用 `/api/chat/conversations`，已配对 Android 和 Windows 使用 `/api/mobile/v1/chat/conversations`。两端的请求和响应一致，响应设 `Cache-Control: no-store`。Web 受工作台网关和来源白名单保护，非法来源或携带设备 Bearer 返回 `403`。Mobile 在解析参数、路径 ID 与正文前验证配对设备 Bearer，缺失、无效、过期或已撤销返回 `401`。路径中的冒号可保留或写成 `%3A`。

| 请求 | 行为与响应 |
| --- | --- |
| `GET /api/chat/conversations?includeArchived=0&limit=50&q=周报` | `200` 返回 `{defaultConversationId:"personal:main",items:ConversationSummary[]}`。可选 `includeArchived=0\|1` 默认 0，1 同时包含归档会话。`limit` 默认 50，范围 1–100。按 `updatedAt`、`createdAt` 降序，同值按 ID 升序。 |
| `POST /api/chat/conversations` | 无正文、`{}` 或 `{"title":"  "}` 创建默认标题“新对话”。例如 `{"title":"  周报  "}` 创建手动标题“周报”。服务端生成 `personal:<UUID>`，返回 `201 {conversation:ConversationSummary}`，另一端立即可读。 |
| `PATCH /api/chat/conversations/:conversationId` | `{"title":"本周总结","archived":true}` 可同时改名并归档，`{"archived":false}` 恢复。至少传一个字段，原子提交，成功返回 `200 {conversation:ConversationSummary}`。 |
| `DELETE /api/chat/conversations/:conversationId` | 软归档。示例响应为 `200 {"ok":true,"conversationId":"personal:fcf21813-1d40-4e11-8a36-cc86b5136181","archivedAt":"2027-03-01T09:00:00.000Z"}`。再次归档保留原时间与序号，事件、任务、动作均保留。 |

`q` 去首尾空白，空串忽略。按标题或任一可见用户消息、助手回复的完整正文做子串匹配，ASCII 字母忽略大小写，`%` 和 `_` 作为普通字符。先匹配再限条数。计数和预览仍对应整个会话。归档过滤同样适用于搜索。无命中返回 `items:[]`。只纳入与同步接口相同的可见轮次，私密输入及其衍生回复、Telegram、非聊天记录、设备标识、动作和内部错误都不作为搜索来源。

以下示例是空会话的完整创建响应。列表的 `items` 使用同样的摘要对象。

```json
{
  "conversation": {
    "conversationId": "personal:fcf21813-1d40-4e11-8a36-cc86b5136181",
    "title": "新对话", "titleSource": "default", "isDefault": false,
    "turnCount": 0, "lastMessagePreview": null, "lastOrigin": null,
    "createdAt": "2027-03-01T08:00:00.000Z", "updatedAt": "2027-03-01T08:00:00.000Z",
    "archivedAt": null, "latestSyncSeq": 42
  }
}
```

- `isDefault` 仅主对话为真。主对话初始标题“主对话”，可改名，不能归档。只有非主会话在 `titleSource:"default"` 时，用首条可见用户输入去首尾空白、折叠换行及周围空白后取前 24 个 Unicode 码点，随后为 `auto`。手动标题去首尾空白后须为 1–60 个 Unicode 码点，来源为 `manual`，后续消息不会覆盖。
- `turnCount` 统计可见用户轮次，包括处理中和失败的轮次。`lastMessagePreview` 取最新轮次可见回复的前 160 个码点，无可见回复取用户正文。`lastOrigin` 为该轮输入来源 `{"channel":"web","label":"Workspace"}` 或 `{"channel":"mobile","label":"Android"}`（配对 Windows 的 label 为 Windows），不含设备 ID。空会话两者均为 `null`。
- 时间使用 UTC ISO 8601。创建、新用户消息、完成回复、改名、归档和恢复会刷新 `updatedAt` 与序号，重复操作不刷新。未归档时 `archivedAt:null`。摘要 `latestSyncSeq` 取该会话元数据与可见轮次的最大修订号，空会话也有创建序号。**不得把摘要序号用作已消费的轮次游标**。
- 列表参数重复、未知、越界，创建或更新字段非法，返回 `400 {"error":"invalid_conversation_parameters"}`。主对话归档返回 `400 {"error":"default_conversation_protected"}`，同时请求的改名也不会生效。未知个人会话返回 `404 {"error":"conversation_not_found"}`。

### `POST /api/chat`

请求:

```ts
{
  text: string,
  page?: string,
  conversationId?: string,
  requestId?: string
}
```

`requestId` 是 1–128 字符的幂等键，首位 ASCII 字母或数字，后续也可用 `._:-`。浏览器也可以改走 `Idempotency-Key` 请求头发送相同的值。两者同时出现时必须一致。Web 与每台配对设备各有独立键空间。建议每次发送生成 UUID，同一发送重试沿用原键。

工作台、Windows 桌面壳和已配对 Android 和 Windows 省略 `conversationId` 或明确传 `"personal:main"` 都进入主对话。选中会话后发送 `{"text":"本周进展","requestId":"web-01","conversationId":"personal:fcf21813-1d40-4e11-8a36-cc86b5136181"}`。未知个人会话返回 `404 {"error":"conversation_not_found"}`，归档会话返回 `409 {"error":"conversation_archived"}`，均不写入轮次。重试须沿用会话、来源、原输入与请求键。不同个人会话可复用同一键。近期上下文与 Hermes 会话按所选 ID 隔离，同一会话跨端续聊。全局 Persona 记忆、待办、日历和项目继续共享，动作权限由原来源和设备决定。

Web 传裸 UUID 或 `workspace:<UUID>` 显式选择独立会话，响应为 `workspace:<UUID>`。升级后这类新轮次只在旧范围回放，继续用 `GET /api/conversations?source=web&conversationId=workspace:<UUID>`。升级前没有服务端范围标记的可见 Web 聊天任务（`workspace:<UUID>`、`mobile:<设备 UUID>` 或无会话 ID）自动纳入主会话，原 Event 保持不变。旧历史接口继续按原规则筛选。

成功响应 `200`:

```ts
{
  reply: string,
  eventId: string,
  replyEventId: string,
  conversationId: string,
  jobId: string,
  sourceEventId: string,
  syncSeq: number,
  duplicate: boolean,
  conversationJobId: string,
  conversationJobStatus: "succeeded",
  actions: Array<{
    actionId: string, sourceEventId: string, kind: "todo" | "calendar" | "memoryProposal", draft: object,
    status?: "confirmed" | "dismissed", autoApplied?: true, undone?: true, canUndo?: boolean,
    canConfirm?: false, canDismiss?: false, confirmedAt?: string, dismissedAt?: string, expiresAt?: string,
    result?: { kind: "todo", targetId: string, autoApplied?: true }
  }>
}
```

`sourceEventId` 等于 `eventId`，标识不可变的用户输入 Event。`jobId` 等于 `conversationJobId`。`replyEventId` 标识关联的 `system/companion_reply` 输出 Event，其 `in_reply_to` 指回输入 Event。新发和重放都返回当前轮次的 `syncSeq`。卡片处理后再重放，轮次 ID 不变，序号和待处理列表可变化。

首个被接受的请求在一个事务中持久化输入 Event 和 Conversation 任务。使用相同键的并发请求共享一次 Companion 调用。已完成的回放（replay）直接返回存储的回复，不再进行模型调用或创建回复 Event。使用不同输入重用键返回 `409`。失败的响应返回有限的 `eventId` 和 `conversationJobId` 恢复标识，不暴露 provider 错误；使用相同键回放会创建一次有审计记录（audited）的重试尝试。

```ts
{ error: "idempotency key conflict" } // 409
{
  reply: string,
  error: "processing failed",
  eventId: string,
  conversationJobId: string,
  conversationId: string,
  jobId: string,
  sourceEventId: string,
  replyEventId: null,
  syncSeq: number,
  actions: []
} // 500, retryable with the same request key or job retry API
```

### 个人聊天同步

工作台与桌面壳调用 `GET /api/chat/sync`，已配对 Android 和 Windows 调用 `GET /api/mobile/v1/chat/sync`。两者返回相同结构并设 `Cache-Control: no-store`。工作台沿用网关保护和浏览器来源白名单，带移动 Bearer 或来源不允许返回 `403`。移动端先校验设备 Bearer，无效、缺失、过期或撤销返回 `401`。

| 参数 | 约定 |
| --- | --- |
| `conversationId` | 省略为 `personal:main`，可传已存在的 `personal:<UUID>`。已归档仍能读，未知个人会话返回 `404 {"error":"conversation_not_found"}` |
| `limit` | 默认 30，十进制整数 1–100 |
| `before` | 首页省略，向上翻页原样传前页的 `nextBeforeCursor` |
| `afterSeq` | 增量模式，非负十进制安全整数，0 表示从头读取当前轮次 |

多余、重复、空值或非法参数，无效历史游标，或同时传 `before` 和 `afterSeq` 均返回 `400`。不要将旧历史接口的时间戳当成此处的游标。

首屏 `GET /api/chat/sync?limit=1` 示例（ID 缩写）。历史页从最近一批开始，页内按 `(createdAt, jobId)` 从旧到新排列。游标固定首次读取时已创建的轮次范围，期间插入的同时间戳消息通过增量获取。最后一页返回 `hasMoreBefore:false` 和 `nextBeforeCursor:null`。

```json
{
  "turns": [{
    "jobId":"j1","sourceEventId":"u1","replyEventId":"r1","clientRequestId":"web-02",
    "conversationId":"personal:main","syncSeq":41,
    "createdAt":"2027-03-01T08:00:00.000Z","updatedAt":"2027-03-01T08:00:01.000Z",
    "status":"succeeded","origin":{"channel":"web","label":"Workspace"},
    "userText":"记一下：交周报","replyText":"好的，请核对待办。","errorMessage":null,
    "actions":[{
      "actionId":"a1","sourceEventId":"u1","kind":"todo","canUndo":false,"status":"pending","draft":{"title":"交周报"},
      "expiresAt":"2027-03-02T08:00:01.000Z","canConfirm":true,"canDismiss":true
    }]
  }],
  "hasMoreBefore":true,"nextBeforeCursor":"WyIyMDI3LTAzLTAxVDA4OjAwOjAwLjAwMFoiLCJqMSIsNDFd","latestSyncSeq":41
}
```

- 每轮用稳定的 `jobId` 合并。无请求键或旧记录的 `clientRequestId` 为 `null`。两端键空间不同，不能仅用它去重。移动来源为 `{"channel":"mobile","deviceId":"d1","label":"Android"}`，设备身份来自已验证凭据。旧记录无法确定设备时省略 `deviceId`。网页和 WebView 共用 Web 来源，配对 Windows 设备的 label 为 Windows。
- `createdAt` 取输入时间，`updatedAt` 取最近变更时间。状态为 `queued | running | succeeded | failed`。无可见回复时 `replyEventId`、`replyText` 为 `null`，`actions` 为 `[]`。失败时 `errorMessage` 为 `"processing failed"`，其余为 `null`。仅纳入有对话任务的可见 `web/message`，排除 Telegram、私密输入及其回复、非聊天记录。仅关联可见且指回输入的成功 Companion 回复和对应卡片。不会下发原始 metadata、模型错误或内部分析。
- 同步轮次可含 injectedMemories 数组，元素为 {tier,id,label}，每次读取重新检查可见性。同步始终返回完整有效卡片草稿。三种 `kind` 和 `draft` 见 [动作示例](sprint-2-api-draft.md)。`status` 为 `pending | confirmed | dismissed | expired`。仅原端可确认或忽略待处理卡片，已确认的对话待办按 `canUndo` 开放撤销，Web 卡限工作台，移动卡限原设备。其他端和终态的 `canConfirm`、`canDismiss` 都为 `false`。权限标志不保证目标仍满足业务校验。确认后可有 `confirmedAt` 和 `result:{"kind":"todo","targetId":"t1"}`，忽略后有 `dismissedAt`。不适用的可选字段省略。

**增量消费**。按 `conversationId` 分别保存首屏及该响应的 `latestSyncSeq`，再以 `GET /api/chat/sync?conversationId=personal:main&afterSeq=41&limit=30` 轮询。空页示例为 `{"turns":[],"latestSyncSeq":41,"hasMoreAfter":false,"nextAfterSeq":41}`。序号全局递增，但同步水位只取当前会话可见轮次的最大序号，无轮次为 0。改名、归档、恢复和其他会话的变化都不会推进该水位。跨会话套用 `before` 返回 `400`。

1. 序号在 SQLite 事务内分配，可跳号。入队、运行、成功、失败、恢复、重试以及卡片生成、确认、忽略、撤销、撤销能力变更和过期都会推进。同步先结算到期卡片，再于同一快照读取轮次与可见水位。即使没有新消息，首次跨过到期时间的轮询也能收到变化。
2. 增量页只返回 `syncSeq > afterSeq` 的当前完整轮次，按序号升序，同轮多次变更可合并。按 `jobId` 保留较新版本，替换整组 `actions`。保存本页和 `nextAfterSeq` 后继续。若 `hasMoreAfter:true`，续拉值是本页最后一个序号，直接跳到本会话 `latestSyncSeq` 会漏项。取尽后 `nextAfterSeq` 等于本次快照水位。
3. 用户上翻走 `before`，仍按版本合并。历史页的 `latestSyncSeq` 与单次 POST 的 `syncSeq` 均不能推进已有增量检查点。首次需要全量离线缓存也可从 `afterSeq=0` 逐页取尽。展示时按输入时间和唯一 ID 排序。

### 工作台自动待办

`POST /api/chat/actions/:actionId/undo` 与 `POST /api/mobile/v1/chat/actions/:actionId/undo` 共用[自动待办与撤销契约](mobile-api-v1.md#自动待办与撤销)。明确要求添加且提取出有效待办时会自动加入。单独的日程、闹钟提醒、记忆卡及意图不明的待办保持待确认。客户端应展示已加入的卡片，仅在 `canUndo:true` 时显示撤销。手动确认创建的对话待办也支持撤销。撤销后 `undone:true` 区分普通忽略，原始目标和确认记录保留。

以下样例来自同一轮 Web 本机模拟请求，发送 `{"text":"提醒我交周报","requestId":"auto-report","conversationId":"personal:8c441fe9-ff50-44cd-a2f6-04e486498dfe"}`。配对设备实例见[设备样例](mobile-api-v1.md#配对设备实测样例)。

首发 `POST /api/chat` 的 `actions` 数组与撤销前原端 `GET /api/chat/sync` 的 `turns[].actions` 数组相同（`syncSeq=113`）。

```json
[
  {
    "kind": "todo",
    "draft": {
      "title": "交周报"
    },
    "actionId": "b83ae1ef-549c-46fe-80a5-ed067347f167",
    "sourceEventId": "245eabd5-544b-51b9-870e-89cb4c4074fc",
    "expiresAt": "2026-12-21T09:22:19.826Z",
    "status": "confirmed",
    "canDismiss": false,
    "canConfirm": false,
    "canUndo": true,
    "autoApplied": true,
    "confirmedAt": "2026-12-20T09:22:19.827Z",
    "result": {
      "kind": "todo",
      "targetId": "d844d8c6-f3a6-4165-b28b-f61955552618",
      "autoApplied": true
    }
  }
]
```

`POST /api/chat/actions/b83ae1ef-549c-46fe-80a5-ed067347f167/undo` 的请求体、首次 200 和同键重放 200 依次如下。

```json
{"requestId":"undo-report-second"}
```

```json
{"eventId":"814b8371-0835-4177-9fa2-f45c4e753b3f","kind":"todo","targetId":"d844d8c6-f3a6-4165-b28b-f61955552618","duplicate":false,"undone":true}
```

```json
{"eventId":"814b8371-0835-4177-9fa2-f45c4e753b3f","kind":"todo","targetId":"d844d8c6-f3a6-4165-b28b-f61955552618","duplicate":true,"undone":true}
```

撤销后同一轮的 `turns[].actions[0]` 如下（`syncSeq=114`）。

```json
{
  "kind": "todo",
  "draft": {
    "title": "交周报"
  },
  "actionId": "b83ae1ef-549c-46fe-80a5-ed067347f167",
  "sourceEventId": "245eabd5-544b-51b9-870e-89cb4c4074fc",
  "expiresAt": "2026-12-21T09:22:19.826Z",
  "status": "dismissed",
  "canDismiss": false,
  "canConfirm": false,
  "canUndo": false,
  "autoApplied": true,
  "undone": true,
  "confirmedAt": "2026-12-20T09:22:19.827Z",
  "dismissedAt": "2026-12-20T09:22:19.888Z",
  "result": {
    "kind": "todo",
    "targetId": "d844d8c6-f3a6-4165-b28b-f61955552618",
    "autoApplied": true
  }
}
```

撤销时只提交新的动作键，手动已取消可正常撤销，已完成或不支持的状态返回 `409`。同键重试不会重复写入。换键重复撤销、撤销后重放确认或忽略均为 `409`。不存在或非原端（含重放）为 `404`。设备缺失、无效、过期或已吊销的 Bearer 均为 `401`。

### `POST /api/chat/actions/:actionId/confirm`

用 `LLM_PROVIDER=mock` 给 `POST /api/chat` 发送 `{"text":"记一下：提交周报 @2027-03-01"}`。
`reply` 仍是 Companion 正文。`actions[0]` 的 `kind` 是 `todo`，`sourceEventId` 等于输入 `eventId`，
`draft` 为 `{"title":"提交周报","dueDate":"2027-03-01"}`。另可发送
`安排日程：2027-03-02 项目复盘` 或 `记住偏好：回复简短`。闲聊返回 `actions: []`。
待确认建议关联本次回复，有效期 24 小时。聊天重放会返回仍可确认的建议，以及已创建待办的当前状态，不生成新 ID。
工作台的 `GET /api/conversations` 与详情也可回读对应 Web 回复的草稿及已加入的待办卡片。Web 请求不能指定移动平台、设备或 `metadata`。
主 Companion 最多等待模型 30 秒，独立提取最多 15 秒。模型请求并行，提取失败、拒绝或超时仍返回 `200`、正常正文与空数组。

逐项确认时把真实 `actionId` 放入路径，只提交 `{"requestId":"confirm-weekly-01"}`。
首次成功返回 `200` 和 `{"eventId":"确认事件 ID","kind":"todo","targetId":"待办 ID","duplicate":false}`。
同一动作同键或新键重试返回原结果，`duplicate` 为 `true`。并发仅一次写入。已绑定另一动作的首次成功键、
过期、版本或业务状态冲突返回 `409`。未知或不可访问的动作返回 `404`。缺键或传入草稿等额外字段返回 `400`。
记忆类默认 targetId 指向 pending 提案，须通过[人工审核](#post-apimemoryproposalsidreview)。用户明确要求记住偏好并核对后可附加 directApply=true，targetId 指向已生效的画像，重放保留首次模式。详见[多级记忆接口](memory-v2.md)。

### `POST /api/chat/actions/:actionId/dismiss`

移动端对应 `POST /api/mobile/v1/chat/actions/:actionId/dismiss`。仅传 `{"requestId":"dismiss-weekly-01"}`，成功 `200` 返回 `{"eventId":"audit1","actionId":"a1","status":"dismissed","dismissedAt":"2027-03-01T08:10:00.000Z","duplicate":false}`。记录审计事件，不创建目标。同动作同操作重放（原键或未占用的新键）返回原事件和时间，`duplicate:true`，不再次推进序号。确认、忽略和撤销共用各端的动作键空间。已被其他卡片占用的键、相反终态或过期返回 `409`。未知、跨端和跨设备操作均为 `404`，重放同样检查。缺键、追加字段或带不匹配的幂等请求头返回 `400`。

对话、确认、忽略与撤销要求 `application/json`，上限 64 KiB。对话、确认、忽略、撤销和复盘均沿用工作台网关，若有 `Origin`
必须在允许列表中。详见 [Sprint 2 字段、错误与隐私约束](sprint-2-api-draft.md)。

### Mobile v1 冒烟

使用 `npm.cmd run contract:db-schema`、`npm.cmd run contract:api`、`npm.cmd run contract:mobile`。测试使用临时 SQLite、回环 HTTP、模拟模型和隔离 Vault，避免真实配对码、凭据和生产数据。

| 交叉检查 | 预期结果 |
| --- | --- |
| W 申请一次性码，M 配对省略 platform 或传 windows，W 列设备，M 刷新 | 旧设备默认 android，windows 保持真实平台和原 ID，错误平台 400 |
| M GET /health、/status、/orca/snapshot，POST /ai/test 传 {} | 缺失、错误、过期和撤销令牌均先返回 401。有效令牌可查版本和脱敏状态，不能自选模型地址、上传快照或调用 W 管理面 |
| W、M 互读项目、待办与工作状态，M PATCH /projects/:id，DELETE 传 {reason} | PATCH 单选详情或状态，DELETE 软归档，有未解决待办 409，正常归档原子清空当前项目，原始 Event 不变 |
| M 批量写日历，修改和删除标签，跨端读头像原图 | 批量失败无部分写入，旧 version 为 409，删除须 fallbackTagId。头像共用单行与大小、签名校验，其他请求未放宽 |
| M 查询来源、审核提案、生成和归档总结 | 私密或无权来源及其可追溯衍生内容不可读，审核需 reason，approve/reject 仍走原审核事务，归档不返回本机路径 |
| 两台 Windows、两台 Android 和 Web 读取个人会话与动作 | 来源匹配，跨设备含同平台重放 404，原设备幂等重放不推进水位，旧库重复初始化保留卡片与索引触发器 |


运行 `npm.cmd run contract:mobile`。使用本机临时配对设备向 `POST /api/mobile/v1/chat` 提交
`{"text":"帮我记录下周一晚上有社团大会","requestId":"club"}`。核对回复与 `calendar` 草稿，确认前日历无目标。
用同一设备向 `POST /api/mobile/v1/chat/actions/:actionId/confirm` 发送 `{"requestId":"confirm-club"}`，重复提交只写入一次。
其他设备与 Web 在同步中可见结果摘要，不能操作该卡片。用 `GET/POST /api/mobile/v1/todos`、`PATCH /api/mobile/v1/todos/:id`
与工作台交叉检查状态、项目、日期边界、空页总数和 500 字标题，详见 [Mobile JSON 示例](mobile-api-v1.md)。

### 客户端发布与下载

工作台使用 `GET /api/releases/latest` 查询 Android 和 Windows 的最新版本，返回
`{"android":<平台对象>,"windows":<平台对象>}`。下载地址为 `/api/releases/<platform>/download`。
这两个只读接口沿用工作台的 Cloudflare Access 网关保护。允许无 `Origin` 的请求，有 `Origin`
时须精确匹配 `PERSONA_ALLOWED_ORIGINS`。未获准的来源或携带设备 Bearer 的请求返回 `403`。
来源校验不能替代网关鉴权，请勿直接暴露 Persona 端口。

[Mobile API v1](mobile-api-v1.md#客户端发布与下载) 先校验已配对设备的访问令牌，再处理
`GET /api/mobile/v1/releases/latest?platform=android` 和 `/api/mobile/v1/releases/<platform>/download`。
查询只返回一个平台对象，省略参数默认 `android`。两端的 `platform` 仅接受 `android` 和 `windows`，
非法平台返回 `400`。所有 `downloadPath` 都相对于 Persona API，经过网关时沿用 API 基址的路径前缀。

#### 磁盘清单与平台对象

`PERSONA_RELEASES_DIR` 可选，默认 `path.join(PERSONA_DATA_DIR, "releases")`，未配置数据目录
时为仓库根目录下的 `data/releases`。每个平台有自己的 `<platform>/manifest.json`（UTF-8，最多 64 KiB）
和同目录的 `<fileName>`。下例只展示 v1 格式，摘要和大小均为示例值。

```json
{
  "schemaVersion": 1,
  "platform": "android",
  "appName": "today",
  "version": "1.0.9",
  "versionCode": 10009,
  "fileName": "today-android-v1.0.9.apk",
  "contentType": "application/vnd.android.package-archive",
  "sizeBytes": 12345678,
  "sha256": "0000000000000000000000000000000000000000000000000000000000000000",
  "publishedAt": "2026-12-19T00:00:00Z",
  "changelog": "更新说明",
  "minSupportedVersionCode": 1
}
```

- 清单使用严格的 v1 对象，拒绝未知字段。`platform` 必须与目录一致。`appName` 非空，
  `version` 限 1–128 个不含空格的可打印 ASCII 字符。`versionCode` 为正整数，`sizeBytes` 和
  `minSupportedVersionCode` 为非负整数。`publishedAt` 使用含时区的 ISO 8601 时间，
  `changelog` 最多 2000 字符，`sha256` 必须为 64 位小写十六进制。
- `fileName` 仅允许 `^[A-Za-z0-9._-]+$`，禁止 `..`、目录分隔符、单独的点和清单本身。
  发布根目录与平台目录拒绝符号链接和目录联接。清单和安装包必须是对应目录内可读的普通文件。
  后端校验真实路径和已打开文件的身份，不接受客户端提交的文件路径。
- 可用时，平台对象包含 `available: true`、`platform`、`appName`、`version`、`versionCode`、`fileName`、
  `contentType`、`sizeBytes`、`sha256`、`publishedAt`、`changelog`、`minSupportedVersionCode`
  与 `downloadPath`。`schemaVersion` 仅用于磁盘清单。`sizeBytes` 取已打开文件的实际字节数。
  `contentType` 取清单的安全媒体类型，缺省、为空或不符合安全格式时，Android 使用
  `application/vnd.android.package-archive`，Windows 使用 `application/octet-stream`。
- 未上架、清单损坏、路径越界、文件不可读或缺失时，查询仍返回 `200`，该平台对象仅含
  `{"available":false,"platform":"android"}` 或对应的 Windows 结果。另一平台照常返回。
  下载返回 `404`，GET 错误体为 `{"error":"release_not_found"}`。响应不暴露本地路径。

#### 下载行为

两端的下载地址都支持 `GET` 和 `HEAD`。成功时均返回 `200` 和下列响应头。GET 从打开的文件流式传输，
HEAD 无响应体。查询也设置 `Cache-Control: no-store`。

| 响应头 | 值 |
| --- | --- |
| `Content-Type` | 平台对象的 `contentType` |
| `Content-Disposition` | `attachment; filename="<fileName>"` |
| `Content-Length` | 实际字节数 `stat.size` |
| `ETag` | `"<sha256>"`，保留双引号 |
| `X-Release-Version` | `version` |
| `X-Release-Sha256` | `sha256` |
| `Cache-Control` | `no-store` |

发布方应先放置完整的版本文件，再原子替换清单。服务端验证清单摘要格式，直接使用清单中的摘要，
查询和 HEAD 不读取整个安装包。客户端应核对下载的实际长度与 SHA-256，遇到中断、截断或摘要不符时丢弃文件。
若发送响应头后读取失败，服务端关闭传输，不追加 JSON 错误体。

`npm.cmd run contract:api` 和 `npm.cmd run contract:mobile` 使用隔离临时目录、合成文件及本机 HTTP
验证双平台查询、鉴权、GET/HEAD、错误降级、链接越界与传输中断。

### `GET /api/reviews/daily`

例如 `GET /api/reviews/daily?date=2027-03-02&limit=20&captureOffset=0&proposalOffset=0`。
默认取 `PERSONA_TIME_ZONE` 今天的半开自然日，非法日期返回 `400`。两个列表独立分页，
`limit` 默认 20、最大 100。示例为空日的 `200` 响应。

```json
{
  "date": "2027-03-02",
  "timeZone": "Asia/Shanghai",
  "captures": { "items": [], "total": 0, "limit": 20, "offset": 0 },
  "dailySummary": null,
  "pendingProposals": { "items": [], "total": 0, "limit": 20, "offset": 0 }
}
```

随手记复用 `POST /api/captures` 与 Telegram 命令。提案按来源输入日和当前 pending 状态筛选，每项含真实 confidence、可安全展示的 sourceText 和已解码 proposedValue。
两组总数均在可见性过滤后计算。仅返回可安全展示的已有摘要，读取不生成、不归档。
`npm.cmd run contract:api` 通过隔离数据库、本地 HTTP、模拟厂商和事务故障注入验收这两个端点。

### Event Feed API

`GET /api/events` 按 Event 时间倒序返回隐私安全的 Event 投影（projection）。可选查询参数为 `source=telegram|system|web`、`type`、`q`、`since`、`before`、`limit` 和 `offset`。

```ts
{
  items: Array<{
    id: string,
    source: "telegram" | "system" | "web",
    type: string,
    timestamp: string,
    createdAt: string,
    preview: string,
    purpose: string | null,
    visibility: string | null
  }>,
  events: EventFeedRecord[],
  limit: number,
  offset: number
}
```

`events` 是 `items` 的兼容别名。`GET /api/events/:id` 返回 `{ event: EventFeedRecord }`，当 Event 不存在时返回 `404`。无效的 source、type 或时间范围返回 `400`；分页会被规范化为非负 offset 和 1 到 100 之间的 limit。

Feed 永远不会返回原始 `payload` 或 `metadata`。Telegram 的 `chat_id`、`user_id` 和 `message_id` 值既不暴露也不可搜索。搜索仅限于有限的用户可读 `text`、`summary` 和 `reason` 字段。具有显式非 `user` visibility 的 Event 在 feed 中仍可分类，但其 preview 为空且内容不参与搜索。

### Conversation History API

`GET /api/conversations` 按输入时间倒序返回持久化的用户/Companion 轮次。可选查询参数为 `source=web|telegram`、`status=pending|running|succeeded|failed`、`q`、`since`、`before`、`limit` 和 `offset`。

```ts
{
  items: Array<{
    id: string,
    sourceEventId: string,
    replyEventId: string | null,
    source: "web" | "telegram",
    status: "pending" | "running" | "succeeded" | "failed",
    errorCode: "companion_error" | "reply_error" | "state_error" | "interrupted" | null,
    userText: string | null,
    assistantText: string | null,
    timestamp: string,
    replyTimestamp: string | null,
    createdAt: string,
    updatedAt: string
  }>,
  limit: number,
  offset: number
}
```

`GET /api/conversations/:id` 按 Conversation 任务 id 返回 `{ conversation }`，否则返回 `404`。无效的 source、status 或时间范围返回 `400`；分页被规范化为非负 offset 和 1 到 100 之间的 limit。每个返回的文本字段限制为 16,000 个字符。

该读模型将 Conversation 任务连接到其不可变的输入/回复 Event，但永远不会返回原始 payload 或 metadata。Telegram 标识符、Web 页面上下文、评估标签和重试元数据既不暴露也不可搜索。格式错误或显式非 `user` 的 Event 内容以 `null` 返回，且不参与搜索。失败的轮次通过有限的状态和错误码保持可见，以便 UI 无需 provider 细节即可解释缺失的回复。

### `POST /api/daily-summaries`

生成或刷新一份 Daily Note。日期在 `PERSONA_TIME_ZONE` 中解释；省略时默认为该时区的当前日期。

```ts
{ date?: "YYYY-MM-DD" }
```

成功响应 `200`:

```ts
{
  note: {
    id: string,
    date: string,
    summary: string,
    highlights: string[],
    topicDistribution: Record<string, number>,
    sourceEventId: string,
    archivePath: string | null,
    archiveEventId: string | null,
    archivedAt: string | null,
    finalizedAt: string | null,
    createdAt: string,
    updatedAt: string
  },
  summaryEventId: string,
  eventCount: number
}
```

生成只读取该本地日期内受限的用户/Companion 事件窗口。它以原子方式追加一个 `system/summary_ready` Event，并对唯一的 Daily Note 执行 upsert。刷新日期会保留 Note id 并追加一条新的审计 Event。手动生成时 `finalizedAt` 为空。运行时调度器会在其配置的关闭时间之后将上一本地日期定稿（finalize）。

### `GET /api/daily-summaries`

按日期倒序返回 `{ items: DailyNote[] }`。可选查询参数为 `limit` 和 `offset`。

### `GET /api/daily-summaries/:date`

对精确的 `YYYY-MM-DD` 日期返回 `{ note: DailyNote }`，当没有 Daily Note 存在时返回 `404`。

### `POST /api/daily-summaries/:date/archive`

将现有的 Daily Note 归档到配置的 Obsidian vault。发送一个空的 JSON 对象并带上 `Content-Type: application/json`:

```ts
{}
```

成功响应 `200`:

```ts
{
  note: DailyNote,
  archiveEventId: string,
  relativePath: string,
  status: "created" | "updated" | "unchanged"
}
```

该操作只写入 Persona 管理的 Markdown 块，保留该块之外的内容，追加一个 `system/daily_note_exported` 审计 Event，然后在 Daily Note 投影上记录相对路径和审计 Event id。同名但没有唯一受管块的文件返回 `409`，且永远不会被覆盖。缺失、不可访问或不安全的 vault 返回 `503`。

### `POST /api/archives/obsidian/snapshot`

将当前受管（governed）的 Persona 投影导出到 `<PERSONA_OBSIDIAN_SNAPSHOT_DIR>/Persona OS.md`。发送一个空的 JSON 对象并带上 `Content-Type: application/json`。

```ts
{
  snapshotEventId: string,
  relativePath: string,
  status: "created" | "updated" | "unchanged",
  exportedAt: string,
  dataUpdatedThrough: string | null,
  counts: {
    profile: number,
    topics: number,
    timeline: number,
    projects: number
  },
  truncated: {
    profile: boolean,
    topics: boolean,
    timeline: boolean,
    projects: boolean
  }
}
```

确定性的受管块包含活跃的 Profile/Topic 行、Timeline 和 Projects，每个类别最多 500 条记录。被抑制/归档的 Memory 和 Memory 提案保持排除。成功的请求追加一个 `system/persona_snapshot_exported` 审计 Event，其中只包含路径、状态、计数和截断标志。该 Event 永远不会重复 Memory 文本。

受管块之外的用户 Markdown 会被保留。投影数据相同时返回 `unchanged`；同名文件但没有任何有效受管块时返回 `409`。缺失、不可访问或不安全的 Vault 配置返回 `503`，且不产生审计 Event。

错误响应:

```ts
{ error: "invalid json" }      // 400
{ error: "json object required" } // 400
{ error: "text is required" }  // 400
{ error: "request body too large" } // 413
{ error: "content-type must be application/json" } // 415
{
  reply: string,
  error: "processing failed"
}                              // 500
```

### `GET /api/status`

此只读接口保留原字段，增加五组运行信号。即使依赖未就绪，状态摘要仍返回 `200`。接入仍沿用原有网关和来源限制，存活检查使用 `/health`，就绪检查使用 `/ready`。

```ts
type Scheduler = {
  configuredEnabled: boolean | null
  enabled: boolean
  status: "disabled" | "idle" | "running" | "failed" | "stopped"
  lastRun: { date: string, status: "running" | "succeeded" | "failed" } | null
}
type Queue = { pending: number | null, failed: number | null }

{
  status: "ok" | "degraded" | "not_ready",
  ready: boolean,
  components: RuntimeComponents,
  runtime: { apiListening: boolean, timeZone: string | null, sqliteConnected: boolean },
  llm: { provider: "deepseek" | "hermes" | "mock" | "unsupported", model: string | null, ready: boolean },
  telegram: {
    configured: boolean, enabled: boolean, running: boolean,
    status: "disabled" | "starting" | "running" | "failed" | "stopped"
  },
  schedulers: { dailySummary: Scheduler, personaSnapshot: Scheduler },
  queues: { background: Queue, analysis: Queue, conversation: Queue },
  uptime: number,
  events_today: number,
  background_tasks: {
    pending: number
  },
  analysis_jobs: {
    pending: number,
    running: number,
    succeeded: number,
    failed: number
  },
  conversation_jobs: {
    pending: number,
    running: number,
    succeeded: number,
    failed: number
  },
  memory: {
    topics: number,
    profile: number,
    timelineEvents: number,
    pendingProposals: number
  },
  todos: {
    open: number,
    waiting: number,
    done: number,
    cancelled: number,
    overdue: number,
    dueToday: number
  },
  projects: {
    active: number,
    paused: number,
    done: number,
    archived: number
  },
  captures: {
    notes: number,
    ideas: number,
    journals: number
  },
  working_state: {
    mode: "S1",
    hasCurrentProject: boolean,
    activeTopicCount: number,
    currentQuestionCount: number
  },
  recent_events: Array<{
    id: string,
    source: string,
    type: string,
    timestamp: string,
    preview: string
  }>
}
```

| 字段 | 读数口径 |
| --- | --- |
| `runtime` | `apiListening` 取处理请求的 HTTP Server 的监听状态。`timeZone` 是服务端使用的规范化时区，无法解析时为 `null`。`sqliteConnected` 表示能查询 SQLite 系统表。缺少业务表时它仍可为真，此时 `components.database.status` 为 `failed`。 |
| `llm` | 服务端默认 Companion 配置。DeepSeek 取 `LLM_MODEL`，Hermes 取 `HERMES_MODEL`，本地模拟返回 `mock`。未知 provider 归为 `unsupported`，无法安全展示的模型名为 `null`。`ready` 与 `components.llm.status === "ok"` 一致，只验证本地配置，不访问厂商或推断网络可用性。单次聊天覆盖和独立 Analysis 配置不参与。 |
| `telegram` | `configured` 表示有效配置对象中存在 Token，不能证明认证成功。`enabled` 表示本轮已启用轮询，含启动中和启动失败，禁用或停止为假。`running` 仅在收到轮询启动回调且状态仍为 `running` 时为真。无远端心跳探测。 |
| `schedulers.dailySummary`、`schedulers.personaSnapshot` | `configuredEnabled` 是配置开关，无法解析为 `null`。`enabled` 反映本进程启动选项，`disabled` 和 `stopped` 为假。`status` 来自运行中的调度器。`lastRun` 读取已开始的自动任务，按开始时间倒序，同秒按目标日倒序。`date` 是总结的本地日期或快照计划日，格式为 `YYYY-MM-DD`。无可识别记录或读取失败为 `null`。停止调度仍保留历史，手动执行不计入。 |
| `queues.background`、`queues.analysis`、`queues.conversation` | 各自持久化任务中的当前行数。`pending` 对后台任务取 `queued`（含延迟重试），另两类取 `pending`，均排除运行中任务。`failed` 只统计当前失败行。读取失败时该队列两项为 `null`，正常空队列为零。旧 `background_tasks.pending` 仍合计排队、运行中和其他内存任务。 |

`components` 保留原组件状态、调度日期、下次运行时间、失败次数和累计计数。可选组件失败可使整体状态变为 `degraded`，核心就绪仍由 SQLite 和 LLM 配置决定。旧计数保留数值回退，判断队列是否可读请使用 `queues`。

状态摘要的 `recent_events[].preview` 保留字符串字段并固定为空，事件正文按原有权限从 Event Feed 读取。状态和探针响应均不回显密钥、Token、Telegram 标识、私有路径、厂商输出和原始异常。

### Orca 快照

`/api/orca/snapshot` 只缓存 Orca 层级 2 的展示摘要。`initializeDb()` 在新旧 SQLite 库上执行 `schema.sql`，按需创建 `orca_snapshot` 表，首次为空。每次成功接收用一条 UPSERT 原子替换 `id = 1` 的 `payload_json`、`generated_at`、`received_at`、`source_host`。按成功写入顺序保留一份，不对 `generatedAt` 排序。失败时保留原行。读写都不触发业务动作，不写 Event、Memory 或 Profile。

#### 本机脚本推送

在本机运行的脚本可直连 `POST /api/orca/snapshot`，也可通过受保护的反向代理推送到 NAS 上的后端。带 `Origin` 的推送一律返回 `403`，工作台也不能推送。远程部署沿用现有 HTTPS 和网关鉴权边界，禁止将 Persona API 端口直接暴露到公网。

代理须透传 `Authorization`。例如通过 Cloudflare Access 时，脚本可按网关要求另带 `CF-Access-Client-Id` 和 `CF-Access-Client-Secret`。后端不依赖对端 IP，也不要求或信任 `Forwarded`、`X-Forwarded-For` 等转发头或 Cloudflare 头来鉴权。直连和代理请求都必须通过相同的 Bearer 校验。

在后端和脚本中设置同一份私有随机 `ORCA_SYNC_TOKEN`，至少 16 个 UTF-8 字节，不能含空白、控制字符或示例占位符。建议使用可直接写入请求头的随机 ASCII 串。后端启动时读取配置，脚本仅通过 `Authorization: Bearer <token>` 发送。不要放进 URL、请求体、前端配置或日志。来源检查后先鉴权，令牌等长时使用 `crypto.timingSafeEqual` 比较字节，再读取 `Content-Type: application/json` 的请求体。请求体最多 64 KiB（65,536 字节，含空白）。

`OrcaSnapshotPayload` 的完整示例如下。

```json
{
  "schemaVersion": 1,
  "generatedAt": "2026-12-17T21:50:00.000Z",
  "sourceHost": "local-pc",
  "summary": {
    "botsTotal": 8, "itemsOpen": 2, "needsYou": 1, "inProgress": 0,
    "waiting": 1, "planned": 1, "activeWorkers": 1
  },
  "bots": [
    {"name": "架构师", "agent": "antigravity", "paused": false, "openItems": 2, "needsYou": 1, "activeWorkers": 0}
  ],
  "items": [
    {"number": 6, "botName": "架构师", "title": "Sprint 1 统筹：...", "status": "needs_you", "needsDecision": true, "updatedAt": "2026-12-17T21:28:39.000Z"}
  ]
}
```

- 每层对象均由 Zod 严格校验。示例字段全部必填，禁止任何额外字段，包括 `description`、对话正文和客户端 `receivedAt`。
- `schemaVersion` 固定为数字 `1`。`generatedAt` 和 `updatedAt` 为有效的 ISO 8601 日期时间，带 `Z` 或时区偏移。全部计数和 `number` 为非负安全整数，`paused`、`needsDecision` 为布尔值。
- `bots` 最多 50 条，`items` 最多 100 条，均可为空。`status` 仅允许 `needs_you`、`in_progress`、`waiting`、`planned`。`summary` 由上游统计，可与截断后的数组长度、状态小计不同。
- `sourceHost`、`name`、`agent`、`botName` 最多 64 个 Unicode 码点，`title` 最多 160 个。均须单行且不能全为空白，支持中文。上游必须使用安全的主机别名、名称和标题，移除对话、路径、账号、凭据和其他私人内容。后端拒收常见本机路径、密钥格式、令牌赋值和已配置的密钥值，无法识别所有自然语言隐私、任意编码或拆分的秘密。

成功返回 `200`，其中 `receivedAt` 是服务端 UTC 时间，`summary` 为通过校验的摘要对象。

```json
{
  "ok": true,
  "receivedAt": "2026-12-17T21:50:02.000Z",
  "summary": {
    "botsTotal": 8, "itemsOpen": 2, "needsYou": 1, "inProgress": 0,
    "waiting": 1, "planned": 1, "activeWorkers": 1
  }
}
```

| HTTP | 失败原因 |
| --- | --- |
| `503` | 同步令牌缺失或无效，返回 `{"error":"orca_sync_disabled"}`，不影响服务启动 |
| `401` | 缺少、重复或错误的 Bearer 凭据，返回 `{"error":"unauthorized"}` |
| `415` / `413` | 非 JSON 媒体类型或请求体超限 |
| `400` | 非法 JSON、非对象、字段不合约或包含可识别的敏感内容 |
| `500` | 存储失败或读取时数据校验失败，仅返回 `{"error":"internal error"}` |

#### 工作台读取

`GET /api/orca/snapshot` 沿用工作台网关和同源访问边界，无需同步令牌。请求未带 `Origin` 时可读取，带此头时须精确匹配 `PERSONA_ALLOWED_ORIGINS`，否则返回 `403`。来源限制无法替代网关鉴权。两个接口均设置 `Cache-Control: no-store`。服务端对已存快照和接收时间重新校验，响应不包含令牌、环境变量、未校验的字段或原始错误。

`200` 响应形状如下。

```ts
{
  configured: boolean,
  stale: boolean,
  staleAfterSeconds: number,
  receivedAt: string | null,
  snapshot: OrcaSnapshotPayload | null
}
```

`configured` 仅表示写入令牌配置有效，停用同步后仍可读取已保存的合法快照。空库时 `receivedAt`、`snapshot` 均为 `null`，`stale` 为 `false`。有数据时按服务端时间计算，`当前毫秒时间 − receivedAt 毫秒时间 >= staleAfterSeconds × 1000` 即过期。达到边界即为 `true`，仍返回快照。上游的 `generatedAt` 不影响过期判定。`ORCA_SNAPSHOT_STALE_SECONDS` 接受无前导零的十进制正整数，换算为毫秒须为安全整数，缺省或非法均回退到 900 秒。

`npm.cmd run contract:db-schema` 检查新旧库、单行约束和重复初始化。`npm.cmd run contract:api` 通过隔离临时库、本地 HTTP 与虚构数据验证直连和模拟代理推送、来源、鉴权、字段与字节边界、脱敏、覆盖、失败保留及过期判定。两项均已纳入 `npm.cmd run verify:local`。

### Capture API

Capture 是不可变的 `note`、`idea` 或 `journal` Event。它没有可编辑的投影，也从不产生 Companion 回复。

`POST /api/captures` 接受 Web 输入:

```ts
// request
{
  type: "note" | "idea" | "journal",
  text: string,
  requestId?: string
}

// response 202 for a new Capture; 200 for an idempotent replay
{
  duplicate: boolean,
  capture: {
    id: string,
    source: "web" | "telegram",
    type: "note" | "idea" | "journal",
    text: string,
    timestamp: string,
    createdAt: string,
    analysis: {
      jobId: string,
      status: "pending" | "running" | "succeeded" | "failed",
      errorCode: string | null
    }
  }
}
```

`Idempotency-Key` 可以替代 `requestId`；两者同时提供时必须一致。使用已更改类型或文本的键返回 `409`。源 Event 和待处理的 Analysis 任务以原子方式提交。Analysis 在没有 Conversation 任务或 `companion_reply` 的情况下运行，成功的 Memory 写入保留 Capture Event 作为溯源（provenance）。失败的任务使用现有的 Analysis 重试 API。

`GET /api/captures` 返回 `{ items, limit, offset }`。可选查询参数为 `type=note|idea|journal|all`、`source=web|telegram|all`、`q`、`limit` 和 `offset`。`GET /api/captures/:id` 返回单个 Capture 或 `404`。这些读模型从不暴露原始 Event payload、Telegram chat/user/message 标识符、提示词或 provider 输出。

Telegram 的 `/n`/`/note`、`/i`/`/idea` 和 `/j`/`/journal` 复用这条无回复的 Analysis 路径。Todo 和 Project 命令不这么做。

### Working State API

`GET /api/working-state` 返回持久化的单例（singleton）:

```ts
{
  workingState: {
    id: "primary",
    current_project_id: string | null,
    active_topics: string[],
    current_questions: string[],
    mode: "S1",
    state_event_id: string | null,
    state_reason: string,
    updated_at: string
  }
}
```

`POST /api/working-state` 应用部分更新，且必须提供 reason:

```ts
// request; at least one state field is required
{
  currentProjectId?: string | null,
  activeTopics?: string[],
  currentQuestions?: string[],
  mode?: "S1",
  reason: string
}

// response 200
{ eventId: string, workingState: WorkingState }
```

所选 Project 必须处于 active 或 paused 状态。Project 不存在返回 `404`；终态（terminal）Project 和未变化的值返回 `409`。S2/S3/S4 被有意禁用，返回 `400`。被接受的变更追加 `working_state_updated` 并以原子方式更新单例。

Working State 以 Project 名称、主题标签、问题和 S1 模式进入受限的私有 Companion 和 Analysis 上下文，绝不包含内部 id。它保持在 Profile、长期 Memory 和 `memory_search` 之外。

### Project 生命周期 API

Project 是用户管理的 Workspace 实体，在 Persona 内部由一个不可变的创建 Event 加上一个可变的运行时投影表示。它是工作上下文，不是自动推断的 Memory 记录。

`POST /api/projects` 创建一个活跃 Project:

```ts
// request
{ name: string, summary?: string, topics?: string[] }

// response 201
{ eventId: string, project: Project }
```

`GET /api/projects` 与 `GET /api/todos` 均返回 `{ items, total, limit, offset }`。`items` 是当前页，`total` 是同时满足全部筛选条件的总条数，即使页为空也保留。原有调用可继续只读 `items`。默认 `limit=20`、`offset=0`，数值向下取整，页长限制在 1 到 100，偏移量从零开始且不小于零。未提供或非有限值使用默认值。省略状态或使用 `status=all` 查询全部状态。

例如 `GET /api/projects?status=active&limit=100&offset=0` 返回 100 行且 `total=101` 时，保留筛选条件并使用 `offset=100` 取余下 1 行。每页的条目和总数在同一事务读取。跨请求遇到新增、删除或状态变化时，应从头刷新。

项目支持 `status=active|paused|done|archived|all` 和 `topic`（SQLite NOCASE 整个标签匹配）。依次按上述四个状态、更新时间降序、名称升序、ID 升序排列。`GET /api/projects/:id` 返回单个 Project。名称不区分大小写地唯一。

`POST /api/projects/:id/details` 更改名称、摘要或主题，并要求人工填写 reason。`POST /api/projects/:id/state` 接受 `active`、`paused`、`done` 或 `archived` 以及 reason。完成或归档带有未完成（open 或 waiting）关联 Todo 的 Project 返回 `409`；done/archived Project 只能回到 `active`。被接受的变更在与投影更新相同的事务中追加 `project_details_updated`、`project_paused`、`project_completed`、`project_archived` 或 `project_reactivated` Event。

完成或归档当前的 Working State Project，还会在同一事务中追加 `working_state_project_cleared` 并清除 `current_project_id`。此时响应中包含 `workingStateEventId`；无关的 Project 转换则省略它。

Telegram 的 `/p` 和 `/project` 通过相同的幂等 Event 边界创建 Project。运行时启动在恢复 Todo 投影之前，从有效的历史 Project Event 中恢复缺失的投影。只有活跃 Project 的名称、摘要和主题标签进入受限的私有 Prompt 上下文；id 和非活跃 Project 被排除。

### Todo 生命周期 API

Todo 是用户管理的 Workspace 实体，不是 Memory 投影。创建由一个不可变的 `todo` Event 和一行可变的 `todos` 表示。两次写入（包括从 Telegram 收到的 Todo 命令）在一个事务中提交。

`POST /api/todos` 创建一个 Todo:

```ts
// request
{ title: string, dueDate?: "YYYY-MM-DD" | null, projectId?: string | null }

// response 201
{ eventId: string, todo: Todo }
```

`GET /api/todos` 返回 `{ items, total, limit, offset }`，分页规则同项目。可选查询参数为 `status=open|waiting|done|cancelled|all`、`projectId`、`dueBefore=YYYY-MM-DD`、`dueAfter=YYYY-MM-DD`、`limit` 和 `offset`。日期筛选包含边界并排除无截止日的行动。依次按上述四个状态、截止日升序（空值排末尾）、创建时间降序、ID 升序排列。`GET /api/todos/:id` 返回单个 Todo 或 `404`。

`POST /api/todos/:id/state` 应用必须提供 reason 的状态转换:

```ts
// request
{ status: "open" | "waiting" | "done" | "cancelled", reason: string }

// response 200
{ eventId: string, todo: Todo }
```

允许的转换为 `open -> waiting|done|cancelled`、`waiting -> open|done|cancelled` 和 `done|cancelled -> open`。等待状态不是终态；进入等待时必须提供等待对象/条件作为变更原因，恢复时同样需要原因。重复当前状态或非法转换返回 `409`。每个被接受的转换都会在更新投影之前，于同一事务中追加对应审计事件：`todo_waiting`、`todo_waiting_cleared`、`todo_completed`、`todo_cancelled` 或 `todo_reopened`。等待中行动不进入 Companion 的待办上下文，也会阻止其关联项目被完成或归档。

标题规范化后最多 500 个 UTF-16 代码单元，`reason` 去除首尾空白后须为 1 到 500 个代码单元。合法长标题在完成、取消、重新打开、恢复、关联或解除关联时完整保留。仅当超长原因精确匹配工作台根据当前标题及目标状态或项目生成的模板时，后端去掉重复标题并保存简短原因。例如完成操作可保存为“工作台将行动调整为已完成”。用户填写的等待原因始终按原规则校验，空值、超限原因或超限标题返回 `400`。

状态和项目变更原因分别写入对应审计 Event 与投影的 `state_reason`、`project_reason`。更换项目不会覆盖等待原因。运行状态只属于 Persona API/SQLite，不会写入 Obsidian 同步 JSON。

`POST /api/todos/:id/project` 用 `{ projectId: string | null, reason: string }` 分配或取消分配 Todo。开放的 Todo 只能属于 active 或 paused Project。在 done/archived Project 中重新打开 Todo，或在那里创建新的开放 Todo，都会返回 `409`。关联的 Todo Prompt 上下文使用 Project 名称，绝不使用其内部 id。

Telegram 的 `/t` 和 `/todo` 命令使用相同的投影路径，并在重新投递时保持幂等。有效的 `@YYYY-MM-DD` 后缀标记成为截止日期，例如 `/todo submit report @2026-08-01`；无效的日期后缀保留在标题中。

只有开放的 Todo 进入私有 Companion 和 Analysis 上下文。受限上下文包含标题和可选的截止日期，绝不包含内部 id。已完成和已取消的 Todo 被排除。这种上下文使用不会使 Todo 成为长期 Memory 或其搜索索引的一部分。

### `GET /api/conversation-jobs`

返回隐私安全的 Companion 执行状态。可选查询参数为 `status`、`limit` 和 `offset`；status 为 `pending`、`running`、`succeeded` 或 `failed`。

```ts
{
  items: Array<{
    id: string,
    sourceEventId: string,
    status: "pending" | "running" | "succeeded" | "failed",
    attemptCount: number,
    errorCode: "companion_error" | "reply_error" | "state_error" | "interrupted" | null,
    replyEventId: string | null,
    retryEventId: string | null,
    createdAt: string,
    startedAt: string | null,
    finishedAt: string | null,
    updatedAt: string
  }>,
  limit: number,
  offset: number
}
```

### `POST /api/conversation-jobs/:id/retry`

同步重试一个失败的任务，并在新尝试之前追加一个 `conversation_retry_requested` 审计 Event。以 JSON 形式发送 `{}`。成功时返回任务、重试 Event id、存储的回复、输入 Event id 和回复 Event id。任务不存在返回 `404`；非失败任务返回 `409`。
Web 重试成功也返回仍可确认的草稿和已加入待办的最新卡片。设备会话不能通过该工作台入口重试，返回 `404`。原设备可向 Mobile 聊天接口重发原键和内容。

Conversation 任务从不存储提示词、回复文本、provider 输出或原始错误。回复文本保留在受管的 `companion_reply` Event 中。启动时会将中断的 pending/running 任务标记为失败，并带有受限的 `interrupted` 代码，以便可以显式恢复。

## 自动 Daily Summary

完整的 Persona 运行时会在 `PERSONA_DAILY_SUMMARY_TIME`（默认 `00:05`）自动关闭上一个本地日期，前提是 `PERSONA_DAILY_SUMMARY_ENABLED` 为 true。它生成并定稿笔记，然后在配置了 Obsidian vault 时将其归档。已定稿的笔记不会再次生成。如果生成成功但归档失败，重试会从归档步骤恢复，不再进行模型调用。运行状态按本地日期持久化；启动时恢复中断的尝试，并优先处理最早的未完成日期。失败使用有界的指数退避（exponential backoff），优雅关闭会取消未来的定时器，同时排空（drain）当前任务。未完成的运行会在重启后采用当前的 Obsidian 归档设置，因此禁用可选集成可以解除之前的归档失败。

### `GET /api/analysis-jobs`

仅 Web 返回两张队列合并后的 Analysis 执行状态，聊天 queued 映射成 pending。保留存量任务的 max_attempts。重启后由租约回收聊天任务，Capture 中断转 failed 并标记 interrupted，可手动重试。新任务首次尝试后最多重试三次，依次退避 1、2、4 秒。列表按状态过滤后分页，不包含源文本或 provider 输出。可选查询参数为 `status`、`limit` 和 `offset`；status 为 `pending`、`running`、`succeeded` 或 `failed` 之一。

```ts
{
  items: Array<{
    id: string,
    sourceEventId: string,
    status: "pending" | "running" | "succeeded" | "failed",
    attemptCount: number,
    errorCode: "analysis_error" | "memory_error" | "interrupted" | null,
    retryEventId: string | null,
    createdAt: string,
    startedAt: string | null,
    finishedAt: string | null,
    updatedAt: string
  }>,
  limit: number,
  offset: number
}
```

### `POST /api/analysis-jobs/:id/retry`

通过原队列重试一个失败的 Analysis 任务。聊天重新排队时 attempts 归零，Capture 保留累计次数。以 JSON 形式发送 `{}`。响应为 `202`，包含 `{ job, retryEventId }`；模型调用和 Memory 提交保持异步。请求首先追加一个 `analysis_retry_requested` 审计 Event。任务不存在返回 `404`，而 pending、running 或 succeeded 任务返回 `409`。

成功的 Memory 投影写入和任务的 `succeeded` 转换以原子方式提交。重试永远不会重新应用已成功的任务，且较旧的源 Event 不能覆盖溯源 Event 更新的 Profile 状态。

双端共享的请求、响应、默认值、字段约束、错误和示例详见[多级记忆接口](memory-v2.md)。新增 POST 包括 /memory/profile、/memory/profile/pin、/memory/topics、/memory/topics/pin、/memory/timeline 和 /memory/timeline/state。下列列表均在返回 total 和分页之前应用可见性过滤。

### `GET /api/memory`

面向可信 Workspace/调试面板的只读 Memory 概览。查询参数:

```ts
{
  topicLimit?: number,
  profileLimit?: number,
  timelineLimit?: number
}
```

响应 `200`:

```ts
{
  stats: {
    topics: number,
    profile: number,
    timelineEvents: number,
    pendingProposals: number
  },
  topics: TopicRow[],
  profile: ProfileRow[],
  timelineEvents: TimelineEventRow[]
}
```

### `GET /api/memory/topics`

查询参数:

```ts
{
  limit?: number,
  offset?: number,
  name?: string,
  state?: "active" | "archived" | "suppressed" | "all"
}
```

响应 `200`:

```ts
{
  items: TopicRow[],
  total: number,
  limit: number,
  offset: number
}
```

### `GET /api/memory/profile`

查询参数:

```ts
{
  limit?: number,
  offset?: number,
  key?: string,
  state?: "active" | "archived" | "suppressed" | "all"
}
```

响应 `200`:

```ts
{
  items: ProfileRow[],
  total: number,
  limit: number,
  offset: number
}
```

`ProfileRow.value` 作为存储的 JSON 字符串返回。解析和编辑是未来 UI/view-model 的关注点。

### `GET /api/memory/timeline`

查询参数:

```ts
{
  limit?: number,
  offset?: number,
  state?: "active" | "archived" | "suppressed" | "all",
  type?: "insight" | "shift" | "milestone",
  date?: string,
  sourceEventId?: string
}
```

响应 `200`:

```ts
{
  items: TimelineEventRow[],
  total: number,
  limit: number,
  offset: number
}
```

### `GET /api/memory/sources`

响应 `200`:

```ts
{
  profileWithSource: number,
  profileMissingSource: number,
  timelineWithSource: number,
  timelineMissingSource: number
}
```

### `GET /api/memory/search`

使用精确子串和 FTS5/trigram 检索搜索受管的 Memory 投影。查询参数:

```ts
{
  q: string,       // required, 1-500 characters
  offset?: number,
  state?: "active" | "archived" | "suppressed" | "all",
  limit?: number   // default 10, maximum 50
}
```

响应 `200`:

```ts
{
  items: Array<{
    entityType: "profile" | "topic" | "timeline" | "daily_note",
    entityId: string,
    title: string,
    text: string,
    sourceEventId: string | null,
    date: string | null,
    state: "active" | "archived" | "suppressed"
  }>,
  total: number,
  offset: number,
  limit: number
}
```

默认只返回活跃且可见的结果，可按状态查看归档与抑制项。待处理/已拒绝的提案不建立索引。缺失或过长的查询返回 `400`。

### `GET /api/memory/proposals`

列出冷却中的 Profile 候选，而不将其提升到 AI 上下文。

```ts
{
  status?: "pending" | "accepted" | "rejected",
  sourceEventId?: string,
  limit?: number,
  offset?: number
}
```

响应 `200`:

```ts
{
  items: MemoryProposalRow[],
  total: number,
  limit: number,
  offset: number
}
```

### `POST /api/memory/proposals/:id/review`

接受或拒绝一个待处理提案，恰好一次。

```ts
{
  decision: "accept" | "reject",
  reason?: string, // 默认「用户手动确认」
  key?: string,
  proposedValue?: unknown // 仅 accept 使用修订字段
}
```

成功响应 `200`:

```ts
{
  eventId: string,
  proposal: MemoryProposalRow,
  profile: ProfileRow | null
}
```

接受时返回写入的 Profile 行；拒绝时返回 `profile: null`。审查 Event、提案转换和可选的 Profile upsert 在一个事务中提交。无效输入返回 `400`，未知提案返回 `404`，提案已被审查后返回 `409`。

### `POST /api/memory/profile/corrections`

受管的 Profile 修正。它在更新 Profile 之前记录一个 Event。

请求:

```ts
{
  key: string,
  value: unknown,
  confidence?: number,
  pinned?: boolean,
  reason?: string
}
```

成功响应 `200`:

```ts
{
  eventId: string,
  profile: ProfileRow
}
```

错误响应:

```ts
{ error: "invalid json" }      // 400
{ error: "invalid memory fields" }   // 400
```

结果 Event 具有 `type = "memory_profile_correction"` 和 `metadata.purpose = "memory_governance"`。返回的 Profile 行必须满足 `source_event_id === eventId`。

### `POST /api/memory/profile/state`

受管的 Profile 投影状态转换。这会隐藏、归档或恢复 Profile 行，而不删除源 Event。

请求:

```ts
{
  id: string,
  state: "active" | "archived" | "suppressed",
  reason: string
}
```

成功响应 `200`:

```ts
{
  eventId: string,
  profile: ProfileRow
}
```

错误:

```ts
{ error: "invalid json" }      // 400
{ error: "id is required" }    // 400
{ error: "state is invalid" }  // 400
{ error: "reason is required" }// 400
{ error: "profile not found" } // 404
```

### `POST /api/memory/topics/state`

受管的 Topic 投影状态转换。这会隐藏、归档或恢复 Topic 投影行，而不删除源 Event。

请求和响应与 `POST /api/memory/profile/state` 一致，但成功响应体返回 `topic`。

### 共享行为

- API 绑定到 `127.0.0.1`，除非显式配置了 `API_HOST`。
- `OPTIONS` 只对已配置的 `PERSONA_ALLOWED_ORIGINS` 返回 `204`，对未知浏览器来源返回 `403`。
- 受信任浏览器的预检允许 `Content-Type` 和 `Idempotency-Key`。
- 未知路由返回 `404 { error: "not found" }`。
- POST 请求体必须是 JSON 对象，带 `Content-Type: application/json`，且不得超过 64 KiB。
- Telegram 重新投递仅确认（acknowledge-only），从不发送第二次回复；Web 回放恢复仅在存在幂等键时启用。
- Daily Note 归档写入被限制在配置的外部 Obsidian vault 中，拒绝未管理的同名文件而不是覆盖它们。
- Memory 列表限制由 Application 层规范化，上限为 100。
- Memory GET API 是只读的，不得变更 Events、Profile、Topics、Timeline 行或提案。
- `POST /api/memory/profile/corrections` 和提案审查是受管的 Application 写入路径，必须追加 Event。
- `POST /api/memory/profile/state` 和 `POST /api/memory/topics/state` 是受管的投影状态写入路径。它们在更改行状态之前追加治理 Event。Event 和投影更改以原子方式提交。
- 待处理或已拒绝的提案绝不进入 Profile 或 Companion 上下文。
- 搜索只能通过 Application/Memory API 读取派生索引。直接的 FTS 访问不是受支持的接口。

## 安全路径

- 从 `apps/persona/src/interface/api/server.ts` 导入 `createApiServer`、`startApiServer` 和 `stopApiServer`。
- 通过 `startApiServer({ port: 0 })` 绑定到端口 `0` 或测试专用端口。
- 调用 `GET /health` 验证进程存活。
- 调用 `GET /ready` 验证核心数据库和 LLM 配置就绪。
- 调用 `GET /api/events` 验证读侧路由。
- 用 `stopApiServer(server)` 或 `server.close()` 关闭返回的服务器。

## 主运行时边界

`apps/persona/src/main/index.ts` 在正常应用使用中默认仍然自动启动。只想导入主模块的冒烟测试可以设置:

```bash
PERSONA_MAIN_AUTOSTART=0
```

需要真实启动路径的测试可以调用 `startPersonaRuntime({ api: { port: 0 }, telegram: false })`，然后调用 `runtime.stop()`。

对于正常的本地 Workspace 使用，Companion 聊天面板期望 Application API 位于 `http://127.0.0.1:3001`，用 `GET /health` 检查状态，用 `POST /api/chat` 发送聊天消息。

## LLM 边界

`POST /api/chat` 调用对话流程。使用默认 LLM provider 时，这可能触及真实的 DeepSeek API。无真实 LLM 的冒烟测试可以选择以下方案之一:

- 不调用 `POST /api/chat`；只测试 `/health` 和 `/api/events`。
- 在调用 `/api/chat` 之前设置 `LLM_PROVIDER=mock`。

不要依赖缺失的 API 密钥来阻止真实的网络调用。显式的 mock provider 是更安全的测试契约。

## 当前命令

从仓库根目录运行完整的无真实 LLM HTTP 冒烟测试:

```bash
npm.cmd run smoke:api
```

该命令在 `127.0.0.1:3101` 启动 API，向 `/api/chat` 发帖，验证 mock 回复，等待异步 Memory patch，删除其冒烟测试行，然后关闭服务器。

运行更严格的 HTTP 契约测试:

```bash
npm.cmd run contract:api
npm.cmd run contract:runtime-health
```

契约测试在 `127.0.0.1:3103` 启动 API，验证 `/health`、`/ready`、`/api/chat` 的成功/错误路径、隐私安全的 Event Feed 列表/详情、过滤、搜索和分页、持久化 Conversation History 列表/详情、失败状态和隐私边界、不可用与成功的受管 Obsidian Snapshot 行为、`/api/status`、只读的 `/api/memory*` 路由、Capture 读写、Working State 和 Project/Todo 生命周期路由、`OPTIONS` 和 `404`，然后删除其冒烟测试行并关闭服务器。
`contract:api` 由 `application/api-contract.ts` 调用 `sprint-2-contract.ts` 的 `verifyChatActions` 和 `verifyDailyReview`，在本机模拟 Chat Completions，覆盖工具超时取消与独立主回复失败。无需单独启动脚本或接入真实模型。
同一命令通过 `application/profile-avatar-contract.ts` 在临时 SQLite 和本机 HTTP 服务上验证头像读写、原图字节与 ETag、预检与来源限制、分块及大小边界、拒写保护、重复初始化和备份读回。

运行聚焦的 Todo 生命周期、Telegram 投影、prompt 边界和事务回滚契约:

```bash
npm.cmd run contract:todos
```

运行聚焦的 Project 生命周期、Todo 关系、Telegram 投影、Prompt 边界、迁移和回滚契约:

```bash
npm.cmd run contract:projects
```

运行聚焦的持久化 Working State、Prompt 边界、Project 终态关联和回滚契约:

```bash
npm.cmd run contract:working-state
```

运行聚焦的不可变 Capture、Telegram/Web 幂等、无回复 Analysis、Memory 溯源、安全读模型和回滚契约:

```bash
npm.cmd run contract:captures
```

## 英语一与墨墨离线契约

在仓库根目录另跑 `node apps/persona/scripts/run-contract.mjs apps/persona/src/application/maimemo-contract.ts`。该专项独立于默认门禁。子进程使用临时 HOME、SQLite、假凭据和回环 HTTP，输出两端脱敏 JSON。验证 67 天、并发重跑、学习日统计、实际重叠、次日打卡、重初始化、设备配对、权限和慢上游下的概览。进度测试覆盖配置回退、环境优先、毫秒换算、并发、缓存过期、跨日、失败冷却、401/429/500、断连和超时（测试缩短至 250ms），不验证真实账号或上游可用性。

受保护 Web 管理入口 `POST /api/study/schedule/english1-2028` 要求 JSON `{"confirm":"english1-2028"}`。确认字段错误为 400，无有效 2028 计划英语一（key 为 english1 且未归档）为 409，空库允许初始化。设备管理写入被拒绝。并发两次实测返回 `{"inserted":315,"preserved":0,"conflicts":[]}` 和 `{"inserted":0,"preserved":315,"conflicts":[]}`。打卡后重跑仍保留 315 块。删除末块并用手动块占据实际窗口后重跑为 `{"inserted":0,"preserved":314,"conflicts":["english1-2028-2027-02-28-0030"]}`。
