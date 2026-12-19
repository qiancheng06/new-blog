# Persona 运维权威速查与统一拓扑

> 本文件是仓库唯一的**顶层运维速查入口**，汇总全部服务端口、单一事实源目录、环境变量位置、一键健康检查与三套标准启停命令。详细专题见 [docs/05-infra/README.md](docs/05-infra/README.md)。

---

## 1. 服务、端口与边界一览

| 服务 / 组件 | 端口 | 运行状态 | 职责与访问边界 |
| --- | --- | --- | --- |
| **Workspace** (`apps/workspace`) | `:5173` | **主线运行** | Next.js 工作台与可安装 PWA；容器内监听 `0.0.0.0:5173`，不直接发布宿主机端口 |
| **Persona API** (`apps/persona`) | `:3001` | **主线运行** | HTTP API、SQLite 持久化、Telegram Grammy Bot、后台分析与定时调度；**严禁直接暴露公网** |
| **Hermes Agent** (`deploy/nas/hermes-agent`) | `:8642` | **主线可选**（`--profile hermes`） | 仅作 Persona 私有推理后端（禁用自带记忆、MCP 与 Telegram）；仅限 Docker `inference` 内网或本机 `127.0.0.1:8642`，**绝不发布宿主机端口，Caddy 不反代** |
| **Caddy Gateway** (`deploy/nas/Caddyfile`) | 容器 `:80` → 宿主机 `:8080` | **主线运行（NAS/VM）** | 同源反向代理：`/healthz` → `200`，`/persona-api/*` → `persona-api:3001`，`/*` → `workspace:5173`；由 `compose.existing-tunnel.yaml` 绑定到 `${PERSONA_GATEWAY_BIND_IP}:${PERSONA_GATEWAY_PORT:-8080}` |
| **iKuai Tunnel + Cloudflare Access** | 外部控制面 | **公网唯一入口** | 复用现有 iKuai Cloudflare Tunnel 将公网域名（如 `https://workbench.knotcloud.site`）桥接到 PVE VM 固定内网 IP 的 `:8080`；VM 内默认**不启动** `cloudflared`（仅独立隧道模式才启用 `--profile dedicated-tunnel`） |
| **Blog** (`apps/blog`) | `:5175` | **已冻结（非主线投入）** | 独立公开博客 Next.js 应用；保留现有构建与同步能力，不纳入当前 NAS 公网主线 |
| **VitePress 知识库浏览** (`apps/workspace/.vitepress`) | `:5174` | **已冻结（非主线投入）** | 本地私人内容站 / Obsidian 知识库浏览；保留 `build:content` 兼容，不纳入当前主线投入 |
| **Video Notes**（视频知识提炼器） | `:43827` | **外部独立 Docker 服务** | 不与 Persona 同镜像；Workspace 通过 `NEXT_PUBLIC_VIDEO_NOTES_URL` 链接跳转（NAS 需填受保护 HTTPS URL 并重建 Workspace 镜像） |

---

## 2. 单一事实源目录与环境变量位置

