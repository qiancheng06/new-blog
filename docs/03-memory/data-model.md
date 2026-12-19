# 数据模型（Data Model）

> 当前代码实现使用 SQLite（`better-sqlite3`）。本文保留 PostgreSQL 风格字段说明作为长期目标，实际 schema 以 `apps/persona/src/infra/db/schema.sql` 为准。

---

## 表清单

### events

| 列名 | 类型 | 说明 |
|------|------|------|
| id | UUID PK | |
| source | VARCHAR(32) | telegram / system |
| type | VARCHAR(64) | message / tick / ... |
| payload | JSONB | 事件主体数据 |
| timestamp | TIMESTAMPTZ | 事件发生时间 |
| metadata | JSONB | 来源元数据 |
| created_at | TIMESTAMPTZ | 入库时间 |

`note`、`idea`、`journal` Capture 直接使用不可变 Event，不创建可编辑的
Capture 投影表。Web 与 Telegram Capture 会原子创建一个
`analysis_jobs` 记录，后台 Analysis 成功后才通过来源 Event id 写入
Topic/Profile/Timeline。面向 Workspace 的读取模型会解析文本并隐藏原始
Telegram 标识和 Event payload。

### topics

| 列名 | 类型 | 说明 |
|------|------|------|
| id | UUID PK | |
| name | VARCHAR(255) | 主题名称，与 visibility 联合唯一 |
| source_event_id | TEXT NULL | 最近一次有效来源 |
| visibility | TEXT | 默认 user，隔离 telegram、private 与无来源的 legacy |
| first_seen_at | TIMESTAMPTZ | |
| last_active_at | TIMESTAMPTZ | |
| message_count | INT | 关联消息数 |
| summary | TEXT | 自动生成的摘要 |
| related_topics | UUID[] | 关联主题 ID |

### projects

| 列名 | 类型 | 说明 |
|------|------|------|
| id | UUID PK | |
| source_event_id | UUID UNIQUE | immutable creation provenance |
| name | VARCHAR(200) UNIQUE | user-managed Project name |
| status | VARCHAR(32) | active / paused / done / archived |
| topics | JSON array | user-managed Topic labels |
| summary | TEXT | |
| state_event_id | UUID | latest lifecycle audit Event |
| state_reason | TEXT | required lifecycle reason |
| created_at | TIMESTAMPTZ | |
| updated_at | TIMESTAMPTZ | |
| completed_at | TIMESTAMPTZ | done-state timestamp |
| archived_at | TIMESTAMPTZ | archived-state timestamp |

Project is a user-managed working projection, not an inferred long-term Memory
record. Active Projects can be used as private Prompt context without entering
`memory_search`.

### working_state

| Column | Type | Notes |
|------|------|------|
| id | TEXT PK | singleton key, always `primary` |
| current_project_id | UUID FK nullable | active or paused Project selected through Application |
| active_topics | JSON array | bounded user-managed focus labels |
| current_questions | JSON array | bounded unresolved questions |
| mode | TEXT | persisted as `S1`; other modes are not enabled |
| state_event_id | UUID FK nullable | latest Working State audit Event |
| state_reason | TEXT | latest required human reason |
| updated_at | TIMESTAMPTZ | |

Working State is operational context, not long-term Memory. It does not enter
`memory_search` or Profile. Updates append an immutable audit Event and update
the singleton in one transaction. Completing or archiving its current Project
clears that relationship in the same transaction as the Project state change.

### todos

| Column | Type | Notes |
|------|------|------|
| id | UUID PK | |
| source_event_id | UUID UNIQUE | immutable creation provenance |
| project_id | UUID FK nullable | optional Project relationship |
| project_event_id | UUID FK nullable | latest assignment audit Event |
| project_reason | TEXT | latest assignment reason |
| title | VARCHAR(500) | user-managed task title |
| due_date | DATE nullable | optional local due date |
| status | TEXT | open / done / cancelled |
| state_event_id | UUID FK nullable | latest lifecycle audit Event |
| state_reason | TEXT | latest lifecycle reason |
| created_at | TIMESTAMPTZ | |
| updated_at | TIMESTAMPTZ | |
| completed_at | TIMESTAMPTZ | done-state timestamp |
| cancelled_at | TIMESTAMPTZ | cancelled-state timestamp |

### profile

| 列名 | 类型 | 说明 |
|------|------|------|
| id | UUID PK | |
| key | VARCHAR(255) | interests / style / preferences |
| value | JSON text | 画像单键的 JSON 值 |
| confidence | REAL | 默认 0.7，范围 0–1 |
| manual | INTEGER | 人工处理标记，默认 0 |
| memory_tier | TEXT | 默认 profile |
| source_event_id | UUID | 来源事件 |
| updated_at | TIMESTAMPTZ | |

Profile 更新只能渐进写入。带 `cooling_required` 的 patch 不会直接进入
Profile，而是进入 `memory_proposals` 等待显式接受或拒绝，避免把单次会话
情绪直接写入长期画像。

### memory_proposals

