# 服务拓扑、失败队列、四层记忆和项目进展

## 入口与权限

下表路径追加到对应前缀。W 为受现有工作台网关保护的 Web`/api`，M 为已配对设备 `/api/mobile/v1`，B 为无浏览器 Origin 的专用 Bot，使用 `/api` 下的进展 POST，兼容 `/api/bot` 别名。

| 能力 | W | M | B |
| --- | --- | --- | --- |
| GET /status | 原字段及 topology | Windows 含 topology，Android 保留脱敏视图 | 无 |
| GET /study/maimemo | 可读和刷新 | 可读和刷新 | 无 |
| GET、PUT /integrations/maimemo/config，POST /integrations/maimemo/test | 管理 | 仅 Windows | 无 |
| GET /system/queues/failures，POST /system/queues/:queue/retry、/clear-failed | 管理 | 仅 Windows | 无 |
| GET、PUT /integrations/{orca,telegram,llm}/config，POST /integrations/{telegram,llm}/test | 管理 | 仅 Windows | 无 |
| GET /system/schedulers，PUT /system/schedulers/:id，POST /system/schedulers/:id/run | 管理 | 仅 Windows | 无 |
| 四层记忆、项目详情和开关、进展列表、编辑、撤回 | 用户 | 用户 | 无 |
| POST /projects/:id/progress | 用户 | 用户 | 仅追加 |

W 沿用网关身份及 PERSONA_ALLOWED_ORIGINS，后端允许无 Origin 的可信本机请求，不能把裸服务直接暴露出去。带未授权 Origin 的管理、记忆和项目请求或在 W 使用设备凭据返回 403。标准进展 POST 只有不带 Authorization 才按 W 用户处理，带该头时必须通过 B 校验，失败不回退用户身份。根探针 /health 和 /ready 保留原 CORS 行为。M 先验证 Authorization Bearer，缺失、无效或已撤销返回 401，鉴权后未开放的路径返回 404。写请求用 application/json 对象，上限 64 KiB。除标注外成功 200，错误体形如 `{"error":"invalid_progress"}`，非法字段或 JSON 400，目标不存在或不可见 404，冲突 409，超限 413，媒体类型错误 415，内部异常 500。业务写入与审计 Event 在同一事务，原 Event 保留。

## 工作台和 Windows 管理契约

下文的“两端”指 W 和 Windows M。M 只使用单个有效 Bearer 对应的设备表 platform，过期等无效会话 401，其他平台访问上述管理入口 403 windows_required。平台头、UA、Origin 和请求体不能提权。配对时用受保护的 W 获取一次性码，须只交给可信设备。M 支持无 Origin 原生请求和精确的 `http://tauri.localhost`，预检见[设备契约](mobile-api-v1.md)。该来源不能直接使用 W。设备管理、进程控制、发布管理均不在本契约中。

`GET /status` 兼容原字段，Windows 仍按设备过滤最近事件。数据库可读时 topology 包含如下六项。maimemo、telegram、llm 同对应配置 GET，orca 见下文，schedulers 同任务数组，queues 同旧顶层 queues，例如 `{"background":{"pending":0,"failed":1},"analysis":{"pending":0,"failed":0},"conversation":{"pending":0,"failed":0}}`。读取不探测外部系统。

### 覆盖规则

新增配置 PUT 使用非空部分对象，成功 200，返回更新后的脱敏配置或单个任务。SQLite runtime_settings 逐字段覆盖启动环境和内置默认值，source 逐项为 db 或 env。省略保留，false 明确停用并保留凭据。syncToken、botToken、allowedChatIds、apiKey（LLM）传 null 写入空值，重启仍屏蔽环境凭据，恢复需重新设置。墨墨继续使用下文独立清除及回退规则。拒绝掩码回填、未知字段及非法值，返回 400 `{"error":"invalid_config"}`。不要存储、打印或回填密码框内容。新增设置审计只记录 scope，凭据可被服务进程读取，SQLite、WAL 和备份须限制访问。使用单一 Persona 进程，重启重新加载，运行时修改归当前进程所有。

### 定时任务

`GET /system/schedulers` 示例

