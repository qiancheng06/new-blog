# 服务拓扑、失败队列、四层记忆和项目进展

## 入口与权限

下表路径追加到对应前缀。W 为受现有工作台网关保护的 Web`/api`，M 为已配对设备 `/api/mobile/v1`，B 为无浏览器 Origin 的专用 Bot，使用 `/api` 下的进展 POST，兼容 `/api/bot` 别名。

| 能力 | W | M | B |
| --- | --- | --- | --- |
| GET /status | 原字段及 topology | Windows 含 topology，Android 保留脱敏视图 | 无 |
| GET /study/maimemo · GET /study/maimemo/diagnosis · GET、PUT /study/vocab-plan | 可读和写词汇规划 | 可读和写词汇规划 | 无 |
| GET /reminders · POST /reminders/:key/action · PUT /reminders/preferences | 用户读写提醒与偏好 | Windows 与 Android 均可读写 | 无 |
| GET、PUT /integrations/maimemo/config，POST /integrations/maimemo/test、/refresh | 管理 | 仅 Windows | 无 |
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

新增配置 PUT 使用非空部分对象，成功 200，返回更新后的脱敏配置或单个任务。SQLite runtime_settings 逐字段覆盖启动环境和内置默认值，source 逐项反映实际生效来源（常规字段为 db 或 env；Orca `source.syncToken` 按实际有效凭据来源取 db、env 或 none）。省略保留，false 明确停用并保留凭据。syncToken、botToken、allowedChatIds、apiKey（LLM）传 null 写入空值，重启仍屏蔽环境凭据，恢复需重新设置；其中 Orca 传入 `syncToken:null` 时自动关闭（`enabled:false`）。墨墨继续使用下文独立清除及回退规则。拒绝掩码回填、未知字段及非法值，返回 400 `{"error":"invalid_config"}`；Orca 在无有效既有或新凭据时请求 `enabled:true` 返回 400 `{"error":"sync_token_required","message":"启用 Orca 协同前请先配置至少 16 字节的 syncToken。"}`。不要存储、打印或回填密码框内容。新增设置审计只记录 scope，凭据可被服务进程读取，SQLite、WAL 和备份须限制访问。使用单一 Persona 进程，重启重新加载，运行时修改归当前进程所有。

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

