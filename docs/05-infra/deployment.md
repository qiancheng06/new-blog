# 部署策略

> **权威速查入口**：全量服务端口拓扑、单一事实源目录、一键自检与三套标准启停命令请优先阅读根目录 [deploy.md](../../deploy.md)。
>
> 隐私优先；当前支持本机、局域网/VPN，以及 Cloudflare Tunnel + Access 保护的单用户公网入口。Persona API 不能脱离网关直接暴露到公网。

> PVE、Docker Compose、Cloudflare、PWA、SQLite 备份和 GitHub CI/CD 的完整执行手册见 [PVE/NAS 部署手册](./pve-nas-deployment.md)。本文件保留架构边界和局域网/替代部署说明。

## 部署边界

| 部分 | 当前定位 | 是否部署 | 说明 |
|------|----------|----------|------|
| `apps/workspace/` | Next.js Workspace（`:5173`） | **主线部署** | `npm run build` 生成 Next.js 运行时产物（非静态 HTML 站） |
| `apps/persona/` | Persona OS 后台（`:3001`） | **主线部署** | API、SQLite、Telegram Grammy Bot、认知与调度流程，**禁止直接暴露公网** |
| `deploy/nas/hermes-agent/` | Hermes Agent（`:8642`） | **可选部署**（`--profile hermes`） | 仅作私有推理后端，仅限 Docker `inference` 内网或 `127.0.0.1:8642`，不发布宿主机端口 |
| `deploy/nas/Caddyfile` | Caddy 同源网关（`:8080` → `:80`） | **主线部署（NAS/VM）** | 同源反向代理 `/persona-api/*` 与 `/*`，配合现有 iKuai Tunnel |
| Video Notes（独立仓库/容器） | 视频知识提炼器（`:43827`） | **外部独立部署** | 不与 Persona 同镜像；Workspace 通过 `NEXT_PUBLIC_VIDEO_NOTES_URL` 跳转 |
| `apps/blog/` | 独立 Next.js 公开博客（`:5175`） | **已冻结（非当前主线）** | 保留独立 `build:blog` 与同步能力，不纳入当前 NAS 公网主线 |
| `apps/workspace/.vitepress/` | VitePress 私人内容站（`:5174`） | **已冻结（非当前主线）** | Obsidian 知识库浏览已冻结，仅保留 `build:content` 兼容 |
| `apps/desktop/` | Windows Tauri 客户端 | 不部署到服务器 | 本地静态连接页指向固定的 Workspace HTTPS 入口；`npm.cmd run desktop:build` 生成 NSIS 安装包 |
| `apps/workspace/legacy/*.html` | Legacy standalone HTML assets | 不公网部署 | 仅用于迁移兼容/历史参考，不作为当前主入口 |
| `data/` | Persona 本地数据 | 不部署到静态站 | 包含 `persona-os.db`、WAL/SHM 等唯一运行时事实源 |
| Obsidian vault | 仓库外部内容源 | 不入仓、不直接部署 | 通过 `.env` 的 `OBSIDIAN_VAULT_PATH` 配置绝对路径；知识库浏览已冻结 |
| `docs/` | 项目文档 | 默认不发布 | 作为仓库内协作文档 |

## 架构图

```text
用户浏览器
  │
  ├─ 家庭内网: http://127.0.0.1:5173 或局域网地址
  │
  └─ 外网: https://your-domain.com
        │
        ▼
    Cloudflare Access
        │
        ▼
    Cloudflare Tunnel
        │
        ▼
    本机 / VPS
        │
        ├─ Workspace Next.js: http://127.0.0.1:5173
        │   └─ apps/workspace/.next/
        │
        ├─ Blog Next.js: http://127.0.0.1:5175
        │   └─ apps/blog/.next/
        │
        └─ Persona backend: http://127.0.0.1:3001
            └─ apps/persona/ + data/
```

## 当前局域网跨端运行