```json
{"schedulers":[
  {"id":"daily_summary","enabled":true,"scheduleTime":"00:05","lastRunAt":"2026-12-24 16:05:00","lastStatus":"succeeded","lastError":null,"nextRunAt":"2026-12-25T16:05:00.000Z","source":{"enabled":"env","scheduleTime":"env"}},
  {"id":"obsidian_snapshot","enabled":false,"scheduleTime":"00:15","lastRunAt":null,"lastStatus":null,"lastError":null,"nextRunAt":null,"source":{"enabled":"db","scheduleTime":"env"}}
]}
```

- `PUT /system/schedulers/:id` 传 `{"enabled":true,"scheduleTime":"03:15"}` 或仅一项。HH:mm 按 PERSONA_TIME_ZONE，生效时取消旧计时并重新安排，停用后 nextRunAt 为 null。快照启用需要配置 Vault，缺失为 400 vault_required。未知任务 404 unknown_scheduler，运行中改配置或再触发 409 scheduler_busy。
- `POST /system/schedulers/:id/run` 传 `{}`，即使停用也立即执行一次，不改开关。200 在任务对象上增加 ok。沿用原任务按日期幂等及补偿逻辑，每日总结目标为前一自然日，快照为最近到期日期，优先处理最早未完成记录，已成功的日期不重复生成。lastRunAt 为最近一次尝试开始的 SQLite UTC 时间，lastStatus 为 running、succeeded、failed 或 null，lastError 为固定错误码或 null，nextRunAt 为 UTC ISO 时间或 null。进程启动时已启用的任务仍补跑。

### 集成配置与连接测试

- `GET /integrations/orca/config`、`PUT /integrations/orca/config`。例 `{"enabled":true,"staleAfterSeconds":900,"syncToken":"<独立随机凭据>"}`。返回 `{"enabled":true,"configured":true,"staleAfterSeconds":900,"maskedToken":"********","source":{"enabled":"db","staleAfterSeconds":"db","syncToken":"db"}}`。阈值为正整数秒，凭据沿用 ORCA_SYNC_TOKEN 校验，至少 16 字节。未设置开关时按凭据存在性启用。仅无 Origin 的专用脚本可用该 Bearer 写 `POST /api/orca/snapshot`，轮换立即失效旧凭据，错误 401，关闭或未配置 503。
- `GET /integrations/telegram/config`、`PUT /integrations/telegram/config`。例 `{"enabled":true,"botToken":"123456:EXAMPLE_ONLY","allowedChatIds":[-123456]}`。返回 `{"enabled":true,"configured":true,"status":"running","maskedToken":"********","maskedChatIds":["********"],"note":"running","requiresRestart":false,"source":{"enabled":"db","botToken":"db","allowedChatIds":"db"}}`。列表为非零安全整数，最多 500 个。enabled 为希望运行的状态，默认取决于是否有 Token。configured 要求同时具备凭据和非空允许列表。主进程串行停旧再启动，名单即时生效。status 取 disabled、starting、running、failed、stopped。仅单独挂载 API 而未启动轮询管理器时，配置完整并启用后 requiresRestart=true，需启动完整 Persona 运行时。mock 不轮询。
- `POST /integrations/telegram/test` 传 `{}`，不受开关限制，使用当前凭据 getMe，5 秒超时。成功 `{"ok":true,"username":"example_bot","errorMessage":null}`，失败 200 且 username=null、errorMessage=telegram_test_failed 或 mock，缺 Token 为 400 unconfigured。
- `GET /integrations/llm/config`、`PUT /integrations/llm/config`。例 `{"model":"deepseek-chat","baseUrl":"https://api.deepseek.com/v1/chat/completions","apiKey":"<新凭据>"}`。返回 `{"provider":"deepseek","model":"deepseek-chat","baseUrl":"https://api.deepseek.com/v1/chat/completions","configured":true,"maskedApiKey":"********","source":{"model":"db","baseUrl":"db","apiKey":"db"}}`。provider 只读，按 provider 分开保存。敏感 URL 或不安全模型名返回 null。模型标识以字母开始，可含数字、点、下划线和连字符，至多 64 位。baseUrl 为完整 POST 端点，限原服务端端点或运维通过 PERSONA_LLM_ALLOWED_ENDPOINTS 预先授权的逗号分隔完整 URL，仍校验 HTTPS、回环及 Hermes 内网规则。换地址须同时提交不同的新密钥，密钥绑定完整地址，禁重定向。更新后新 Companion 调用热生效，独立 Analysis 端点、模型和自选连接保持隔离。清空后服务端默认推理不可用，重启仍可进入管理面补齐配置。
- `POST /integrations/llm/test` 传 `{}`，只发固定短提示，无历史或会话，7 秒超时。200 `{"ok":true,"status":"ok","latencyMs":82,"model":"deepseek-chat","errorMessage":null}`。失败时 ok=false，status 与 errorMessage 为 llm_test_failed、mock 或 unconfigured。测试不接受目标地址覆盖。

