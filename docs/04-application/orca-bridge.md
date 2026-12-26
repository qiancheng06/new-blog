# Today 项目与 Orca 桥接

## 本机启动

使用 Node 22 和本机运行中的 Orca。仅在受信任目录、PATH 指向官方原生 orca 可执行文件的 Orca 会话中启动。Windows 用 Get-Command orca 核对 orca.exe，禁止指向 cmd 包装器或其他同名程序。使用获准向目标发信的独立会话，继承 ORCA_TERMINAL_HANDLE 或 ORCA_AGENT_SESSION_ID。不要手填 --from、冒充主人或复用受限 worker。没有身份时脚本拒绝启动。身份存在也不保证可发送，CLI 拒绝时不切换通道。

1. 由 Web 或已配对 Windows 按[管理契约](management.md)设置 /integrations/orca/config 的 enabled、syncToken 和 staleAfterSeconds。使用独立的高熵 ASCII 令牌（16–4096 字符，无空白），通过本机秘密管理注入同值 ORCA_SYNC_TOKEN。轮换后重启脚本。远端只用受保护 HTTPS 网关，可同时注入 CF_ACCESS_CLIENT_ID 和 CF_ACCESS_CLIENT_SECRET。不要公开 API 端口。
2. 本机只读核对 `orca bot list --json`、`orca bot chats --bot 架构师 --json`、`orca bot item list --bot 架构师 --limit 1 --json`、`orca bot item show <编号> --json`、`orca bot work list --bot 架构师 --json`。原始输出留在本机。CLI 没有提供可靠的全群名册和主控发现，按 Orca 界面确认后显式配置。下例仅在确认为该主控时使用。只配置获准同步的 Bot，单 Bot 可用空 groups。主机别名固定且不含真实机器路径。
3. 在仓库根 PowerShell 执行。**一次运行也会执行真实队列**。选一种运行模式，勿与旧同步器或其他实例并行指向同一服务。

```powershell
$env:ORCA_BRIDGE_ROOT = 'http://127.0.0.1:3001'
$env:ORCA_BRIDGE_CONFIG = '{"sourceHost":"local-pc","bots":["架构师","前台与内容","核心后端","多端客户端","基建与验收","考研规划师","泽矩官网开发"],"groups":[{"name":"person agent","botNames":["架构师","前台与内容","核心后端","多端客户端","基建与验收","考研规划师"],"controller":"架构师"}],"autoProgress":true}'
node apps/persona/scripts/orca-bridge.mjs --once
# 或前台轮询，Ctrl+C 停止
node apps/persona/scripts/orca-bridge.mjs --poll 30
```

ROOT 只接受服务根，禁止用户名、路径、查询和重定向，明文仅限 127.0.0.1 和 [::1]。轮询间隔 1–86400 秒，每轮完成后等待。每轮先上传快照，再认领最多 10 条并逐条处理。HTTP 超时 10 秒，CLI 超时 8 秒，子进程仅继承系统运行和 Orca 本机身份所需变量，无同步或网关令牌。无监听端口，无后台安装。失败只输出固定诊断，查看项目回执核实每条结果。单次退出 0 表示轮次及回执传输完成，仍可能有 failed。

## 工作台与设备接口

W 为 /api，M 为 /api/mobile/v1。W 依赖可信工作台网关和既有来源限制，拒绝设备 Bearer。M 先验唯一配对设备 Bearer，缺失、无效、过期或撤销返回 401。Web、Windows 和 Android（含平板）都能读项目、读回执和提交三类操作。仅 W 和设备表中 platform 为 windows 的 M 可改绑定，Android 含绑定的 PATCH 整体 403 windows_required。原生可无 Origin，M 项目路径支持 http://tauri.localhost 和 OPTIONS 204。平台头、UA、请求体无权指定来源。所有写入用 application/json，最多 64 KiB。

