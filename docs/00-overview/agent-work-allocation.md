# Agent Work Allocation

本文件定义多 AI 并行开发时的 **1 总控 + 4 执行机器人（1+4 编组）** 职责分工、推荐模型配置、修改边界、文档同步规范与协作分支流。它不是产品路线图，而是工作边界与协作协议：谁负责哪一域、能改哪些文件、必须同步哪些文档、如何验证与合入。

## 当前基线

- **仓库形态**：本地优先的模块化单体 monorepo，继续保持架构域分层，不拆微服务。文档总入口在 `docs/00-overview/README.md`，当前真实架构以 `docs/00-overview/current-architecture.md` 为权威。
- **前台与内容进程**：
  - Next.js 工作台（Workspace）：`apps/workspace/`，运行于 `http://127.0.0.1:5173`，包含同源 `loopback` 博客管理路由（`/api/blog`）与读模型同步脚本（`apps/workspace/scripts/`）。
  - 独立公开博客（Blog）：`apps/blog/`，运行于 `http://127.0.0.1:5175`。
  - VitePress 私人内容站：`apps/workspace/.vitepress/`，运行于 `http://127.0.0.1:5174`（按需启动）。
- **核心后端进程**：
  - Persona OS API：`apps/persona/src/`，运行于 `http://127.0.0.1:3001`；SQLite 运行时主库为仓库根 `data/persona-os.db`（启用 WAL、外键与 FTS5）。
  - 启用 `LLM_PROVIDER=hermes` 时，内部 Hermes Agent API Server 运行于 `:8642`，不对浏览器或公网直接暴露。
- **多端客户端**：
  - Android 客户端：`apps/android/`（Kotlin / Jetpack Compose，通过 Mobile API v1 对接 Persona API）。
  - Windows 桌面客户端：`apps/desktop/`（Tauri 2 最小权限桌面壳，加载受保护的 Workspace HTTPS 入口）。
- **部署与 CI/CD 基线**：
  - 服务端生产部署采用 NAS Docker Compose + Caddy + Cloudflare Tunnel/Access（`deploy/nas/`、`deploy.md`、`.github/workflows/ci.yml`）。
  - Android 客户端构建走独立路径过滤工作流（`.github/workflows/android.yml`），不参与服务器 CD。

## 1+4 机器人编组与模型配置

相比早期按 6 域拆分的方案，现将原 `Application`、`Memory`、`Persona` 合并为 **核心后端（Persona Core）** 以减少对话编排、记忆闭环与表达层之间的跨域割裂，并增设 **多端客户端（Clients）** 专职承接 Android 与 Windows Desktop 交付。

