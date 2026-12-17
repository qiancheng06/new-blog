# 发布前就绪核查报告与清单（P0-04）

本文记录在 `develop` 基线（`1ccc1b3`）上对安全补丁依赖、离线审计与容器构建配置的核查结论，以及合并 `master` 并打 `v*` tag 前的最终检查清单。

> **治理提醒**：本仓库严禁直推 `master`；生产部署仅由 **`master` 上的 `v*` tag** 触发（`.github/workflows/ci.yml` → GHCR 镜像 → PVE VM）。纯安卓交付不要打 `v*` tag。

---

## 1. 基线核查结果（2026-12-17，基线 `1ccc1b3`）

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
| **Compose 语法校验** | `docker compose --env-file deploy/nas/.env.example -f deploy/nas/compose.yaml -f deploy/nas/compose.existing-tunnel.yaml config --quiet`（含与不含 `--profile hermes`）均返回退出码 `0` | **通过** |

> **已知非阻塞提示**：`Dockerfile` 的 `runtime` 阶段通过 `COPY --from=builder /app /app` 保留了完整依赖树（未做 `npm prune --omit=dev`），当前不影响安全与功能，后续如需进一步缩减镜像体积可作为独立优化项评估。

---

## 2. 结论

**`develop` (`1ccc1b3` 及其运维收敛提交) 已达到合并 `master` 的代码与构建就绪条件（Ready for PR to `master`）**；正式上线关闭 P0-04 仍需在合并 `master`、CI 构建并推送 GHCR 不可变镜像后，于目标 PVE VM 核对实际运行容器内的包版本。

---

## 3. 合并 `master` 与生产发版前最终清单

按 [分支与发版约定](../06-governance/branching-and-release.md) 执行，严禁跳步：

- [ ] **本地集成验证**：话题分支合回 `develop` 后，在干净工作区运行 `npm.cmd run check:deploy`、`npm.cmd run check:infra`、`npm.cmd run verify:local`、`npm.cmd run build:content` 全部全绿。
- [ ] **锁文件与审计复核**：在干净环境（或 CI `npm ci`）确认 `package-lock.json` 无漂移且 `npm.cmd audit` 为 0 漏洞。
- [ ] **PR 门禁**：开 PR 分支发起指向 `master` 的 Pull Request，等待 GitHub Actions `Verify (ubuntu-latest)`、`Verify (windows-latest)` 与 `Build NAS image`（`linux/amd64`）全绿。
- [ ] **合并与回灌**：PR 合入 `master` 后，本地将 `master` 回灌 `develop`。
- [ ] **打版与审批部署**：在 `master` 最新提交打 `vX.Y.Z` 带注释 tag 并推送；核对 CI 产出的不可变镜像 tag 与 digest 后，在 GitHub `production` Environment 批准部署。
- [ ] **发布前备份确认**：确认 `deploy/vm/deploy-release.sh` 自动生成的 `pre-vX-Y-Z` SQLite 备份落盘；回滚预案见 [sqlite-backup-restore.md](sqlite-backup-restore.md)。
- [ ] **上线后容器版本核对（关闭 P0-04 最后一步）**：在目标 VM 执行以下命令确认运行中镜像的实际版本与健康状态：
  ```bash
  docker compose --project-name persona-nas --env-file /opt/persona/deploy/nas/.env \
    -f /opt/persona/deploy/nas/compose.yaml -f /opt/persona/deploy/nas/compose.existing-tunnel.yaml \
    exec -T workspace node -e "const r=p=>require('./node_modules/'+p+'/package.json').version; console.log({next:r('next'),vite:r('vite'),zod:r('zod')})"
  node /opt/persona/deploy/ops-health.mjs --mode nas --env-file /opt/persona/deploy/nas/.env
  ```
- [ ] **公网与端到端复验**：通过 Cloudflare Access 打开 `https://workbench.knotcloud.site/calendar` 与 `/ai`，确认页面、API 与重启持久化正常。
