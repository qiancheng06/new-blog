# 发布前就绪核查报告与清单（P0-04）

本文记录在 `develop` 基线（`aad8866` + CI/CD 交付加固）上对安全补丁依赖、离线审计、CI/CD 门禁与容器构建配置的核查结论，以及合并 `master`、切换新域名并打 `v*` tag 前的最终检查清单。

> **治理提醒**：本仓库严禁直推 `master`；生产部署仅由 **`master` 上的 `v*` tag** 触发（`.github/workflows/ci.yml` → GHCR 镜像 → PVE VM）。纯安卓交付不要打 `v*` tag。

---

## 1. 基线核查结果（2026-12-17，基线 `aad8866`）

### 1.1 锁文件与已安装版本一致性

| 目标安全补丁依赖 | `package.json` 声明 | `package-lock.json` (v3) 锁定 | `node_modules` 实装 | Integrity 校验 | 状态 |
| --- | --- | --- | --- | --- | --- |
| **Next.js**（GHSA-2464-fhr4-w9xw） | `^16.4.6` | `16.4.6` | `16.4.6` | 存在 SHA integrity | **一致通过** |
| **Vite**（GHSA-p4f5-76q4-ffq7） | `overrides.vitepress.vite = "6.4.6"` | `6.4.6` | `6.4.6` | 存在 SHA integrity | **一致通过** |
| **Zod**（GHSA-mrhx-c7xc-m3w5） | `^4.6.7` | `4.6.7` | `4.6.7` | 存在 SHA integrity | **一致通过** |
| **semver**（伴随补丁） | 传递依赖 | `7.8.6` | `7.8.6` | 存在 SHA integrity | **一致通过** |

### 1.2 依赖审计与离线审计状态

- `npm.cmd audit --json`：退出码 `0`，覆盖全部 400 个依赖项（prod 187 / dev 177 / optional 133 / peer 8），报告 **`0` 个漏洞**（critical/high/moderate/low/info 均为 0）。
- `npm.cmd audit --offline`：退出码 `0`，输出 `found 0 vulnerabilities`。
- `npm.cmd run build:content`：退出码 `0`（VitePress `1.6.4` + Vite `6.4.6` override，`build complete in 8.70s`，未改写任何受跟踪文件）。

### 1.3 `Dockerfile` 与 Compose 构建配置核查

