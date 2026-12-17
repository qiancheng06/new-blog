# 部署入口

当前推荐部署目标是 N5 Pro 上的 Docker Compose。完整操作见
[docs/05-infra/pve-nas-deployment.md](docs/05-infra/pve-nas-deployment.md)。快速启动参考见
[deploy/nas/README.md](deploy/nas/README.md)，架构与安全边界见
[docs/05-infra/deployment.md](docs/05-infra/deployment.md)。

## 当前部署形态

- `workspace`：Next.js 工作台和可安装 PWA，容器内监听 `5173`。
- `persona-api`：Persona API、SQLite、后台任务与调度，容器内监听 `3001`。
- `gateway`：Caddy 同源网关，`/persona-api/*` 转发后端，其余请求转发 Workspace。
- 现有 iKuai Tunnel：继续负责 Cloudflare 出站连接，将新域名桥接到 PVE 虚拟机固定内网地址的 `8080` 端口；虚拟机不再重复运行 `cloudflared`。
- `backup`：通过 SQLite Backup API 生成一致性备份。
- 视频知识提炼器：作为独立 Docker 服务运行；Workspace 工具页通过
  `NEXT_PUBLIC_VIDEO_NOTES_URL` 链接过去，不与 Persona API 混在同一服务中。

公网只访问 Cloudflare Access 保护的 Workspace 域名。Persona API、SQLite、
`.env` 和 Obsidian Vault 不作为独立公网资源发布。博客与私人内容站保持独立部署。
视频知识提炼器如需远程使用，应单独部署并保护其访问入口，然后将可访问的
HTTPS 地址写入 `deploy/nas/.env` 的 `NEXT_PUBLIC_VIDEO_NOTES_URL`；变更后重建
Workspace 镜像。

```bash
docker compose --env-file deploy/nas/.env \
  -f deploy/nas/compose.yaml \
  -f deploy/nas/compose.existing-tunnel.yaml build
docker compose --env-file deploy/nas/.env \
  -f deploy/nas/compose.yaml \
  -f deploy/nas/compose.existing-tunnel.yaml up -d
```