GET /projects 的 items 和 GET /projects/:id 的 project 增加 orcaBinding，原项目和新建项目默认 null。PATCH /projects/:id 返回 200 {eventId,project}，可和进展开关、stage、progressPercent、reason 合并，详情和状态单独提交。以下各行为独立请求。

```json
{"orcaBinding":{"targetType":"group","targetName":"person agent","botNames":["架构师","核心后端"],"autoWriteProgress":true}}
{"orcaBinding":{"targetType":"bot","targetName":"泽矩官网开发"}}
{"orcaBinding":null}
```

名称须与快照完全一致，1–64 字符，以字母、汉字或数字起始，后续还可有空格、下划线、点和短横线，禁止首尾空格及连续点。botNames 若给出须为 1–50 个不重复的合法成员，限定可见和可投递范围。单 Bot 只能指定自身。先同步再绑定。autoWriteProgress 省略视为关闭。

GET /projects/:id/orca 返回 200，示例省略旧版 Bot 统计字段。未绑定时 binding 为 null 且 matchedItems 为空。群组要求 chatTitle 精确等于群名且拥有者属于授权成员，单 Bot 按拥有者精确匹配。重复身份或歧义编号不能执行。

```json
{
  "binding":{"targetType":"group","targetName":"person agent"},
  "orcaStatus":{"configured":true,"enabled":true,"connected":true,"status":"fresh","lastSyncAt":"2026-12-26T08:00:00Z","staleAfterSeconds":900,"activeWorkers":1,"needsYou":1,"inProgress":0,"errorMessage":null},
  "availableGroups":[{"name":"person agent","botNames":["核心后端","架构师"],"controller":"架构师"}],
  "availableBots":[{"name":"架构师","role":"codex"},{"name":"核心后端","role":"codex"}],
  "matchedItems":[{"number":7,"botName":"核心后端","title":"确认范围","status":"needs_you","needsDecision":true,"chatTitle":"person agent","askQuestion":"继续吗？","askOptions":["是","否"],"waitsOn":null,"updatedAt":"2026-12-26T07:59:00Z"}],
  "recentCommands":[]
}
```

connected 表示同步已启用且最近收到新鲜快照。status 还可能为 unconfigured、disabled、unsynced、stale。lastSyncAt 使用服务端接收时间。recentCommands 为最新 20 条。POST /projects/:id/orca/commands 只接受以下三种 JSON，第三种要求空对象。目标、来源、租约等均由服务端决定。

```json
{"action":"answer_needs_you","payload":{"itemNumber":7,"answerText":"是"}}
{"action":"dispatch_task","payload":{"subject":"核对范围","body":"请核对并回报","botName":"核心后端"}}
{"action":"request_sync","payload":{}}
```

答复要求正整数编号、当前仍为 needs_you 的可答事项及 1–1000 字符决定。派单要求 1–120 字符标题和 1–2000 字符正文。botName 可省，群组用本机确认的 controller，必须在允许范围内。单 Bot 不允许改投。文本单行、非空，禁止控制字符、路径、凭据、CLI 开关和命令连接符。引号和中文按数据传递。request_sync 在下次认领时立即再推一次。

POST 成功 201 {eventId,command} 仅表示入队。GET 同路径 ?limit=20（1–100）返回 200 {items,limit}，时间降序，条目和 command、recentCommands 同形。

```json
{"id":"示例编号","projectId":"项目编号","action":"request_sync","targetType":"group","targetName":"person agent","payload":{},"status":"pending","requestedBy":"android","createdAt":"2026-12-26T08:00:00.000Z","expiresAt":"2026-12-26T08:15:00.000Z","claimedAt":null,"completedAt":null,"resultSummary":null,"errorMessage":null}
```

requestedBy 为 web、windows、android。状态为 pending、claimed、succeeded、failed、expired。错误体 {error}。非法 action、字段、目标、文本、limit 为 400，来源或平台不允许 403，不存在或不可见 404，未绑定、过时、重复决定、暂停、租约冲突 409，超限 413，类型错误 415，停用或未配置 503，内部错误 500。答复一旦认领同一问题版本便不能重复投递，失败或结果不明时回 Orca 人工核对。

