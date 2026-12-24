# 多级记忆接口

工作台和桌面 Web 使用 `/api`，配对的 Android、Windows 设备使用 `/api/mobile/v1`。下文路径都追加到对应前缀。设备先验证 `Authorization: Bearer <accessToken>`，无效或已撤销返回 401。工作台沿用网关和 `PERSONA_ALLOWED_ORIGINS` 校验，不接受设备令牌。被禁来源或携设备令牌调用工作台返回 403。

写入使用 `application/json`，上限 64 KiB。正常写入为 200。媒体类型错误返回 415，超长返回 413，字段、状态或日期非法返回 400，目标不存在或不可见返回 404，状态冲突或重复审核返回 409。错误体为 `{"error":"…"}`。所有业务修改都在事务中追加审计 Event，保留原输入。不要提交设备 ID、原始 Event 或数据库元数据。

## 读和检索

列表统一返回 `{items,total,limit,offset}`。先核对可见来源链、状态、筛选条件，再计算 total 和分页。空页仍返回筛选总数。offset 从 0 开始，负数归零。limit 默认 20，范围 1–100，搜索默认 10，范围 1–50。前四项支持 `state=active|archived|suppressed|all`，默认 active。all 仍只含可见数据。置顶项在各自列表靠前。

| GET | 其他查询参数 | items 中的主要字段 |
| --- | --- | --- |
| `/memory/profile` | key 子串 | id、key、value、confidence、pinned、manual、memory_tier、source_event_id、updated_at |
| `/memory/topics` | name 子串 | id、name、summary、message_count、visibility、pinned、source_event_id、last_active_at |
| `/memory/timeline` | type、date、sourceEventId | id、date、type、summary、source_event_id、pinned、created_at |
| `/memory/search` | 必传 q，去首尾空白后 1–500 字符 | entityType（profile、topic、timeline、daily_note）、entityId、title、text、sourceEventId、date、state |
| `/memory/proposals` | status 可取 pending、accepted、rejected，省略查全部。可传 sourceEventId | id、proposal_key、proposed_value、confidence、status、source_event_id、source_text、conflict_reason、previous_value、previous_source_event_id、review_event_id、review_reason |

前三类行还含 state、state_event_id、state_reason、reference_count 和 last_referenced_at。pinned、manual 为 0 或 1。value、proposed_value、previous_value 是 JSON 编码的字符串，空对比为 null。冷却项、冲突和低置信候选见[画像治理](../03-memory/README.md)。搜索仅索引正式投影。日记摘要需通过当天来源校验。

例如 `GET /api/mobile/v1/memory/search?q=论文&state=all&limit=1` 可返回

```json
{"items":[{"entityType":"topic","entityId":"t1","title":"论文","text":"先列提纲","sourceEventId":"e1","date":"2026-12-19 08:00:00","state":"active"}],"total":1,"limit":1,"offset":0}
```

## 手动维护

四层计数、Timeline 置顶与按 ID 编辑、Working State 列表和清理见[四层记忆治理](management.md)。

响应的 eventId 指向本次审计事件，profile、topic、timeline 为上表对应行。写入布尔字段用 true 或 false。每次仅更新一个实体。内容编辑保留原状态，恢复必须显式调用 state。可选 reason 传入时必须非空，最多 1000 字符。状态变更必须填写 reason。

| POST | 请求示例与可选字段 | 成功响应 |
| --- | --- | --- |
| `/memory/profile`、`/memory/profile/corrections` | `{"key":"work_style","value":["结论先行"],"pinned":true,"confidence":0.9}`，按 key 新增或修正。pinned 可省略，新增默认 false，编辑保留。confidence 可省略，人工默认 1。可加 reason | `{eventId,profile}` |
| `/memory/profile/pin` | `{"key":"work_style","pinned":false}`，可加 reason | `{eventId,profile}` |
| `/memory/topics` | `{"name":"论文","summary":"先列提纲"}`，按 name 新增或编辑，支持可选 pinned、reason，不增加消息数 | `{eventId,topic}` |
| `/memory/topics/pin` | `{"id":"t1","pinned":true}`，也可用 name 代替 id，可加 reason | `{eventId,topic}` |
| `/memory/timeline` | `{"date":"2026-12-19","type":"milestone","summary":"完成初稿"}`，可加 reason、pinned。type 取 insight、shift、milestone | `{eventId,timeline}` |
| `/memory/profile/state`、`/memory/topics/state`、`/memory/timeline/state` | `{"id":"t1","state":"archived","reason":"项目结束"}`，state 取 active、archived、suppressed | 分别为 `{eventId,profile}`、`{eventId,topic}`、`{eventId,timeline}` |

key 最多 255 字符，以字母、数字或下划线开头，后续也可含点、空格和短横线。value 传实际 JSON 值，最长序列化 16000 字符，最多 12 层，拒绝 null、空文本、空容器及可识别凭据。confidence 范围 0–1。主题名最多 255 字符，摘要非空且最多 4000 字符。日期为真实 YYYY-MM-DD。