| 类别 | 本地开发路径 | NAS / PVE VM 生产路径 | 说明与硬约束 |
| --- | --- | --- | --- |
| **SQLite 主数据库** | `data/persona-os.db`（mock 模式：`data/mock/persona-os.db`） | 容器内 `/app/data/persona-os.db` ← 宿主机 `${PERSONA_DATA_DIR}`（示例：`/srv/persona/data` 或 `/volume1/docker/persona/data`） | **唯一运行时事实源**（WAL 模式，含 `-wal`/`-shm`）；必须位于本地 SSD，**禁止放 SMB/NFS**，UID/GID 为 `1000:1000` |
| **客户端安装包发布目录** | 无（由 CI 发版生成） | 容器内 `/app/data/releases/{android,windows}` ← 宿主机 `${PERSONA_DATA_DIR}/releases` | 随 `v*` tag 构建 Android APK 与 Windows 本地静态包 NSIS 安装包（`apps/workspace` `NEXT_EXPORT=1` 导出至 `apps/desktop/frontend` + `cargo test` 门禁），由 `deploy/vm/sync-client-releases.sh` 校验 SHA-256 后原子落盘，Caddy 对 `/persona-api/api/mobile/v1/releases/*` 禁用压缩并流式反代（详见 [docs/05-infra/client-releases-cicd.md](docs/05-infra/client-releases-cicd.md)） |
| **SQLite 备份目录** | 按需指定 `PERSONA_BACKUP_TARGET_DIR` | 容器内 `/app/backups` ← 宿主机 `${PERSONA_BACKUP_DIR}`（示例：`/srv/persona/backups` 或 `/volume1/docker/persona/backups`） | 由 `deploy/nas/backup-sqlite.mjs` 通过 SQLite Backup API 一致性生成，默认保留 30 天 |
| **Hermes 运行数据** | 本机 Hermes `persona` profile 目录 | 容器内 `/opt/data` ← 宿主机 `${HERMES_DATA_DIR}`（默认 `./runtime/hermes`，示例：`/volume1/docker/persona/hermes`） | 仅存 Hermes 对话 transcript 与配置，UID/GID 默认 `10000:10000`；Persona SQLite 仍是记忆与审计事实源 |
| **环境变量文件** | 仓库根 `.env`（模板：`.env.example`） | VM 上 `/opt/persona/deploy/nas/.env` 或仓库内 `deploy/nas/.env`（模板：`deploy/nas/.env.example`） | 已被 `.gitignore` 与 `.dockerignore` 排除，权限设为 `600`；**禁止提交真实密钥** |
| **Obsidian Vault**（可选） | 仓库外绝对路径（`.env` 中 `OBSIDIAN_VAULT_PATH`） | 默认关闭（`PERSONA_OBSIDIAN_SNAPSHOT_ENABLED=false`） | 仓库外目录，不入仓；知识库浏览已冻结，仅保留 Persona 托管块导出能力 |

---

## 3. 一键健康检查与诊断命令

| 场景 | 命令 | 检查内容 |
| --- | --- | --- |
| **本地运维一键自检** | `npm.cmd run check:ops` | 检查 `.env`、LLM/Hermes/Telegram 配置、SQLite 存在性与 `quick_check`、`:3001` API `/health`+`/ready`+`/api/status`、`:5173` Workspace、`:8642` Hermes 及冻结/外部端口，并给出失败定位建议 |
| **NAS / VM 运维一键自检** | `npm.cmd run check:ops:nas`（可加 `-- --env-file /opt/persona/deploy/nas/.env`） | 检查 NAS `.env` 配置（拒绝 `mock`）、Compose 配置合法性、`persona-api`/`workspace`/`gateway`（及 `hermes-agent`）容器健康状态、`:8080/healthz` 与 `/persona-api/health`、宿主机 SQLite 与最新备份 |
| **离线静态配置诊断** | `npm.cmd run diagnose:runtime` | 纯无网络、脱敏打印 `.env` 配置与路径形状（不探测端口、不启服务） |
| **Orca 快照本地脱敏预览与推送** | `npm.cmd run sync:orca:dry-run` / `npm.cmd run sync:orca` | 采集本机只读 Orca 状态、执行白名单脱敏并单向推送至 Persona API（详见 [docs/05-infra/orca-sync.md](docs/05-infra/orca-sync.md)） |
| **部署与基建契约门禁** | `npm.cmd run check:deploy` / `npm.cmd run check:infra` | 校验 Dockerfile、Compose、Caddy、PWA、Hermes 加固与配置边界契约 |

---

## 4. 三套标准启停与排障命令集

### 方案一：本地开发一键启动

**A. 无网络 Mock 演示（日常开发首选，不消耗模型额度、不连 Telegram）**

```powershell
# 一键启动或复用 Persona Mock API (:3001) + Workspace (:5173) + Blog (:5175)
npm.cmd run dev:mock

# 另一终端运行一键健康检查
npm.cmd run check:ops
```

- 停止：在运行窗口按 `Ctrl+C`（会自动清理子进程）。
- 若 `:3001` 被旧进程占用或 `/api/status` 返回 `404`，先结束占用 `:3001` 的旧窗口/进程再重跑 `npm.cmd run dev:mock`。