- `GET /integrations/orca/config`、`PUT /integrations/orca/config`（仅 W 与 Windows M；Android 返回 `403 windows_required`）。Web `/api`、Windows `/api/mobile/v1` 的 `GET /integrations/orca/config`、`PUT` 回执与 `GET /status` 的 `topology.orca` 共用同一套有效配置解析：
  - **字段来源 `source`**：`source.syncToken` 为三态：有效 token 来自 DB 时为 `"db"`，未由 DB 覆盖且来自非空有效 `ORCA_SYNC_TOKEN` 时为 `"env"`，无有效凭据（含未配置、显式清除 `null` 或旧库空白）时为 `"none"`；`source.enabled` 与 `source.staleAfterSeconds` 沿用全部 `runtime_settings` 管理接口统一的二态约定（`"db"` 表示 SQLite 显式覆写且当前生效，`"env"` 表示未被 DB 覆写、采用进程启动环境或内置默认值回退——即无显式环境变量时 `ORCA_SNAPSHOT_STALE_SECONDS` 回退内置 900 秒、`enabled` 按有效凭据存在性推导为 `false`，两者 `source` 仍固定为 `"env"` 而非 `"default"`/`"none"`；旧库孤立 `!configured && enabled:true` 在未清理前读取时因未采纳该无效覆写，`source.enabled` 亦报 `"env"`，清理写入 `enabled:false` 后为 `"db"`）。显式清除 `syncToken:null` 会持久化空值并在重启后继续屏蔽 `ORCA_SYNC_TOKEN`，不复活环境凭据。
  - **无 token 不允许假启用与旧库清理**：无有效凭据时两端一律返回 `configured:false`、`enabled:false`、`maskedToken:null`、`source.syncToken:"none"`，且 `topology.orca.status:"unconfigured"`。旧库若残留 `!configured && enabled:true` 或空白 `syncToken`，读取时立即按未配置/关闭投影，启动加载与写入时自动清理纠正。
  - **启用与清除规则**：无有效既有凭据且本次未提供有效新 `syncToken` 却请求 `{"enabled":true}`（含 `{"syncToken":null,"enabled":true}`）返回 HTTP `400` `{"error":"sync_token_required","message":"启用 Orca 协同前请先配置至少 16 字节的 syncToken。"}`，且不持久化错误状态。允许一次 `PUT` 同时提交新 `syncToken` 与 `enabled:true`；提交 `{"syncToken":null}` 时自动写入 `enabled:false`。
  - **凭据校验（`validateOrcaSyncToken`）**：至少 16 UTF-8 字节、至多 4096 字符，禁止空白、控制字符、`*`、`•`、`…`、占位符（如 `placeholder` / `change-me` / `your_*` / `*_token_here` / `<...>`）、掩码回填（`"********"`）以及跨凭据复用（不得复用 Bot、设备、Telegram、LLM、墨墨凭据）。前端通过 `crypto.getRandomValues` 生成的 32 随机字节转 64 位小写十六进制字符串可直接通过校验。切勿在响应、日志或文档写入明文凭据。
  - 阈值 `staleAfterSeconds` 为正整数秒（默认 900）。未显式设置开关时按有效凭据存在性默认启用。仅无 Origin 的专用脚本可用该 Bearer 写 `POST /api/orca/snapshot`，轮换立即失效旧凭据，错误 401，关闭或未配置 503。
  - **响应示例与前端/Windows 对齐要点**：
    - 未配置空态：`{"configured":false,"enabled":false,"staleAfterSeconds":900,"maskedToken":null,"source":{"enabled":"env","staleAfterSeconds":"env","syncToken":"none"}}`
    - 已配置启用态：`{"configured":true,"enabled":true,"staleAfterSeconds":900,"maskedToken":"********","source":{"enabled":"db","staleAfterSeconds":"db","syncToken":"db"}}`
    - 无凭据尝试启用 400：`{"error":"sync_token_required","message":"启用 Orca 协同前请先配置至少 16 字节的 syncToken。"}`
    - 前端/Windows 启用开关应根据 `configured` 或同时提交新生成/输入的 `syncToken` 决定是否允许开启，并直接以 `PUT` 返回体刷新本地状态；切勿把 `maskedToken` 回填进提交体。
- `GET /integrations/telegram/config`、`PUT /integrations/telegram/config`。例 `{"enabled":true,"botToken":"123456:EXAMPLE_ONLY","allowedChatIds":[-123456]}`。返回 `{"enabled":true,"configured":true,"status":"running","maskedToken":"********","maskedChatIds":["********"],"note":"running","requiresRestart":false,"source":{"enabled":"db","botToken":"db","allowedChatIds":"db"}}`。列表为非零安全整数，最多 500 个。enabled 为希望运行的状态，默认取决于是否有 Token。configured 要求同时具备凭据和非空允许列表。主进程串行停旧再启动，名单即时生效。status 取 disabled、starting、running、failed、stopped。仅单独挂载 API 而未启动轮询管理器时，配置完整并启用后 requiresRestart=true，需启动完整 Persona 运行时。mock 不轮询。
- `POST /integrations/telegram/test` 传 `{}`，不受开关限制，使用当前凭据 getMe，5 秒超时。成功 `{"ok":true,"username":"example_bot","errorMessage":null}`，失败 200 且 username=null、errorMessage=telegram_test_failed 或 mock，缺 Token 为 400 unconfigured。
- `GET /integrations/llm/config`、`PUT /integrations/llm/config`。例 `{"model":"deepseek-chat","baseUrl":"https://api.deepseek.com/v1/chat/completions","apiKey":"<新凭据>"}`。返回 `{"provider":"deepseek","model":"deepseek-chat","baseUrl":"https://api.deepseek.com/v1/chat/completions","configured":true,"maskedApiKey":"********","source":{"model":"db","baseUrl":"db","apiKey":"db"}}`。provider 只读，按 provider 分开保存。敏感 URL 或不安全模型名返回 null。模型标识以字母开始，可含数字、点、下划线和连字符，至多 64 位。baseUrl 为完整 POST 端点，限原服务端端点或运维通过 PERSONA_LLM_ALLOWED_ENDPOINTS 预先授权的逗号分隔完整 URL，仍校验 HTTPS、回环及 Hermes 内网规则。换地址须同时提交不同的新密钥，密钥绑定完整地址，禁重定向。更新后新 Companion 调用热生效，独立 Analysis 端点、模型和自选连接保持隔离。清空后服务端默认推理不可用，重启仍可进入管理面补齐配置。
- `POST /integrations/llm/test` 传 `{}`，只发固定短提示，无历史或会话，7 秒超时。200 `{"ok":true,"status":"ok","latencyMs":82,"model":"deepseek-chat","errorMessage":null}`。失败时 ok=false，status 与 errorMessage 为 llm_test_failed、mock 或 unconfigured。测试不接受目标地址覆盖。

