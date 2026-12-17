# Persona Workspace 部署与多终端架构

> 更新时间：2026-12-17
>
> 本文补充 `current-architecture.md`，专门说明部署后如何支持桌面浏览器、移动端、Windows App、博客和 Obsidian。文中标记为“当前”的内容对应仓库现状，标记为“目标”的内容是为了多设备和公网部署预留的架构。

## 1. 先看结论

项目应保持一个中心业务后端，所有客户端都通过受保护的 HTTPS API 访问 Persona，不允许移动端、Windows App 或公网浏览器直接访问 SQLite、Obsidian Vault 或 LLM 厂商。

```text
桌面 Web / 移动 Web(PWA) / Windows App / Telegram
                         |
                 HTTPS + 登录鉴权
                         |
        Gateway / Reverse Proxy / Cloudflare Access
             |              |               |
        Workspace        Blog          Persona API
          :5173          :5175             :3001
             |              |               |
       generated data   blog read model   SQLite/Postgres
                                             |
                                  AI Runtime + Memory
```

核心原则：

- 客户端只负责界面、交互、本地缓存和离线队列，不拥有 Persona 业务规则。
- AI Key、Telegram Token、数据库连接和 Obsidian 文件权限只存在服务端或受控同步代理。
- `5173` 是工作台，`5175` 是独立博客，`5174` 是私人内容站；这些是开发端口，不应直接作为公网安全边界。
- 生产环境通过域名和反向代理区分服务，外部用户不需要知道内部端口。
- 当前 SQLite 由单一 Persona 服务集中持有，桌面和手机客户端都只访问 API；只有进入多用户、高并发或高可用阶段才评估 PostgreSQL。

## 2. 总体部署图

```mermaid
flowchart TB
  subgraph clients["客户端"]
    desktopWeb["桌面浏览器<br/>Workspace Web"]
    mobileWeb["手机浏览器 / PWA<br/>响应式 Workspace"]
    windowsApp["Windows App<br/>Tauri 壳 + Web UI"]
    telegram["Telegram Bot"]
    obsidianApp["Obsidian<br/>本地知识库"]
  end

  subgraph edge["公网入口与安全层"]
    dns["DNS / CDN"]
    access["TLS / WAF / 登录鉴权<br/>Cloudflare Access 或 OIDC"]
    gateway["Reverse Proxy / API Gateway<br/>域名路由、限流、审计"]
  end

  subgraph services["应用服务集群或单机服务"]
    workspace["Workspace Next.js<br/>内部 :5173"]
    blog["Blog Next.js<br/>内部 :5175"]
    content["VitePress Content<br/>内部 :5174，私人访问"]
    api["Persona API<br/>内部 :3001"]
    hermes["Hermes Agent API<br/>内部 :8642（可选）"]
    sync["Vault Sync Agent<br/>Windows 或家用服务器"]
    worker["Background Worker<br/>Daily Summary / Memory Analysis"]
  end

  subgraph data["持久化与外部服务"]
    db[("当前 SQLite<br/>目标 PostgreSQL")]
    vault[("Obsidian Vault<br/>knowledge / todo / blog / daily notes")]
    readmodel[("生成读模型<br/>JSON / Markdown / Blog Build")]
    object[("目标对象存储或备份盘<br/>附件 / 导出 / 备份")]
    hermesdata[("Hermes 专用持久目录<br/>Agent transcript")]
    llm["DeepSeek 或其他<br/>OpenAI-compatible LLM"]
  end

  desktopWeb --> dns
  mobileWeb --> dns
  windowsApp --> dns
  dns --> access --> gateway
  gateway -->|"app.example.com"| workspace
  gateway -->|"blog.example.com"| blog
  gateway -->|"content.example.com，需额外权限"| content
  gateway -->|"app.example.com/api 或 api.example.com"| api
  telegram --> api
  obsidianApp --> sync
  sync --> vault
  sync --> readmodel
  readmodel --> workspace
  readmodel --> blog
  readmodel --> content
  api --> worker
  api --> db
  worker --> db
  worker -->|"LLM_PROVIDER=hermes"| hermes
  hermes --> llm
  worker -->|"LLM_PROVIDER=deepseek"| llm
  api -->|"LLM_PROVIDER=hermes"| hermes
  hermes --> hermesdata
  worker -->|"每日笔记归档"| sync
  db --> object
  vault --> object
```

## 3. 开发、单机部署和正式部署

### 当前开发模式