| 核查项 | 现状实现 | 核查结论 |
| --- | --- | --- |
| **基础镜像与 Node 版本** | `Dockerfile` 多阶段（`dependencies` → `builder` → `runtime`）统一使用 `node:22-bookworm-slim`（glibc Linux，与 CI `node-version: 22` 及 `better-sqlite3` 原生扩展一致） | **通过** |
| **锁文件拷贝与确定性安装** | `COPY package.json package-lock.json ./` + `RUN npm ci`；`.dockerignore` 未排除 `package*.json`，且排除了 `.env`、`**/.env*`、`data`、`.next`、`apps/workspace/public/data` 等敏感/构建目录 | **通过** |
| **构建参数与空数据占位** | 声明 `NEXT_PUBLIC_PERSONA_API_BASE=/persona-api`、`NEXT_PUBLIC_PERSONA_RUNTIME_MODE=external`、`NEXT_PUBLIC_VIDEO_NOTES_URL=http://127.0.0.1:43827`（可在 `compose.yaml` build args 覆写）；构建前生成空 `projects/todos/knowledge.json`，避免私人数据进镜像 | **通过** |
| **运行用户与端口边界** | `USER node`（UID 1000），预建 `/app/data` 与 `/app/backups` 并授权 `node:node`；`EXPOSE 3001 5173`；`deploy/nas/compose.yaml` **不发布任何宿主机端口**，仅 `compose.existing-tunnel.yaml` 将 Caddy `:80` 映射至 `${PERSONA_GATEWAY_BIND_IP}:${PERSONA_GATEWAY_PORT:-8080}` | **通过** |
| **健康检查配置** | 单镜像复用于 `persona-api` / `workspace` / `backup`，因此在 `compose.yaml` 按角色分别配置健康检查：`persona-api`（`:3001/health`）、`workspace`（`:5173/calendar`）、`gateway`（`:80/healthz`）、`hermes-agent`（`:8642/health`）；`depends_on` 均要求 `condition: service_healthy` | **通过** |
| **Hermes 派生镜像** | `deploy/nas/hermes-agent/Dockerfile` 固定上游多架构摘要 `nousresearch/hermes-agent:v0.21.6@sha256:55e192fba0cd4fde61142abbff5adeacff40efdb482ccd0ff877924bd274f909`，与 `compose.yaml` 和 `deploy/nas/.env.example` 一致；设置 `S6_BEHAVIOUR_IF_STAGE2_FAILS=2` 实现加固失败即阻断启动 | **通过** |
| **Compose 语法校验** | `docker compose --env-file deploy/nas/.env.example -f deploy/nas/compose.yaml -f deploy/nas/compose.existing-tunnel.yaml config --quiet`（含与不含 `--profile hermes`）均返回退出码 `0`，且已接入 `.github/workflows/ci.yml` `nas-image` 门禁 | **通过** |
| **域名无关设计** | `deploy/nas/Caddyfile` 监听 `:80`、`Dockerfile` 使用相对路径 `NEXT_PUBLIC_PERSONA_API_BASE=/persona-api`，切换公网域名无需重建镜像 | **通过** |
| **Actions 运行时与自动部署加固** | `ci.yml` / `android.yml` 全部官方 Actions 已升级至 Node 24 主版本（收敛 P2-03）；`verify:ci` 已纳入 `test:orca-sync`；`deploy/vm/deploy-release.sh` 已补齐 `prev_image` 回滚指引、`LLM_PROVIDER=hermes` 强门禁、7 路内部 HTTP 探针及上线后自动输出 `next`/`vite`/`zod` 版本 | **通过** |

> **已知非阻塞提示**：`Dockerfile` 的 `runtime` 阶段通过 `COPY --from=builder /app /app` 保留了完整依赖树（未做 `npm prune --omit=dev`），当前不影响安全与功能，后续如需进一步缩减镜像体积可作为独立优化项评估。

---

## 2. 结论

**`develop` (`aad8866` 及其 CI/CD 与运维收敛提交) 已达到合并 `master` 的代码与构建就绪条件（Ready for PR to `master`）**；正式上线关闭 P0-04 与 P2-03 只需在 PR 合入 `master`、观察 GitHub Actions 绿色通过且无旧 Node 警告，并打 `v*` tag 完成 VM 部署后核对 `deploy-release.sh` 自动打印的容器包版本即可。

---

## 3. 合并 `master` 与生产发版前最终清单

按 [分支与发版约定](../06-governance/branching-and-release.md) 执行，严禁跳步：

