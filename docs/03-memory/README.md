# Memory

Memory 是系统自动沉淀的记忆域，负责 Event、Topic、Profile、Timeline 和 Daily Note。

## 本域职责

- Event 作为不可变事实源
- [Hermes](../02-persona/hermes-migration.md) 只保留对话上下文。提案由 Persona 关联到来源 Event，接受和拒绝都记录审核原因。
- Topic/Profile/Timeline/Daily Note 的模型和更新规则
- 记忆合并、遗忘、冷却窗口和来源追溯
- 为 Context 和 Persona 提供可检索材料

## 本域不负责

- 不管理用户主动创建的 Knowledge、Project、Todo、Blog
- 不直接调用 LLM 生成对外回复
- 不实现 UI
- 不直接处理外部输入，输入必须先成为 Event

## 常读文档

- [event-schema.md](event-schema.md)
- [data-model.md](data-model.md)
- [forgetting-policy.md](forgetting-policy.md)
- [../06-governance/architecture-invariants.md](../06-governance/architecture-invariants.md)

## 相关代码位置

- `apps/persona/src/domain/event/types.ts`
- `apps/persona/src/domain/event/store.ts`
- `apps/persona/src/domain/memory/`
- `apps/persona/src/infra/db/schema.sql`
- `apps/persona/src/infra/db/pool.ts`

## AI 修改前检查项

- 原始 Event 不可修改，只能追加校正事件
- Profile 只能渐进更新，必须保留来源
- 情绪类判断需要冷却和交叉验证
- schema 变更必须同步 Infra 和 Governance 文档

## 跨域协作规则

- Persona 产出的 memory patch 由 Memory 域决定如何落库
- Workspace 主动内容不自动等同于 Memory
- Infra 负责数据库适配，Memory 负责业务语义

## 验证口径

- 记忆读取/写入契约：`npm.cmd run inspect:memory`。
- 记忆检索契约：`npm.cmd run contract:memory-search`。
- 提案治理与事务契约：`npm.cmd run contract:memory-transaction`。
- 默认本地门禁：`npm.cmd run verify:local`。

## Memory patch write API

`apps/persona/src/domain/memory/store.ts` provides the minimal domain write API for
persisting `AnalysisResult.memory_patch` after the source Event has already been
inserted.

- `applyMemoryPatch(patch, { sourceEventId })`: writes topic, profile, timeline,
  and cooled Profile proposals in one domain transaction.
- `upsertTopicUpdates(updates, { sourceEventId })` updates active topics by
  name and visibility, increments `message_count`, and refreshes the source.
- `upsertProfileUpdates(updates, { sourceEventId })` merges array additions.
  Low confidence, cooling and protected-value conflicts go to review.
  Archived and suppressed keys stay inactive.
- `appendTimelineEvents(events, { sourceEventId })` appends facts. Later state
  and reference updates preserve the original summary and source.
- `getMemoryContext({ topicLimit, profileLimit, timelineLimit })`: reads the
  latest topic, profile, and timeline rows for AI runtime context.
- `inspectMemory({ topicLimit, profileLimit, timelineLimit })`: returns a
  read-only inspection snapshot with stats plus topic/profile/timeline rows for
  tests, debug panels, and future management UI.
- `buildMemoryContextText()`: formats the current memory context into a compact
  text block that Persona can include in its system prompt.
- `searchMemory(query, { limit })`: searches active Profile, Topic, Timeline,
  and Daily Note projections through the derived SQLite FTS index.

This API does not mutate Events. The caller is responsible for inserting the
Event first and passing the saved Event id as `sourceEventId`.

## Daily Note projection

`apps/persona/src/domain/daily-note/store.ts` owns the SQLite projection for one
Daily Note per local calendar date. Application generation follows these rules:

- source Events remain immutable
- user messages, notes, todos, ideas, journals, and linked Companion replies form
  a bounded private summary context
- each generation appends a `system/summary_ready` Event
- the Daily Note upsert and audit Event are committed in one transaction
- regenerating a date preserves the Daily Note id and updates its
  `source_event_id` to the latest `summary_ready` Event
- a successful Obsidian archive records `archive_path`, `archive_event_id`, and
  `archived_at` on the projection and appends a `daily_note_exported` Event
- regenerating a date clears those archive fields so stale archive state is not
  presented as current; the next archive request refreshes the managed block
