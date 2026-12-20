# Sprint 2 接口与示例

以下是已实现的 Persona 后端契约。工作台通过受保护的 Persona API 访问，沿用 Workspace `:5173`、私人内容站 `:5174`、公开 Blog `:5175`、Persona API `:3001` 的分层。移动端契约见 [Mobile v1](mobile-api-v1.md)。完整入口见 [HTTP 契约](api-smoke-test.md)。

## 顶部全局 Quick Capture

复用 `POST /api/captures`，例如 `{"type":"note","text":"整理会议笔记","requestId":"capture-01"}`。`type` 可选 `note`、`idea` 或 `journal`，由客户端默认选笔记。新请求返回 `202` 和 `capture.id`。同键同内容重试返回 `200`，同键改类型或内容返回 `409`。保存成功后即可清空输入。Telegram 白名单用户的 `/n`、`/i`、`/j` 命令经去重后走同一 Capture 流程。两端都先保存不可变 Event，后台分析，不产生 Companion 回复。复盘的采集项 `id` 即来源 Event ID。

## 对话建议

以 `npm.cmd run dev:backend:mock` 启动本地模拟后端，向 `POST /api/chat` 提交下列任一 `text`。示例使用初始日历标签。

| `text` | `kind` | `draft` |
| --- | --- | --- |
| `加待办：提交周报 @2027-03-01` | `todo` | `{"title":"提交周报","dueDate":"2027-03-01"}` |
| `安排日程：2027-03-02 项目复盘` | `calendar` | `{"title":"项目复盘","tagId":"personal","schedule":{"kind":"allDay","startDate":"2027-03-02","endDate":"2027-03-03"}}` |
| `记住偏好：回复简短` | `memoryProposal` | `{"key":"preference","proposedValue":"回复简短"}` |
| `今天过得怎么样` | 无 | `actions: []` |

请求示例

```json
{"text":"记住偏好：回复简短","requestId":"chat-pref-01"}
```

`200` 响应示例。使用实际返回的标识进行下一步。

```json
{
  "reply": "[mock companion] 记住偏好：回复简短",
  "eventId": "303ff991-690a-4d24-b8ba-253993b64115",
  "replyEventId": "0837f4bb-8278-4efe-a160-b91f1eaa2bda",
  "duplicate": false,
  "conversationJobId": "b528e99e-c232-460f-a27d-3c82b9b5db23",
  "conversationJobStatus": "succeeded",
  "conversationId": "personal:main",
  "jobId": "b528e99e-c232-460f-a27d-3c82b9b5db23",
  "sourceEventId": "303ff991-690a-4d24-b8ba-253993b64115",
  "syncSeq": 4,
  "actions": [{
    "actionId": "7d86a17b-6407-4d8f-b355-4638e71979ff",
    "sourceEventId": "303ff991-690a-4d24-b8ba-253993b64115",
    "kind": "memoryProposal",
    "draft": {"key":"preference","proposedValue":"回复简短"}
  }]
}
```