## 墨墨和 Orca

W 与 Windows M `GET /integrations/maimemo/config` 的空态如下，两端 `GET /status` 的 `topology.maimemo` 使用相同结构。状态、配置、学习概览和复盘均不发起同步或刷新。Android 状态不含 `topology`。

```json
{
  "configured": false,
  "source": "none",
  "authMode": "none",
  "encryptionConfigured": false,
  "maskedKey": null,
  "hasRefreshToken": false,
  "maskedRefreshToken": null,
  "refreshTokenExpiresAt": null,
  "accessTokenExpiresAt": null,
  "lastRefreshAt": null,
  "lastRefreshError": null,
  "status": "unconfigured",
  "lastSyncAt": null,
  "lastStatus": null,
  "errorMessage": null,
  "today": null,
  "book": null,
  "dailyGoal": null,
  "cacheSeconds": null
}
```

### 认证模式、优先级与持久化保护

- 优先级依次为：**DB OIDC `refresh_token`（`authMode="oidc_refresh"`）→ DB 静态 `api_key`（`authMode="static_key"`, `source="db"`）→ 环境变量 `MAIMEMO_API_TOKEN`（`authMode="static_key"`, `source="env"`）→ 未配置（`authMode="none"`, `source="none"`）**。不再自动扫描或读取本机凭据文件。
- **账户隔离与可见失败**：处于 `oidc_refresh` 模式时绝不静默回退或串用静态 `apiKey` / `MAIMEMO_API_TOKEN`。OIDC 授权失效时可见暴露 `status="error"` 与固定提示「墨墨授权已失效，请重新导入 refresh_token」。
- **新增 OIDC 凭据与原有静态 `apiKey` 的保护边界**：
  - **新增 OIDC 凭据（`refresh_token` 与缓存 `access_token`）—— 强制静态加密，无静默明文落盘路径**：
    - 写入或轮换任何 OIDC 令牌前，服务端必须配置有效的加密密钥环境变量：`MAIMEMO_TOKEN_ENCRYPTION_KEY`（优先）或复用已有主密钥 `PERSONA_SECRET_KEY`。
    - **生产密钥格式要求**：至少 32 字节（UTF-8）高熵随机值，禁止空白、控制字符或占位符（推荐使用 `openssl rand -base64 32` 生成 44 位 Base64 或 `openssl rand -hex 32` 生成 64 位十六进制字符串）。`GET /integrations/maimemo/config` 与 `topology.maimemo` 的 `encryptionConfigured` 字段反映当前进程是否已具备有效加密密钥。
    - 入库采用 **AES-256-GCM**（SHA-256 域分离派生 32 字节密钥 + 每次写入随机 12 字节 IV + 字段绑定 AAD `maimemo_config:refresh_token` / `maimemo_config:access_token`，格式 `enc:v1:<iv>:<tag>:<ciphertext>`）。
    - **缺钥 / 弱钥 / 错钥 / 篡改封闭行为**：未配置或密钥不合规时，服务启动与非 OIDC 路由不受影响，但任何写入 `refreshToken`/`accessToken` 的 `PUT /integrations/maimemo/config` 均返回 `503 {"error":"oidc_encryption_key_required"}` 且不落盘；重启后若缺钥、错钥或库中存在非 `enc:v1:` 明文篡改行，读取与刷新封闭失败（`decryption_failed`），绝不将密文作为 Bearer 发往上游，且仍允许通过 `clearRefreshToken:true` 或 `refreshToken:null` 清理后重导。
  - **原有静态 `apiKey` 与 `MAIMEMO_API_TOKEN`—— 保持向后兼容**：
    - 不因新增 OIDC 加密要求对旧启动流程、旧数据库或静态 Key 读写增加额外门槛；DB `api_key` 与 `runtime_settings` 继续沿用原兼容存储与宿主机权限（`0600`）+ 加密备份要求；清空当前凭据不会擦除历史备份。
  - 绝不在 API 响应、日志、错误、审计 Event、每日快照或测试产物中打印明文凭据；`maskedKey` 与 `maskedRefreshToken` 存在时固定为 `"********"`。
