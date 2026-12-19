# Persona Mobile API v1

Workspace 的设备管理和 Android 数据同步使用两组独立路由。开发时默认连接本机 Persona API，部署时路径前加网关前缀 `/persona-api`。

## Workspace 设备管理

这些路由沿用单用户工作台的访问边界。默认只监听本机。远端部署必须由 Cloudflare Access 或等价的上游认证保护管理路由，且不可直接暴露 Persona API 端口。服务端拒绝持有移动端 Bearer 的管理请求。浏览器来源检查不能代替用户认证。

| 路由 | 行为 |
| --- | --- |
| `POST /api/mobile/pairing-code` | 返回一次性 `code` 和 `expiresAt`，有效期 5 分钟 |
| `GET /api/mobile/devices` | 列出设备名称、平台、版本、时间与撤销状态，响应不含令牌或哈希 |
| `PATCH /api/mobile/devices/:id` | 提交 `{name}` 重命名，最多 80 字符 |
| `DELETE /api/mobile/devices/:id` | 撤销设备，同时使该设备的访问和刷新令牌失效 |

## Android 会话

以下路径均相对于 `/api/mobile/v1`。会话不读取浏览器 Cookie。移动端需要能访问这些路由的受信网络或符合部署要求的网关，设备令牌无法替代网关认证。

1. `POST /pair` 提交 `{code, name, appVersion}`。每个连接来源在 5 分钟内最多尝试 10 次。成功后返回 `deviceId`、`accessToken`、`accessExpiresAt`、`refreshToken` 和 `refreshExpiresAt`。
2. 数据接口使用 `Authorization: Bearer <accessToken>`。访问令牌有效期 15 分钟。
3. `POST /token/refresh` 通过 `{refreshToken}` 更新会话。刷新令牌有效期 90 天，轮换成功后前一对令牌均失效。客户端应串行刷新，并保存整体响应。
4. `POST /session/revoke` 使用访问令牌撤销本机。已过期、已使用或已撤销的凭据返回 401。

服务端只在 SQLite 持久化凭据的 SHA-256 哈希。一次性配对码的消费、设备创建与令牌签发在同一事务中完成。令牌轮换与撤销也分别在事务内执行。

## 数据接口

- `GET /bootstrap?from=YYYY-MM-DD&to=YYYY-MM-DD` 返回 `deviceId`、`calendar` 和最近的 `captures`。
- `GET /calendar?from=...&to=...` 返回 `events`、`tags` 和 `timeZone`。
- `POST /calendar/events`、`PATCH /calendar/events/:id`、`DELETE /calendar/events/:id` 复用 Calendar 应用服务。更新和删除须携带 `version`，冲突返回 409。
- `GET/POST /chat/conversations` 列出、搜索或创建个人会话，`PATCH/DELETE /chat/conversations/:conversationId` 改名、归档或恢复。
- `POST /chat` 获取 Companion 回复与待确认草稿。`GET /chat/sync` 按会话读取共享历史和变更。使用 `POST /chat/actions/:actionId/confirm` 或 `POST /chat/actions/:actionId/dismiss` 逐条处理。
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

以下示例使用缩写 ID，客户端实际请求须原样使用服务端返回的 ID。所有数据接口都要求有效的设备 Bearer，缺失、无效、过期或已撤销返回 `401`，发送 JSON 使用 `Content-Type: application/json`。服务端只从鉴权结果取得设备，忽略聊天请求里的 `page`、`deviceId` 和自定义模型配置。刷新令牌保留原设备范围，重新配对产生新范围。

指定会话发送示例为 `{"conversationId":"personal:fcf21813-1d40-4e11-8a36-cc86b5136181","text":"继续写周报","requestId":"weekly-1"}`。未知个人会话返回 `404 {"error":"conversation_not_found"}`，已归档返回 `409 {"error":"conversation_archived"}`，均不创建轮次。发送键按设备和个人会话隔离，重试沿用原会话、原键和原输入。旧移动请求中非个人命名空间的标识仍被忽略，不能选择 Telegram、工作台独立会话或冒充其他设备。

`POST /chat` 发送 `{"text":"帮我记录下周一晚上有社团大会","requestId":"club"}`。下例为上海时间 2027-03-01 星期一的 mock 响应，HTTP `200`。定时日程的时间戳可为 UTC 或带偏移的 RFC3339，界面按 `timeZone` 显示为 3 月 8 日 19:00–21:00。

