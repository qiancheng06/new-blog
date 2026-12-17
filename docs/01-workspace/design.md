# Workspace 设计（Design）

本文描述 Sprint 1 改版后的 Workspace 前端架构。旧的 VitePress-only、独立 HTML 笔记与
14 入口混合静态 JSON 仪表盘均已作为历史背景，不应覆盖本文。

## 当前形态

Workspace 保留多端口架构：Next.js 主工作台（`:5173`）+ Persona API（`:3001`）+
独立公开博客（`:5175`，冻结）+ VitePress 私人内容站（`:5174`，冻结）。

```text
用户
  |
  v
Next.js Workspace 主应用 (:5173)  ── 5 入口：今日 / 计划 / 日历 / 复盘与记忆 / 系统
  |
  +-- Persona Application API 客户端 (personaApi.ts / runtimeWorkApi.ts / calendarApi.ts)
        |
        +-- Persona 后端 (:3001)
              |
              +-- SQLite 唯一运行态事实源 (data/persona-os.db)
              +-- LLM / Agent 适配器 (DeepSeek / Hermes / Mock)
              +-- Telegram Bot & 定时调度器 & 持久化后台队列

独立冻结表面（代码保留，不占主侧栏）：
  - 独立 Next.js 公开博客 (:5175) ← public/data/blog-posts.json & blog/*.md
  - VitePress 私人内容站 (:5174) ← sync-projects.js 同步 Obsidian Vault
  - 视频知识提炼器 (:43827) ← 独立 Docker 服务
```

关键架构边界：

- **运行态唯一事实源为 SQLite（经 Persona API）**：首页 `/`、侧栏计数、`计划`、`日历`、`复盘与记忆`、`系统` 全部经 `:3001` Application API 读写，不再读取 `todos.json` / `projects.json`。
- **Obsidian 隔离**：React 页面不直接读写 Obsidian Vault；Daily Note / Snapshot 归档由 Persona 后端受管导出；博客本机管理页保留 loopback-only Node route（冻结）。
- **契约优雅降级**：`systemStatus.ts` 同时兼容旧版 `/health`、`/ready`、`/api/status` 与 Sprint 1 扩展字段（`runtime`、`llm`、`telegram`、`schedulers`、`queues`），字段缺失时展示「未上报 / 等待后端扩展」，绝不白屏报错。

## 目录地图

```text
apps/workspace/
  app/                         Next.js App Router 路由外壳
    (workspace)/               首页 /（今日）与 /offline
    (modules)/                 /plan、/calendar、/system + 兼容旧路由 /projects /actions /waiting /archive /tools + 冻结路由 /knowledge /blog /inbox /tags /focus
    (ai)/                      /ai、/ai/memory、/ai/review、/review + 系统兼容路由 /ai/models /ai/settings
    api/                       loopback-only /api/blog 与本地运行时控制 /api/persona/runtime
  src/features/
    workspace/                 主外壳 ApplicationFrame、5 入口侧栏 WorkspaceSidebar、今日总览 WorkspaceOverview、
                               TodayFocus、WorkspaceDataProvider、runtimeWorkApi.ts、dateUtils.ts、useLocalNow.ts
    plan/                      统一计划工作区 PlanWorkspacePage（项目/行动/等待中/已完成 Tab）
    system/                    系统状态总览 SystemWorkspacePage 与多端口拓扑归一化 systemStatus.ts
    calendar/                  纯 SQLite 日历 CalendarWorkspace 与 calendarApi.ts
    ai-console/                复盘与记忆外壳 AiConsoleShell、单栏对话+二级参数抽屉 AiChatPage、
                               记忆与提案 AiMemoryPage、每日复盘 AiReviewPage、模型连接与设置页
    chat/                      右侧常驻 Companion ChatDock 与 useWorkspaceChat
    daily-summary/             每日总结与 Obsidian 归档面板 DailySummaryPanel
    projects/                  RuntimeProjectsPanel（+ 保留冻结的 ProjectsPanel）
    todos/                     RuntimeTodosPanel（+ 保留冻结的 TodosPanel）
    knowledge/ blog/ tools/    保留底层实现（冻结或被 /system 整合）
  src/shared/
    api/personaApi.ts          Persona Application API 客户端（no-store，默认 127.0.0.1:3001）
    data/workspaceData.ts      保留给冻结期知识索引与博客读模型
    data/workspaceSources.ts   内容站 URL 与来源说明
  scripts/
    entry-contract.ts          Workspace 入口契约与 P1-01~P1-05 / 系统状态自测
    sync-projects.js           Obsidian/博客静态读模型同步脚本（冻结/独立表面使用）
  .vitepress/                  VitePress 私人内容站（:5174，冻结）
  legacy/                      历史 HTML 资产（仅参考）
apps/blog/                     独立公开博客（:5175，冻结）
```

