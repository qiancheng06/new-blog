# 工作台页面规范（Workspace Pages）

> 当前工作台是 Next.js 应用 `apps/workspace/`，运行于 `:5173`。独立公开博客
> 位于 `apps/blog/`（`:5175`），VitePress 私人内容站在 `apps/workspace/.vitepress/`
> （`:5174`）。页面清单与代码位置见 `docs/00-overview/current-architecture.md`
> 第 7 节与 `docs/01-workspace/design.md`。

## 工作台路由

| 路由 | 功能 |
| --- | --- |
| `/` | 工作台总览：项目/待办摘要、快捷入口、日历摘要、知识摘要、每日总结 |
| `/ai` | 与 Persona 对话、查看服务状态 |
| `/ai/models` | 服务端或自定义厂商连接、模型参数、连接测试 |
| `/ai/memory` | Topic、Profile、Timeline 和来源审阅 |
| `/ai/settings` | 外观、AI 行为、本地 Persona API 启动与关闭 |
| `/focus` | 当前 Working State：项目、主题、问题、原因（S1；经审计 API 保存） |
| `/projects` | Persona API 运行项目与只读 Markdown 项目资料分栏 |
| `/actions` | Persona API 运行待办与只读 Obsidian 同步待办分栏 |
| `/waiting` | 运行行动等待队列；Markdown 待办不伪造等待状态 |
| `/inbox` | 只读显示 Obsidian 收件箱条目数量；收件箱正文不进入 VitePress 内容站 |
| `/archive` | 运行 API 数据与 Obsidian 同步资料分栏只读展示；分别汇总已完成待办和已结束项目 |
| `/tags` | 按项目资料中的既有标签筛选项目 |
| `/blog` | 本机博客管理：草稿、编辑、发布、转草稿和归档 |
| `/calendar` | 月/周/日视图、事件 CRUD、自定义标签、搜索过滤、Obsidian 待办投影 |
| `/knowledge` | 独立知识库浏览页 |
| `/tools` | 运行诊断、内容站入口、Daily Summary 工具 |

所有工作台页面共享 `ApplicationFrame` 与常驻左侧栏。项目/待办运行数据经
Persona Application API 读写；Markdown/Obsidian 同步资料保持只读且分栏呈现。
工作状态只允许通过 Working State API 更新并记录审计原因。
博客管理是限定的本机写入例外：仅通过同源 loopback API 写入配置 Vault 的
`blog/` 子目录；新文章默认为私有草稿，只有显式发布的文章进入 `:5175` 公开索引。

## 独立表面

| 表面 | 端口 | 说明 |
| --- | --- | --- |
| 公开博客 | `:5175` | 列表 `/`、详情 `/[slug]`、标签 `/tags`，皮肤与工作台完全分离 |
| 私人内容站 | `:5174` | VitePress 渲染 Obsidian Vault，仅供本机私人浏览 |