```json
{
  "reply":"[mock companion] 帮我记录下周一晚上有社团大会",
  "eventId":"input1","replyEventId":"reply1","duplicate":false,
  "conversationJobId":"job1","conversationJobStatus":"succeeded",
  "conversationId":"personal:main","jobId":"job1","sourceEventId":"input1","syncSeq":41,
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

客户端只在用户核对并点击确认后，向 `POST /chat/actions/a1/confirm` 提交 `{"requestId":"confirm-club"}`。不传草稿、版本、设备或其他字段。成功返回 `200`。

```json
{"eventId":"audit1","kind":"calendar","targetId":"calendar1","duplicate":false}
```

- 聊天的 `requestId` 可选，建议每次新消息使用一个 UUID，网络重试保留原键。相同设备、键和内容回读原回复及仍待确认的草稿，换内容返回 `409`。确认必须在正文提供独立的 `requestId`。两者均为 1–128 位，首位 ASCII 字母或数字，其后允许 ASCII 字母、数字和 `._:-`。同时发送 `Idempotency-Key` 请求头时值须一致，格式或字段错误返回 `400`。
- 未确认不创建目标。确认响应的 `eventId` 是审计事件，`targetId` 是新日程、待办或待审记忆提案的 ID。记忆提案仍须在工作台另行审核，设备不能调用审核接口。
- `actionId` 与来源和设备绑定。其他设备、跨 Web 与移动端、未知动作均为 `404`，包括重复确认。带设备 Bearer 访问工作台管理或 Web 确认接口返回 `403`。待确认动作从回复起有效 24 小时，过期、业务冲突或本设备确认键已用于另一动作返回 `409`。同一动作重试只返回原结果和 `duplicate:true`，已成功的确认不受过期影响。

忽略一张仍待处理的卡，向 `POST /chat/actions/a1/dismiss` 仅发送 `{"requestId":"dismiss-club"}`。返回 `200`，只追加一次审计事件，不创建目标。

```json
{"actionId":"a1","status":"dismissed","eventId":"audit2","dismissedAt":"2027-02-28T16:10:00.000Z","duplicate":false}
```

确认与忽略共用本设备的动作键空间。重复忽略使用原键或未占用的新键，返回原时间和事件，`duplicate:true`。已确认再忽略、已忽略再确认、过期、键已绑定其他动作均返回 `409`。缺键、附加字段或键不匹配返回 `400`。对他端卡片操作或重放返回 `404`。无效凭据在处理正文前返回 `401`。

## 个人聊天同步

`GET /api/mobile/v1/chat/sync` 与工作台、Windows 桌面壳的 `GET /api/chat/sync` 结构相同。每个已配对设备都可按 ID 读取个人会话，包括已归档会话。每次请求使用本机 Bearer，响应设 `Cache-Control: no-store`。刷新令牌后沿用原设备，重新配对后应重新取首屏并刷新卡片权限。

双端发送和同步均默认 `personal:main`。同一会话跨端共享近期对话和 Hermes 会话，不同个人会话各自独立，全局 Persona 记忆、待办、日历和项目仍共享。主对话兼容旧库可见 Web 对话任务（旧工作台、移动设备、无会话 ID）。升级后工作台显式选择裸 UUID 或 `workspace:<UUID>` 的新轮次保持独立。Telegram、私密和非聊天记录不进入此接口。新发与重放均返回 `sourceEventId = eventId`、`jobId = conversationJobId`、`conversationId`、`replyEventId` 和当前 `syncSeq`。已落库的模型失败同样返回这些标识，`replyEventId:null`，原请求重试可恢复。

首屏示例 `GET /chat/sync?conversationId=personal:main&limit=30`。以下为另一设备的视角。

```json
{
  "turns":[{
    "jobId":"job1","sourceEventId":"input1","replyEventId":"reply1","clientRequestId":"club",
    "conversationId":"personal:main","syncSeq":41,"status":"succeeded",
    "createdAt":"2027-02-28T16:05:00.000Z","updatedAt":"2027-02-28T16:05:01.000Z",
    "origin":{"channel":"mobile","deviceId":"device1","label":"Android"},
    "userText":"帮我记录下周一晚上有社团大会","replyText":"[mock companion] 帮我记录下周一晚上有社团大会",
    "errorMessage":null,
    "actions":[{
      "actionId":"a1","kind":"calendar","status":"pending","canConfirm":false,"canDismiss":false,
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
- 卡片状态为 `pending | confirmed | dismissed | expired`，始终带完整 `draft`。只有原设备可处理自己的待处理卡，Web 卡只允许工作台操作。按服务端 `canConfirm`、`canDismiss` 分别控制按钮，终态都为 `false`。确认后可带 `confirmedAt` 与 `result:{"kind":"calendar","targetId":"calendar1"}`，忽略后带 `dismissedAt`。不适用的字段省略。过期由服务器结算，无新消息也能通过增量收到。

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

仓库根目录的 `npm.cmd run contract:mobile` 使用独立 SQLite 和本机临时端口，覆盖旧库迁移、配对、轮换、撤销、双设备与 Web 隔离、口述日程、确认回滚及待办读写。客户端对接还可参考 [HTTP 冒烟测试](api-smoke-test.md)。