**B. 本地真实后端（DeepSeek 或本机 Hermes）**

```powershell
# 1. 首次准备环境文件（如尚未创建）
Copy-Item .env.example .env
# 编辑 .env：填写 OPENAI_API_KEY（DeepSeek）或 LLM_PROVIDER=hermes + HERMES_API_KEY

# 2. 离线预检配置
npm.cmd run diagnose:runtime

# 3. 终端 1：启动真实 Persona 后端 (:3001)
npm.cmd run dev:backend

# 4. 终端 2：启动 Workspace 前端 (:5173)
npm.cmd run dev

# 5. 终端 3：一键健康自检
npm.cmd run check:ops
```

- 如需本地连接 Hermes，请先在独立终端启动 `hermes -p persona gateway`（监听 `127.0.0.1:8642`），配置步骤见 [docs/02-persona/hermes-migration.md](docs/02-persona/hermes-migration.md)。
- 冻结服务仅在明确需要时手动启动：`npm.cmd run dev:blog`（`:5175`）、`npm.cmd run dev:content`（`:5174`）。

---

### 方案二：NAS / PVE VM 标准部署（DeepSeek，复用 iKuai Tunnel）

在 PVE VM 的应用目录（默认 `/opt/persona`）执行：

```bash
# 0. 首次初始化目录与环境文件（仅首次）
sudo mkdir -p /srv/persona/data /srv/persona/backups
sudo chown -R 1000:1000 /srv/persona/data /srv/persona/backups
cp deploy/nas/.env.example deploy/nas/.env
chmod 600 deploy/nas/.env
# 编辑 deploy/nas/.env：确认 PERSONA_DATA_DIR、PERSONA_BACKUP_DIR、
# PERSONA_GATEWAY_BIND_IP、PERSONA_ALLOWED_ORIGINS、LLM_PROVIDER=deepseek、OPENAI_API_KEY

# 1. 静默校验 Compose（使用 --quiet 避免打印密钥）
docker compose --project-name persona-nas --env-file deploy/nas/.env \
  -f deploy/nas/compose.yaml -f deploy/nas/compose.existing-tunnel.yaml config --quiet

# 2. 升级/重建前先做一致性 SQLite 备份
PERSONA_BACKUP_LABEL=pre-upgrade \
docker compose --project-name persona-nas --env-file deploy/nas/.env \
  -f deploy/nas/compose.yaml -f deploy/nas/compose.existing-tunnel.yaml \
  --profile maintenance run --rm backup

# 3. 构建并启动（CI 生产发版走 GHCR 镜像 + --no-build，见 deploy/vm/deploy-release.sh）
docker compose --project-name persona-nas --env-file deploy/nas/.env \
  -f deploy/nas/compose.yaml -f deploy/nas/compose.existing-tunnel.yaml up -d --build --wait

# 4. 状态与一键排障检查
docker compose --project-name persona-nas --env-file deploy/nas/.env \
  -f deploy/nas/compose.yaml -f deploy/nas/compose.existing-tunnel.yaml ps
node deploy/ops-health.mjs --mode nas --env-file deploy/nas/.env

# 5. 停止（不删除持久化 data/backups 目录）
docker compose --project-name persona-nas --env-file deploy/nas/.env \
  -f deploy/nas/compose.yaml -f deploy/nas/compose.existing-tunnel.yaml stop
```

- 快速日志排障：
  ```bash
  docker compose --project-name persona-nas --env-file deploy/nas/.env \
    -f deploy/nas/compose.yaml -f deploy/nas/compose.existing-tunnel.yaml logs --tail=200 persona-api workspace gateway
  ```

---

### 方案三：NAS + Hermes 启用与一键切回 DeepSeek

**启用 Hermes（复用同一 `persona-nas` 项目与现有 Tunnel 覆盖文件）：**

