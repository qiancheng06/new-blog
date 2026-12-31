# 桌面生活事项与晚间回顾

在「系统 → 设置」开启「今日快捷添加生活待办」后，点击今日待办标题旁的「＋生活」。选择事项、截止日并确认。入口按当前配对设备保存在本机，默认关闭。关闭只隐藏快捷添加，既有待办仍可在计划中处理。无需外部账号、通知读取权限或新导航页。

两个首页布局共用同一份待办列表。点击勾选完成，点击「延至明天」把到期或逾期事项顺延，未来的生活事项留在计划中。只同步所选类别、日期与不含原文的请求身份。手动按初始日期和类别去重，重复点击、响应丢失后重试均显示已有状态。已取消或已完成的事项需要在计划内明确恢复。提醒由原有待办到期时间、总开关、分类开关和免打扰控制。

「晚间复盘 → 每日总结」中，有内容才显示生活回顾。完成、顺延按上海时间 03:00 至次日 03:00 前每项最后一次操作计数，当前学习日另给出仍需处理的数量和返回今日的链接。切换复盘日期可看历史动作，未来完成不会抹去此前顺延。回顾不触发生成或归档，生活待办从模型的工作台查询和每日总结输入中排除。

## 接入位置

- 今日由 `WorkspaceOverview.tsx` 的待办标题和 `todoListContent` 承载。保留原五张卡片的 ID、双列顺序、折叠、高度和换位。未交付模块不占位。
- 已获确认的来源使用 `apps/workspace/src/features/life/lifeTodoApi.ts`。例如 `await confirmLifeTodo({ lifeKind: "message", dueDate, requestId })`。首次确认前由来源生成并保留不带原文的稳定请求标识，重试复用初始参数，后续用返回的 `todo.id` 操作。同一来源不要再创建普通待办或本地通知。聊天原文、通知正文、取件码、地址、支付信息和账号留在来源端。
- 复盘在 `AiReviewPage.tsx` 的 `review-summary-scroll` 内挂载，设置在 `AiSettingsPage.tsx` 的智能提醒下方。只有桌面会请求学习日统计。
- 「系统 → 设置 → 今日快捷添加待看视频」独立控制空列表入口，默认关闭。已保存视频保留「待看」按钮，按钮数字为全部未完成数。「当日」按上海自然日显示，「全部待看」含未定时项。晚间复盘只展示对应学习日完成的视频。手动同步的名称和规范地址会写到个人实例，勿填隐私内容。视频不会计入学习时长。
- [Windows 视频组件](../../apps/workspace/src/features/life/videos/README.md)在今日待办标题处和晚间复盘内挂载。由 `apps/workspace/src/features/life/videoApi.ts` 注入 `videoApi`，视频选择具体时刻后仅走统一提醒。外链打开依赖 Windows 受限命令，失败仅显示规范地址供复制。
- 接口、权限和返回值见 [Mobile API v1](../04-application/mobile-api-v1.md#生活事项与待看)。

## 其他来源与授权

| 入口 | 确认与数据范围 |
| --- | --- |
| [微信本人私聊](../../apps/persona/src/interface/weixin/README.md) → 今日待办 | 独立配置并授权后，由本人核对标题和上海时刻，回复确认码才生成一项生活待办。取消、重投和已确认草稿不会新增。只同步确认后的标题、时间和类别。到期通知使用「微信待办」，延至明天保留时刻，凌晨 03:00 前的事项在前一学习日显示。不开公共收件接口，不调用模型。 |
| [天气与出发](../../apps/persona/src/application/life/weather/README.md) | 系统 → 外观与服务中分别启用天气和步行，服务端需高德 Web 服务密钥。今日 → 日程显示可用数据。城市编码和步行坐标分开授权，只会发送所需查询参数。无匹配或无路线时保留原提醒。 |
| [本机账单](../../apps/workspace/src/features/life/bills/README.md) | 晚间复盘 → 每日总结 → 本机账单。点击后才打开，账本内独立选择学习日。按规范网关地址和设备 ID 共同分区，旧版单字段键不自动认领。解绑不会抹除原账本，同一配对内不区分多人。共用电脑和换绑前请先清除。本机 IndexedDB 未额外加密。 |
| [微信读书](../../apps/desktop/src-tauri/src/weread/README.md) | 同一复盘区按需查看，需本人授权、符合许可并向本机桌面进程配置官方 Skill。按上海自然日与自然周只读查询，独立标明 03:00 学习日，笔记需单独点击。关闭面板后清除本次查看数据，停用、失效或更换会话清除本次进程凭证。 |

账单和微信读书在本地配对窗口中按需挂载。明细与笔记不发往 Persona、聊天、模型、归档或系统通知。微信读书的读取请求只到官方固定网关。自动读取第三方收藏、扫描账单目录、跟踪位置均未启用。

## 隔离复验

从仓库根目录运行以下命令。后端脚本只使用临时库。微信私聊测试需要 Python，账单预览和换绑测试还需 Edge 或 Chrome。

```powershell
npm.cmd run contract:mobile
node apps/persona/scripts/run-contract.mjs apps/persona/src/application/reminders-contract.ts
node apps/persona/scripts/run-contract.mjs apps/persona/src/application/life/weather/weather-contract.ts
node apps/persona/scripts/run-contract.mjs apps/persona/src/application/life/weather/restart-contract.ts
node apps/persona/src/interface/weixin/check.mjs
node --import tsx --test apps/workspace/src/features/life/bills/*.test.mjs apps/workspace/src/features/life/weread/reading.test.ts apps/workspace/src/features/life/videos/video.test.ts
cargo test --locked --offline --manifest-path apps/desktop/src-tauri/Cargo.toml
```