## 墨墨和 Orca

W 与 Windows M GET /integrations/maimemo/config 的空态如下，两端 GET /status 新增的 topology.maimemo 使用相同结构。状态、配置、学习概览和复盘均不发起同步。Android 状态不含 topology。

```json
{"configured":false,"source":"none","maskedKey":null,"status":"unconfigured","lastSyncAt":null,"lastStatus":null,"errorMessage":null,"today":null,"book":null,"dailyGoal":null,"cacheSeconds":null}
```

- 非空 DB Key 优先于 MAIMEMO_API_TOKEN，再回落未配置。source 取 db、env、none。不再读取本机凭据文件。配置后 maskedKey 固定八个星号。status 为 unconfigured、configured（尚无结果）、ok、error。lastSyncAt 是最近完成的上游尝试 UTC ISO 时间，lastStatus 为 null、ok、unauthorized、rate_limited 或 error。错误只用固定提示。today 为当前学习日最近成功的 `{"finished":41,"total":100,"remaining":59,"fetchedAt":"2026-12-24T03:00:00.000Z"}` 或 null，失败时可能保留。状态只表示最近尝试。
- 两端 PUT /integrations/maimemo/config 传对象，至少一项。保存、临时测试、旧库及环境变量统一去首尾空白并移除重复的 Bearer 前缀（忽略大小写）。仅有前缀的输入返回 400 invalid_config，旧库和环境变量规范化为空时视为未配置。apiKey 规范化后最多 4096 个可打印非空格 ASCII 字符。前端从密码框直接组装 JSON，禁止记录请求体。省略保留，`{"apiKey":""}` 或 `{"clearApiKey":true}` 清除 DB 值并立即回退；同时给非空值和清除标志返回 400 invalid_config。部分更新示例 `{"book":"英语一","dailyGoal":50,"cacheSeconds":90}`。book 为 1–100 字符，dailyGoal 为 1–100000 整数，均仅作本地摘要，不替换上游 total 或改动词书。cacheSeconds 为 15–86400 整数。三者传 null 可清除，TTL 回退 MAIMEMO_CACHE_TTL_SECONDS 或 90 秒。PUT 返回更新后的 GET 结构。保存使旧缓存和在途请求失效，旧请求返回 409 configuration_changed。换钥同时清除同步诊断。按凭据摘要分隔快照，同一凭据恢复时可读取自己的历史。旧库无账户标记的快照在升级时绑定当时环境凭据，缺失则保留在未配置分区，无法推断旧账号。
- 两端 POST /integrations/maimemo/test 用 `{}` 测有效配置，也可仅传非空 apiKey 作一次性测试。无配置 400 unconfigured，字段非法 400 invalid_config。单进程每 5 秒至多一次，超出 429 rate_limited，5 秒超时，固定服务端地址且禁止重定向。上游成功 `{"ok":true,"status":"ok","errorMessage":null}`，上游 401/403 返回 unauthorized 和“墨墨 API Key 无效或已过期，请检查后重试”，网络故障返回 error。失败仍 200，ok 为 false，status 与同步失败码相同，errorMessage 为固定提示。临时值、进度、错误和测试时间不落库，不替换正式缓存。
- W/M GET /study/maimemo?refresh=1 沿用[学习日、进度、缓存及昨日余词契约](mobile-api-v1.md#英语一与墨墨今日进度)。进度、诊断及配置测试均由服务端按需调用墨墨 POST JSON RPC。MAIMEMO_API_BASE_URL 默认 `https://open.maimemo.com/open`，可带 /api/v1 和尾斜杠，保留自定义路径前缀。鉴权头仅使用一个 Bearer 前缀。进度读取常规超时 8 秒，强刷仍受 15 秒冷却限制。无新增定时任务。凭据设置不产生业务 Event，也不进入任务或模型。DB Key 在 SQLite 中以可用明文保存；DB、WAL、备份及其恢复副本必须限制访问并加密保管，清空当前值不会擦除备份。
- 两端 GET /status 的 topology.orca 示例为 `{"configured":true,"enabled":true,"status":"fresh","lastSyncAt":"2026-12-24T03:00:00.000Z","staleAfterSeconds":900,"needsYou":1,"inProgress":2,"activeWorkers":3,"errorMessage":null}`。configured 取决于有效同步凭据，已配置且停用为 disabled。未配置 unconfigured，已配置无快照 unsynced，接收后未满阈值 fresh，达到阈值 stale 并提示 snapshot_expired，快照损坏 error 并提示 invalid_snapshot。阈值未覆盖时由 ORCA_SNAPSHOT_STALE_SECONDS 配置，默认 900。lastSyncAt 为服务端接收时间，计数依次为待确认事项、进行中事项和活跃工作进程，缺快照时均为 null。过期或停用仍可保留上次快照的时间和计数。fresh 只表明近期收过快照，不代表实时探活。

## W 与 Windows M 失败队列

GET /system/queues/failures?queue=all&limit=30 默认全部，queue 可为 background、analysis、conversation 或 all，limit 为 1–100 整数。按更新时间倒序，空态 `{"items":[],"limit":30}`。示例为

```json
{"items":[{"id":"j1","queue":"background","kind":"memory_analysis","errorMessage":"analysis_error","attempts":4,"createdAt":"2026-12-24 00:00:00","updatedAt":"2026-12-24 00:01:00","retryable":true}],"limit":30}
```

kind 依次为 memory_analysis、analysis、conversation。错误为受限代码或 failed，不展示源内容和上游文本。移动来源、已归档会话或不可读来源的对话不能从 Web 重试。

POST /system/queues/:queue/retry 和 POST /system/queues/:queue/clear-failed 的 queue 必须是具体队列。只接受 `{"jobId":"j1"}` 或 `{"all":true}`，不能混用，参数错误 400 invalid_queue_request。批量覆盖该队列全部尚未清理的失败项，不受列表 limit 限制。

```json
{"queue":"analysis","succeeded":1,"skipped":1,"failed":0,"reasons":{"not_failed":1,"restricted":0,"execution_failed":0}}
```

succeeded 表示已清理、已排队（background）、已调度（analysis）或对话重试执行成功。skipped 为 not_failed（不存在、状态已变或已处理）及 restricted（权限或归档限制）之和。failed 为执行失败数。批量无目标各项为零。重试沿用原任务和抢占逻辑。清理仅记录清理 Event 和关联标记，保留失败事实、业务记录、对话轮次、syncSeq、外键与幂等键。旧 GET /background-jobs、/analysis-jobs（合并后台分析）、/conversation-jobs 及各自 POST /:id/retry 均排除已清理失败，旧 lastError 只返回 analysis_error 或 null。/status 的 queues.*.failed 及原有计数立即同步，清理不更改对话历史中的失败状态。

## W/M 四层记忆

GET /memory/overview 返回 `{"counts":{"profile":0,"topics":0,"timelineEvents":0,"pendingProposals":0,"workingState":0}}`。四层只计来源可见的 active 投影，pendingProposals 独立统计可见待审项。保留 GET /memory 原结构。列表均 GET，先校验来源和状态再分页，私密、隐藏、Telegram 和无权限派生来源不进入个人列表或计数。state 默认 active，支持 archived、suppressed、all。limit 默认 20，限 1–100，offset 默认 0，空页如 `{"items":[],"total":0,"limit":20,"offset":0}`。写响应带 eventId 与表中对应行。pinned 输入布尔，返回 0 或 1。

| 列表与行名 | 新增和就地编辑 | 置顶与状态 |
| --- | --- | --- |
| L1 /memory/profile，profile | POST 同路径或 /memory/profile/corrections，按 key 合并单项 `{"key":"style","value":"简洁"}` | POST /memory/profile/pin `{"key":"style","pinned":true}` |
| L2 /memory/topics，topic | POST 同路径，按 name 合并 `{"name":"阅读","summary":"精读"}` | POST /memory/topics/pin `{"id":"t1","pinned":false}` |
| L3 /memory/timeline，timeline | POST 同路径 `{"date":"2026-12-24","type":"shift","summary":"进入联调"}`，PATCH /memory/timeline/:id `{"summary":"联调结束"}` | POST /memory/timeline/pin `{"id":"e1","pinned":true}` |
| L4 /memory/working-state，workingState | POST 或 PATCH 同路径 `{"activeTopics":["阅读"],"reason":"切换重点"}` | PATCH 同路径 `{"pinned":false,"state":"suppressed","reason":"暂停"}`，DELETE 同路径 `{"reason":"清空"}` |

前三层 POST 列表路径加 /state，用 `{"id":"e1","state":"archived","reason":"完成"}` 软归档，换 active 恢复或 suppressed 抑制。新增可传 pinned，默认 false。L3 PATCH 可传 date、type、summary、pinned 的任意非空子集，可另给 reason。日期 YYYY-MM-DD，类型 insight、shift、milestone，摘要 1–4000 字符。保留原 ID 与状态。前三层完整行、过滤、字段上限及 Profile 渐进更新见[多级记忆](memory-v2.md)。

L4 始终只有 primary，列表统计有当前项目、非空主题或问题的当前记录，total 为 0 或 1，历史 Event 不计数。原 GET /working-state 仍返回 {workingState} 单例，POST /working-state 同步部分更新。行示例为

```json
{"id":"primary","current_project_id":null,"active_topics":["阅读"],"current_questions":[],"mode":"S1","state":"active","pinned":0,"state_event_id":"w1","state_reason":"切换重点","updated_at":"2026-12-24 03:00:00"}
```

每次写需 reason（1–500 字符）。可改 currentProjectId（null 解除、仅允许 active 或 paused）、activeTopics（最多 12 项，每项 100 字符）、currentQuestions（最多 10 项，每项 500 字符）、mode（仅 S1）、pinned、state。无变化或终态项目 409。项目完成或归档同步解除关联。清空重置 active、取消置顶并移除内容，保留审计。非 active 工作态不用于工作上下文。治理接口不确认聊天动作，不改变默认零业务注入和只读工具边界。

## W/M 项目与 B 写入

项目另含 orcaBinding，默认 null。绑定仅 Web 和 Windows 可改，查看和三种操作同时支持 Android。同步令牌还用于无 Origin 的队列认领和回执，详见[本机桥接与双端契约](orca-bridge.md)。

GET /projects、GET /projects/:id 的项目增加 `{"allowBotAutoProgress":true,"stage":null,"progressPercent":null,"latestProgress":null}`，新旧项目默认开启。latestProgress 有值时含 id、summary、authorType、authorName、createdAt。PATCH /projects/:id 用 `{"allowBotAutoProgress":false}` 或 `{"stage":"验证","progressPercent":0}`，可合用，可加 reason（1–500 字符），返回 {eventId,project}。原详情和状态 PATCH 仍需 reason，与进展字段分开提交；旧 /details、/state 不变。

- GET /projects/:id/progress?status=active&limit=30&offset=0 默认按写入顺序倒序，status 可改 reverted。limit 1–100，offset 非负。返回 {items,total,limit,offset}，空列表 items 为 []。非法参数 400 invalid_page。
- POST /projects/:id/progress 最少 `{"summary":"联调通过"}`，201 返回 {eventId,entry,project}。summary 1–2000 字符。可传 stage（1–120）、progressPercent（整数 0–100）、nextStep（1–1000 或 null）、sourceRef（1–255）。省略的阶段或百分比不改变项目。sourceRef 为可选来源引用（例如 `orca:item:106`），省略时回读 null。不要提交本机路径、凭据、带敏感参数的 URL 或控制字符。它不能证明身份，展示时作为文本处理。W/M 只能作为 user，B 只能作为 bot，authorType 可省略，自报不匹配返回 403 author_forbidden。authorName 只由服务端生成，W/M 为 User，B 按认证令牌获取名称。请求携带 authorName 返回 400 invalid_progress。
- PATCH /projects/:id/progress/:entryId 仅收 summary、stage、progressPercent、nextStep 的非空子集，例如 `{"progressPercent":100,"nextStep":null}`。拒绝修改作者、归属、来源、快照或状态。POST /projects/:id/progress/:entryId/revert 发 `{}`。两者返回 {eventId,entry,project}。重复撤回 200，eventId 为 null。编辑已撤回条目 409 already_reverted。跨项目或不存在 404 entry_not_found，项目不可用 404 project_not_found，非法正文 400 invalid_progress 或 invalid_patch。
### Bot 鉴权与来源

B 使用 POST `/api/projects/:id/progress`，兼容别名 POST `/api/bot/projects/:id/progress`。两条路径使用同一处理器，要求单个 Authorization Bearer 且无 Origin。通过 HTTPS 调用，网关鉴权仍需独立满足。未配置、令牌错误、携带 Origin 或别名缺凭据返回 403 bot_forbidden。标准路径不带令牌自报 bot 返回 403 author_forbidden。Bot 无读取、修改、撤回或管理权。服务端不主动调用 Bot。

- 单一身份在服务端设置 `PROJECT_PROGRESS_BOT_TOKEN` 与可选 `PROJECT_PROGRESS_BOT_NAME`（例如 架构师，省略默认 Bot）。名称为 1–64 字符，字母或数字开头，可含中文、空格、下划线、点和连字符，不允许 User 或敏感内容。
- 多身份用服务端 `PROJECT_PROGRESS_BOTS` 替代单一配置。它是 1–64 个对象组成的 JSON 数组，每项只含 name 与 token 两个字符串，如下方 PowerShell 生成方式。名称和令牌分别唯一。设置后忽略单一配置，解析失败或重复时禁用 Bot 写入。每个令牌使用独立高熵随机值，32–4096 个非空格可打印 ASCII 字符。禁止复用设备、Orca 同步、墨墨等凭据。仅将各自令牌交给对应 Bot，不向调用者分发整个名单。

服务端启动前可用安全注入的两个环境变量生成配置，勿打印变量或把值提交到仓库。

```powershell
$env:PROJECT_PROGRESS_BOTS = ConvertTo-Json -Compress -InputObject @(
  @{name='架构师'; token=$env:ARCHITECT_PROGRESS_TOKEN}
  @{name='考研规划师'; token=$env:PLANNER_PROGRESS_TOKEN}
)
```

调用端只需预先注入自己的 PROGRESS_TOKEN、PROJECT_ID 和指向受保护 Persona 服务根地址（不含 /api）的 PERSONA_BASE_URL。以下 PowerShell 7 示例用标准路径。

```powershell
$uri = "$env:PERSONA_BASE_URL/api/projects/$env:PROJECT_ID/progress"
$headers = @{Authorization = "Bearer $env:PROGRESS_TOKEN"}
$body = '{"authorType":"bot","summary":"完成联调","stage":"验证","progressPercent":80,"sourceRef":"orca:item:106"}'
Invoke-RestMethod -Method Post -Uri $uri -Headers $headers -ContentType 'application/json; charset=utf-8' -Body $body
```

开启时立即写入，B 仅收到 201 `{"entryId":"p1","status":"active"}`。事务内检查开关，关闭时返回 403 `{"error":"bot_auto_progress_disabled"}`，用户仍可新增、编辑和撤回。每次 POST 新增一条，客户端勿盲目重发。用户在项目 latestProgress 看到 authorType 与 authorName，在进展列表 items 中另可读取 sourceRef。编辑、撤回或后续改名都保留原始来源。

示例 entry 如下，previousProjectSnapshot 是新增前的两个字段，时间为 UTC ISO。编辑不移动原条目顺序。每个字段独立使用最近一次直接 PATCH 项目该字段之后、仍 active 且提供该字段的最新条目，否则用人工值或初始 null。撤回和编辑旧条目不会覆盖较新的同字段，也不会从快照复活已撤条目。直接人工修改即使值相同也建立新的起点。摘要取最新 active 条目，项目原 summary 和业务状态不变。

```json
{"id":"p1","projectId":"project1","summary":"完成联调","stage":"验证","progressPercent":80,"nextStep":null,"authorType":"bot","authorName":"架构师","sourceRef":"orca:item:106","status":"active","previousProjectSnapshot":{"stage":null,"progressPercent":0},"createdAt":"2026-12-24T03:00:00.000Z","updatedAt":"2026-12-24T03:00:00.000Z"}
```

## 离线验证

`npm.cmd run verify:ci` 和 `npm.cmd run verify:local` 在 API 契约后运行以下两个专项。两者使用临时 SQLite、模拟模型和本机 HTTP。

```powershell
node apps/persona/scripts/run-contract.mjs apps/persona/src/application/maimemo-contract.ts
node apps/persona/scripts/run-contract.mjs apps/persona/src/application/management-contract.ts
```
