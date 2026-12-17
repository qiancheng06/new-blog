# Orca Level-2 只读快照同步（`deploy/orca-sync.mjs`）

> 本文档说明如何在本地工作站采集只读 Orca 状态快照、完成本地白名单脱敏，并单向推送至本地 Persona API 或 NAS/PVE 生产环境。

---

## 1. 安全边界（Level-2 只读白名单）

- **单向只读采集**：脚本仅调用本机只读命令（`orca bot list --json`、按 bot 作用域的 `orca bot item list --bot <name> --everyone --limit 100 --json` 与可选的 `orca bot work list --bot <name> --json`）；当 `work list` 不可用或出错时自动降级为 `activeWorkers: 0`，不阻塞主同步。
- **严格本地白名单构造**：仅保留以下字段，绝不透传原始 CLI 对象：
  - 顶层：`schemaVersion`（`1`）、`generatedAt`（ISO8601）、`sourceHost`（截断 `<= 64` 字符，空值回退 `localhost`）、`summary`（汇总未截断前发现的总数 `botsTotal` / `itemsOpen` 等）、`bots`、`items`
  - `bots[]`（按 `needsYou`、`openItems`、`activeWorkers` 降序并保持原序，上限 `50` 条）：`name`（`<= 64` 字符）、`agent`（`<= 64` 字符，空值回退 `unknown`）、`paused`、`openItems`、`needsYou`、`activeWorkers`
  - `items[]`（上限 `100` 条）：`number`、`botName`（`<= 64` 字符，与 `bots[].name` 同步截断）、`title`（非空且 `<= 160` 字符，空值/纯控制符回退 `未命名事项 #<number>`）、`status`（仅保留 `needs_you | in_progress | waiting | planned`，按 `needs_you` 优先再按 `updatedAt` 降序）、`needsDecision`（布尔值）、`updatedAt`（合法 ISO8601，缺失或非法时回退 `generatedAt`）
- **体积与协议护栏**：序列化前校验 UTF-8 字节长度并控制在 `<= 60,000` 字节（严格低于服务端 `64 KiB` / `65,536` 字节上限）；超限时从 `items[]` 尾部裁剪最低优先级条目并保留 `summary` 总数。
- **严格禁止外传**：`description`、`doneMeans`、`question` / `question.text`、对话记录、本机文件路径、任何密钥或 Token；脚本报错日志与 HTTP 失败输出同样不打印任何凭证或请求头。

---

## 2. 生成 `ORCA_SYNC_TOKEN` 与服务端配置

### 2.1 生成高强度随机 Token（推荐 32 字节 Hex）

任选一种方式在本地生成（切勿提交到仓库）：

```powershell
# PowerShell + Node 22（推荐）
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

```bash
# Linux / Git Bash
openssl rand -hex 32
```

### 2.2 写入 Persona 后端环境文件

- **NAS / PVE VM 生产环境**（`deploy/nas/.env`，模板见 `deploy/nas/.env.example`）：

  ```dotenv
  ORCA_SYNC_TOKEN=<刚生成的64位hex>
  ORCA_SNAPSHOT_STALE_SECONDS=900
  ```

  `deploy/nas/compose.yaml` 已在 `persona-api` 服务中透传上述两个可选变量（不新增容器或宿主机端口）。修改 `.env` 后重建 `persona-api` 生效：

  ```bash
  docker compose --project-name persona-nas --env-file deploy/nas/.env \
    -f deploy/nas/compose.yaml -f deploy/nas/compose.existing-tunnel.yaml \
    up -d --no-build --force-recreate --wait persona-api
  ```

- **本地开发后端**：在仓库根 `.env` 中设置相同的 `ORCA_SYNC_TOKEN`（与可选 `ORCA_SNAPSHOT_STALE_SECONDS=900`）。

---

## 3. 本地脱敏预览与离线自检

推送前先用无网络模式确认采集与脱敏结果：

```powershell
# 1. 运行无网络白名单脱敏与排序/截断单测
npm.cmd run test:orca-sync

# 2. 本地只读预览最终 JSON（不发起任何网络请求，无需 ORCA_SYNC_TOKEN）
npm.cmd run sync:orca:dry-run
```

---

## 4. 推送目标与环境变量配置

`deploy/orca-sync.mjs` 读取以下环境变量（也支持通过 `--target <url>` 覆盖目标地址、通过 `--env-file <path>` 读取独立密钥文件；显式进程环境变量优先于文件）：

| 变量 | 必填 | 说明 |
| --- | --- | --- |
| `ORCA_SYNC_TARGET_URL` | 推送模式必填（或传 `--target`） | 目标接口 URL（见下表三种模式） |
| `ORCA_SYNC_TOKEN` | 推送模式必填 | 以 `Authorization: Bearer <token>` 发送，须与服务端一致 |
| `CF_ACCESS_CLIENT_ID` | 公网 Cloudflare Access 必填 | 与 `CF_ACCESS_CLIENT_SECRET` 成对配置，附加 `CF-Access-Client-Id` 请求头 |
| `CF_ACCESS_CLIENT_SECRET` | 公网 Cloudflare Access 必填 | 与 `CF_ACCESS_CLIENT_ID` 成对配置，附加 `CF-Access-Client-Secret` 请求头 |
| `ORCA_CLI_COMMAND` | 可选 | 自定义 Orca CLI 可执行路径，默认 `orca` |

### 三种目标地址示例

| 场景 | 目标 URL | 所需鉴权变量 |
| --- | --- | --- |
| **本机 Persona 后端** | `http://127.0.0.1:3001/api/orca/snapshot` | `ORCA_SYNC_TOKEN` |
| **局域网直连 NAS/VM 网关** | `http://<NAS-IP>:8080/persona-api/api/orca/snapshot` | `ORCA_SYNC_TOKEN` |
| **公网 Cloudflare Access** | `https://workbench.knotcloud.site/persona-api/api/orca/snapshot` | `ORCA_SYNC_TOKEN` + `CF_ACCESS_CLIENT_ID` + `CF_ACCESS_CLIENT_SECRET` |