| 地址 | 服务 | 数据边界 |
| --- | --- | --- |
| `http://127.0.0.1:5173/` | Workspace Next.js | 工作台、AI 页面、日历、知识库和工具 |
| `http://127.0.0.1:5175/` | 独立 Blog Next.js | 公开博客首页、文章和标签 |
| `http://127.0.0.1:5174/` | VitePress | 私人 Obsidian 内容站 |
| `http://127.0.0.1:3001/` | Persona API | 对话、记忆、每日总结、状态 |
| `http://127.0.0.1:8642/` | Hermes Agent API | 可选内部服务；仅供 Persona API 调用，不代理到公网 |

开发命令：

```bash
npm run dev:mock          # Workspace + Blog + Persona API
npm run dev               # 只启动 Workspace :5173
npm run dev:blog          # 只启动 Blog :5175
npm run dev:backend       # Persona API :3001
npm run dev:content       # VitePress :5174
```

### 当前可行的单机部署

单机部署可以把四个 Node 进程放在同一台 Windows 主机、家用服务器或 VPS；启用 Hermes 时，再运行一个内部 Agent API 服务：

```mermaid
flowchart LR
  internet["浏览器 / Windows App / 手机"] --> proxy["Caddy / Nginx / Cloudflare Tunnel"]
  proxy --> workspace["Workspace :5173"]
  proxy --> blog["Blog :5175"]
  proxy --> api["Persona API :3001"]
  api -. "LLM_PROVIDER=hermes" .-> hermes["Hermes Agent API :8642（可选）"]
  hermes --> llm["模型 Provider"]
  api -. "LLM_PROVIDER=deepseek" .-> llm
  proxy -. "受保护的私人入口" .-> content["VitePress :5174"]
  api --> sqlite[("data/persona-os.db")]
  hermes --> hermesvolume[("Hermes transcript volume")]
  sync["sync-projects + Vault Sync"] --> vault[("Obsidian Vault")]
  sync --> workspace
  sync --> blog
```

此模式适合当前个人使用，但必须满足：

- 只公开反向代理端口，不能把 `3001`、SQLite 文件或 Vault 目录直接暴露到公网。
- `data/`、Vault 和生成读模型要放在持久化磁盘，并进行备份。
- Persona API 必须增加登录鉴权或置于 Cloudflare Access 后，不能依赖 `127.0.0.1` 保护公网服务。
- 生产环境的 `.env`、模型 Key 和 Telegram Token 应改用系统密钥存储或 Secret Manager。

### 多设备正式部署目标

当手机、Windows App 和多个浏览器都需要访问同一份记忆时，建议拆成以下逻辑组件：

```mermaid
flowchart LR
  clients["多终端客户端"] --> auth["OIDC / Cloudflare Access"]
  auth --> api["Persona API + BFF"]
  api --> postgres[("PostgreSQL<br/>Events / Memory / Calendar")]
  api --> queue["任务队列或数据库任务表"]
  queue --> worker["AI / Daily Summary Worker"]
  worker --> postgres
  worker --> llm["LLM Provider"]
  sync["Vault Sync Agent"] --> api
  sync --> vault[("Obsidian Vault")]
  api --> readmodel["Content Read Model / CDN"]
  readmodel --> web["Workspace / Blog / Mobile Web"]
  postgres --> backup["备份与恢复"]
  vault --> backup
```

目标部署中，`5173`、`5175`、`5174` 和 `3001` 只是服务内部监听端口；推荐的外部入口是：

| 外部入口 | 后端目标 | 访问策略 |
| --- | --- | --- |
| `https://app.example.com` | Workspace | 登录后访问，桌面和移动端共用 |
| `https://blog.example.com` | Blog | 可公开访问，文章只读 |
| `https://content.example.com` | VitePress | 私人访问，必须登录 |
| `https://app.example.com/api` | Persona API/BFF | 同源 Cookie 或 OIDC Token，禁止裸露 `:3001` |

Blog 可以使用独立域名，也可以使用 `https://example.com/blog` 的反向代理路径。内部仍保留独立 Blog 进程，以免公开内容和工作台发布节奏互相影响。

## 4. 客户端设计

### 桌面 Web

桌面 Web 是主客户端，继续使用当前 Next.js Workspace：