桌面浏览器、手机浏览器和 Windows Tauri App 使用同一 Persona API。SQLite 只由后端进程打开，客户端不能读取或复制数据库文件。

当前桌面壳中的 Workspace 地址固定为 `https://workbench.knotcloud.site`，不跟随本机 `NEXT_PUBLIC_PERSONA_API_BASE` 或局域网配置；因此它用于连接现有远程工作台，不是本地/局域网开发环境的桌面预览器。桌面安装包也不属于 NAS/VM 服务端部署产物。

在 `.env` 中使用主机的实际局域网地址，例如：

```dotenv
API_HOST=0.0.0.0
PERSONA_ALLOWED_ORIGINS=http://192.168.1.20:5173
NEXT_PUBLIC_PERSONA_API_BASE=http://192.168.1.20:3001
NEXT_PUBLIC_BLOG_BASE_URL=http://192.168.1.20:5175
```

然后分别启动：

```bash
npm run dev:backend
npm run dev:lan
npm run dev:blog:lan
```

- Windows 防火墙只允许“专用网络”访问 `3001`、`5173` 和 `5175`。
- `PERSONA_ALLOWED_ORIGINS` 必须填写精确来源，不使用 `*`。
- 手机访问 `http://192.168.1.20:5173`；日历、记忆和对话都通过 `:3001` API 使用中心 SQLite。
- API 离线时日历保留当前已加载数据，但禁用创建、修改和删除，不生成离线写队列。
- VPN 使用方式相同，只需将环境变量换成稳定的 VPN 地址。

本轮没有账号系统。公网访问必须先增加 Cloudflare Access、OIDC 或其他服务端认证，不能只依赖 CORS。

## N5 Pro Docker Compose（当前推荐）

仓库提供 `deploy/nas/compose.yaml` 和现有 iKuai Tunnel 专用的
`deploy/nas/compose.existing-tunnel.yaml`，在 N5 Pro 的 x86_64 Docker 环境运行：

```text
Cloudflare Access + Tunnel
  -> gateway:80
     -> /persona-api/* -> persona-api:3001 -> /app/data/persona-os.db
     -> /*             -> workspace:5173
```

- Workspace 构建使用 `NEXT_PUBLIC_PERSONA_API_BASE=/persona-api`，公网域名不写死在镜像中。
- 推荐复用 iKuai 上已有 Tunnel，通过固定的 PVE VM 局域网 IP 和 Caddy 端口访问；此模式不在 VM 内启动 `cloudflared`。
- 如果使用 VM 内独立 Tunnel，启用 `dedicated-tunnel` profile；不要让两个连接器共同承载同一个主机名。
- `PERSONA_ALLOWED_ORIGINS` 必须是 Access 保护的精确 HTTPS Workspace 来源。
- `PERSONA_DATA_DIR=/app/data` 把运行库固定到容器持久化挂载；本地未设置时仍使用仓库根 `data/`。
- 首次启动从空 SQLite 开始，实时数据库放 NAS 本地 SSD，不能放 SMB/NFS 共享。
- `backup` maintenance profile 使用 SQLite Backup API，适合 NAS 定时任务每日调用。
- NAS 生产运行使用真实服务端模型，不使用 mock；CI 和契约测试仍可显式使用 mock。
- Tunnel Token 与模型密钥只放 `deploy/nas/.env`，该文件已被 Git 忽略。

具体准备、启动、备份和升级命令见
[`../../deploy/nas/README.md`](../../deploy/nas/README.md)。

## Workspace 本地构建与预览

Workspace 的发布对象是 Next.js Node 运行时应用（不是静态 HTML 导出，也不是 VitePress 产物或 `apps/workspace/legacy/*.html`）。在仓库根目录执行：

```bash
npm.cmd run build
npm.cmd run preview
```

当前脚本会构建 `apps/workspace`，构建产物位于：

```text
apps/workspace/.next/
```