| Column | Type | Notes |
|------|------|------|
| id | UUID PK | proposal identity |
| source_event_id | UUID FK | immutable Analysis source Event |
| proposal_type | TEXT | currently `profile` |
| proposal_key | TEXT | candidate Profile key |
| proposed_value | JSON text | 原提案值，审核时不改写 |
| conflict_reason | TEXT NULL | manual、pinned 或 high_confidence |
| previous_value | JSON text NULL | 冲突时旧值 |
| previous_source_event_id | TEXT NULL | 原值来源，读取时复核 |
| confidence | REAL | bounded 0-1 model confidence |
| status | TEXT | pending / accepted / rejected |
| review_event_id | UUID FK | immutable accept/reject audit Event |
| review_reason | TEXT | 审核说明，省略时写入默认说明 |
| created_at | TIMESTAMPTZ | |
| reviewed_at | TIMESTAMPTZ | |
| updated_at | TIMESTAMPTZ | |

### timeline_events

| 列名 | 类型 | 说明 |
|------|------|------|
| id | UUID PK | |
| date | DATE | |
| type | VARCHAR(32) | insight / shift / milestone |
| summary | TEXT | |
| source_event_id | UUID | |
| created_at | TIMESTAMPTZ | |

画像、主题和时间线共有 `state`（默认 active，允许 archived、suppressed）、`state_event_id`、`state_reason`、`pinned`（默认 0）、`last_referenced_at` 和 `reference_count`（默认 0）。时间线状态原因和事件初始为空。新回复在 `conversation_jobs.injected_memories` 写入 JSON 数组，旧轮次为 NULL。后台分析任务的 `retry_event_id` 保存从分析管理入口发起的最近一次重试事件。

### daily_notes

| 列名 | 类型 | 说明 |
|------|------|------|
| id | UUID PK | |
| date | DATE UNIQUE | |
| summary | TEXT | 日总结 |
| highlights | TEXT[] | |
| topic_distribution | JSONB | |
| source_event_id | UUID | latest `summary_ready` provenance |
| archive_path | TEXT | relative Obsidian path |
| archive_event_id | UUID | latest `daily_note_exported` provenance |
| archived_at | TIMESTAMPTZ | latest archive completion |
| finalized_at | TIMESTAMPTZ | automatic previous-day closure marker |
| created_at | TIMESTAMPTZ | |

### memory_search (derived FTS5 projection)

| Column | Type | Notes |
|------|------|------|
| entity_type | UNINDEXED TEXT | profile / topic / timeline / daily_note |
| entity_id | UNINDEXED UUID | source projection identity |
| title | FTS TEXT | key, topic name, type, or note date |
| body | FTS TEXT | JSON value, summary, or note content |
| state | UNINDEXED TEXT | active / archived / suppressed |
| source_event_id | UNINDEXED UUID | source provenance where available |
| memory_date | UNINDEXED TEXT | recency tie-breaker |

`memory_search` is never a source of truth. Triggers synchronize source writes
and startup rebuilds the entire index. Prompt retrieval only uses active rows.
Search defaults to active and accepts explicit state filters. Proposals are excluded.

### conversation_jobs

| Column | Type | Notes |
|------|------|------|
| id | UUID PK | execution identity |
| source_event_id | UUID UNIQUE | immutable input Event |
| status | TEXT | pending / running / succeeded / failed |
| attempt_count | INTEGER | monotonic attempt number |
| error_code | TEXT | bounded recovery code only |
| reply_event_id | UUID UNIQUE | successful `companion_reply` Event |
| retry_event_id | UUID | latest retry audit Event |
| started_at | TIMESTAMPTZ | latest attempt start |
| finished_at | TIMESTAMPTZ | latest terminal transition |
| created_at | TIMESTAMPTZ | |
| updated_at | TIMESTAMPTZ | |

### daily_summary_runs

| Column | Type | Notes |
|------|------|------|
| date | DATE PK | local Daily Note date |
| status | TEXT | pending / running / succeeded / failed |
| attempt_count | INTEGER | monotonic attempt number |
| error_code | TEXT | bounded recovery code only |
| archive_requested | BOOLEAN | current optional archive policy |
| started_at | TIMESTAMPTZ | latest attempt start |
| finished_at | TIMESTAMPTZ | latest terminal transition |
| created_at | TIMESTAMPTZ | |
| updated_at | TIMESTAMPTZ | |

## Memory patch persistence

`AnalysisResult.memory_patch` is persisted by the Memory domain through the
current SQLite projections:

- `topic_updates` maps to `topics`. `(name, visibility)` is unique, so writes are upserts:
  new topics are inserted, existing topics refresh `last_active_at`, increment
  `message_count`, and replace `summary` only when a new summary is provided.
- `profile_updates` maps to `profile`. `key` is unique, so writes are
  progressive upserts of the JSON-encoded `value` with the latest
  `source_event_id`. Array additions are deduplicated. Low confidence, cooling
  and protected-value conflicts require acceptance before entering AI context.
- `timeline_events` maps to `timeline_events`. Analysis appends facts. Audited state changes preserve the original summary and source.
- One `memory_patch` is applied inside a single SQLite transaction. If any
  Topic, Profile, Timeline, or proposal write fails, all writes from that patch
  roll back.
- Governed Profile correction/state and Topic state changes also commit their
  audit Event and projection update in one transaction.
- Proposal acceptance commits its review Event, Profile upsert, and terminal
  proposal state in one transaction; rejection commits only the review Event
  and terminal proposal state.

The source Event remains immutable. Memory writes only reference it through
`source_event_id`.