- manual generation leaves `finalized_at` empty; the runtime scheduler sets it
  only when closing the previous local date
- a finalized note is an idempotency marker for automatic generation; an
  unarchived finalized note lets recovery resume at Obsidian archive without
  repeating the model call
- `daily_summary_runs` persists one scheduler state machine per target date;
  interrupted `running` attempts become retryable after restart and retain only
  bounded error codes, never note content or provider output

The public read shape parses `highlights` and `topic_distribution` into arrays
and objects; their SQLite columns remain JSON text.

## Governed Obsidian snapshot

`POST /api/archives/obsidian/snapshot` exports a bounded, readable projection
without changing Memory state. It includes active Profile and Topic rows,
Timeline, and Project working state. Archived/suppressed Memory and all pending
or rejected proposals stay out of the file, matching Prompt/search visibility.

The deterministic Markdown managed block is derived only from projection data,
so a repeated export can be `unchanged`. Every successful request appends a
`persona_snapshot_exported` Event with path/status/count metadata but no Memory
content. The Snapshot is an audit view, not a new source of truth or a reverse
write path into SQLite.

The full runtime refreshes this view once per configured local day. A durable
`persona_snapshot_runs` row makes each schedule date single-flight and supports
startup compensation, interrupted-attempt recovery, and bounded retries. Run
state contains no Memory text. Manual exports remain available without changing
scheduled-run state.

## 多级记忆与升级

`initializeDb()` 在事务中用缺列检查升级旧库，保留 Event、画像、主题、时间线、任务、动作和原有同步序号。旧主题原先按名称全局聚合，无法可靠拆出私密来源的摘要与计数。迁移保留原行和治理记录，将无来源旧行置于 legacy 分区，取消单列唯一约束。新数据使用 (name,visibility) 唯一键。重复启动不会重新归类或重置引用计数。具体列见[数据模型](data-model.md)。

主题按 user、private、telegram 隔离。自动更新只累加同分区活跃行，保留无新增摘要时的旧摘要。人工编辑不增加消息数。画像、主题、时间线、提案在分页前复核来源、治理事件和父事件，私密链、跨渠道及不安全字段不进入个人流。原始来源 Event 不可改写。

## 画像治理

- 每次只处理 patch 指定的键。自动写入不能复活 archived 或 suppressed，也不能用旧来源覆盖更新的画像。时间相同时按 Event 插入顺序裁决。跨渠道同键不混合。
- confidence 小于 0.3 或 cooling_required 为 true 时只进入待审。数组保留旧顺序并深比较去重，追加新成员。相同事实不下调已有保护。人工修正或审核过、置顶或原置信度至少 0.8 的画像遇到不一致标量、类型变更或明显否定的数组增量，保留旧值并产生带 conflict_reason、previous_value 和原来源的待审项。冲突判定是保守规则，无法穷尽自然语言矛盾。
- `memory_proposals` 按来源、类型、键、提案值去重。待审和拒绝不入画像、FTS 或提示。审核仅一次，接受可修订单键和值，拒绝忽略修订。审计保留原提案和实际应用内容。手动修正和审核可显式替换单键值，保留原状态，恢复需单独审计。新建手动画像的置信度默认 1，标记 manual，后续低置信输入不能取消保护。
- 确认聊天卡默认只产生待审提案。显式核对稳定偏好后可选 directApply，原输入、确认和修正均可追溯。详见[接口及错误](../04-application/memory-v2.md)。

## 检索与引用

FTS5 trigram 索引由写入触发器同步，初始化由投影重建。索引记录 topic 来源及 timeline 状态，引用计数不触发重建。查询先去除常见前缀，再取最多 96 个三元组与长词、最多 96 个候选分词，超长问题兼顾首尾。中文一二字及英文词另做参数化子串匹配。可见性和状态在分页前检查。搜索故障时提示仍可回退近期记忆。