- `status` 取 `unconfigured`、`configured`、`ok`、`error`；`lastSyncAt` 为最近业务同步尝试 UTC ISO 时间，`lastStatus` 为 `null`、`ok`、`unauthorized`、`rate_limited` 或 `error`；`lastRefreshAt` 为最近 OIDC 刷新尝试 UTC ISO 时间，`lastRefreshError` 为脱敏中文提示或 `null`。`today` 为当前学习日最近成功的 `{"finished":41,"total":100,"remaining":59,"fetchedAt":"2026-12-24T03:00:00.000Z"}` 或 `null`。

### OIDC 无感续期协议与单飞锁

- 遵循 `@maimemo/memo-api@1.3.1` 公开 OIDC 协议：
  - `MAIMEMO_OIDC_ISSUER` 默认 `https://accounts.maimemo.com/oidc`，`MAIMEMO_OIDC_CLIENT_ID` 默认 `6a2157c1fa31b7c875a8e4ba`。
  - 通过 `<issuer>/.well-known/openid-configuration` 发现并内存缓存 `token_endpoint`（6 小时 TTL + 单飞发现），强制校验 `issuer` 一致与同源可信端点；外部端点仅允许 HTTPS，仅回环地址（`127.0.0.1` / `localhost` / `[::1]`）允许 HTTP 测试，禁止重定向（`redirect:"error"`）。
  - 向 `token_endpoint` 发送标准 `application/x-www-form-urlencoded` `POST`（`grant_type=refresh_token`、`client_id`、`refresh_token`）。优先使用服务端返回的 `expires_in`（缺省兜底 3600 秒）与 `refresh_token_expires_in` / `refresh_expires_in`；若服务端返回新 `refresh_token`，与新 `access_token` 在同一 SQLite 立即事务内原子轮换；未返回新 `refresh_token` 或未返回 refresh 有效期时保留原值，绝不无依据重置过期日。
- **单飞锁、401 单次重试与历史保留**：
  - `oidc_account` 按首次导入的 OIDC 凭据家族稳定标识，普通 `access_token` / `refresh_token` 轮换不改变 `oidc_account` 与限流窗口，不会丢失 `maimemo_daily_snapshots` 和自动打卡历史；显式清除或导入新账号才会变更 `oidc_account` 与 `oidc_revision`。
  - 手动刷新、业务请求（`progress` / `diagnosis` / `test`）和后台保活共用同一把按 `oidc_revision` 隔离的单飞锁，写库前校验 `oidc_revision` 乐观并发围栏，防止清除或重新导入期间旧在途刷新响应覆盖新凭据。
  - 在 `oidc_refresh` 模式下，`progress`、`diagnosis`、`test`（无临时 `apiKey` 时）在发业务请求前若 `access_token` 缺失或距过期不足 300 秒自动单飞刷新；若上游返回 HTTP 401 且存在可用 `refresh_token`，强制刷新一次（若同并发已由其他请求刷出新令牌则直接复用，防并发 401 风暴）并仅重试该业务请求一次；仍未授权返回 `unauthorized` 与「墨墨授权已失效，请重新导入 refresh_token」。
  - 后台生命周期（`startPersonaRuntime` / `stopPersonaRuntime`）每 30 分钟检查一次，配置了 `refresh_token` 且未标记 `unauthorized`、且 `access_token` 缺失/剩余 ≤35 分钟或 `refresh_token` 剩余 ≤7 天时主动单飞保活，不依赖浏览器，随主进程启动与优雅停止。

### 配置写入、手动刷新与连接测试

