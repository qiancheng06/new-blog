# AGENTS.md

项目指令：Persona / new-blog monorepo。AI 与协作者进入本仓库前先读本文件；细节以各域文档为准。

## 验证

- 默认验收入口：`npm.cmd run verify:local`（详见 `docs/06-governance/instructions.md`）。
- PowerShell 请用 `npm.cmd`，避免 `npm.ps1` 执行策略问题。
- 改文档后若涉及旧引用，再跑一遍上述验证。

## 分支与发版（方案 A）

完整约定见 [docs/06-governance/branching-and-release.md](docs/06-governance/branching-and-release.md)。必须遵守：

| 分支 | 角色 |
|------|------|
| `master` | 唯一对外主干；**禁止直推**，只接受 PR + status check |
| `develop` | **本地**开发集成线（默认不推远程）；日常合并话题分支 |
| `feat/<topic>` / `fix/<topic>` | 从 `develop` 拉出，**只合回 `develop`**，合并后立即删除 |

流程摘要：

1. `git checkout develop` → `git checkout -b feat/<topic>` → 本地开发提交。
2. 合回 `develop` 后删除话题分支。
3. 阶段性认为可合入时：开 PR 分支 → GitHub **PR → `master`** → 合并后本地 **`master` 回灌 `develop`**。

禁止：

- 长期裸名分支（`codex`、`persona-*` 等工具/人名分支）。
- 合并后不删的 `feature/*` 残留；滥用长期 worktree 不清理。
- 在 `master` 上直接堆功能提交。
- 提交 `*.apk`、`.next/`、`node_modules/` 等构建产物。

### 安卓与 CD 边界

- 安卓话题：`feat/android-<topic>`，仍走 develop，**不设第二条长期主干**。
- 安卓 **不参与** 服务器 CD：`android.yml` 只在 `apps/android/**` 变更时构建 APK。
- 生产部署仅由 **`master` 上的 `v*` tag** 触发（`ci.yml` → NAS 镜像 → VM）。
- **纯安卓交付不要打服务器 `v*` tag**，避免误部署。

## 目录速览

| 路径 | 说明 |
|------|------|
| `apps/workspace/` | Next.js 工作台 |
| `apps/blog/` | 独立博客 |
| `apps/persona/` | Persona 后端 |
| `apps/android/` | Kotlin/Compose 客户端（Mobile API v1） |
| `deploy/` | NAS / VM 部署 |
| `.github/workflows/` | `ci.yml`（含 CD）、`android.yml` |
| `docs/` | 分域文档；入口 `docs/00-overview/`、治理 `docs/06-governance/` |

## 域与修改边界

- 跨域改动先读对应域 `README.md` 与 `docs/00-overview/agent-work-allocation.md`。
- 不根据 `docs/99-archive/` 直接改当前实现。
- 架构约束见 `docs/06-governance/architecture-invariants.md`。

## 常用文档

- 分支与发版：`docs/06-governance/branching-and-release.md`
- 本地命令与验收：`docs/06-governance/instructions.md`
- 当前架构：`docs/00-overview/current-architecture.md`
