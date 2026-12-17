# Sprint 2 接口草案（未实现）

生活侧在 Telegram 或手机上随手记，晚上按日回看。工作侧在电脑工作台管理今日任务、日程和项目，随时向 AI 提问。以下交互、新字段和新增路由均为提议，当前可调用的接口见 [HTTP 契约](api-smoke-test.md)。

## 顶部全局 Quick Capture

工作台各页面共用顶部输入框，手机上也可直接打开。默认记录笔记，可改选想法或日记。复用 `POST /api/captures`，提交 `{ type: "note" | "idea" | "journal", text, requestId }`。新请求按现有契约返回 `202` 和 `capture.id`，重试复用同一键和内容。保存成功后清空输入，分析在后台进行。Telegram 的 `/n`、`/i`、`/j` 进入同一 Capture 流程。

## 对话建议与一键确认

拟在 `POST /api/chat` 的 Companion 回复旁增加可选 `actions[]`。每项包含 `actionId`、`sourceEventId`、`kind` 和经校验的 `draft`，服务端绑定来源输入和本次回复。只展示可确认的业务字段，不展示内部分析。收到建议不会创建目标记录。

| `kind` | 用户核对的 `draft` | 确认后写入 |
| --- | --- | --- |
| `todo` | `title`、可选 `dueDate` 和 `projectId` | 开放 Todo |
| `calendar` | `title`、`tagId`、全天或带时区的 `schedule` | Calendar 日程 |
| `memoryProposal` | `key`、`proposedValue` | 待审核 Memory Proposal |

拟新增 `POST /api/chat/actions/:actionId/confirm`，用户逐条点击确认，只提交 `{ requestId }`。服务端核对访问范围、建议版本和当前业务约束，追加确认 Event，按现有用例在同一事务写入目标并返回 `{ eventId, kind, targetId, duplicate }`。同一建议重复确认返回原结果，过期或冲突返回 `409`。忽略建议不落库。记忆提案仍须通过 `POST /api/memory/proposals/:id/review` 单独审核并填写原因，遵守冷却与交叉验证要求，接受后才按来源渐进更新 Profile。

## 晚间复盘

拟新增只读 `GET /api/reviews/daily?date=YYYY-MM-DD`。按服务端时区从本地当日零点到次日零点（不含）聚合，返回 `{ date, timeZone, captures, dailySummary, pendingProposals }`。

- `captures` 合并 Telegram 和 Web 的笔记、想法、日记，按 Event 时间、ID 升序，保留渠道与安全正文。
- `dailySummary` 返回该日已有的 Daily Summary。尚未生成时为 `null`，读取复盘不触发生成或归档。
- `pendingProposals` 返回来源 Event 属于当日且当前仍待审核的提案，按来源 ID 关联。两组列表分别使用 `{ items, total, limit, offset }`，支持 `captureOffset`、`proposalOffset` 和共用的 `limit`。

维持 Workspace `:5173`、私人内容站 `:5174`、公开 Blog `:5175` 与 Persona API `:3001` 分层。私人请求沿用工作台访问控制，Telegram 沿用白名单与去重。输入先成为不可变 Event，Companion 仍为默认输出。Hermes 继续由服务端接入，凭据、Telegram 标识、原始载荷和异常不进入上述响应。Obsidian 承担内容归档，待办和项目由 Persona 管理。