- `app.example.com` 进入工作台，统一侧栏、AI、知识库、日历和工具保持现有结构。
- 浏览器通过同源 API 或网关访问 Persona，不再在生产环境硬编码 `127.0.0.1:3001`。
- 记忆、事件和日历服务端数据由 API 返回；浏览器本地存储只保留主题、快捷入口、临时草稿和缓存。
- 博客通过 `blog.example.com` 或已配置的博客入口打开，不与工作台页面混在同一个生产进程中。

### 移动端

第一阶段不另起一套移动后端，直接使用响应式 Web 和 PWA：

```mermaid
flowchart LR
  phone["手机 Chrome / Safari"] --> pwa["Workspace PWA<br/>响应式页面 + 安装图标"]
  pwa --> gateway["HTTPS Gateway"]
  gateway --> api["Persona API/BFF"]
  pwa --> cache["Service Worker Cache<br/>静态资源、图标、离线提示"]
  api --> db[("共享数据库")]
```

移动端需要满足：

- 日历、AI 对话、记忆查看和每日总结在窄屏下保留完整闭环，不依赖 hover、拖拽或大屏侧栏。
- 只缓存静态资源、安装图标和离线提示；Persona API 与 Next API 始终走网络。
- 离线时只允许查看本次已加载的日历和非敏感读数据；当前不建立离线写队列，避免多设备冲突。
- PWA Manifest、独立窗口、安装图标和最小 Service Worker 已实现；推送与后台同步仍不在当前范围。

如果将来需要原生移动 App，可以用 React Native/Expo 或 Flutter 复用同一套 API 合同，但不新增一套 Persona 业务逻辑。

### Windows App

Windows 客户端使用 Tauri 2 作为最小权限桌面壳。当前仓库中的实现是已接入的客户端工程，不代表所有原生桌面能力均已实现：

```mermaid
flowchart TB
  subgraph local["Windows 客户端"]
    shell["Tauri 2 窗口壳"]
    landing["本地静态连接页"]
    shell --> landing
  end
  landing -->|"HTTPS 导航"| access["Cloudflare Access 登录"]
  access --> workspace["远程 Workspace"]
  workspace --> api["Persona API"]
  api --> db[("服务端 SQLite")]
```

当前能力与限制：

- `apps/desktop/` 配置 Windows NSIS 安装包；本地入口为 `npm.cmd run desktop:dev`，打包命令为 `npm.cmd run desktop:build`。详细先决条件与输出路径见 [`apps/desktop/README.md`](../../apps/desktop/README.md)。
- 安装包内是本地静态连接页，不包含 Next.js Workspace、Persona API、SQLite 或 Obsidian Vault；它不会启动本地服务。连接页默认导航至 `https://workbench.knotcloud.site`，当前没有开发/局域网 endpoint 切换设置。
- 连接页以不携带凭据的 HTTPS `HEAD` 请求做连通性探测，随后在 WebView 内打开 Workspace。探测不验证 Access 会话；Access 登录由用户在 WebView 内完成。连接失败可重试，不降级到 HTTP。
- Tauri 未注册本地命令或插件，`capabilities` 为空。客户端不读取或导出登录密码，不配置本地业务数据库、Vault 文件访问或离线写入。
- 仓库目前没有桌面安装包的 CI 发布、代码签名或自动更新通道。配置了 NSIS 打包目标不等于已有正式分发和升级机制。

未来若明确需要，再评估 Credential Manager 中的设备凭据、Vault Sync Agent、系统托盘、快捷键、通知或离线队列；这些能力都需要另行定义数据流、权限和安全恢复机制，不复制 Conversation、Memory 或 AI Prompt 逻辑。Windows 客户端不得把 LLM API Key 写入前端或安装包，模型调用仍走 Persona API。

## 5. Obsidian 与多设备同步

当前同步脚本默认读取本机 Vault 路径，这对本地开发足够，但手机和远程部署无法直接访问 Windows 的 OneDrive 路径。目标架构需要一个受控的 Vault Sync Agent：

```mermaid
sequenceDiagram
  participant O as Obsidian Vault
  participant S as Vault Sync Agent
  participant A as Authenticated Sync API
  participant R as Read Model / Blog Build
  participant W as Workspace / Blog

  O->>S: knowledge / todo / blog Markdown 变化
  S->>A: 上传变更摘要或受控 Markdown
  A->>R: 生成 knowledge.json / todos.json / blog manifest
  R-->>W: 前端读取模型
  W->>A: 用户请求 Persona 记忆与日历数据
  A-->>W: 结构化 JSON
  A->>S: Daily Note 归档任务
  S->>O: 更新 Persona 管理块
```