- **两端 `PUT /integrations/maimemo/config`**：传非空对象，支持部分更新，返回更新后的 `GET` 结构。
  - 静态 Key 字段沿用原规则：`apiKey`（去首尾空白及重复 `Bearer` 前缀，最多 4096 位可见非空格 ASCII）、`clearApiKey:true` 或 `apiKey:""` 清除 DB 静态 Key；设置非空 `apiKey` 会切换回 `static_key` 模式并清除旧 OIDC 凭据。
  - OIDC 字段支持：`refreshToken`（可见非空格 ASCII，1–4096 位，传 `null` 或 `""` 清除）、`clearRefreshToken:true`（清除全部 OIDC 凭据并立即回退静态 Key 或 `none`）、以及可选 `accessToken`、`accessTokenExpiresAt`（带偏移 ISO 时间）、`refreshTokenExpiresAt`（带偏移 ISO 时间）。同时提交非空 `apiKey` 与非空 `refreshToken`、同时提交非空值与清除标志、或在无 `refreshToken` 时单独提交 OIDC 附属字段均返回 `400 invalid_config`。
  - `book`（1–100 字符）、`dailyGoal`（1–100000 整数）、`cacheSeconds`（15–86400 整数）兼容部分更新，传 `null` 清除。保存凭据变更使旧内存缓存和在途请求失效，旧在途请求返回 `409 configuration_changed`。
- **两端 `POST /integrations/maimemo/refresh`**（仅 W 与 Windows M；Android 返回 `403 windows_required`）：传 `{}` 或空正文，强制执行一次单飞 OIDC 刷新。未配置 `refreshToken` 返回 `400 {"error":"unconfigured"}`；刷新期间配置变更返回 `409 {"error":"configuration_changed"}`。成功或上游失败均返回 HTTP 200：

```json
{"ok":true,"status":"ok","accessTokenExpiresAt":"2026-12-24T04:00:00.000Z","lastRefreshAt":"2026-12-24T03:00:00.000Z","errorMessage":null}
```

```json
{"ok":false,"status":"unauthorized","accessTokenExpiresAt":null,"lastRefreshAt":"2026-12-24T03:00:00.000Z","errorMessage":"墨墨授权已失效，请重新导入 refresh_token"}
```

- **两端 `POST /integrations/maimemo/test`**：
  - 传 `{}` 测试当前有效配置（`oidc_refresh` 模式会自动走 300 秒预刷新与 401 单次重试；`static_key` 模式沿用静态 Key）。
  - 传 `{"apiKey":"<临时测试Key>"}` 仅作一次性静态测试，严格隔离于已存 OIDC/DB 账户，不落库、不触发 OIDC 刷新、不替换缓存。
  - 无配置 `400 unconfigured`，单进程每 5 秒至多一次（超限 `429 rate_limited`），5 秒超时，禁重定向。

### 本机一次性显式导入脚本（`sync-maimemo-oidc.mjs`）

提供 `apps/persona/scripts/sync-maimemo-oidc.mjs` 供用户在本机登录官方 `@maimemo/memo-api@1.3.1` 后一次性显式导入到受保护 Today VM，**不会自动运行，也不会扫描其他配置文件**：

- **一次性导入必备前提**：
  1. Today VM 服务端已配置有效的 `MAIMEMO_TOKEN_ENCRYPTION_KEY`（至少 32 字节随机密钥，或 `PERSONA_SECRET_KEY`）并确认 `GET /integrations/maimemo/config` 返回 `encryptionConfigured:true`（缺钥时导入将返回 `503 oidc_encryption_key_required`）。
  2. 本机已通过官方 `@maimemo/memo-api@1.3.1` 登录并确认本人配置文件路径（兼容扁平格式 `apiToken`/`refreshToken`/`tokenExpiresAt`/`refreshExpiresAt` 及嵌套 `oidc`/`auth`/`tokens` 格式）。