| 角色 | 编组定位 | 推荐代理 / 模型 | 负责方向 | 主要读文档 | 主要改动范围 | 禁止事项 |
| --- | --- | --- | --- | --- | --- | --- |
| **架构师（总控 & Governance）** | 1 总控 | `antigravity` / `gemini-4-neon` | 任务拆解、群组调度、跨域 API/事件契约对齐、9 条架构不变原则与分支流把关、合并前验收 | `AGENTS.md`、`docs/00-overview/**`、`docs/06-governance/**`、`docs/07-product/**` | `docs/00-overview/**`、`docs/06-governance/**`、`docs/07-product/**`、`README.md` | 不直接替代各执行域做大规模业务代码实现（除非紧急治理修复） |
| **前台与内容（Workspace & Blog）** | 执行 1 | `antigravity` / `gemini-4-neon` | Next.js 工作台（`:5173`）、独立公开博客（`:5175`）、VitePress 私人内容站（`:5174`）、读模型同步脚本与 `loopback` 博客管理路由 | `docs/01-workspace/**`、`docs/00-overview/current-architecture.md` | `apps/workspace/**`、`apps/blog/**`、`docs/01-workspace/**` | 不改 Persona 后端与 `schema.sql`，不在 React 页面直写 Obsidian Vault |
| **核心后端（Persona Core）**<br/>*合并原 Application + Memory + Persona* | 执行 2 | `codex` / `gpt-6.3-astra` | 对话编排、Capture/项目/待办/工作状态/日历/调度、Event/Topic/Profile/Timeline/Proposal/FTS5 记忆闭环、Companion/Prompt/AI Runtime 与 HTTP/Mobile API 契约 | `docs/02-persona/**`、`docs/03-memory/**`、`docs/04-application/**`、`docs/00-overview/domain-map.md`、`docs/06-governance/architecture-invariants.md` | `apps/persona/src/application/**`、`apps/persona/src/interface/**`、`apps/persona/src/domain/**`、`apps/persona/src/ai-runtime/**`、`apps/persona/src/infra/db/schema.sql`、`docs/02-persona/**`、`docs/03-memory/**`、`docs/04-application/**` | 不绕过不可变 Event 写入记忆、不破坏 Companion 唯一默认输出、不跳过 Profile 渐进更新与冷却提案红线、不直接写前端 UI |
| **基建与验收（Infra & Ops）** | 执行 3 | `antigravity` / `gemini-4-hydrogen` | SQLite/LLM Provider（DeepSeek/Hermes）/Telegram/Obsidian 基础设施适配、NAS Docker Compose/Caddy/Cloudflare 部署、CI/CD 工作流、运行诊断与 P16 真实环境验收证据 | `docs/05-infra/**`、`docs/06-governance/debug-playbook.md`、`docs/06-governance/branching-and-release.md` | `apps/persona/src/infra/**`（不含 `schema.sql` 业务域变更，或与核心后端协同）、`deploy/**`、`.github/workflows/**`、`.env.example`、`deploy.md`、`docs/05-infra/**`、`docs/07-product/evaluation-results/**` | 不改变业务领域语义、不提交 secrets 或构建产物、不为纯安卓改动打服务器 `v*` tag |
| **多端客户端（Clients：Android & Desktop）** | 执行 4 | `codex` / `gpt-6.3-astra` | Android（Kotlin/Compose，对接 Mobile API v1）与 Windows Desktop（Tauri 2 最小权限桌面壳，加载受保护 Workspace HTTPS） | `apps/android/README.md`、`apps/desktop/README.md`、`docs/04-application/mobile-api-v1.md`、`docs/06-governance/architecture-invariants.md` | `apps/android/**`、`apps/desktop/**`、`.github/workflows/android.yml`、`apps/android/README.md`、`apps/desktop/README.md` | 遵守 `architecture-invariants.md` 第 9 条（桌面壳最小权限），不复制后端业务或 SQLite/Vault、不提交 `*.apk`、遵循 `feat/android-*`（及 `feat/desktop-*`）走 `develop` 且不打服务器 `v*` tag |

### 共享边界协同说明

- **`apps/persona/src/infra/db/schema.sql`**：业务表结构与领域演进由 **核心后端（Persona Core）** 主导；涉及数据库初始化、备份脚本（`deploy/nas/backup-sqlite.mjs`）、迁移运维或部署契约时，须与 **基建与验收（Infra & Ops）** 协同，并由 **架构师（总控）** 复核。
- **HTTP / Mobile API 契约**：接口字段、状态码与认证流程由 **核心后端（Persona Core）** 先更新实现、契约测试与 `docs/04-application/` 文档，再由 **前台与内容** 或 **多端客户端** 跟进对接。
- **`.github/workflows/android.yml`**：由 **多端客户端** 维护 Android 路径过滤构建；涉及与 `ci.yml` 的发布边界或标签保护时，与 **基建与验收** 对齐。

## 文档及时同步规范

> **硬性规则：代码与文档同分支交付，未补齐文档不得视为任务完成。**

1. **同一话题分支同步更新**
   - 每次代码、接口、环境变量、部署配置或架构行为变更，必须在**同一话题分支**内同步更新对应架构域文档。
   - 不允许「先提交代码、后续单独补文档」，也不允许在文档中留下与当前实现矛盾的旧口径。
2. **跨域契约变更双边同步**
   - 涉及跨域契约变更（例如 Workspace/Blog 或 Android/Desktop 与 Persona HTTP/Mobile API 联动、同步读模型格式调整、`schema.sql` 与备份/部署联动）时，必须同步更新**双方对应域文档**。
   - 若变更影响系统进程/端口、数据流、安全边界、分支发版规则或 9 条架构不变原则，必须同步更新 `docs/00-overview/`（如 `current-architecture.md`、`domain-map.md`）与必要的 `docs/06-governance/` 文档，并交由 **架构师（总控）** 审核。
3. **完成汇报必备清单**
   - 任意执行机器人在汇报任务完成时，必须附上：
     - **已更新文档清单**：列出本次同步修改的文档路径及改动摘要（若本次确属纯内部重构且核对后无需修改文档，须明确列出已核对的文档与无需更新的依据）；
     - **验收命令结果**：列出默认入口 `npm.cmd run verify:local` 及改动域对应专项命令的实际执行结果。