## 运行时入口

| 入口 | 命令 | 角色 |
| --- | --- | --- |
| `http://127.0.0.1:5173/` | `npm.cmd run dev` | 主 Workspace 应用（5 入口 + 纯 SQLite 运行态） |
| `http://127.0.0.1:3001/` | `npm.cmd run dev:backend` 或 `dev:backend:mock` | Persona Application API |
| `http://127.0.0.1:5175/` | `npm.cmd run dev:blog` | 独立公开博客（Sprint 1 冻结） |
| `http://127.0.0.1:5174/` | `npm.cmd run dev:content` | VitePress 私人内容站（Sprint 1 冻结） |
| `apps/workspace/legacy/*.html` | 无 | 历史参考资产 |

## 核心数据流

### 运行态工作流（首页 / 侧栏 / 计划 / 日历 / 复盘 / 系统）

```text
WorkspaceOverview / TodayFocus / WorkspaceSidebar / PlanWorkspacePage / CalendarWorkspace / SystemWorkspacePage
  |
  +-- WorkspaceDataProvider (监听 RUNTIME_WORK_CHANGED_EVENT + focus/visibilitychange)
  +-- runtimeWorkApi.ts (fetchAllRuntimePages 全量分页 + 500 字安全审计原因)
  +-- dateUtils.ts & useLocalNow.ts (本地日期键、全天 exclusive 边界修正、跨午夜自动刷新)
  +-- systemStatus.ts (/api/status + /ready + /health + /api/background-jobs 归一化)
  |
  v
apps/workspace/src/shared/api/personaApi.ts
  |
  v
Persona Application API (:3001) → SQLite (data/persona-os.db)
```

### 冻结期静态读模型（仅独立博客与 VitePress 使用）

```text
Obsidian vault blog/*.md / knowledge/**
  |
  v
apps/workspace/scripts/sync-projects.js
  |
  +-- apps/workspace/public/data/blog-posts.json + blog/<slug>.md → apps/blog (:5175)
  +-- apps/workspace/public/data/knowledge.json → VitePress (:5174) / 冻结 /knowledge 路由
```

## 设计原则

1. **5 入口克制信息架构**：核心高频流聚焦在「今日 / 计划 / 日历 / 复盘与记忆 / 系统」，冻结模块移出主侧栏但不删底层代码。
2. **单一运行态事实源**：工作台核心视图只消费 Persona SQLite API，杜绝 NAS Docker 缺静态 JSON 导致的空屏与双套数据割裂。
3. **专注交互**：对话页默认全宽干净展示，低频调参折叠至二级抽屉；今日页支持直接勾选与新建待办。
4. **时间与长度边界零缺陷**：严格使用本地日历键与午夜刷新 Hook，全天事件遵循 exclusive `endDate` 语义，审计原因确保不超过 500 字且完整保留用户等待说明。
5. **可逆演进**：所有 Sprint 1 变更隔离在 `feat/sprint1-workspace-simplify`（基线 `develop` `1ccc1b3`），详见 [dashboard-spec.md](dashboard-spec.md) 的对照表与一键回退步骤。

## 验证

```bash
npm.cmd run check:workspace
npm.cmd run build
npm.cmd run verify:local
```
