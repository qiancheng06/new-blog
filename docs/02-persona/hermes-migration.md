# Hermes 迁移边界

Persona 正逐步复用 Hermes Agent。Hermes 作为独立后端服务运行；Persona 继续拥有不可变来源 Event、Conversation Job 和记忆提案审核。

## 当前阶段：Hermes Agent 作为服务端运行时

把服务端 `LLM_PROVIDER` 设为 `hermes` 后：

- Workspace 的服务端默认 `/api/chat`、服务端 AI 连接测试、后台记忆分析和每日总结都经 Persona 服务端调用 Hermes API Server。Telegram 始终由 Persona Grammy Bot 接收；Hermes 只提供后端模型接口。浏览器显式选择自定义 endpoint、或配置独立的 `PERSONA_ANALYSIS_ENDPOINT` 时仍走该独立 provider。
- Hermes API Server 使用 OpenAI Chat Completions 兼容接口。Persona 仍先写入不可变 input Event，再把构造好的上下文交给 Hermes；成功后由 Persona 写入关联的 reply Event。
- Workspace 使用浏览器 localStorage 中的随机 opaque conversation ID，写入 Persona input Event metadata；该 ID 不承担鉴权用途。Persona 按 conversation ID 隔离对话历史，并用同一 ID 延续 Hermes session。Telegram 则按 Telegram chat ID 延续 session。若临时切回 DeepSeek 或自定义 endpoint，Persona 会保留 Hermes session；之后再切回 Hermes 时，会检测到缺失的 Persona 输入 Event 并新建 Hermes session，从 Persona 历史重新初始化上下文。Hermes transcript 只负责 Agent 对话上下文；Persona Event 仍是来源与审核事实。
- 旧 Workspace 记录没有 conversation ID。Persona 会把它们一次性关联到第一个读取或提交消息的 Workspace conversation ID，并将该映射持久化；这些旧记录只会显示在该会话，并只在它首次创建 Hermes transcript 时用于初始化。其他浏览器会话、清空本地存储后创建的新会话都不会再次接管或读取这批旧记录。原始 Event 不会被改写或删除。
- Hermes 幂等键由 Persona Event ID 和持久化 Job 尝试次数组成：同一尝试可稳定重放，新尝试使用新键，避免 Hermes 缓存的部分回合阻塞重试。Persona 仍保证同一个来源 Event 最多落一条回复 Event；HTTP 200 中若标记 Hermes 回合未完成或部分完成，Persona 不会落回复 Event，Conversation Job 保留可重试状态。每次新尝试都可能再次执行模型调用，但 Persona 只会保存一条关联回复。
- 结构化记忆和提案仍由 Persona SQLite 持有，提案保留 `source_event_id`，审核会原子写入审核 Event、提案状态和接受后的画像。Workspace 的 AI 记忆页提供“待审核”标签：每条提案展示建议内容和可见来源原文；接受或拒绝都必须填写审核原因，成功后刷新待审核列表和记忆统计。列表每次读取 50 条，可继续加载后续待审核项。集成方也可使用 Persona API：`GET /api/memory/proposals?status=pending` 获取提案及 `source_event_id`，再通过 `GET /api/events/<source_event_id>` 核对来源；审核时对 `/api/memory/proposals/<proposal_id>/review` 发 `POST`，JSON body 为 `{"decision":"accept","reason":"..."}` 或 `{"decision":"reject","reason":"..."}`。提案列表返回的 `source_text` 只包含可见的 Telegram/web 消息，最多 16,000 个字符；标记为 private 的来源不会返回原文。
- “最近对话”限制只用于首次为 Hermes session 导入 Persona 历史；session 建立后，Hermes 会继续使用自己的完整 transcript，该设置不会截短已保存 transcript。
- Hermes 的 `MEMORY.md`、`USER.md` 和 memory tools 关闭；API Server 不启用内置工具集或 MCP。NAS 专用实例不启用 Telegram 平台或 Hermes 插件。Persona 会把私有记忆和工作状态放入 prompt；在确定工具数据外传边界前，不向 Hermes 开放 web、terminal、file、browser 或其他 MCP/插件工具。API Server key 只存在两个后端服务之间，不发给浏览器，也不发布 8642 端口。

Hermes 的 `post_gateway_admission` hook 契约是 fail-open：回调超时、异常或插件未加载时，消息会继续进入普通 Agent turn。这样会绕过 Persona 的来源 Event 和提案审核，所以部署启动校验拒绝 `TELEGRAM_INGRESS_MODE=hermes_gateway`，Hermes 容器也不接收 Telegram token。只有上游提供可验证的 fail-closed admission，或专用 Hermes runtime 能证明 hook 失败时不会运行 Agent turn 后，才重新评估迁移 Telegram 收件。

`contract:hermes-sessions` 覆盖 Persona Grammy 路径下的 Hermes session 延续、重复投递去重与失败重试。`/stats`、`/n`、`/t`、`/p`、`/i`、`/j` 等 Telegram 行为仍由 Persona 处理。

## 下一阶段

1. Telegram 接收继续由 Persona 持有。Hermes 当前 admission hook fail-open，不能承担来源 Event 的唯一入口；上游支持 fail-closed 前不切换。
2. 只有在 Hermes memory provider 或受控 MCP 能保留 `source_event_id`、不可变 Event、Proposal 状态迁移、审核人/理由与原子事务后，才迁移记忆实现。Hermes 自有文本记忆不能替代这些约束。