```bash
# 1. 准备 Hermes 专用持久化目录与强随机密钥（>=16位可打印 ASCII，推荐 64 位 hex）
sudo mkdir -p /srv/persona/hermes
sudo chown -R 10000:10000 /srv/persona/hermes
openssl rand -hex 32
# 将输出写入 deploy/nas/.env 的 HERMES_API_KEY，并确认：
#   HERMES_DATA_DIR=/srv/persona/hermes
#   HERMES_API_ENDPOINT=http://hermes-agent:8642/v1/chat/completions
#   HERMES_MODEL=hermes-agent

# 2. 先保持 LLM_PROVIDER=deepseek，初始化并拉起隔离的 Hermes 容器
docker compose --project-name persona-nas --env-file deploy/nas/.env \
  -f deploy/nas/compose.yaml -f deploy/nas/compose.existing-tunnel.yaml \
  --profile hermes config --quiet

docker compose --project-name persona-nas --env-file deploy/nas/.env \
  -f deploy/nas/compose.yaml -f deploy/nas/compose.existing-tunnel.yaml \
  --profile hermes run --build --rm --interactive hermes-agent setup

docker compose --project-name persona-nas --env-file deploy/nas/.env \
  -f deploy/nas/compose.yaml -f deploy/nas/compose.existing-tunnel.yaml \
  --profile hermes up -d --build --wait hermes-agent

# 3. 确认 hermes-agent 为 healthy 后，再将 deploy/nas/.env 改为 LLM_PROVIDER=hermes 并重建应用容器
docker compose --project-name persona-nas --env-file deploy/nas/.env \
  -f deploy/nas/compose.yaml -f deploy/nas/compose.existing-tunnel.yaml \
  --profile hermes up -d --no-build --force-recreate --wait persona-api workspace gateway

# 4. 一键核验（自动包含 hermes-agent 容器与配置检查）
node deploy/ops-health.mjs --mode nas --env-file deploy/nas/.env
```

**一键切回 DeepSeek（保留全部 SQLite 与 Hermes 数据目录，不删库）：**

```bash
# 1. 将 deploy/nas/.env 中 LLM_PROVIDER 改回 deepseek（确保 OPENAI_API_KEY 有效）
sed -i 's/^LLM_PROVIDER=.*/LLM_PROVIDER=deepseek/' deploy/nas/.env

# 2. 停止 hermes-agent 并用现有镜像重建核心三容器
docker compose --project-name persona-nas --env-file deploy/nas/.env \
  -f deploy/nas/compose.yaml -f deploy/nas/compose.existing-tunnel.yaml \
  --profile hermes stop hermes-agent

docker compose --project-name persona-nas --env-file deploy/nas/.env \
  -f deploy/nas/compose.yaml -f deploy/nas/compose.existing-tunnel.yaml \
  up -d --no-build --force-recreate --wait persona-api workspace gateway

# 3. 确认切回后健康
node deploy/ops-health.mjs --mode nas --env-file deploy/nas/.env
```

---

## 5. 新域名到手 3 步切换上线清单

> `deploy/nas/Caddyfile` 仅监听容器内 `:80`（域名无关），`Dockerfile` 使用同源相对路径 `NEXT_PUBLIC_PERSONA_API_BASE=/persona-api`（域名无关），因此**更换公网域名无需重建 Docker 镜像**。

1. **配置隧道与访问控制**：在现有 Cloudflare Tunnel（iKuai 复用隧道）将 `https://<新域名>` 指向 PVE VM 固定内网 IP 的 `:8080`；并在 Cloudflare Zero Trust Access 为 `<新域名>` 配置 Self-hosted 访问策略（如使用本机 Orca 公网推送，同步放行对应 Service Auth Token）。Windows 本地静态包桌面客户端**无需新增或变更 Cloudflare Access 规则**：内置前端直接调用既有的 `/persona-api/api/mobile/v1/*`（Bypass + 设备 Bearer Token），且 `/persona-api/api/mobile/v1/releases/*` 对 Android 与 Windows 共用同一无压缩流式下载通道。
2. **更新 VM 运行时环境文件**：登录 PVE VM 编辑 `/opt/persona/deploy/nas/.env`（权限保持 `600`）：
   - 将 `PERSONA_ALLOWED_ORIGINS=https://<新域名>` 更新为精确公网来源（无通配符、无尾部斜杠）；
   - 按需确认 `LLM_PROVIDER`（`deepseek` 或先按上方方案三拉起 `hermes-agent` 后再设 `hermes`）与 `ORCA_SYNC_TOKEN`。