## 同步与执行协议

仅 W 的机器接口，强制无 Origin 和当前专用 Authorization Bearer。不接受设备或进展 Bot 凭据。带 Origin 403，停用 503，鉴权失败 401，no-store。SQLite 初始化幂等补 projects.orca_binding_json 并创建 orca_commands。变更绑定、指令和进展与各自不可变审计 Event 同事务，不触发画像更新。

- POST /orca/snapshot 延用[版本 1 信封和返回](api-smoke-test.md#orca-快照)。新增可选 groups、bots[].role 和上例事项扩展字段。groups 最多 50 个，controller 可省，bots 仍最多 50 条，除 name 外的原统计字段可省，items 的 needsDecision 可省。chatTitle 最多 120、waitsOn 200、askQuestion 500、askOptions 最多 12 个各 160 字符。旧快照不推断群归属。脚本只认本机唯一开放的 bot-group-member- 会话 ID 和精确群名，私聊或不确定归属上传 null。仅取各 Bot 前 100 个开放事项，优先保留待答项，最多上传 100 个。活跃数来自 bot work list。未知问题格式禁答。只上传白名单摘要，禁止原始对话、路径和密钥。过滤器不能识别任意自然语言秘密，配置前检查可见范围。
- GET /orca/commands/pending?limit=10（1–10）在 SQLite IMMEDIATE 事务认领，返回 {commands:[...]}。每条增加 lease 和 context（botName、sourceHost、答复的 item，旧群快照可用 allowed 限制本机主控，重同步为空）。待领 15 分钟，认领后租约 120 秒，不重领。解绑、换绑、权限撤销或对应问题变化使旧指令失效。执行前用 X-Orca-Lease 请求 GET /orca/commands/pending?check=<id> 复核，200 {ok:true}，不另领。服务端核验与外部投递之间仍有短暂竞态。
- 本机再次核对 Bot、配置和群聊，决定还用 bot item show 核对拥有者、题目、选项及更新时间。使用 `orca orchestration send --to bot:<name> --type handoff --subject <标题> --body-file - --json`，群派单额外传 --chat 群成员会话 ID，决定改用 --item 编号。CLI 支持 handoff 和 question 唤醒，status 可能仅记账。--item 在原会话消失时可能退回 Home Chat。同会话投递会被拒绝。CLI 无独立 answer 子命令，转达决定不伪造主人评论、不自动关闭或承诺事项状态改变。
- POST /orca/commands/:id/ack 同样带 X-Orca-Lease。status 必填，resultSummary 和 errorMessage 各至多 500 字符。autoProgress 可省，summary 必填且至多 2000，stage 至多 120，progressPercent 为 0–100 整数，sourceRef 至多 255。示例为 `{"status":"succeeded","resultSummary":"已投递","autoProgress":{"summary":"已投递任务，等待 Bot 处理","sourceRef":"指令编号"}}` 或 `{"status":"failed","errorMessage":"未能确认投递"}`。仅成功且附进展且当前 allowBotAutoProgress 和绑定 autoWriteProgress 都开启时，在同一事务写一条 bot / Orca 进展，沿用[编辑和撤回](management.md)。脚本还要求本机 autoProgress 为 true，重同步不生成进展。相同租约和回执重放返回 200 {ok:true}，不会再写。不同回执、未领或超时首次确认返回 409。脚本仅补发一次相同 ACK，丢失后不重做外部操作。expired 不保证从未投递。

离线契约运行 `node apps/persona/scripts/run-contract.mjs apps/persona/src/application/orca-bridge-contract.ts`，使用独立临时库、空 Vault、模拟 CLI 和本地 HTTP 服务，已纳入 verify:ci 和 verify:local。