同步规则：

- Knowledge、Todo、Blog 的 Markdown 仍然是内容主库；JSON、Blog build 和 CDN 内容都是可重建读模型。
- Persona 的 Event、Profile、Topic、Timeline 和 Calendar 在正式多设备模式下由共享数据库负责。
- Daily Note 由 Persona 生成，但写回 Vault 需要经过本机 Agent 或受控的服务器挂载。
- 同步必须有版本号、幂等键、冲突检测和失败重试；不能用浏览器直接写 OneDrive 文件。
- Blog 发布可以由同步成功触发构建，也可以使用定时构建；移动端和 Windows App 只读取博客站点。

## 6. 数据存储的当前状态与目标状态

### 6.1 当前实际目录布局

```text
项目根目录/
├─ data/
│  ├─ persona-os.db          Persona SQLite 主库
│  ├─ persona-os.db-wal      SQLite WAL 写前日志
│  └─ persona-os.db-shm      SQLite 共享内存文件
├─ apps/workspace/public/data/
│  ├─ projects.json          项目 Markdown 的生成读模型
│  ├─ todos.json             Obsidian todo 的生成读模型
│  ├─ knowledge.json         Obsidian knowledge 的生成读模型
│  ├─ blog-posts.json        博客索引生成物
│  └─ blog/*.md              博客正文生成副本
├─ apps/workspace/.next/     Workspace 构建缓存和产物，不是业务数据
├─ apps/blog/.next/          Blog 构建缓存和产物，不是博客源数据
└─ .env                      本机配置和开发密钥，不进入前端构建

仓库外部 Obsidian Vault/
├─ knowledge/                知识库 Markdown 主库
├─ todo/                     待办 Markdown 主库
├─ blog/                     博客 Markdown 主库
└─ persona/daily-notes/      Persona 每日总结的 Markdown 归档

浏览器单独存储：
├─ localStorage              主题、AI 非敏感参数、快捷入口和侧栏偏好
└─ sessionStorage             当前标签页临时保存的自定义模型 API Key
```

`apps/workspace/public/data/` 和两个 `.next/` 目录都可以删除后重新生成。真正不能当作缓存删除的是 SQLite 与 Obsidian Vault。历史日历键仍保留在原浏览器，但新版本不会读取、覆盖或迁移它们。

### 6.2 SQLite 当前表和写入规则

```mermaid
flowchart LR
  input["Chat / Telegram / System Event"] --> events[("events<br/>不可变事实")]
  events --> topics[("topics<br/>主题投影")]
  events --> profile[("profile<br/>画像投影")]
  events --> timeline[("timeline_events<br/>时间线投影")]
  events --> daily[("daily_notes<br/>每日总结")]
  events --> jobs[("background_jobs<br/>可恢复任务")]
  jobs --> topics
  calendar[("calendar_events / calendar_tags<br/>跨客户端日历")]
  daily --> archive["Obsidian Daily Note"]
```

Persona 使用 `better-sqlite3` 打开仓库根目录的 `data/persona-os.db`，启动时执行 `schema.sql` 和迁移，开启 WAL 与外键，并通过事务完成跨表写入。当前表的含义如下：

| 表 | 一行代表什么 | 关键字段 | 写入方式 | 删除/修改规则 |
| --- | --- | --- | --- | --- |
| `events` | 一条输入、回复、分析结果或归档事实 | `id`、`source`、`type`、`payload`、`timestamp`、`metadata` | 对话入口先写入，系统流程追加 | 原始事实不修改，使用追加事件纠正 |
| `topics` | 一个可持续更新的主题记忆 | `name`、`summary`、`related_topics`、`message_count`、`state` | Memory Patch 或用户状态操作 | 通过 `active/archived/suppressed` 状态治理，保留 `state_event_id` |
| `profile` | 一个画像键值事实 | `key`、`value`、`source_event_id`、`state` | Memory Patch 或用户纠正 | 不直接删除，使用状态和纠正事件 |
| `timeline_events` | 一个洞察、变化或里程碑 | `date`、`type`、`summary`、`source_event_id` | Memory Patch | 通过来源 Event 追溯 |
| `daily_notes` | 某个自然日的总结记录 | `date`、`summary`、`highlights`、`topic_distribution`、`archive_path` | Daily Summary 用例 | 总结可刷新，归档状态和归档 Event 单独记录 |
| `calendar_events` | 一条服务端日程 | 全天日期或 RFC3339 时间、IANA 时区、标签、`version` | Calendar API | 软删除；版本冲突返回 `409` |
| `calendar_tags` | 一个自定义日历标签 | 名称、颜色、排序、`version` | Calendar API | 删除时事务重归类关联事件 |
| `background_jobs` | 一次可恢复的后台工作 | 类型、来源 Event、状态、租约、重试、幂等键 | Conversation / Worker | 不存 API Key；失败记录可诊断和重试 |
| `projects` | Persona 侧的结构化项目记录 | `name`、`status`、`topics`、`summary` | 后端项目投影能力 | 当前 Workspace 项目主库仍是 Markdown，不以此表替代 |

