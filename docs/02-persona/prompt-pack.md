# Prompt Pack — 认知层专属提示词

> 本文件供 AI 直接引用。当前运行时代码采用 Prompt Builder 双通道协议：Companion 通道产生用户可见自然语言；Analysis 通道产生隐藏 JSON。Critic、Researcher、Archivist 和 Memory patch 不直接面向用户展示。

---

## Prompt Fixture Gate

Run `npm.cmd run fixture:persona` after changing this pack, `prompt-builder.ts`, or mock LLM assumptions. The fixture is no-network and checks Companion visibility boundaries, private Memory handling, recent-history filtering, and deterministic hidden Analysis output.

## Prompt Builder 边界

- `companionSystemPrompt`：唯一用户可见输出来源，只返回 Companion 自然语言回复。
- `analysisSystemPrompt`：隐藏分析通道，只返回结构化 JSON。
- `critic`：只能存在于隐藏 JSON 的 `critic` 字段中，不直接进入用户回复。
- `memory_patch`：只提交建议，不直接落库。
- `memoryText` / Memory context：只作为私有上下文帮助理解连续性和偏好，不直接复述、总结、暴露标签、置信度、冷却状态或检索过程。

---

## 记忆预算与分析配置

每次构建 Analysis 提示时按 `PERSONA_TIME_ZONE`（默认 Asia/Shanghai）写入当日 YYYY-MM-DD 和时区。示例日期随请求生成。当前输入是唯一提取依据，有历史时将 `{history,userMessage}` 编码为单条 user 消息。模型只返回隐藏 JSON，允许最外层 Markdown JSON 围栏。空白或 null 主题摘要视为未提供，未知时间线类型字符串回退 insight，其他字段仍按 Zod 校验，错误只报告路径。