[Prompt Builder](../02-persona/prompt-pack.md#记忆预算与分析配置) 默认只取最多两条可见置顶画像，含格式共 200 个 UTF-16 单元。未置顶画像、主题、时间线、工作态、项目、待办和学习进度仅按需查询。中文 FTS 只召回可见 active 的个人画像、主题和时间线，排除日报、私密、隐藏、无可审查来源及隔离渠道。后台分析只依据本轮输入提取事实，不读共享块或工具返回。
成功回复和实际送模的去重引用同事务写入现有 `conversation_jobs.injected_memories` JSON 数组，无迁移。仅 profile、topic、timeline 增加引用次数。空结果、被裁掉的条目及失败的召回不计，读取和重放不重复计数。返回时重验可见性与标签，详见[响应与示例](../04-application/memory-v2.md#同步和复盘)。

## 持久任务

聊天默认写 background_jobs，Capture 和有序分析写 analysis_jobs。两者共用分析配置、初次尝试后最多三次退避重试，按 1、2、4 秒等待。任务状态与 patch 成功提交原子化。失败任务通过 Web 的 [Analysis 管理接口](../04-application/api-smoke-test.md#get-apianalysis-jobs) 查看和重试。

## Read-only inspection contract

Current Memory inspection is read-only. It may expose:

- counts for active `topics`, active `profile`, `timeline_events`, and pending
  Memory proposals
- recent `TopicRow` records ordered by activity
- recent `ProfileRow` records ordered by update time
- recent `TimelineEventRow` records ordered by date and creation time

It must not delete, archive, rewrite, or directly mutate Events. Any future
delete/archive behavior must be modeled as a separate governed flow with clear
provenance and should prefer deactivation or corrective events over physical
deletion.

Run the no-network inspection contract from the repository root:

```bash
npm.cmd run inspect:memory
```

## Application read API

Workspace and debug panels must read Memory through Application HTTP APIs, not
through SQLite files or domain stores directly. The current read routes are:

- `GET /api/memory`
- `GET /api/memory/topics?limit=&offset=&name=&state=`
- `GET /api/memory/profile?limit=&offset=&key=&state=`
- `GET /api/memory/timeline?limit=&offset=&state=&type=&date=&sourceEventId=`
- `GET /api/memory/sources`
- `GET /api/memory/search?q=&limit=&offset=&state=`
- `GET /api/memory/proposals?status=&sourceEventId=&limit=&offset=`

These routes are implemented through `apps/persona/src/application/memory.ts`.
These reads do not edit, archive, delete, merge, or rewrite Memory.
`ProfileRow.value` and proposal values are returned as stored JSON strings.

## Timeline type normalization

LLM analysis is runtime JSON, so Memory must validate it even when TypeScript
types are narrower. `timeline_events.type` is normalized before insert:

- accepted values: `insight`, `shift`, `milestone`
- unknown values from a provider are stored as `insight`

This prevents provider output such as `decision` from violating the SQLite
constraint. The no-network `npm.cmd run inspect:memory` contract covers this
normalization.

## Governed Profile Corrections

P12 introduces one governed write operation:

```text
POST /api/memory/profile/corrections
```

Request:

```json
{
  "key": "communication_style",
  "value": ["prefers concise planning"],
  "reason": "manual correction from Workspace"
}
```

This is not a generic edit/delete API. The Application layer first appends a
`memory_profile_correction` Event with `metadata.purpose = "memory_governance"`.
Memory then updates the Profile row through the normal domain write path and
sets `source_event_id` to the correction Event id.

Do not add profile delete, raw Memory patch, or SQL/admin cleanup routes without
a separate schema/projection design. Use the audited state endpoints for hiding and restoring facts.

## Real-Mode Evaluation Cleanup Boundary

Real-mode evaluation must use a unique `evaluationRunId` / tag before sending
test messages. Workspace `/api/chat` accepts `evaluationRunId`; Telegram can use
the local `PERSONA_EVALUATION_RUN_ID` environment variable before
`npm.cmd run dev:backend`.

Preview tagged test data:

```bash
npm.cmd run cleanup:real-mode -- --tag eval-20260703-real-mode
```

Apply the safe cleanup portion:

```bash
npm.cmd run cleanup:real-mode -- --tag eval-20260703-real-mode --apply
```

Automatic cleanup is intentionally narrow:

- `timeline_events` with `source_event_id` pointing to tagged Events may be
  deleted because they are append-only Memory rows.
- `profile` rows are listed for review, not deleted automatically. Profile is an
  upsert table, so deleting a row may remove a long-term fact that existed before
  the test.
- `topics` are listed for review, not deleted automatically. Topic source IDs describe the latest evidence only.
- `events` are listed for review, not deleted automatically. Events remain the
  immutable fact source unless a separate governance/admin cleanup is approved.