`npm.cmd run preview` 使用 Next.js 生产服务器（`next start`），默认地址为 `127.0.0.1:5173`。已冻结的 VitePress 私人内容站（`127.0.0.1:5174`，`npm.cmd run dev:content`）和独立公开博客（`127.0.0.1:5175`，`npm.cmd run build:blog` / `preview:blog`）仅在明确需要时按需运行。

## Cloudflare Tunnel + Access

### 适用场景

- 家庭宽带没有公网 IP。
- 不希望开放本机或 VPS 入站端口。
- 需要 Google/GitHub/邮箱等鉴权后访问 Workspace 静态站。

### 前提

- 一个域名，例如 `your-domain.com`。
- 域名 DNS 托管到 Cloudflare。
- 本机或 VPS 可以运行 Node.js、npm 和 `cloudflared`。

### 创建隧道

```bash
winget install cloudflare.cloudflared
cloudflared tunnel login
cloudflared tunnel create persona-workspace
cloudflared tunnel route dns persona-workspace your-domain.com
```

### 配置转发

创建或更新 `~/.cloudflared/config.yml`：

```yaml
tunnel: persona-workspace
credentials-file: C:\Users\你的用户名\.cloudflared\persona-workspace.json

ingress:
  - hostname: your-domain.com
    service: http://127.0.0.1:5173
  - hostname: blog.your-domain.com
    service: http://127.0.0.1:5175
  - hostname: content.your-domain.com
    service: http://127.0.0.1:5174
  - service: http_status:404
```

运行：

```bash
cloudflared tunnel run persona-workspace
```

### 设置 Access 鉴权

在 Cloudflare Dashboard：

1. 进入 Zero Trust -> Access -> Applications。
2. 新增 Self-hosted application。
3. 填写 `your-domain.com`。
4. 设置允许访问的邮箱、Google 登录或 GitHub 登录策略。
5. 保存并访问 `https://your-domain.com` 验证登录流程。

## Persona 后台部署状态

本地运行 Persona 后台（仓库根目录）：

```bash
npm.cmd run dev:backend
```

当前后端运行依赖：

- `.env` 中的 API Key、Bot Token 等本地密钥。
- `data/persona-os.db` 及其 WAL/SHM 文件。
- `apps/persona/src/infra/db/schema.sql` 初始化 schema。
- `apps/persona/src/infra/config/index.ts` 中的运行时配置读取逻辑。
- `PERSONA_ANALYSIS_*` 服务端模型配置；后台任务不会保存或复用浏览器临时 API Key。

未来如果需要部署到 VPS 或其他主机，应单独处理：

- `.env` 和密钥注入方式。
- `data/` 目录持久化、备份、迁移和权限。
- API 端口 `3001` 的内网暴露或反向代理。
- Telegram Bot webhook / polling 模式选择。
- Persona API 是否需要纳入 Cloudflare Access 或其他服务端鉴权。

## 数据与内容目录

### `data/`

`data/` 是 Persona 后台运行时数据目录。它不是 Workspace 静态站的一部分，不应上传到 CDN 或静态服务器根目录。

当前代码会在仓库根目录下使用：

```text
data/persona-os.db
```

SQLite WAL 模式还会产生：

```text
data/persona-os.db-wal
data/persona-os.db-shm
```

部署 Persona 后台前，必须先明确该目录的备份、恢复和权限策略。

SQLite 当前同时保存 Event、Memory、Daily Note、Calendar 和 `background_jobs`。备份应使用 SQLite 一致性备份方式或停服务后同时复制主库、WAL 和 SHM，不能只复制前端生成 JSON。

### Obsidian vault 外部路径（已冻结主线浏览，仅按需配置）

Obsidian vault 始终位于仓库外部，通过仓库根 `.env` 中的 `OBSIDIAN_VAULT_PATH` 指定绝对路径（不要在代码或文档中硬编码个人机器路径）：

```dotenv
OBSIDIAN_VAULT_PATH=<外部 Vault 绝对路径>
```