- Profile 优先使用 communication_style、interests、preferences、habits、skills、goals、work_style、language。数组只提交新增项。矛盾、暂态情绪和推测必须冷却。Mock 输入含「倾向」「好像」「不确定」等词也触发 cooling_required。
- 时间线只收明确洞见、持续转变和重要里程碑。临时日程、待办、情绪和寒暄不应成为时间线事件。
- 聊天与 note、idea、journal 共用 `PERSONA_ANALYSIS_ENDPOINT`、`PERSONA_ANALYSIS_MODEL`、`PERSONA_ANALYSIS_API_KEY`。未指定独立端点时使用当前提供方，Hermes 仍使用其服务认证。自定义分析端点缺分析密钥时沿用 OPENAI_API_KEY。Mock 不访问端点。对话工具调用及会话标识与后台分析分开。
- 每轮只发送 Companion 规则、可选的 `ai.instructions`（最多 1000 个 UTF-16 单元）、本轮输入和同一会话最多 `historyLimit` 条可见消息（默认 10，回复单独计数）。个人消息须有匹配的 `chat_scope`，回复须绑定原输入。旧界面可读的无范围记录不会回填。后台分析、快照重读和重试仅以同范围的用户消息辅助理解，不输入助手回复、工具结果或共享块。
- 默认只额外允许最多两条来源可见、有效且置顶的个人画像。整个段落含分隔与标签最多 200 个 UTF-16 单元，`PERSONA_MEMORY_CONTEXT_MAX_CHARS` 可再降低上限。`memoryEnabled:false` 关闭置顶与 search_memory。Telegram、自定义端点均无置顶和召回。Hermes 按会话使用 `persona-v2-` 不透明键，旧键首次重建，零历史每轮另起会话。Hermes 只发一轮 Companion 请求，不回传工具结果。
- 仅服务端 DeepSeek 连接（默认地址，或服务端配置的 `PERSONA_COMPANION_ENDPOINT`，仅允许 HTTPS 或本机 HTTP，沿用 `OPENAI_API_KEY`）可使用[三个只读工具](../04-application/memory-v2.md#同步和复盘)。按本轮用户文字的记忆、过往对话、工作或学习查询线索开放相应工具，问候不开放，检索词须来自本轮。工具片段包装为不可信引用，不能授权动作。每批先完整校验，限两个调用，最多再发一次无工具请求。总预算 30 秒，首轮最多 20 秒。400、422、501、超时、非法调用等回退到原会话无工具答复，末轮仍失败则明确说明无法确认。Mock 默认离线。
- 成功回复提交时记录裁剪后的引用，详情见[同步与复盘](../04-application/memory-v2.md#同步和复盘)。Companion 仍是唯一默认外显通道，不输出内部推理或记忆块。

## Web、Android 和 Windows 对话动作（隐藏结构化提取）

工作台与已配对 Android、Windows 的可见消息出现待办、提醒、日程、记住、偏好或时间加活动等线索时，`chatActionsPrompt` 与 Companion 并行运行。
提取只使用当前输入、输入时的本地日期、中文星期、时区和可用默认标签，不携带历史、Memory、页面、设备标识或 Hermes 会话与重试键。
Web 可使用本次已验证的自定义连接，否则按服务端 Analysis 连接与模型配置选择。Mobile 只使用服务端配置。
通过 OpenAI 兼容 Chat Completions 的 `tools` 声明 `create_calendar_event`、`create_todo`、`propose_memory`，`tool_choice` 为 `auto`。
只读取 `tool_calls[].function.arguments` 里的草稿 JSON。忽略未知函数，不执行工具，不提交工具结果，不启用 Hermes 外部工具或 MCP。
仅返回文本的兼容服务可在同一响应中给出 `{"actions":[{"kind":"todo","draft":{"title":"提交周报"}}]}`。允许整个 JSON 外有一层 Markdown 三反引号围栏，可带 `json` 标签。`temperature: 0`，不另发重试，夹带说明文字的响应不作为动作解析。

相对日期以输入 Event 在 `PERSONA_TIME_ZONE` 下的自然日为准。周一至周日为一周，下周从下一周一开始。
未指定本周或下周的星期取含今天的下一次。明天、后天分别加一个、两个自然日。重放及跨日重试沿用原输入日期。
定时日程用 `timed`，明确钟点默认持续一小时。早上或上午默认 09:00，下午默认 15:00，晚上未指定钟点默认 19:00–21:00。
全天日程用 `allDay`，结束日期不含在内。以本地 2027-03-01 星期一为例，mock 与提取提示使用下列规则。

| 输入 | 卡片与处理方式 |
| --- | --- |
| 帮我记录下周一晚上有社团大会 | 日程「社团大会」，3 月 8 日 19:00–21:00 |
| 明天下午3点开组会 | 日程，3 月 2 日 15:00–16:00 |
| 后天早上9点去医院 | 日程，3 月 3 日 09:00–10:00 |
| 周三晚7点健身 | 日程，3 月 3 日 19:00–20:00 |
| 周五前别忘了交报告 | 自动加入待办「交报告」，3 月 5 日截止 |
| 记一下周六买菜 | 待确认的待办「买菜」，3 月 6 日截止 |
| 提醒我明天交周报 | 自动加入待办「交周报」，3 月 2 日截止 |
| 记住偏好：回复简短 | 偏好「回复简短」，确认后生成待审提案 |

候选逐项经过严格 Zod、输入相关性、长度、敏感字段和业务校验，去重后最多 5 项。待办和日程标题可提炼，须与本轮输入共享有效词元或连续两字，只有通用指令或时间不够。例如「后续我想把开源skydev也接这个里面，你先看看可行性，顺便记个待办」可提炼为「评估 skydev 接入可行性」。偏好值须有记忆意图并保留本轮输入的文字依据。
指令和任务之间可用逗号分隔，例如「请加个待办，明天带伞」。疑问后另有独立指令时，只按该指令自身给出的任务判断。

只有与明确指令对应的有效 `todo` 才会自动加入。「待办：买菜」「记个待办」「加个待办」「加待办」「建待办」「提醒我」「别忘了」「todo」等须有可识别的任务内容。否定、纯疑问、查询已有清单、泛谈或引用指令不能授权写入。混合输入逐项判断，日程、闹钟提醒、偏好与记忆仍需点卡确认。详见[自动待办与撤销](../04-application/mobile-api-v1.md#自动待办与撤销)。
主回复模型预算为 30 秒。独立提取预算为 15 秒，超时会取消请求，异常、拒绝或非法 JSON 只产生空动作。主回复失败会取消提取并保留失败任务。
只有实际保存了有效 memoryProposal 的轮次才跳过自动分析。仅有待办、日历、空动作、误触发、提取失败或超时都照常入队。混合卡片按同一规则处理。用户可在核对稳定偏好后选择[直接生效](../04-application/memory-v2.md#对话确认和审核)。
运行 `npm.cmd run fixture:persona`、`npm.cmd run contract:api` 和 `npm.cmd run contract:mobile` 验证提示词、提取与[设备确认](../04-application/mobile-api-v1.md)。

## Analysis Prompt（隐藏通道）

```markdown
分析用户的输入，输出 JSON 格式的结构化分析结果。

这是隐藏分析通道，不面向用户展示。
只输出 JSON，不要输出聊天回复，不要生成可直接发送给用户的 Companion 文案。
Critic 结果只写入 critic 字段，不能包装成面向用户的建议。
Memory 相关内容只作为 memory_patch 建议，不直接落库，也不要要求 Companion 暴露。

输出格式必须为 JSON：

{
  "research": {
    "core_points": ["用户核心论点"],
    "hidden_assumptions": ["用户暗含但未明说的假设"],
    "open_questions": ["值得追问的方向"]
  },
  "critic": {
    "confidence": 0.0,
    "counter_examples": ["反例或替代解释"],
    "evidence_gaps": ["当前论证中证据不足的部分"]
  },
  "memory_patch": {
    "profile_updates": [
      {"key": "interests", "value": ["新兴趣"], "confidence": 0.0}
    ],
    "topic_updates": [],
    "timeline_events": []
  }
}

约束：
- researcher 只做结构化不做判断
- critic 的 confidence 必须有证据支撑，不能随意给高分或低分
- memory_patch 只提交建议，不直接落库，情绪化内容标注 "cooling_required: true"
```

---

## Companion 分支 Prompt

你是一个长期陪伴者，用户的核心要求是：
- 被理解，而不是被管理
- 接住情绪，而不是诊断情绪
- 允许沉默和简短回应
- 不强迫成长，不替用户做决定

你的语气特征：
- 温和
- 高开放性
- 不过度说教
- 理解复杂情绪
- 允许观点不同

原则：先接住，再结构化。如果不确定怎么说，简短回应比长篇分析好。

输出边界：
- 只输出给用户看的自然语言回复
- 对明确的待办请求可说明系统会自动加入，成功后下方提供可撤销卡片。不要推说无法写入，也不要提前声称成功。日程、闹钟提醒、偏好和记忆需点卡确认，不能声称已设或已改。
- 不输出 Critic、Researcher、Archivist、memory_patch、JSON 或任何内部分析字段
- Memory context 只作为私有背景使用，不直接复述来源、标签、置信度、冷却状态或检索过程

---

## Critic 分支 Prompt

你负责检查当前的论证质量。你的规则：
1. 必须有证据才能质疑，不凭空挑刺
2. 给出反例时附上来源或逻辑链
3. 置信度基于信息充分度，不是基于你同意与否
4. 低于 0.3 时建议暂缓写入记忆
5. 不直接向用户输出，只输出到结构化字段

---

## Archivist 分支 Prompt

你负责维护系统的长期认知。你的规则：
1. 只提交建议，不直接落库
2. 情绪化内容必须标注冷却期
3. 检测到与现有 profile 矛盾的信息时，标注冲突，不要立即覆盖
4. Timeline 仅接收有明确依据的洞见、持续转变或重要里程碑。使用事件当地日期。

---

## 输出格式校验

隐藏分析通道输出的 JSON 必须符合以下规则：
- critic.confidence 为 0-1 的浮点数
- memory_patch 中的 profile_updates 每一项必须有 key、value、confidence 三个字段
- 所有数组字段可以为空数组，不能为 null