`payload`、`metadata`、`related_topics`、`highlights` 和 `topic_distribution` 当前以 JSON 文本存储；数据库中不存 Markdown 正文、模型 API Key 或 Obsidian 文件内容全文。前端不能直接打开 SQLite，只能调用 Persona API。

### 6.3 浏览器存储的具体归属

| 存储键 | 当前内容 | 是否跨设备 | 正式部署处理 |
| --- | --- | --- | --- |
| `persona-ai-settings` | 连接模式、endpoint、model、temperature、memory 开关等 | 否 | 非敏感默认配置可保留客户端，用户级模型配置应服务端加密保存 |
| `persona-ai-api-key` | 自定义厂商 API Key | 否，仅当前标签页 | 不同步、不上报日志；生产优先由服务端保存连接凭据 |
| `persona-calendar-events-v1` | 历史浏览器日历事件 | 否 | 原样保留但不再读取、写入或自动迁移 |
| `persona-calendar-tags-v1` | 历史浏览器日历标签 | 否 | 原样保留但不再读取、写入或自动迁移 |
| `persona-workspace-appearance` | 主题、色相、动效 | 否 | 继续保留本地，必要时同步到用户偏好 |
| `persona-home-quick-actions` | 主页快捷入口排序 | 否 | 继续保留本地，或作为用户 UI 偏好同步 |
| `persona-sidebar-favorites` | 侧栏固定入口 | 否 | 继续保留本地，或作为用户 UI 偏好同步 |

### 6.4 源数据、业务事实和生成缓存

```mermaid
flowchart TB
  vault["Obsidian Vault<br/>knowledge / todo / blog"]
  projects["apps/workspace/projects/*.md"]
  events[("SQLite<br/>Events / Memory / Calendar / Jobs")]
  local["Browser localStorage<br/>仅 UI 偏好"]
  sync["sync-projects.js<br/>或目标 Vault Sync Agent"]
  api["Persona API"]
  cache["public/data<br/>JSON + Blog Markdown"]
  clients["Workspace / Blog / VitePress / Mobile / Windows"]

  vault --> sync --> cache
  projects --> sync
  clients --> api --> events
  clients --> local
  cache --> clients
```

判断某份数据能否删除时，按这个规则：

- Obsidian Markdown 和 `apps/workspace/projects/*.md` 是内容主库，不能把生成 JSON 当编辑源。
- `events` 是 Persona 的事实主库；Topic、Profile、Timeline 和 Daily Notes 是数据库内的结构化投影，但都保留 Event 来源。
- `public/data` 是可重建缓存，丢失后运行 `npm run sync` 恢复。
- `.next` 是构建产物，丢失后运行对应 build 恢复。
- 日历事实源是 Persona SQLite；浏览器只持有当前会话读缓存，API 离线时禁止写入。

### 6.5 生产存储和备份

生产目标不是把所有文件都塞进 PostgreSQL，而是按数据性质分层：

| 存储层 | 保存内容 | 备份策略 | 恢复方式 |
| --- | --- | --- | --- |
| 当前 SQLite / 未来 PostgreSQL | Events、Memory、Daily Notes、Calendar、Background Jobs | SQLite 一致性快照；未来可用 PITR/WAL | 先恢复数据库，再启动 API/Worker |
| Vault | Knowledge、Todo、Blog、每日笔记 Markdown | OneDrive/Git/版本化备份 | 先恢复 Vault，再运行 Sync Agent |
| Object Storage/备份盘 | 附件、导出文件、构建归档 | 版本控制和生命周期策略 | 按对象版本恢复 |
| CDN/构建目录 | Blog 和 Workspace 只读产物 | 不作为主备份 | 从 Markdown/读模型重新构建 |
| Windows Credential Manager（未来可选） | 仅在设计并实现设备凭据后使用 | 不复制到仓库 | 不属于当前桌面端能力 |