- 必须显式指定 `--config <已确认的本人 memo-api 配置文件路径>`、`--target <Today 根地址>` 与 `--confirm`，可选 `--mode windows|web` 与 `--refresh`（导入后立即验证一次刷新）。
- 严禁将任何令牌放入命令行参数或 URL；认证凭据仅通过环境变量传入：
  - 配对 Windows 设备（走 `/api/mobile/v1/integrations/maimemo/config`）：`TODAY_WINDOWS_BEARER`（如经过 Cloudflare Access 可同时附带 `CF_ACCESS_CLIENT_ID`/`CF_ACCESS_CLIENT_SECRET` 或 `CF_ACCESS_COOKIE`）。
  - 受保护 Web 网关（走 `/api/integrations/maimemo/config`）：`CF_ACCESS_CLIENT_ID` + `CF_ACCESS_CLIENT_SECRET` 或 `CF_ACCESS_COOKIE`（回环测试可加 `--mode web`）。
- 远程地址强制 HTTPS，仅回环测试允许 HTTP，禁止重定向，标准输出仅打印脱敏 JSON 摘要（不含明文 token）。
- **安全启动示例（PowerShell，勿记录历史或打印环境变量）**：

```powershell
$env:TODAY_WINDOWS_BEARER = '<已配对 Windows 设备访问令牌>'
node apps/persona/scripts/sync-maimemo-oidc.mjs `
  --config "$HOME\.config\memo-api\config.json" `
  --target "https://today.example.com/persona-api" `
  --mode windows --confirm --refresh
Remove-Item Env:TODAY_WINDOWS_BEARER
```

- **轮换后注意事项**：若服务端在后续续期中轮换了 `refresh_token`，本机旧 `memo-api` 配置文件里的旧 `refresh_token` 可能已失效，后续无感续期由 Today VM 自动接管，切勿重复用旧配置文件覆盖 VM；若 VM 报错「墨墨授权已失效，请重新导入 refresh_token」，请先在本机重新登录 `memo-api` 获取新配置后再执行一次显式导入。
- W/M `GET /study/maimemo?refresh=1` 沿用[学习日、进度、缓存及昨日余词契约](mobile-api-v1.md#英语一与墨墨今日进度)。进度、诊断及配置测试均由服务端按需调用墨墨 POST JSON RPC。`MAIMEMO_API_BASE_URL` 默认 `https://open.maimemo.com/open`，鉴权头仅使用单层 Bearer。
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

## 统一智能提醒（W/M 共享）

统一提醒沿用同一个投影和客户端投递机制，基于现有本地 SQLite 读模型与 `reminder_states` 表、`runtime_settings`（`scope="reminders"`）实时计算并同时挂载于 `W = /api` 与 `M = /api/mobile/v1`。

