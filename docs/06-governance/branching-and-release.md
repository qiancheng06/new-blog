# 分支与发版

> 面向开发者与 AI。约定本仓库的分支模型、合入路径与发版边界，避免再出现长期裸名分支、master 漂移和 CD 误触。

## 分支模型（方案 A）

```text
feat/<topic>  ──合并──▶  develop（本地开发线）  ──阶段性 PR──▶  master  ──push──▶  origin/master
                                                                  │
                                                                  └── 打 v* tag ──▶ CI 部署生产 VM
```

| 分支 | 职责 | 远程 |
|------|------|------|
| `master` | 唯一对外主干；稳定、可发版 | 与 `origin/master` 同步 |
| `develop` | 本地集成线：日常自洽合并话题分支 | **默认不推**（可选备份，非必须） |
| `feat/<topic>` | 短命话题；从 `develop` 拉出，只合回 `develop` | 可选推送备份 |
| `fix/<topic>` | 缺陷修复；路径同 `feat` | 同上 |

不使用：工具名/人名裸分支（如历史上的 `codex`、`persona-p16`）、无人合并的长期旁路主干。

## 日常流程

### 1. 开话题

```bash
git checkout develop
git pull   # 若 develop 曾从 master 回灌，保持与主干意图一致
git checkout -b feat/<短横线题目>
```

### 2. 本地开发

- 允许多次提交、返工；此阶段可以不推远程。
- 提交前确认工作区干净；不要提交 `*.apk`、`.next/`、`node_modules/` 等构建产物。

### 3. 合入开发线

```bash
git checkout develop
git merge feat/<短横线题目>
git branch -d feat/<短横线题目>
```

合并后**立即删除**话题分支；若有远端同名分支，一并删除。

### 4. 阶段性进入主干（必须走 PR）

仓库规则：**禁止直推 `master`**，须通过 PR 且 status check 通过。

```bash
git checkout master
git pull
git checkout develop
git merge master          # 先吸收主干新提交，降低冲突
# 从 develop（或等价快照）开出 PR 分支并推送
git push -u origin <pr-分支名>
```

在 GitHub 创建 PR：`<pr-分支名> → master`，CI 绿灯后 Merge。

合入后本地回灌，避免双线漂移：

```bash
git checkout master
git pull
git checkout develop
git merge master
```

**每次 `master` 前进后，都应把 `master` 合回 `develop`。**

## 安卓线与 CD 的边界

- 安卓话题命名 **`feat/android-<topic>`**，仍走「合入 `develop` → 阶段性 PR `master`」，**不设第二条长期主干**。
- 安卓 **不参与服务器 CD 部署**，靠机制而非分叉保证：
  - `android.yml` 仅在 `apps/android/**` 变更时运行（构建 APK）；
  - 生产部署由 `ci.yml` 在 **`v*` tag** 上触发（NAS 镜像 → VM）；
  - **安卓交付不打服务器 `v*` tag**；不打 tag 就不会部署。
- 改安卓的 PR 只需关心 Android 工作流；发服务器才关心 `CI` / 镜像 / tag。

## 发版

| 目标 | 动作 |
|------|------|
| 服务器 / NAS 生产 | 在 **`master`** 上打符合 `vX.Y.Z` 的 tag 并推送 → 触发 `deploy-vm` |
| Android 客户端 | 在包含 `apps/android` 的提交上本地/CI 产出 APK；**不**为纯客户端交付打服务器 tag |

Tag 格式与部署细节见 Infra 域部署文档及 `.github/workflows/ci.yml`。

## Worktree

- 需要多线并行时用 `git worktree`；目录/分支名与话题一致（如 `feat/...`）。
- 任务结束删除 worktree 与对应本地分支，避免 `.codex/worktrees/*`、临时目录堆积。

## 禁止事项

1. 直推 `master`（会被仓库规则拒绝）。
2. 长期裸名分支、已合并却不删的 `feature/*` / `persona-*` 残留。
3. 在 `master` 上直接堆功能提交（应经 `develop` 或 PR 分支）。
4. 用服务器 `v*` tag 标记纯安卓或无关变更，误触发生产部署。
5. `master` 前进后长期不回灌 `develop`。

## 相关文件

- `.github/workflows/ci.yml` — 通用 CI、NAS 镜像、tag 部署
- `.github/workflows/android.yml` — Android 路径过滤构建
- `deploy/vm/`、`deploy/nas/` — 部署配置
