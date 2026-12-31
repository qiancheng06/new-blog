# Workspace

桌面端在系统设置中按本机开启「今日快捷添加生活待办」。见[生活事项与晚间回顾](life.md)。

考研页顶部按顺序显示节点与可点击阶段名，铅笔打开日期与阶段编辑器。桌面和 Android 使用同一计划，详见[共享阶段导航](../04-application/study-plan.md#共享阶段导航)。

Workspace 是用户面对的工作台域，负责可见交互、仪表盘以及与 Persona OS 的前端桥接。

## 当前状态（Sprint 1 工作台精简版）

- **主应用**：`apps/workspace/` 下的 Next.js，主入口 `http://127.0.0.1:5173/`（`npm.cmd run dev`）。
- **核心 5 入口导航**（桌面端侧栏与移动端抽屉一致）：
  1. `今日`（`/`）：总览 + 专注聚焦（`TodayFocus`）+ 页内可勾选/新建的今日待办 + 今日/即将开始日程 + 活跃运行项目 + 每日总结与快捷访问。
  2. `计划`（`/plan`）：页内 Tab 整合项目 / 行动 / 等待中 / 已完成（兼容 `/projects`、`/actions`、`/waiting`、`/archive`）。
  3. `日历`（`/calendar`）：纯 Persona SQLite 日程（月/周/日视图，不再混入只读 Obsidian 同步待办）。
  4. `复盘与记忆`（`/ai`、`/ai/memory`、`/ai/review`、`/review`）：整合对话、记忆与待审核提案、每日总结复盘；对话页调参面板默认折叠至二级「对话参数」抽屉。
  5. `系统`（`/system`，兼容 `/tools`、`/ai/models`、`/ai/settings`）：整合多端口服务拓扑与运行健康度（Workspace、Persona API `:3001`、SQLite、LLM/Hermes 模式、Telegram、定时任务、后台队列）、模型连接与外观/服务设置。
- **纯 Persona SQLite 运行数据口径**：首页 `/`、侧栏计数、`计划`、与 `日历` 均直接经 Persona Application API（`:3001`）读取 SQLite 运行数据，不再依赖 `todos.json` / `projects.json`。
- **冻结与独立端口保留**：
  - 公开博客 `apps/blog/`（`:5175`）与本机博客管理 `/blog`：Sprint 1 冻结，底层代码与路由完整保留，仅从主侧栏移出。
  - Obsidian 知识库浏览（`/knowledge`、`/inbox`、`/tags`）与 VitePress 私人内容站（`:5174`，`npm.cmd run dev:content`）：Sprint 1 冻结，底层代码保留，仅从主侧栏移出；可在「系统」页独立服务区访问。
  - 视频知识提炼器独立 Docker 服务：开发默认地址 `http://127.0.0.1:43827/`（`NEXT_PUBLIC_VIDEO_NOTES_URL`）。
- **AI 会话与 Hermes 支持**：AI 对话与 Companion 共用浏览器会话，可在 `/ai/memory` 审阅来源并填写原因接受或拒绝提案；服务端配置见 [Hermes 集成](../02-persona/hermes-migration.md)。
- **Windows 桌面壳**：`apps/desktop/` 下的 Tauri 2 客户端，复用受保护的 Workspace HTTPS 页面；实现与打包说明见 [`apps/desktop/README.md`](../../apps/desktop/README.md)。
- `apps/workspace/legacy/` 下的旧 HTML 仅作历史迁移参考。

## 本域职责

- 工作台外壳、5 入口导航、布局与响应式交互。
- 基于 Persona Application API（SQLite）的今日总览、计划（项目/行动/等待中/已完成）、日历、复盘与记忆、系统拓扑诊断界面。
- 面向 `/api/status`、`/ready`、`/health` 的多端口健康态适配与优雅降级展示。
- 保留冻结期独立博客管理 API（loopback-only，限定写入 Vault 的 `blog/` 子目录）与 VitePress 私人内容站入口。
- 当 Persona API 不可用时，提供清晰的离线提示、重试入口与回退体验。

## 本域不负责

- 不实现推理、人格行为或记忆排序。
- 不直接从 Workspace UI 代码读取 SQLite。
- React 页面不直接读取或写入 Obsidian Vault；博客作者页只调用受同源、loopback 和路径约束的 Next.js Node route。
- 不从前端直接调用 LLM 厂商。
- 不绕过 Application API 处理对话、待办、项目、日历或记忆状态。

## 常读文档

- [dashboard-spec.md](dashboard-spec.md)（含 Sprint 1 变更前后对照表与一键回退记录）
- [design.md](design.md)
- [obsidian-vault-spec.md](obsidian-vault-spec.md)
- [sync-spec.md](sync-spec.md)
- [../00-overview/domain-map.md](../00-overview/domain-map.md)
- [../00-overview/current-architecture.md](../00-overview/current-architecture.md)

## 相关代码位置

- `apps/workspace/app/`
- `apps/desktop/`
- `apps/workspace/src/features/workspace/`（外壳、5 入口侧栏、今日总览、`TodayFocus`、日期与午夜刷新工具、`runtimeWorkApi.ts`）
- `apps/workspace/src/features/plan/`（统一计划页）
- `apps/workspace/src/features/system/`（系统拓扑状态总览与状态归一化）
- `apps/workspace/src/features/ai-console/`（复盘与记忆：对话、记忆提案、每日复盘、模型连接与设置子页）
- `apps/workspace/src/features/calendar/`（纯 SQLite 日历）
- `apps/workspace/src/shared/api/personaApi.ts`
- `apps/workspace/src/shared/data/`（保留给冻结期内容站与博客读模型）
- `apps/workspace/scripts/entry-contract.ts`
- `apps/blog/`（独立公开博客，冻结）

## 验证口径

- 工作台契约与 P1-01~P1-05 行为自测：`npm.cmd run check:workspace`。
- Workspace 生产构建：`npm.cmd run build`。
- 完整本地门禁：`npm.cmd run verify:local`。