3. **触发上线（或热切换）并更新本机 Orca 推送目标**：
   - **随新版本自动发版上线**：确认 PR 已合入 `master` 后，在 `master` 最新提交打 `vX.Y.Z` 带注释 tag 并推送，触发 `.github/workflows/ci.yml` 构建不可变服务端镜像、Android 签名 Release APK 以及 Windows Tauri NSIS 安装包（`build-windows-release` 先执行 `apps/workspace` `NEXT_EXPORT=1` 静态导出至 `apps/desktop/frontend` 并校验关键路由页面，再在 `apps/desktop/src-tauri` 执行 `cargo test` 门禁，通过后执行 `npm run desktop:build -- --bundles nsis`），并在 GitHub `production` Environment 审批后部署 VM（`deploy/vm/deploy-release.sh` 会自动完成 `pre-vX.Y.Z` SQLite 备份、客户端安装包原子发布至 `${PERSONA_DATA_DIR}/releases`、全链路内部健康探针与 P0-04 包版本输出；详见 [docs/05-infra/client-releases-cicd.md](docs/05-infra/client-releases-cicd.md)）：
     ```bash
     git checkout master && git pull origin master
     git tag -a v1.0.9 -m "release v1.0.9"
     git push origin v1.0.9
     ```
   - **已上线环境仅切换域名（立即生效，不重建镜像）**：编辑完 `/opt/persona/deploy/nas/.env` 后直接在 VM `/opt/persona` 重建 `persona-api`：
     ```bash
     docker compose --project-name persona-nas --env-file /opt/persona/deploy/nas/.env \
       -f deploy/nas/compose.yaml -f deploy/nas/compose.existing-tunnel.yaml \
       up -d --no-build --force-recreate --wait persona-api
     ```
   - **更新本机 Orca 快照推送目标**：将本机配置文件（如 `%USERPROFILE%\.config\persona-orca-sync.env`）中的 `ORCA_SYNC_TARGET_URL` 更新为新域名并单次验证推送：
     ```powershell
     $env:ORCA_SYNC_TARGET_URL = "https://<新域名>/persona-api/api/orca/snapshot"
     npm.cmd run sync:orca
     ```

---

## 6. 专题文档索引

| 主题 | 文档路径 |
| --- | --- |
| PVE/NAS 完整部署与运维手册 | [docs/05-infra/pve-nas-deployment.md](docs/05-infra/pve-nas-deployment.md) |
| SQLite 备份、恢复演练与回滚步骤（P0-03） | [docs/05-infra/sqlite-backup-restore.md](docs/05-infra/sqlite-backup-restore.md) |
| 发布前就绪核查清单（P0-04） | [docs/05-infra/release-readiness.md](docs/05-infra/release-readiness.md) |
| 架构安全边界与局域网替代部署 | [docs/05-infra/deployment.md](docs/05-infra/deployment.md) |
| NAS Compose 快速参考 | [deploy/nas/README.md](deploy/nas/README.md) |
| Orca Level-2 只读快照同步与定时推送 | [docs/05-infra/orca-sync.md](docs/05-infra/orca-sync.md) |
| Hermes 集成与验收边界 | [docs/02-persona/hermes-migration.md](docs/02-persona/hermes-migration.md) |
| CD 方案决策与已落地架构 | [docs/05-infra/cd-options.md](docs/05-infra/cd-options.md) |
| 客户端双端发版 CI/CD 与 VM 原子发布 | [docs/05-infra/client-releases-cicd.md](docs/05-infra/client-releases-cicd.md) |
| CI/CD 全链路实战拆解 | [docs/05-infra/ci-cd-learning-guide.md](docs/05-infra/ci-cd-learning-guide.md) |
| 分支与发版治理（`master` / `develop` / `v*`） | [docs/06-governance/branching-and-release.md](docs/06-governance/branching-and-release.md) |