手动单次推送验证（以本机为例）：

```powershell
$env:ORCA_SYNC_TARGET_URL = "http://127.0.0.1:3001/api/orca/snapshot"
$env:ORCA_SYNC_TOKEN = "<your-token>"
npm.cmd run sync:orca
```

> 若走公网域名，请先在 Cloudflare Zero Trust → Access → Service Auth 创建 Service Token，并在 `workbench.knotcloud.site` 的 Access Policy 中为该 Service Token 添加 **Service Auth** 放行规则，再配置 `CF_ACCESS_CLIENT_ID` 与 `CF_ACCESS_CLIENT_SECRET`。推送请求固定 10 秒超时。

---

## 5. Windows 任务计划程序（每 3 分钟静默推送）

建议把推送配置放在仓库外的受保护用户目录（切勿放进 Git 仓库，也避免把 Token 写进命令行参数）：

### 5.1 创建私有配置文件（仓库外）

例如创建 `%USERPROFILE%\.config\persona-orca-sync.env`（仅当前用户可读）：

```dotenv
ORCA_SYNC_TARGET_URL=https://workbench.knotcloud.site/persona-api/api/orca/snapshot
ORCA_SYNC_TOKEN=<your-token>
CF_ACCESS_CLIENT_ID=<optional-cf-client-id>
CF_ACCESS_CLIENT_SECRET=<optional-cf-client-secret>
# 如计划任务环境 PATH 未包含 orca，可显式填写绝对路径：
# ORCA_CLI_COMMAND=C:\Users\<you>\AppData\Local\Programs\orca\resources\bin\orca.exe
```

先手动试跑一次确认返回 `HTTP 200`：

```powershell
node C:\path\to\blog\deploy\orca-sync.mjs --env-file "$env:USERPROFILE\.config\persona-orca-sync.env"
```

### 5.2 注册每 3 分钟静默定时任务

使用 PowerShell 注册当前用户登录态下的后台任务（无弹窗、超时保护、不并发重叠）：

```powershell
$repoRoot = "C:\path\to\blog"
$nodeExe  = (Get-Command node.exe).Source
$envFile  = "$env:USERPROFILE\.config\persona-orca-sync.env"

$action = New-ScheduledTaskAction `
  -Execute $nodeExe `
  -Argument "`"$repoRoot\deploy\orca-sync.mjs`" --env-file `"$envFile`"" `
  -WorkingDirectory $repoRoot

$trigger = New-ScheduledTaskTrigger `
  -Once -At (Get-Date).AddMinutes(1) `
  -RepetitionInterval (New-TimeSpan -Minutes 3) `
  -RepetitionDuration (New-TimeSpan -Days 3650)

$settings = New-ScheduledTaskSettingsSet `
  -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries `
  -StartWhenAvailable `
  -MultipleInstances IgnoreNew `
  -ExecutionTimeLimit (New-TimeSpan -Minutes 1)

Register-ScheduledTask `
  -TaskName "Persona-Orca-Snapshot-Sync" `
  -Action $action `
  -Trigger $trigger `
  -Settings $settings `
  -Description "Push sanitized Level-2 read-only Orca snapshot to Persona API every 3 minutes"
```

> 说明：由于任务直接调用 `node.exe`（非 `powershell.exe`）且 `orca-sync.mjs` 子进程启用了 `windowsHide: true`，若仍希望在交互桌面彻底隐藏控制台窗口，可在“任务计划程序 → 任务属性 → 常规”中选择 **不管用户是否登录都要运行**（需注意仅当本机 Orca 守护进程可被该会话访问时使用），或用 `wscript.exe` / 隐藏窗体包装器启动。

常用运维命令：

```powershell
# 手动立即触发一次
Start-ScheduledTask -TaskName "Persona-Orca-Snapshot-Sync"

# 查看上次运行时间与返回码（0 表示成功）
Get-ScheduledTaskInfo -TaskName "Persona-Orca-Snapshot-Sync"

# 停用或删除任务
Disable-ScheduledTask -TaskName "Persona-Orca-Snapshot-Sync"
Unregister-ScheduledTask -TaskName "Persona-Orca-Snapshot-Sync" -Confirm:$false
```

---

## 6. 排障速查

- **`HTTP 401`**：检查本地 `ORCA_SYNC_TOKEN` 与服务端 `deploy/nas/.env`（或 `.env`）是否完全一致，且服务端已重启加载。
- **`HTTP 403` 或被 Cloudflare Access 拦截重定向**：公网推送时确认同时配置了 `CF_ACCESS_CLIENT_ID` 与 `CF_ACCESS_CLIENT_SECRET`，且 Access Policy 动作类型为 `Service Auth`。
- **`ENOENT` 找不到 `orca`**：在 `--env-file` 中显式指定 `ORCA_CLI_COMMAND=<orca.exe 绝对路径>`。
- **`activeWorkers` 始终为 `0`**：当本机 Orca 版本不支持 `orca bot work list` 或当前无运行中 worker 时属于正常降级，不影响 bots/items 同步。
