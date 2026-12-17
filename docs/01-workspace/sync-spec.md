# 同步规范（Sync Spec）

> 当前运行时主库是 SQLite；长期目标可迁移 PostgreSQL。本文件描述 Obsidian
> 与运行时数据之间的单向同步边界。

## 总体方向

- 内容主库：Obsidian Vault（knowledge / todo / blog）与 `apps/workspace/projects/*.md`。
- 静态读模型：`apps/workspace/public/data/`（projects.json / todos.json /
  knowledge.json / blog-posts.json + blog/*.md），由 `sync-projects.js` 生成，忽略 git。
  - **Sprint 1 运行口径**：Workspace 主工作台的核心视图（首页 `/`、侧栏计数、`计划` `/plan`、`日历` `/calendar`）已彻底切换为纯 Persona SQLite 运行数据，不再依赖 `todos.json` / `projects.json`。
  - `knowledge.json`、`todos.json`、`projects.json` 仅保留给冻结期的 VitePress 私人内容站（`:5174`）及兼容旧组件使用；`blog-posts.json` 仍供独立公开博客（`:5175`）读取。
- Persona 运行待办的状态（open / waiting / done / cancelled）只属于 SQLite 与
  Application API；`todos.json` 不承载或推导运行状态。
- Persona 运行时事实源：SQLite（events / projects / todos / working_state /
  calendar / memory / daily_notes 等投影）。
- 反向写入：Persona 只向 Obsidian 写 Daily Note 与 Persona Snapshot 托管块；
  Workspace 的本机博客管理页可在 `<vault>/blog/` 创建或更新文章元数据与正文。
  这两类写入均不得反向覆盖知识库或同步待办。

## Persona Daily Note archive contract

- Direction is one-way from the SQLite Daily Note projection to Obsidian.
- The target is `<vault>/<PERSONA_DAILY_NOTE_DIR>/YYYY-MM-DD.md`.
- Governed Persona snapshots target
  `<vault>/<PERSONA_OBSIDIAN_SNAPSHOT_DIR>/Persona OS.md` through the manual
  Application API; they are not reverse-imported into Workspace or Persona.
- Persona may create the file or replace its single managed block; all content
  outside the block belongs to the user and must be preserved byte-for-byte.
- An unmanaged same-name file is a conflict, never an implicit migration.
- Every successful request, including an unchanged export, appends an immutable
  `daily_note_exported` Event for auditability.
- Regeneration clears the projection's archive marker until the refreshed note
  is exported again.
- Reverse sync and general-purpose vault synchronization are outside the MVP.

## 博客本机发布与同步

- 源：`<vault>/blog/*.md`（frontmatter: title / date / tags / status）。
- Workspace 本机博客管理 API 只接受 loopback 同源请求，文件操作限定在已配置 Vault 的
  `blog/` 直接子目录；新文章默认为 `draft`。编辑器写入使用原子替换，不允许指定任意路径。
- 读取文章或成功保存后，`post.revision` 返回整篇源文件的 SHA-256。修改正文（PUT）
  和切换状态（PATCH）均须提交此版本。缺少版本返回 428，源文件已变更或另一写入正在进行时
  返回 409。编辑器保留当前输入，用户可先复制修改再刷新。撤回时如有正文改动，正文和目标状态一次写入。
- `status` 为 `draft` / `published` / `archived`。缺省 status 的既有文章兼容视为
  `published`；仅 `published` 进入公开读模型。归档和草稿会从公开索引及正文副本中移除。
  分隔符未闭合、状态字段重复或无效的文件会跳过并清除旧公开副本，请在 Obsidian 中修正后同步。
- 显式发布或更新已发布文章后刷新公开读模型；工作区的草稿管理不依赖公开博客端点。
- Persona Application 不参与博客写入；Persona Daily Note / Snapshot 的 Obsidian 契约保持独立。
- 读模型：`public/data/blog-posts.json`（文章元数据）+ `public/data/blog/<slug>.md`
  （正文副本），供独立博客 `:5175` 在每次请求时读取。首页、标签页和文章页都不预生成，
  发布或归档后无需重新构建博客。归档后请求原文地址应返回 404。
- `watch.js` 监听 blog 目录，变更后自动重新生成。`sync-projects.js --blog-only`
  可单独刷新博客读模型，不重写工作区其他索引。

## 验证

```bash
npm.cmd run sync
npm.cmd run watch
```