每一步要单独完成来源映射、去重、失败恢复和现有数据兼容后再切换调用方。不要让 Persona SQLite 与 Hermes memory 同时写同一个事实。

## 本地 Windows 配置

先在 Hermes 中创建独立 profile，避免修改个人默认 agent：

```powershell
hermes profile create persona
hermes -p persona setup
hermes -p persona config set memory.memory_enabled false
hermes -p persona config set memory.user_profile_enabled false
hermes -p persona config set agent.disabled_toolsets '[memory]'
hermes -p persona config set platform_toolsets.api_server '[no_mcp]'
hermes -p persona config set platforms.telegram.enabled false
hermes -p persona config set platform_toolsets.telegram '[]'
hermes -p persona config set TELEGRAM_BOT_TOKEN ''
```

Persona 的 prompt 含有私有记忆与工作状态，因此 API Server 默认不开放 Agent 工具。工具数据外传边界确定后，再单独评估可开启的最小工具集。

在该 profile 的 `.env` 中设置至少 32 字节的随机 `API_SERVER_KEY`，并保留专用 profile、不安装 Hermes 插件：

```dotenv
API_SERVER_ENABLED=true
API_SERVER_HOST=127.0.0.1
API_SERVER_PORT=8642
API_SERVER_KEY=<生成至少 32 字节的随机密钥>
API_SERVER_CORS_ORIGINS=
API_SERVER_MODEL_NAME=hermes-agent
```

启动 Hermes `hermes -p persona gateway`，再在 Persona `.env` 设置 `LLM_PROVIDER=hermes`、`HERMES_API_ENDPOINT=http://127.0.0.1:8642/v1/chat/completions`、`HERMES_API_KEY`（与该 profile 的 key 相同）和 `HERMES_MODEL=hermes-agent`。Persona 的 API Key 不进入浏览器。

## NAS Compose 配置

`deploy/nas/compose.yaml` 提供 `hermes` profile。先复制 `.env.example` 为 `.env`，设置随机 `HERMES_API_KEY` 和专用 `HERMES_DATA_DIR`。Compose 固定 Hermes 多架构镜像 digest。Hermes 持久目录应由运行时 UID/GID 拥有且权限保持私有。派生镜像在 s6 的 `cont-init.d` 阶段关闭内置记忆、限制 API Server 工具，并禁用 Telegram 平台。

`TELEGRAM_TOKEN` 与 `TELEGRAM_ALLOWED_CHAT_IDS` 只配置在 Persona；Hermes 服务不会读取 Telegram token，也不会轮询 bot。将 `LLM_PROVIDER=hermes` 后，Persona 通过仅限 Compose 网络的 `http://hermes-agent:8642/v1/chat/completions` 调用 Hermes。

通过 SSH 等交互式终端先构建镜像并完成 Hermes setup：

```bash
docker compose --env-file deploy/nas/.env -f deploy/nas/compose.yaml --profile hermes run --build --rm --interactive hermes-agent setup
```

确认 Persona 使用 `LLM_PROVIDER=hermes` 和内部地址 `http://hermes-agent:8642/v1/chat/completions` 后，启动 Hermes 和其余服务：

```bash
docker compose --env-file deploy/nas/.env -f deploy/nas/compose.yaml --profile hermes up -d --build
```

等 `docker compose --env-file deploy/nas/.env -f deploy/nas/compose.yaml --profile hermes ps hermes-agent` 显示 `healthy` 后再测试聊天。该健康检查只证明 Hermes API Server 可响应；Telegram 接收状态由 Persona `/health` 提供。Hermes 不发布宿主机端口，Caddy 也不代理 Hermes API。不要在 `API_SERVER_CORS_ORIGINS` 放行浏览器来源。Persona Event 与 Hermes transcript 都持久化，但 Persona Event 仍是审计事实源。

切回 DeepSeek 时，将 `LLM_PROVIDER` 改为 `deepseek`，停止 Hermes 并重建 Workspace/API：

```bash
docker compose --env-file deploy/nas/.env -f deploy/nas/compose.yaml --profile hermes stop hermes-agent
docker compose --env-file deploy/nas/.env -f deploy/nas/compose.yaml up -d --build --force-recreate persona-api workspace gateway
```

保留 `PERSONA_DATA_DIR` 指向的整个目录（默认 `./runtime/data`；NAS 部署示例为 `/volume1/docker/persona/data`），其中包含 `persona-os.db`。Hermes 数据目录也可保留；不要为回退删除这两个数据目录。

## Hermes 官方参考

- [API Server](https://hermes-agent.nousresearch.com/docs/user-guide/features/api-server/)
- [Persistent Memory 配置](https://hermes-agent.nousresearch.com/docs/user-guide/features/memory/)
- [Event Hooks（Gateway admission fail-open 契约）](https://hermes-agent.nousresearch.com/docs/user-guide/features/hooks/)
- [Docker 部署](https://hermes-agent.nousresearch.com/docs/user-guide/docker/)
- [v2026.9.11 API Server 幂等实现](https://github.com/NousResearch/hermes-agent/blob/v2026.9.11/gateway/platforms/api_server.py) · [Chat Completions 路由](https://github.com/NousResearch/hermes-agent/blob/v2026.9.11/gateway/platforms/api_server_openai_routes.py)