启用设备出发提醒后，M 端列表 GET 和对应日程、课表动作可按需查询高德步行或天气。匹配行程在合并用户状态前调整时间，用 `reminder_states` 的 active 行维护派生排程，已到期键跨重启保留。用户动作按原逻辑写入状态和审计，优先于自动排程。W 端不查询高德。默认关闭，未配置不增加第三方请求。详见[设备天气设置](mobile-api-v1.md#生活事项与待看)。

- **鉴权与来源边界**：W 沿用工作台网关与 `PERSONA_ALLOWED_ORIGINS`，允许无 Origin 的可信本机请求，拒绝未授权 Origin（含 `http://tauri.localhost`）及任何设备 Bearer（返回 `403`）。M 要求单个有效已配对设备 Bearer（缺失/错误/过期/吊销返回 `401`），**Windows 与 Android 均可读写全部提醒动作与偏好**（不属于仅 Windows 的管理面）。Tauri 来源 `http://tauri.localhost` 在提醒域内允许访问 M 侧 `/reminders`、`/reminders/preferences`、`/reminders/:key/action`、`/reminders/weather` 和 `/reminders/weather/preferences`；对应 `OPTIONS` 预检返回 `204` 与最小 `Access-Control-Allow-Methods`（分别为 `GET, OPTIONS`、`PUT, OPTIONS`、`POST, OPTIONS`、`GET, OPTIONS`、`GET, PUT, OPTIONS`）。全部响应统一返回 `Cache-Control: no-store`。
- **时间口径与窗口**：全部提醒计算以 `Asia/Shanghai` 与单次获取的 `now` 为准；响应时间字段统一输出 ISO 8601 UTC（`Z`），`reminderKey` 保留各来源规定的原始时间格式。`windowHours` 默认 `48`（整数 `1..168`，非法返回 `400 invalid_reminder_query`）。`due` 包含 `effectiveFireAt <= now` 的活跃项，按 `effectiveFireAt` 降序、`reminderKey` 升序稳定排序，最多 `100` 条；`upcoming` 包含 `now < effectiveFireAt <= now + windowHours` 的活跃项，按 `effectiveFireAt` 升序、`reminderKey` 升序稳定排序，最多 `100` 条；`unreadCount = due.length`。
- **过期与无幽灵规则**：时间窗类来源（`calendar`、`study_block`、`timetable`）在 `effectiveFireAt` 超过 `now - 24h`（且事件已结束、无 24h 内刚到期的逐条静音）后自然过期不再滞留 `due`；未解决的逾期 `todo` 与未解决的 `orca_needs_you` 在完成/取消/解决/忽略/静音前持续留在 `due`；`vocab_checkin` 与 `sleep_cutoff` 按上海 `03:00` 切日的当前学习日生成，跨 `03:00` 自动滚动至新学习日。已完成、已删除、已归档（含已归档科目的学习块）、不可见（`visibility != 'user'`）、已取消、已调出、已打卡或已解决的来源一律跳过，`reminder_states` 历史行绝不独立生成幽灵提醒。
- **七类 `sourceKind` 规则**：
  - `calendar`：未删除未完成且 `reminder.kind !== 'none'` 的日程；定时按 `before.minutes` 提前，全天按上海 `allDayAt`；`key = calendar:<id>:<startIso>`（定时为原 `start_at`，全天为 `start_date`），`targetRoute = /calendar`，`severity = normal`。
  - `todo`：`status IN ('open','waiting')` 且有 `due_date` 且源事件可见；按 `due_date` 的上海 `todoReminderTime` 触发。本人微信核对后按明确时刻提醒，顺延保留时分；`key = todo:<id>:<dueDate>`，`targetRoute = /plan?tab=actions`，`severity = normal`。
  - 有时间的待看视频复用 `todo` 来源，键为 `todo:<id>:video:<reminder_revision>`，跳转 `/`。改期或完成后旧键失效。
  - `study_block`：活跃计划中 `status='scheduled'` 且所属科目未归档的学习块；按 `starts_at` 提前 `studyBlockLeadMinutes`（支持跨日）；`key = study_block:<id>:<date>`，`targetRoute = /study`，`severity = normal`。
  - `timetable`：当前激活学期真实课次（含周次、单双周及 `timetable_overrides` 取消/调课的调入调出）；按实际课次提前 `timetableLeadMinutes`（支持跨日）；`key = timetable:<courseId>:<date>:<startTime>`，`targetRoute = /study`，`severity = normal`。
  - `vocab_checkin`：仅当 `study_vocab_plan.enabled !== false` 且当前上海学习日（03:00 切日）本地有效打卡未达成（`!checkedInToday`，零上游请求）时，于 `vocabCheckinTime` 提醒「墨墨今日还未打卡」，打卡后立即消失；`key = vocab_checkin:<studyDate>`，`targetRoute = /study`，`severity = normal`。
  - `sleep_cutoff`：仅当 `study_vocab_plan.enabled !== false` 时，按 `study_vocab_plan.sleep_cutoff`（默认 `01:00`，`00:00..02:59` 归当前学习日次日凌晨）提醒「到达停笔就寝时间，收尾薄弱词准备休息」；`key = sleep_cutoff:<studyDate>`，`targetRoute = /study`，`severity = high`。
  - `orca_needs_you`：`orca_snapshot` 中 `status === 'needs_you'` 条目立即触发，`fireAt = item.updatedAt || snapshot.generatedAt`（缺失 `item.updatedAt` 时稳定回退至 `snapshot.generatedAt`，不随轮询飘移）；`key = orca_needs_you:<itemNumber>:<updatedAt>`，`targetRoute = /plan?tab=projects`，`severity = high`；状态离开 `needs_you` 立即消失，产生新 `updatedAt` 时以新 key 再次触发。
- **去重、静音与跨端同步取消**：每条活跃项附带 `deliveryKey = "${reminderKey}@${effectiveFireAt}"`。稍后提醒（`snooze`）将 `effectiveFireAt` 置为 `snoozed_until` 并生成新的 `deliveryKey`（即使原 `fireAt` 已在窗外仍按新 `effectiveFireAt` 归类），到达 `snoozed_until` 后进入 `due`。`dismiss` 与未过期的逐条 `mute`（`muted_until > now`）移出 `due`/`upcoming`，静音到期（`muted_until <= now`）自动恢复。全局 `preferences.mutedUntil > now` 时顶层 `muted: true` 且每条 `muted: true`，铃铛列表仍可见并计入 `unreadCount`，客户端应静默 OS 弹窗。客户端按 `deliveryKey` 本地去重投递，并在每次拉取快照后对不再出现在 `due`/`upcoming` 中的旧 `deliveryKey` 取消本地已排程闹钟/通知。

`GET /reminders?windowHours=48` 响应示例（`200`）：

```json
{
  "now": "2026-12-27T01:50:00.000Z",
  "windowHours": 48,
  "muted": false,
  "mutedUntil": null,
  "preferences": {
    "enabled": true,
    "mutedUntil": null,
    "calendarEnabled": true,
    "todoEnabled": true,
    "todoReminderTime": "09:00",
    "studyBlockEnabled": true,
    "studyBlockLeadMinutes": 10,
    "timetableEnabled": true,
    "timetableLeadMinutes": 15,
    "vocabCheckinEnabled": true,
    "vocabCheckinTime": "22:00",
    "sleepCutoffEnabled": true,
    "orcaNeedsYouEnabled": true
  },
  "unreadCount": 1,
  "due": [{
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
  }],
  "upcoming": []
}
```

- `POST /reminders/:key/action`：`:key` 路径段服务端准确执行一次 `decodeURIComponent`（兼容冒号、编码斜线 `%2F`、`+08:00` 与 `%2B08%3A00`，非法百分号编码返回 `400 invalid_reminder_key`），并按真实可见来源核对，不存在/已删除/不可见/已解决返回 `404 reminder_not_found`，绝不写入伪造状态。请求体仅支持 `{"action":"dismiss"}`、`{"action":"snooze","snoozeMinutes":15}`（整数 `1..1440`，默认 `15`）或 `{"action":"mute","muteHours":24}`（整数 `1..168`，默认 `24`），非法参数返回 `400 invalid_reminder_action`。写入与私密审计 Event `reminder_state_updated` 在同一事务中提交，成功返回 `200`：

```json
{
  "ok": true,
  "state": {
    "reminderKey": "calendar:evt-1:2026-12-27T10:00:00+08:00",
    "status": "snoozed",
    "effectiveFireAt": "2026-12-27T02:05:00.000Z",
    "deliveryKey": "calendar:evt-1:2026-12-27T10:00:00+08:00@2026-12-27T02:05:00.000Z",
    "snoozedUntil": "2026-12-27T02:05:00.000Z",
    "mutedUntil": null,
    "dismissedAt": null,
    "updatedAt": "2026-12-27T01:50:00.000Z"
  }
}
```

- `PUT /reminders/preferences`：严格校验非空部分对象（拒绝未知字段；`mutedUntil` 为带偏移有效 ISO 时间或 `null`，规范化为 UTC ISO；开关字段布尔；时间字段 `HH:MM`；提前分钟整数 `0..1440`），非法返回 `400 invalid_reminder_preferences`。持久化至 `runtime_settings(scope='reminders')` 并写私密审计 Event，成功返回 `200 {"ok":true,"preferences":{...},"muted":false,"mutedUntil":null}`。

## 离线验证

`npm.cmd run verify:ci` 和 `npm.cmd run verify:local` 在 API 契约后运行以下专项。均使用临时 SQLite、模拟模型、合成配置和回环 HTTP。

```powershell
node apps/persona/scripts/run-contract.mjs apps/persona/src/application/maimemo-contract.ts
node apps/persona/scripts/run-contract.mjs apps/persona/src/application/maimemo-oidc-contract.ts
node apps/persona/scripts/run-contract.mjs apps/persona/src/application/vocab-plan-contract.ts
node apps/persona/scripts/run-contract.mjs apps/persona/src/application/reminders-contract.ts
node apps/persona/scripts/run-contract.mjs apps/persona/src/application/management-contract.ts
```