4. **代码改动与必查文档对照**
   - 前台与内容（`apps/workspace/**`、`apps/blog/**`）→ `docs/01-workspace/**`（涉及路由/端口/数据流时同步 `docs/00-overview/current-architecture.md`）。
   - 核心后端（`apps/persona/src/{application,interface,domain,ai-runtime}/**`、`schema.sql`）→ `docs/02-persona/**`、`docs/03-memory/**`、`docs/04-application/**`（含 `mobile-api-v1.md`）。
   - 基建与验收（`apps/persona/src/infra/**`、`deploy/**`、`.github/workflows/**`、`.env.example`）→ `docs/05-infra/**`、`deploy.md`、`docs/07-product/evaluation-results/**`。
   - 多端客户端（`apps/android/**`、`apps/desktop/**`）→ `apps/android/README.md`、`apps/desktop/README.md`（涉及接口或安全边界时同步 `docs/04-application/mobile-api-v1.md`、`docs/00-overview/deployment-and-client-architecture.md`、`docs/06-governance/architecture-invariants.md`）。

## 协作与分支流（遵循 `AGENTS.md`）

完整约定见 `AGENTS.md` 与 `docs/06-governance/branching-and-release.md`（方案 A），所有角色必须遵守：

| 分支 | 角色 | 规则 |
| --- | --- | --- |
| `master` | 唯一对外主干 | **禁止直推**，只接受 PR + status check |
| `develop` | 本地开发集成线 | 默认不推远程；日常承接话题分支合并 |
| `feat/<topic>` / `fix/<topic>` | 短命话题分支 | 从 `develop` 拉出，**只合回 `develop`**，合并后立即删除 |

### 标准推进与并行流程

1. **任务派发**：由 **架构师（总控）** 拆解需求，明确负责角色、允许改动范围、跨域契约和需同步的文档清单。
2. **独立分支开发**：各执行机器人从 `develop` 切出独立话题分支（客户端分别使用 `feat/android-<topic>`、`feat/desktop-<topic>`）；多线并行时使用独立 `git worktree`，互不触碰对方改动范围，也不回滚他人工作区变更。
3. **本地验收与提交**：在话题分支内完成代码、对应域文档更新与本地验收后提交；不直接操作或推送 `master`。
4. **总控验收与回流**：架构师把关 9 条架构不变原则、文档同步清单与验收输出后，按序合回本地 `develop` 并立即删除已合并的话题分支与临时 worktree。
5. **阶段性主干发布**：阶段性可合入时，先将最新 `master` 合回 `develop`，再开 PR 分支提交 GitHub **PR → `master`**；PR 合入后立即将 `master` 回灌本地 `develop`。

### 客户端与服务器 CD 边界

- Android（`feat/android-<topic>`）与 Windows Desktop（`feat/desktop-<topic>`）均走 `develop` → PR `master`，**不设第二条长期主干**。
- 服务器生产部署仅由 **`master` 上的 `v*` tag** 触发（`ci.yml` → NAS 镜像 → VM）；**纯 Android 或 Desktop 交付严禁打服务器 `v*` tag**。
- 严禁创建长期裸名分支（如 `codex`、`persona-*`）、遗留未删的 `feature/*` 分支，或提交 `*.apk`、`.next/`、`node_modules/` 与任何密钥文件。

## 合并前检查

- **统一本地门禁**：在 PowerShell 运行 `npm.cmd run verify:local` 且全部通过；涉及客户端或内容站时，按需补充对应验证（`npm.cmd run contract:mobile`、`./gradlew.bat :app:assembleDebug`、`npm.cmd run desktop:build`、`npm.cmd run build:content`）。
- **文档及时同步**：核对「已更新文档清单」，确认同一话题分支已同步更新对应域文档，跨域变更已更新双方域文档及必要总览/治理文档。
- **旧引用检查**：确认没有把旧根路径（`index.html`、`legacy/`、根目录 `scripts/`、根目录 `.vitepress/`）或旧数据库/端口口径作为当前事实写回文档。
- **数据库基线**：涉及 DB 时确认当前实现仍是 SQLite，默认路径仍为仓库根 `data/persona-os.db`，且通过 `contract:db-schema`。
- **前台与博客可用性**：涉及前台或同步脚本时确认 Workspace（`http://127.0.0.1:5173/`）与独立 Blog（`http://127.0.0.1:5175/`）构建与读模型同步可用；涉及私人内容站时确认 VitePress（`http://127.0.0.1:5174/`）正常。
- **架构与安全红线**：核对 `docs/06-governance/architecture-invariants.md` 全部 9 条不变原则（尤其是不可变 Event、Companion 唯一输出、受限 Vault 写入、Profile 渐进更新与冷却提案、Desktop 最小权限外壳）。
- **分支与产物合规**：确认改动位于从 `develop` 切出的合规话题分支，未直改 `master`，无 secrets、无 `*.apk` / `.next/` 等构建产物，且未为纯客户端改动打 `v*` tag。
