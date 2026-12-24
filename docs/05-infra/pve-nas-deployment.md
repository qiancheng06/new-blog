# Persona PVE/NAS 部署手册

> **快速入口**：全部服务端口、数据目录、一键健康自检及三套标准启停命令见根目录权威速查 [deploy.md](../../deploy.md)。本文提供 PVE 虚拟机准备、Cloudflare Access 配置、PWA 验收与完整排障细节。

本文是当前 Persona 的 PVE/NAS 完整部署手册，目标是在 N5 Pro 的 Proxmox VE（PVE）上运行工作台，并让手机以 PWA 访问日历、AI 和记忆功能。

本版本只对外提供 Workspace 一个公网入口。公开博客（`:5175`）与 Obsidian 知识库浏览（`:5174`）已冻结且不纳入当前主线投入；Hermes Agent（`:8642`）作为可选私有推理后端保留（`--profile hermes`）。

## 1. 当前架构

PVE 宿主机只负责虚拟化；应用运行在一台 Debian 虚拟机里的 Docker Compose 中。

```text
手机 PWA / 桌面浏览器
        |
        v
Cloudflare Access（GitHub 登录）
        |
现有 iKuai Cloudflare Tunnel
        |
        v
PVE VM 固定内网 IP:8080
     Caddy :80
       |------------------ /persona-api/* -> persona-api :3001 -> SQLite
       |
       +------------------ /*             -> workspace :5173

PVE
└── Debian 12 VM
    └── Docker Compose
        ├── workspace
        ├── persona-api
        └── caddy
```

浏览器只访问一个来源，例如 `https://workbench.knotcloud.site`。浏览器请求
`/persona-api/*`，Caddy 在 Docker 私有网络内转发到 API，因此不会因为多个容器产生跨域问题。

当前推荐模式复用 iKuai 上已有的 Cloudflare Tunnel，PVE VM 不启动 `cloudflared`；Compose 使用一个自建 `persona-nas` 应用镜像启动 Workspace、Persona API 和备份任务，Caddy 使用官方镜像。若将来需要 VM 独立连接 Tunnel，仍可启用 `dedicated-tunnel` profile。后续可以拆成 Workspace/API 两个自建镜像，但不是首轮 PWA 上线的前置条件。

## 2. PVE 虚拟机

推荐使用完整 VM，不把 Docker 直接装在 PVE 宿主机，也不把 Docker-in-LXC 作为第一版生产环境。

### 推荐规格

| 资源 | 日常运行 | 首次构建建议 |
| --- | ---: | ---: |
| vCPU | 2 | 4 |
| 内存 | 4 GB | 8 GB |
| 系统盘 | 40 GB | 40 GB |
| 数据盘 | 本地 SSD，100 GB 起 | 本地 SSD，100 GB 起 |
| 架构 | x86_64 | x86_64 |

创建 Debian 12 或 Ubuntu 24.04 VM，网卡桥接到 `vmbr0`，给 VM 配置 DHCP 保留地址或静态地址。

数据盘在 VM 内挂载到本地路径，例如：

```text
/srv/persona/data       SQLite 运行数据
/srv/persona/backups    SQLite 备份
/srv/persona/vault      可选的 Obsidian Vault
```

不要把 SQLite 运行目录放到 SMB/NFS 网络共享。PVE 快照可以作为升级保护，但不能替代独立备份。

### VM 防火墙边界

- 只允许局域网管理 SSH。
- 不把 `3001`、`5173` 或 Caddy 的 `80` 发布到路由器公网。
- Cloudflare Tunnel 从 VM 主动连接 Cloudflare，不需要端口转发。
- PVE 管理端口只允许管理网段访问。

## 3. 安装 Docker

以下命令在 Debian/Ubuntu VM 内执行：

```bash
sudo apt update
sudo apt install -y ca-certificates curl git
curl -fsSL https://get.docker.com | sh
sudo usermod -aG docker "$USER"
```

重新登录 VM 后确认：

```bash
docker --version
docker compose version
```

不要在 PVE 宿主机执行项目的 Docker Compose 命令。

## 4. 准备持久化目录

在 VM 内执行，路径按实际 SSD 挂载点调整：

```bash
sudo mkdir -p /srv/persona/data
sudo mkdir -p /srv/persona/backups
sudo chown -R 1000:1000 /srv/persona/data /srv/persona/backups
```