客户端可忽略 `actions`。待确认草稿返回上例四个字段，`sourceEventId` 指向原输入。服务端保存建议，绑定原输入和本次成功的 `system/companion_reply`。同键同内容重放聊天时沿用原回复和动作 ID，并返回已创建待办的当前卡片状态。用户选择忽略时，向 `POST /api/chat/actions/:actionId/dismiss` 提交 `{"requestId":"skip-01"}`，不写入业务目标。新增轮次标识、同步完整状态和权限见 [个人聊天同步](api-smoke-test.md#个人聊天同步)。

- `todo` 要求 `title`，可选 `dueDate`（真实日期）和 `projectId`（输入中明确给出且项目仍接受待办）。表中第一条自动创建开放待办。改为「记一下：提交周报 @2027-03-01」可测试待确认草稿。两种方式创建后都可由原端[一键撤销](mobile-api-v1.md#自动待办与撤销)。
- `calendar` 要求 `title`、有效 `tagId` 和 `schedule`。全天的 `endDate` 不含在内。定时示例为 `{"kind":"timed","startsAt":"2027-03-02T09:00:00+08:00","endsAt":"2027-03-02T10:00:00+08:00","timeZone":"Asia/Shanghai"}`。Mock 可用「明天下午3点开组会」或「帮我记录下周一晚上有社团大会」生成定时日程。仅安排日期时生成全天日程，省略日期时取输入当天，优先使用 `personal`，不存在时选首个可用标签。
- `memoryProposal` 要求 `key` 和非空文本 `proposedValue`。Mock 默认键为 `preference`，也可输入 `记住偏好：communication_style=先说结论`。确认默认创建 pending 提案。

真实模式在有待办、日程、提醒或偏好等线索时并行执行[独立的结构化提取](../02-persona/prompt-pack.md)。逐项严格校验类型、字段、与输入的关联和业务约束，去重后最多 5 项。无效结构、失败或超时不覆盖正常回复。Companion 正文不承载原始模型 JSON。只有成功保存有效记忆卡片的轮次跳过自动分析，其他轮次照常排队。

## 逐条确认

`POST /api/chat/actions/7d86a17b-6407-4d8f-b355-4638e71979ff/confirm` 默认提交以下 JSON 对象。记忆卡片可另传布尔 directApply。

```json
{"requestId":"confirm-pref-01"}
```

首次成功返回 `200`。`eventId` 指本次追加的 `web/chat_action_confirmed`，`targetId` 指业务记录。

```json
{
  "eventId": "e7157d2a-d2ac-4b67-b2fd-b145558cf497",
  "kind": "memoryProposal",
  "targetId": "589c28dd-bbae-4f81-9a45-16dc3f21e07e",
  "duplicate": false
}
```

- `requestId` 为 1–128 位，以 ASCII 字母或数字开头，后续允许字母、数字、点、下划线、冒号和短横线。`Idempotency-Key` 不能替代请求体，提供时须一致。多传草稿、来源、版本、目标等字段或键不合法返回 `400`。
- 待确认建议的版本为 1，从回复时间起有效 24 小时。工作台只能确认 Web 动作。已认证 Android 或 Windows 设备通过 `POST /api/mobile/v1/chat/actions/:actionId/confirm` 确认本机动作，确认键按设备隔离。私密输入与 Telegram 不生成建议。未知或范围外返回 `404`，重复确认也检查归属。过期、版本不支持、回复绑定异常、项目状态或日历标签失效等冲突返回 `409`。
- 确认使用 SQLite 立即事务串行核对并写入 Event、目标及结果，任一步失败全部回滚。复用 Todo 创建用例时还会产生其原有的 Todo Event。网络中断或服务失败后使用原键重试。
- 每条建议最多成功一次。并发请求中首个提交者得到 `duplicate:false`。同动作同键或换未占用键重试返回原 `eventId`、`kind`、`targetId` 和 `duplicate:true`，已成功的结果不因随后过期而重做，撤销后重试确认或忽略返回 `409`。仅首次成功的键占用本端确认、忽略与撤销共用的动作键空间，已被其他动作占用的键返回 `409`。
- 默认记忆提案的 source_event_id 指向原输入。接受时可以修订 key 和 proposedValue。接受和拒绝的 reason 省略时记录「用户手动确认」。稳定偏好可在用户核对后用 directApply=true 一步生效，targetId 此时指向画像。具体权限和示例见[多级记忆接口](memory-v2.md)。

## 晚间复盘

`GET /api/reviews/daily?date=2027-03-02&limit=20&captureOffset=0&proposalOffset=0` 按 `PERSONA_TIME_ZONE` 从本地当日零点到次日零点（不含）读取。省略 `date` 取当地今天，格式错误、空值和不存在的日期返回 `400`。两组列表共享 `limit`（默认 20，范围 1–100），各自 offset 从 0 开始。

```json
{
  "date": "2027-03-02",
  "timeZone": "Asia/Shanghai",
  "captures": {
    "items": [{"id":"b5f2b1df-26d9-418a-b451-ea8721340935","source":"telegram","type":"idea","timestamp":"2027-03-02T01:10:00.000Z","text":"整理会议笔记"}],
    "total": 1, "limit": 20, "offset": 0
  },
  "dailySummary": null,
  "pendingProposals": {
    "items": [{"id":"589c28dd-bbae-4f81-9a45-16dc3f21e07e","sourceEventId":"303ff991-690a-4d24-b8ba-253993b64115","key":"preference","proposedValue":"回复简短","confidence":0.5,"sourceText":"记住偏好：回复简短","createdAt":"2027-03-03 08:00:00"}],
    "total": 1, "limit": 20, "offset": 0
  }
}
```

- `captures` 仅合并 Web、Telegram 的笔记、想法和日记，按 Event 时间和 ID 升序。`pendingProposals` 按来源 Event 当天归属和当前 pending 状态筛选，按来源时间、来源 ID、提案 ID 升序。`proposedValue` 为解析后的 JSON 值。`total` 均为可见性过滤后、分页前的记录数。
- `dailySummary` 只返回已有结果的 `id`、`date`、`summary`、`highlights`、`topicDistribution` 和 `sourceEventId`。缺失或无法安全展示时为 `null`。旧摘要可能含不可见输入、关联回复或 Timeline 的衍生内容，发现这类来源时整块隐藏。读取不生成、不定稿、不归档。
- 沿用工作台网关访问控制。三个接口有 `Origin` 时必须命中 `PERSONA_ALLOWED_ORIGINS`，否则 `403`。写请求使用 `application/json`（否则 `415`），上限 64 KiB（超限 `413`）。来源检查不能替代网关鉴权。
- 可见性要求 metadata 为对象且未指定 visibility 或明确为 `user`。响应不含 Telegram 私有标识、原始载荷、内部分析、服务端凭据或异常。复盘还检查派生值和摘要中的来源标识、私有原文及可识别凭据。规则不能识别所有自然语言隐私或编码后的秘密。

`npm.cmd run contract:api` 通过隔离库和本地 HTTP 覆盖 mock、模拟真实模型、事务回滚及复盘读取。`npm.cmd run contract:db-schema` 检查新旧库自动建表、约束和重复初始化。两者均纳入 `npm.cmd run verify:local`。