- [ ] **本地集成验证**：话题分支合回 `develop` 后，在干净工作区运行 `npm.cmd run check:deploy`、`npm.cmd run check:infra`、`npm.cmd run verify:local`、`npm.cmd run build:content` 全部全绿。
- [ ] **锁文件与审计复核**：在干净环境（或 CI `npm ci`）确认 `package-lock.json` 无漂移且 `npm.cmd audit` 为 0 漏洞。
- [ ] **PR 门禁**：开 PR 分支发起指向 `master` 的 Pull Request，等待 GitHub Actions `Verify (ubuntu-latest)`、`Verify (windows-latest)` 与 `Build NAS image`（`linux/amd64`）全绿。
- [ ] **合并与回灌**：PR 合入 `master` 后，本地将 `master` 回灌 `develop`。
- [ ] **打版与审批部署**：在 `master` 最新提交打 `vX.Y.Z` 带注释 tag 并推送；核对 CI 产出的不可变镜像 tag/digest 以及 `client-release-android` / `client-release-windows` 产物后，在 GitHub `production` Environment 批准部署（详见 [client-releases-cicd.md](client-releases-cicd.md)）。
- [ ] **客户端发布与签名核对**：确认 `deploy/vm/deploy-release.sh` 将双端安装包原子发布至 `${PERSONA_DATA_DIR}/releases/{android,windows}/` 且 `/api/releases/latest` 探针正常；Android Release 签名证书公钥 SHA-256 指纹保持为 `C9:C1:A4:EA:83:1C:8E:B7:86:DC:B5:AD:C4:BF:C4:CA:13:A2:3D:E2:13:2A:37:DC:EA:51:03:E9:A0:B1:FA:73`。
- [ ] **发布前备份确认**：确认 `deploy/vm/deploy-release.sh` 自动生成的 `pre-vX-Y-Z` SQLite 备份落盘；回滚预案见 [sqlite-backup-restore.md](sqlite-backup-restore.md)。
- [ ] **上线后容器版本核对（关闭 P0-04 最后一步）**：`deploy/vm/deploy-release.sh` 在部署成功时已自动输出 `Installed package versions (P0-04): next=... vite=... zod=...`；也可在目标 VM 手动复验容器版本与健康状态：
  ```bash
  docker compose --project-name persona-nas --env-file /opt/persona/deploy/nas/.env \
    -f /opt/persona/deploy/nas/compose.yaml -f /opt/persona/deploy/nas/compose.existing-tunnel.yaml \
    exec -T workspace node -e "const r=p=>require('./node_modules/'+p+'/package.json').version; console.log({next:r('next'),vite:r('vite'),zod:r('zod')})"
  node /opt/persona/deploy/ops-health.mjs --mode nas --env-file /opt/persona/deploy/nas/.env
  ```
- [ ] **公网与端到端复验**：通过 Cloudflare Access 打开 `https://<新域名>/`、`/calendar`、`/system` 与 `/ai`，确认页面、API 与重启持久化正常。

---

## 4. 新域名到手 3 步切换上线清单

> 已验证 `deploy/nas/Caddyfile`（`:80`）与 `Dockerfile`（`NEXT_PUBLIC_PERSONA_API_BASE=/persona-api`）完全域名无关，切换域名**无需重建镜像**。

1. **Cloudflare 路由与 Access 保护**：在 iKuai 复用 Cloudflare Tunnel 将 `https://<新域名>` 指向 PVE VM 固定内网 IP 的 `:8080`，并为新域名启用 Cloudflare Access 保护（如需 Orca 公网同步，同时放行对应的 Service Auth Token）。
2. **更新 VM `.env`**：编辑 VM `/opt/persona/deploy/nas/.env`，将 `PERSONA_ALLOWED_ORIGINS=https://<新域名>` 设为新域名，并按需确认 `LLM_PROVIDER` 与 `ORCA_SYNC_TOKEN`。
3. **发版上线（或热生效）并切换本机 Orca 推送目标**：
   - **新版本发布上线**：在 `master` 打 `v1.0.7` tag 并推送，触发 `ci.yml` 自动构建镜像与 VM 部署；
   - **已上线环境仅切换域名（立即生效）**：在 VM `/opt/persona` 执行：
     ```bash
     docker compose --project-name persona-nas --env-file /opt/persona/deploy/nas/.env \
       -f deploy/nas/compose.yaml -f deploy/nas/compose.existing-tunnel.yaml \
       up -d --no-build --force-recreate --wait persona-api
     ```
   - **更新本机 Orca 推送目标**（同时更新 `%USERPROFILE%\.config\persona-orca-sync.env` 中的 `ORCA_SYNC_TARGET_URL`）：
     ```powershell
     $env:ORCA_SYNC_TARGET_URL = "https://<新域名>/persona-api/api/orca/snapshot"
     npm.cmd run sync:orca
     ```