容器中的 `node` 用户使用 UID 1000。首次启动会在数据目录创建空的 `persona-os.db`。

## 5. Cloudflare Tunnel 和 Access

### 5.1 创建 Tunnel

在 Cloudflare Zero Trust 控制台：

1. 创建一个 dashboard-managed Tunnel。
2. 添加公共主机名 `workbench.knotcloud.site`，或你选择的 Persona 子域名。
3. 服务地址填写 `http://<PVE_VM_LAN_IP>:8080`，本机填写 `http://192.168.50.61:8080`。
4. 创建 Self-hosted Access Application，主机名使用同一个 `workbench.knotcloud.site`。
5. 添加 GitHub Identity Provider。
6. Allow 规则只包含实际使用的 GitHub 账号。
7. 复用 iKuai 连接器时，不需要把 Tunnel Token 放进 PVE VM；不要在 VM 内启动第二个 `cloudflared`。

Access 应用和 Tunnel 主机名必须完全一致。不要给 `persona-api` 单独创建公网域名。
当前已有 Tunnel 的连接器需要能够访问 PVE VM 的固定局域网 IP；PVE 防火墙只允许该连接器所在局域网访问 Caddy 端口。

### 5.2 公网安全边界

- 只公开 `https://workbench.knotcloud.site`。
- Persona API 端口 `3001` 不发布到宿主机。
- `PERSONA_ALLOWED_ORIGINS` 只填写 `https://workbench.knotcloud.site`。
- 不使用 `*` CORS。
- API Key、Telegram Token、Tunnel Token 只放 VM 的 `deploy/nas/.env`。

## 6. 获取代码和配置

完整项目已经合并到 GitHub 默认 `master` 分支。VM 内执行：

```bash
sudo mkdir -p /opt
sudo git clone -b master https://github.com/qiancheng06/new-blog.git /opt/persona
sudo chown -R "$USER":"$USER" /opt/persona
cd /opt/persona
cp deploy/nas/.env.example deploy/nas/.env
chmod 600 deploy/nas/.env
```

编辑 `deploy/nas/.env`：

```dotenv
PERSONA_IMAGE=persona-nas:local
PERSONA_DATA_DIR=/srv/persona/data
PERSONA_BACKUP_DIR=/srv/persona/backups
PERSONA_BACKUP_RETENTION_DAYS=30
PERSONA_GATEWAY_BIND_IP=192.168.50.61
PERSONA_GATEWAY_PORT=8080

PERSONA_ALLOWED_ORIGINS=https://workbench.knotcloud.site
CLOUDFLARE_TUNNEL_TOKEN=复用iKuai Tunnel时留空

# NAS 使用真实服务端模型，不使用 mock。
LLM_PROVIDER=deepseek
LLM_MODEL=deepseek-chat
OPENAI_API_KEY=sk-your_deepseek_key_here

PERSONA_ANALYSIS_ENDPOINT=
PERSONA_ANALYSIS_MODEL=
PERSONA_ANALYSIS_API_KEY=
PERSONA_TIME_ZONE=Asia/Shanghai
PERSONA_DAILY_SUMMARY_ENABLED=true
PERSONA_OBSIDIAN_SNAPSHOT_ENABLED=false
```

NAS 使用真实服务端模型。真实模型密钥只进入后端容器，不会写入前端或 PWA。CI 和本地契约测试仍可显式使用 `mock`，但不代表生产运行模式。

## 7. 构建和启动

在 `/opt/persona` 执行：

```bash
# 静默校验 Compose 配置（务必加 --quiet，避免把密钥打印到终端）
docker compose \
  --env-file deploy/nas/.env \
  -f deploy/nas/compose.yaml \
  -f deploy/nas/compose.existing-tunnel.yaml \
  config --quiet

docker compose \
  --env-file deploy/nas/.env \
  -f deploy/nas/compose.yaml \
  -f deploy/nas/compose.existing-tunnel.yaml \
  build

docker compose \
  --env-file deploy/nas/.env \
  -f deploy/nas/compose.yaml \
  -f deploy/nas/compose.existing-tunnel.yaml \
  up -d

docker compose \
  --env-file deploy/nas/.env \
  -f deploy/nas/compose.yaml \
  -f deploy/nas/compose.existing-tunnel.yaml \
  ps
```

预期服务：