## 对话确认和审核

- `POST /chat/actions/:actionId/confirm` 保留 [requestId 与归属约束](mobile-api-v1.md#对话与确认)。默认请求 `{"requestId":"pref-1"}` 或附加 `"directApply":false`，memoryProposal 返回 `{"eventId":"c1","kind":"memoryProposal","targetId":"p1","duplicate":false}`，p1 为待审提案。todo、calendar、dismiss 和 undo 不接收 directApply。
- [自动待办与撤销](mobile-api-v1.md#自动待办与撤销) 不会写入画像。只有同轮实际保存了通过校验的 `memoryProposal` 卡片才跳过自动分析。仅加入待办、记忆候选无效或保存事务失败时仍按原配置分析。
- 用户明确要求记住稳定偏好并核对卡片后，可发 `{"requestId":"pref-2","directApply":true}`，返回 `{"eventId":"c2","kind":"memoryProposal","targetId":"f1","duplicate":false,"directApply":true}`。f1 为 active 画像 ID，另附内部画像修正 Event，不再生成 pending。意图不明、情绪或不确定陈述、目标被隐藏或卡片过期时拒绝一步生效。确认前有效期 24 小时，仅原 Web 或原设备可操作。重放始终复用首次结果并标 duplicate=true，更换模式不能二次生效。
- `POST /memory/proposals/:id/review` 接收 `{"decision":"accept","key":"work_style","proposedValue":["周报先写结论"]}`。两个修订字段独立可选，校验同画像，省略沿用原提案。拒绝用 `{"decision":"reject"}`，忽略修订。两者 reason 都可省略，默认「用户手动确认」，显式空值返回 400。设备也可用同路径末尾 `/approve` 或 `/reject` 代替 `/review`，body 可为 `{}`，若带 decision 须一致。
- 返回 `{eventId,proposal,profile}`。proposal 保留原始 key 和值，status 切为 accepted 或 rejected。接受后从 profile 读取实际生效值，审核 Event 记录 applied_key、applied_value。拒绝时 profile 为 null。仅 pending 可处理一次。

## 同步和复盘

Web `/api` 和设备 `/api/mobile/v1` 的 `POST /chat`（含重放）顶层与 `GET /chat/sync` 的每个 `turns[]` 都有 `injectedMemories`。下面只展示相关字段，示例 ID 属于示例会话。

```json
{"injectedMemories":[{"tier":"profile","id":"f1","label":"work_style"},{"tier":"conversation","id":"personal:fcf21813-1d40-4e11-8a36-cc86b5136181","label":"周报修订"},{"tier":"workspace","id":"all","label":"今日待办与项目"},{"tier":"study","id":"study-plan","label":"28 考研进度"}]}
```

```json
{"turns":[{"injectedMemories":[{"tier":"topic","id":"t1","label":"系统设计"},{"tier":"timeline","id":"e1","label":"2027-03-01 insight"}]},{"injectedMemories":[]}]}
```

无命中且无置顶、未完成、旧字段缺失或不可解析时返回 `{"injectedMemories":[]}`。重放不累加。返回前复核三层记忆 active、来源与标签，conversation 必须为存在且未归档的个人会话，返回可审查的实时标题。工作和学习使用固定 ID 与标签。确认结果 result 可带 directApply。

- `search_memory(query,tiers?)` 通过中文 FTS 查 profile、topic、timeline，限 1500 个 UTF-16 单元，`memoryEnabled:false` 禁用。
- `search_past_conversations(query,limit?)` 仅查本人其他未归档个人对话，重验来源、标题和问答绑定，最多 3 个命中片段，每段最多 300，合计最多 1200。当前对话、旧无范围消息、私密或隐藏记录、Telegram 和不可审查文字不参与。
- `get_workspace_status(scope?)` 限 1500。`todos`（今日待办，最多 10 个开放项）、`projects`（活跃项目，最多 8 个）、`working_state`（当前工作态）使用 workspace 引用及对应 scope ID。`study` 包括已有的 28 考研进度、今日学习块和课次，只读且不初始化，使用 study 引用。省略或 `all` 表示这四类的紧凑汇总，工作类有内容才记 workspace/all，学习有内容才另记 study/study-plan。所有预算包含引用包装。


`GET /reviews/daily?date=2026-12-19&limit=20&captureOffset=0&proposalOffset=0` 的 pendingProposals 按来源日分页，items 示例为 `{"id":"p1","sourceEventId":"e1","key":"work_style","proposedValue":"先写结论","confidence":0.5,"sourceText":"记住偏好：先写结论","createdAt":"2026-12-19 08:00:00"}`。此处 proposedValue 已解码。无法安全展示的来源或值不计入分页。设备不接收 Telegram 复盘原文。

任务管理仅限 Web，参见 [Analysis 任务](api-smoke-test.md#get-apianalysis-jobs)。模型配置、预算及重试见 [Prompt 说明](../02-persona/prompt-pack.md)。