同步脚本按需读取其中的 `todo/`、`knowledge/`、`blog/`；Persona 仅向 `PERSONA_DAILY_NOTE_DIR` 与 `PERSONA_OBSIDIAN_SNAPSHOT_DIR` 写入受托管块。CI/CD 与 NAS 默认构建不依赖外部 Vault（Dockerfile 注入空 JSON 占位，NAS 默认 `PERSONA_OBSIDIAN_SNAPSHOT_ENABLED=false`）。

## 替代方案：VPS + Nginx（Node 反向代理）

如果不使用 Docker Compose + Caddy 或 Cloudflare Tunnel，也可以在 VPS 上以 Node 22 分别运行 `npm run preview`（`:5173`）和 `npm run start`（`:3001`），由 Nginx 同源反向代理并在网关层加鉴权（不要按纯静态 `try_files /index.html` 托管 Next.js `.next/` 目录）：

```nginx
server {
    listen 443 ssl;
    server_name your-domain.com;

    location /persona-api/ {
        proxy_pass http://127.0.0.1:3001/;
        proxy_set_header Host $host;
    }

    location / {
        proxy_pass http://127.0.0.1:5173;
        proxy_set_header Host $host;
    }
}
```

如需 Basic Auth、Authelia、Tailscale 或其他访问控制，应在部署前单独记录鉴权边界和账号恢复方式。

## 上线前检查清单

> 针对 PVE/NAS 与 `master` 发版的完整核查清单请以 [release-readiness.md](./release-readiness.md) 与 [pve-nas-deployment.md](./pve-nas-deployment.md) 为准；以下为通用边界底线：

- [ ] `npm.cmd run build` 成功生成 `apps/workspace/.next/`，且 Next.js 服务正常运行。
- [ ] 上游网关 / Cloudflare Tunnel 指向正确的本机或容器代理端口。
- [ ] Cloudflare Access 或等效服务端鉴权已限制允许访问者。
- [ ] `data/` 未被发布到任何静态服务器、CDN 或公网端口。
- [ ] `.env`、API Key、Hermes Key、Telegram Token 未进入镜像或构建产物。
- [ ] 已验证 SQLite 定时备份与恢复回滚预案（见 [sqlite-backup-restore.md](./sqlite-backup-restore.md)）。

## 墨墨可选环境变量

仅 Persona API 进程使用，禁止放入公开前端变量、镜像、命令参数或日志。优先读取非空 `MAIMEMO_API_TOKEN`，否则读取 `MAIMEMO_CONFIG_PATH`（默认运行用户主目录下的 `.config/memo-api.json`）顶层字符串 apiToken。文件仅授权服务用户读取。缺失、不可读、无效均静默视为未配置。仅专用进度 GET 会读取配置。切换账号后重启清空内存缓存。

`MAIMEMO_API_BASE_URL` 默认 `https://open.maimemo.com/open/api/v1`，仅允许运维指向可信服务，生产使用 HTTPS。仅 POST `/study/get_study_progress`，Bearer 鉴权、空 JSON 对象、拒绝重定向、约 8 秒超时。上游限额为 20 次/10 秒、40 次/60 秒、2000 次/5 小时。单进程合并并发，`MAIMEMO_CACHE_TTL_SECONDS` 默认 90 秒，下限 15 秒。失败和强刷同样冷却 15 秒。多副本不共享进程内限流或缓存，需考虑同账号其他调用。日期按 `PERSONA_TIME_ZONE`（默认 Asia/Shanghai）。学习日从当地 01:00 开始，00:00–00:59 计入前一天。SQLite 按采集时间更新 maimemo_daily_snapshots，仅存日期、已背、总数、余词、学习毫秒与更新时间。缓存命中和失败不写，单词及令牌不入表。切换账号不会清除同库历史。见 [NAS 环境注入](pve-nas-deployment.md#墨墨进度与余词)。