- `persona-api`：健康检查 `/health` 通过。
- `workspace`：健康检查 `/calendar` 通过。
- `gateway`：健康检查 `/healthz` 通过。
- 现有 Tunnel 模式下，`cloudflared` 不在 VM 内运行；iKuai 连接器访问 Caddy 的固定内网地址。

现有 Tunnel 模式下，Compose 只把 Caddy 发布到 PVE VM 的固定局域网端口，例如本机的 `192.168.50.61:8080`；Persona API 仍不发布。若改用 VM 内专用 Tunnel，则使用 `dedicated-tunnel` profile，并移除 existing-tunnel override。

## 8. 手机 PWA 验收

1. 手机浏览器打开 `https://workbench.knotcloud.site/calendar`。
2. 完成 Cloudflare GitHub 登录。
3. 确认月、周、日视图可以切换。
4. 确认点击日期只改变选中日期，不自动切换视图。
5. 创建全天和定时事件。
6. 创建、修改、删除自定义标签。
7. 用电脑和手机同时修改同一事件，确认冲突返回 `409` 并提示刷新。
8. iPhone Safari 使用“添加到主屏幕”；Android Chrome 使用“安装应用”。
9. 断网后允许查看已加载页面，创建、编辑、删除必须禁用；恢复网络后重新刷新。
10. 重启 Compose 后确认日历数据仍存在。

PWA 的 Service Worker 只缓存图标、静态资源和离线页，不缓存 Persona API、日历、AI 回复、记忆或密钥。

## 9. 数据、备份和恢复

Persona 的 SQLite 位于：

```text
/srv/persona/data/persona-os.db
```

数据库可能同时产生 WAL/SHM 文件。不要只复制某一个 SQLite 文件作为在线备份。

### 每日备份

执行：

```bash
docker compose \
  --env-file deploy/nas/.env \
  -f deploy/nas/compose.yaml \
  -f deploy/nas/compose.existing-tunnel.yaml \
  --profile maintenance run --rm backup
```

建议使用 PVE/NAS 任务调度器每日运行，备份目录保留至少 30 天。

### 升级前备份

```bash
PERSONA_BACKUP_LABEL=pre-upgrade \
docker compose \
  --env-file deploy/nas/.env \
  -f deploy/nas/compose.yaml \
  -f deploy/nas/compose.existing-tunnel.yaml \
  --profile maintenance run --rm backup
```

升级前同时创建 PVE VM 快照。快照用于快速回退，SQLite 备份用于独立恢复。

### 恢复与回滚操作（P0-03 已完成隔离演练）

完整的离线完整性校验、停服归档、清理旧 WAL/SHM、恢复与失败回滚命令及实测耗时记录，见 [SQLite 备份、恢复与回滚操作手册](./sqlite-backup-restore.md)。

## 10. 发布方式：自动 CD（主路径）与手动应急回退

当前生产发版主路径已通过 `.github/workflows/ci.yml` 与 `deploy/vm/deploy-release.sh` 落地：

- **主路径（推荐）**：代码经 PR 合并到 `master` 后，打 `vMAJOR.MINOR.PATCH` 标签并推送 → GitHub Actions 完成双平台验证与 `linux/amd64` 镜像推送至 GHCR → 等待 `production` Environment 审批 → PVE VM 上的 self-hosted Runner 自动执行 `deploy/vm/deploy-release.sh`（备份 SQLite → `pull` 不可变版本 → `up -d --no-build --wait` → 内部健康检查）。详见 [ci-cd-learning-guide.md](./ci-cd-learning-guide.md) 与 [release-readiness.md](./release-readiness.md)。
- **可选 Hermes 切换**：如在已有 VM 上启用 Hermes 或一键切回 DeepSeek，务必复用同一 `--project-name persona-nas` 与现有 Tunnel 覆盖文件，命令见 [deploy.md](../../deploy.md) 方案三与 [docs/02-persona/hermes-migration.md](../02-persona/hermes-migration.md)。
- **应急手动构建（仅首次初始化或 Runner 不可用时）**：

```bash
cd /opt/persona
git fetch origin
git checkout master
git pull --ff-only origin master

# 先做 SQLite 备份，再构建和重启
PERSONA_BACKUP_LABEL=pre-manual \
docker compose --project-name persona-nas --env-file deploy/nas/.env \
  -f deploy/nas/compose.yaml -f deploy/nas/compose.existing-tunnel.yaml \
  --profile maintenance run --rm backup

docker compose --project-name persona-nas --env-file deploy/nas/.env -f deploy/nas/compose.yaml -f deploy/nas/compose.existing-tunnel.yaml build
docker compose --project-name persona-nas --env-file deploy/nas/.env -f deploy/nas/compose.yaml -f deploy/nas/compose.existing-tunnel.yaml up -d --wait
node deploy/ops-health.mjs --mode nas --env-file deploy/nas/.env
```