单机阶段至少要同时备份 `data/persona-os.db`、SQLite WAL 状态和 Obsidian Vault；只备份 `public/data` 没有意义，因为它不能恢复原始内容和 Persona 记忆。

| 数据 | 当前 MVP | 多设备生产目标 | 备注 |
| --- | --- | --- | --- |
| Persona Events / Memory | 中心服务的 `data/persona-os.db` | 规模需要时迁移 PostgreSQL | 所有客户端通过 API 访问 |
| Daily Summary | SQLite `daily_notes` + 本地 Markdown 归档 | SQLite + Vault；规模需要时迁移 | 保留可读 Markdown 审计副本 |
| Knowledge / Todo / Blog | 外部 Obsidian Vault | Vault 主库 + 受控同步 | 不把数据库当内容主库 |
| Workspace/Blog JSON | `apps/workspace/public/data/` | 构建产物、对象存储或 CDN | 可随时重建 |
| Calendar 自建事件/标签 | SQLite `calendar_events`、`calendar_tags` | 保持 API 合同，数据库可替换 | 已可被桌面和手机共用 |
| AI 连接配置 | 浏览器设置，Key 临时 `sessionStorage` | 用户级加密配置或服务端 Secret Manager | 不进入公开构建物 |
| Windows 本地状态 | Tauri 外壳与静态连接页；无独立业务数据或凭据库 | 按需评估设备凭据和非事实缓存 | 当前没有桌面端事实源 |
| 附件与备份 | 本机文件 | 对象存储、备份盘或版本化 Vault | 不放进前端静态目录 |

## 7. 鉴权、安全与运维要求

正式部署前必须补齐以下边界：

- 用户身份：OIDC、Cloudflare Access 或自建 Session；API 要验证用户身份和设备权限。
- API 保护：反向代理负责 TLS、限流、请求体大小、审计日志和安全响应头。
- CORS：生产优先同源请求；若使用独立 `api.example.com`，只允许明确的 Workspace、Blog、PWA 和 Windows App 来源。
- 密钥：LLM、Telegram、数据库和同步 Agent 凭据只保存在服务端 Secret Manager。Windows Credential Manager 仅可在后续确需设备级凭据时，经安全设计后用于该设备凭据，不能代替服务端保存这些密钥。
- 数据库：每日备份、WAL/PITR 策略、迁移脚本和恢复演练必须独立于应用发布。
- Vault：保留 OneDrive/Git/备份盘的历史版本，Sync Agent 需要冲突和回滚能力。
- 观测：API、Worker、Sync Agent、Blog Build 分别记录健康状态、耗时、失败原因和最后成功时间。
- 权限：博客可公开，Workspace/Memory/Knowledge/Content/Sync API 默认私有。

当前代码仍是单用户 MVP，已经具备 NAS Compose、Cloudflare Access/Tunnel 网关、基础 PWA 和 Windows Tauri 外壳。Windows 外壳复用受保护的 Workspace HTTPS 页面，不复制 Persona 业务逻辑或数据库；当前仍未具备应用内账号系统、PostgreSQL 或 Vault Sync Agent。Cloudflare Access 是当前公网边界，不等同于多租户业务鉴权。

## 8. 演进顺序

```mermaid
flowchart LR
  mvp["MVP<br/>5173 Workspace<br/>5175 Blog<br/>3001 API<br/>SQLite"]
  single["单机可部署<br/>反向代理 + HTTPS<br/>持久化备份 + 鉴权"]
  pwa["移动访问<br/>响应式优化 + PWA<br/>离线读缓存"]
  desktop["Windows App<br/>Tauri 壳 + 远程 Workspace HTTPS"]
  shared["多设备扩展<br/>按需 PostgreSQL + Auth<br/>保持现有 API"]
  sync["内容同步完善<br/>Vault Sync Agent<br/>Blog Build / CDN"]

  mvp --> single --> pwa --> desktop --> shared --> sync
```

Tauri 窗口壳和远程 Workspace 连接现已进入代码；图中的桌面阶段不代表 Credential Manager、离线写入或 Vault Agent 已实现。当前优先级仍是稳定中心 SQLite/API 并完成 NAS 与手机日历验收；只有多用户、并发和高可用需求出现时才替换数据库并增加应用内账号体系。
