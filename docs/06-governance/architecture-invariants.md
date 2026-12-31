# 架构不变原则（Architecture Invariants）

> 本文件是 Persona OS 最高优先级的架构约束。任何协作者进入项目时，必须首先阅读并遵守以下不可违反原则。

---

## 1. Event 是唯一输入单位

所有外部输入（Telegram、Web、API）必须先转换为 Event 再进入系统。不允许直接写入 Memory 或绕过 Event Core。

## 2. Companion 是默认输出层

用户看到的所有回复，默认经过 Companion 表达。其他 Operator 的输出不直接暴露给用户。

## 3. Critic 默认隐藏

Critic 的分析结果进入内部结构，不被直接展示。是否表达由 Companion 决定。

## 4. Obsidian 是长期内容主库；Workspace 写入必须受限

当前代码使用 SQLite 作为运行时主库；长期目标可迁移 PostgreSQL。Obsidian 是长期可视化、人工审计和不可变归档层。Workspace 不得由 React 页面直接访问 Vault；博客发布仅可通过本机 Next.js Node route 写入配置 Vault 的 `blog/` 直接子目录，且必须校验 loopback 同源请求、限制文件名并原子替换。草稿和归档不得进入公开生成读模型。该例外不扩大 Persona 的 Daily Note / Snapshot 写入契约，也不能触及知识或同步待办。

## 5. 原始事件不可修改

一旦入库，原始 Event 内容不可变更。修正只能通过追加校正事件（Correction Event）。

Workspace 可观测面板只能展示只读状态和事件摘要；它不能修改、删除、重放原始 Event，也不能通过面板状态反向补写 Memory 或 Profile。

## 6. Profile 只能渐进更新

用户画像禁止全量替换。每次更新必须是增量合并，来源可追溯。

## 7. 情绪不可直接写入长期画像

单次会话中的情绪波动不可写入 Profile。需经过冷却窗口（建议 24 小时）和交叉验证。

## 8. 所有复杂能力必须建立在 MVP 闭环完成之后

在 `Telegram → Event → Memory → Companion → Daily Summary → Obsidian` 链路稳定运行 30 天之前，不允许引入向量库、图数据库、多模型路由、Insight Engine 等进阶能力。

## 9. Windows 桌面端保持为最小权限客户端壳

待看视频的外部打开限于本地 `main` 窗口的 `desktop_open_video_url`。命令只接受受限 HTTPS 视频地址，Rust 校验后交系统浏览器处理。保留 WebView 的导航限制与失败时手动复制路径，不授予通用打开权限。

微信读书只允许本地 Windows 主窗口通过 `desktop_weread` 调用固定的只读操作或结束查看。本人明确同意后，Rust 才向官方固定网关查询，进程内凭证在创建 WebView 前取走并从环境移除。忽略旧会话返回，解绑或替换配对时清除授权。账单文件只经主动选择在 WebView 内解析，按网关与配对 ID 隔离。本机账单、阅读想法、第三方凭证均不得进入 Persona、模型或遥测。详见[生活入口与授权](../01-workspace/life.md)。

`apps/desktop/` 只承载桌面窗口与受保护的 Workspace HTTPS 入口，不复制 Persona 业务逻辑、数据库或 Vault，也不持有服务端密钥。新增 Tauri 命令、插件、文件系统/系统能力或凭据存储前，必须先说明必要性、数据流和最小权限，并更新对应安全与架构文档；不得以桌面壳绕过服务端 API 和鉴权边界。

新增可观测能力优先记录在 `docs/01-workspace/`（展示面板）、`docs/04-application/`（只读查询出口）、`docs/05-infra/`（运行信号、日志、健康检查）中；跨域边界或不可违反约束变化再同步到 `docs/06-governance/`。