不要在生产 VM 上直接跟随不稳定分支。稳定发布应使用已验证的 `master` commit 或 `v*` tag。

### 回滚

1. 确认目标上一个已验证的 `v*` tag 与不可变 GHCR 镜像版本。
2. 先保留当前现场 SQLite 备份（不要覆盖或删除刚生成的备份）。
3. 若无不兼容 schema 变更，以目标旧版本执行 `pull` + `up -d --no-build --wait`；若涉及数据库回退，严格按 [sqlite-backup-restore.md](./sqlite-backup-restore.md) 清理旧 WAL/SHM 后恢复备份。
4. 运行 `node deploy/ops-health.mjs --mode nas --env-file deploy/nas/.env` 并验证公网 `/calendar`、`/ai` 数据。

## 11. GitHub CI/CD

### 当前 CI / CD 流水线

工作流文件是 `.github/workflows/ci.yml`，触发条件为：

- Pull Request（仅验证与构建镜像，不推送 GHCR，不部署）。
- push 到 `master`（验证并推送 `latest` 与 `sha-*` 镜像，不触发 VM 部署）。
- push `v*` 版本标签（验证提交属于 `origin/master` → 推送 `X.Y.Z` 不可变镜像 → 经 `production` 审批后触发 `deploy-vm`）。

`verify` job 在 Ubuntu 和 Windows 矩阵中执行：

1. Node.js 22。
2. `npm ci`。
3. `npm run verify:ci`（覆盖后端构建、契约测试、部署契约、Workspace/Blog 构建与文档旧引用检查）。
4. `git diff --exit-code` 确认验证过程没有改写已跟踪文件。

`nas-image` job 依赖 `verify` 全部通过后执行：

1. 对 `v*` tag 校验目标提交属于 `origin/master`。
2. 校验 Compose 配置。
3. 使用 Buildx 构建 `linux/amd64` 并利用 GitHub Actions cache 加速。
4. PR 仅验证构建；`master` 发布 `latest` 与 `sha-*`；`v*` 发布不可变版本镜像到 GHCR。

`deploy-vm` job 仅对 `v*` tag 且在 `nas-image` 通过后执行：

1. 等待 GitHub `production` Environment 人工审批。
2. 调度到 VM 自托管 Runner（`[self-hosted, linux, x64, persona-vm-production]`）。
3. 执行 `bash deploy/vm/deploy-release.sh "${GITHUB_REF_NAME}"`：自动备份 SQLite、拉取固定镜像、无本地构建重启并校验容器与 HTTP 端点健康。

> **历史说明**：早期版本的“Ubuntu `verify:ci` 失败阻塞”与“自动 CD 暂未启用”均已解决并上线；当前每次发布前的最终就绪核查清单见 [release-readiness.md](./release-readiness.md)。

### 推荐发布门禁

```text
develop 集成验证（verify:local）
  -> Pull Request -> master
  -> Ubuntu + Windows verify + linux/amd64 image build
  -> 合并 master 并回灌 develop
  -> 推送 vX.Y.Z tag -> GHCR 不可变镜像
  -> production 审批 -> VM Runner 自动备份/拉镜像/健康检查
  -> 容器版本核对 + 手机 PWA 验收
```

## 12. 故障排查

优先运行一键运维自检快速定位容器、端口、SQLite 与 LLM/Hermes 配置问题：

```bash
node deploy/ops-health.mjs --mode nas --env-file deploy/nas/.env
```

### `persona-api` 不健康

```bash
docker compose --env-file deploy/nas/.env -f deploy/nas/compose.yaml -f deploy/nas/compose.existing-tunnel.yaml logs --tail=200 persona-api
```

重点检查 `PERSONA_DATA_DIR` 权限、端口 `3001` 是否启动、SQLite 是否位于本地 SSD，以及 `.env` 中的配置格式。

### `workspace` 不健康

```bash
docker compose --env-file deploy/nas/.env -f deploy/nas/compose.yaml -f deploy/nas/compose.existing-tunnel.yaml logs --tail=200 workspace
```

重点检查镜像构建是否完成、`/app/apps/workspace/.next` 是否存在，以及 Workspace 是否监听 `0.0.0.0:5173`。

### 手机能打开页面但 API 失败

依次检查：

1. `PERSONA_ALLOWED_ORIGINS` 是否精确等于 `https://workbench.knotcloud.site`。
2. Caddy 是否将 `/persona-api/*` 转发到 `persona-api:3001`。
3. Cloudflare Access 是否保护了同一个主机名。
4. 浏览器请求是否仍错误指向 `127.0.0.1:3001`。
5. `cloudflared` 是否能连接 Tunnel。

### PWA 无法安装

- 必须使用 HTTPS；手机直接访问局域网 HTTP 地址通常不满足 PWA 安装条件。
- 确认 `/manifest.webmanifest`、`/sw.js` 和图标返回 200。
- 使用生产构建和 `next start`，开发服务器不注册 Service Worker。
- 清除旧站点数据后重新打开，再尝试安装。

## 13. 上线清单

- [ ] PVE VM 已创建，系统盘和数据盘分离。
- [ ] VM 内 Docker Compose 可用。
- [ ] SQLite 数据目录位于本地 SSD。
- [ ] GitHub `master` 已通过 Ubuntu 和 Windows CI。
- [ ] NAS 构建的 `linux/amd64` 镜像通过健康检查。
- [ ] Cloudflare Tunnel 已配置，未做路由器端口转发。
- [ ] Cloudflare Access 只允许指定 GitHub 账号。
- [ ] `deploy/nas/.env` 权限为 600，且未进入 Git。
- [ ] Workspace、Persona API、Caddy 均正常运行（启用 Hermes 时含 `hermes-agent`；复用 iKuai Tunnel 时 VM 内不运行 `cloudflared`）。
- [ ] `node deploy/ops-health.mjs --mode nas --env-file deploy/nas/.env` 检查无 `FAIL`。
- [ ] 每日 SQLite 备份任务已配置，并按 [sqlite-backup-restore.md](./sqlite-backup-restore.md) 完成恢复核查。
- [ ] 手机 PWA 已安装并完成日历验收。
- [ ] 已验证重启 VM/Compose 后数据仍存在。

相关配置文件：

- `deploy/nas/compose.yaml`
- `deploy/nas/Caddyfile`
- `deploy/nas/.env.example`
- `.github/workflows/ci.yml`

## 英语一预设与墨墨

现有 Compose 显式列出环境变量。只写宿主 .env 不会自动透传。将以下内容放在 NAS 受保护、未跟踪的 Compose 覆盖文件中，在现有部署命令最后一个 -f 后继续追加该文件的 -f 参数，并在后续重建中保留。由部署环境的密钥管理注入 MAIMEMO_API_TOKEN，仅重建 persona-api 即可生效。不要输出展开的 Compose 配置，不要挂载个人 HOME。未注入时仍可排程。

```yaml
services:
  persona-api:
    environment:
      MAIMEMO_API_TOKEN: ${MAIMEMO_API_TOKEN:-}
```

确认备份可恢复、运行实例为目标库、时区正确且 API 已就绪。管理员在 NAS 仓库根目录使用下列命令一次写入。使用受控容器内回环，沿用 Web 管理边界，不开放 3001，不传设备凭据。若部署项目名不同，使用实际项目名。

```sh
docker compose --project-name persona-nas --env-file deploy/nas/.env -f deploy/nas/compose.yaml exec -T persona-api node -e '
fetch("http://127.0.0.1:3001/api/study/schedule/english1-2028", {
  method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({confirm:"english1-2028"})
}).then(async r => { if (!r.ok) throw Error("HTTP " + r.status); console.log(await r.json()) })'
```

标准首次 inserted=315，重复 inserted=0、preserved=315，conflicts 为空。应用在立即事务中追加审计事件，按固定块主键保留用户编辑、已完成及跳过状态。已删除项可在重跑时补回。与现有有效学习块、课次或定时日历冲突的缺项不强写，conflicts 列出未插入的预设 ID。核对后再决定是否调整重跑。沿用 study_blocks，无需手改表。受保护 Web 下用 `GET /api/study/blocks?startDate=2026-12-24&endDate=2027-02-28` 按 ID 前缀 english1-2028- 核对，末项应落到 3 月 1 日 00:40。用 `GET /api/study/maimemo` 核对 configured 和 status，勿打印环境变量。
