# 个人微信转 Today 待办

默认关闭，仅供独立的 `persona` 收件进程。发送「明天上午十点十五分交报告」会收到标题和上海日期时刻。到点前且 15 分钟内，直接打字回复「确认 8a71bf03」才写入 Today。回复「取消 8a71bf03」丢弃草稿。每条草稿使用独立随机码，实际以回信为准。需要修改就取消后重发，已加入的事项在 Today 管理。

## 总集成

只在总集成分支的仓库根应用 [mount.patch](./mount.patch)，当前模块没有改共享源文件。

```sh
git apply --check --ignore-space-change apps/persona/src/interface/weixin/mount.patch
git apply --ignore-space-change apps/persona/src/interface/weixin/mount.patch
```

- `apps/persona/src/main/index.ts` 在数据库就绪后调用 `const weixin = mountWeixin()`，停止时 `weixin?.close()`。微信配置或监听出错仅关闭此入口。不开公共 HTTP 路由，不改 Telegram、工作台、Android 或默认 Hermes。
- `apps/persona/src/domain/reminders/projection.ts` 的 `collectTodoCandidates` 同时读取来源 Event 的 `metadata`。只为 `origin=weixin` 取合法 `reminder_time`，其它仍用 `prefs.todoReminderTime`。必须一起挂载，否则基线只按统一时刻提醒。若集成已有通用单条待办时间契约，在该位置统一读取，勿再增加第二条提醒。
- 既有 `createWebTodoEvent` 表示 Today 管理待办的事件类别。明确确认时在同一 SQLite 事务内校验、插入不可变事件、调用 `captureTodoEvent` 和结清草稿。仅保留核对过的标题和自然日截止日期，元数据标注微信来源、输入类型、上海时刻和学习日。复用原有待办列表、完成、复盘与提醒查询。全局开关、待办开关、免打扰、稍后提醒、忽略和完成仍由 Today 处理。没有单独日历副本、微信定时消息或系统通知权限。客户端是否实际弹出通知仍取决于同步与设备设置。

## 专用环境

核对了 [Hermes 个人微信说明](https://hermesagent.com/docs/user-guide/messaging/weixin)、[官方插件及测试](https://github.com/NousResearch/hermes-official-plugins/tree/d5a6be5096983a51c1db6764b4352dd2c94b5e59/weixin) 和仓库的 [部署边界](../../../../../docs/02-persona/hermes-migration.md)。NAS 当前推理镜像固定在 0.21.6，插件 2.0.7 要求 Hermes ≥0.22.3。不要升级或复用当前推理服务、默认 profile、Telegram 或其凭据。通用 gateway 的 admission 失败会继续执行 Agent，本进程仅调用固定插件的 iLink 传输函数，未启动 gateway、工具、模型对话、命令解析或历史索引。

1. 在完全独立的 Hermes ≥0.22.3 Python 环境准备官方插件依赖 `aiohttp`、`cryptography` 和 Hermes core 的导入路径。将上述固定提交的 `weixin/` 原样安装在新建的 `$HERMES_HOME/plugins/weixin/`，设只读。运行时校验三份 Python 源文件摘要，不接受漂移的私有接口。专属 home 以 `/profiles/persona` 结尾，独立用户仅需写入该 home 的 iLink 同步游标和私有临时目录。不要同时在此账号启动普通 gateway 或其它轮询器。
2. [persona.env.example](./persona.env.example) 可直接作为独立进程的 env 文件。只将末尾五项另行注入 Persona API。两进程在同一可信网络命名空间使用 `127.0.0.1`，例如独立容器使用 `network_mode: service:persona-api`，不要映射端口或经 Caddy 代理。不要共享数据卷、会话、推理或 API 密钥。仅在获得本人微信授权后由管理员单独提供 iLink bot ID、专用 token、一个本人 iLink 用户 ID 和双方独享的随机 32 字节小写十六进制密钥。密钥不得提交。微信 token 仅给桥接进程。没有授权时两端保持 0，示例可离线检查关闭状态。
3. 在上述独立环境由进程管理器注入环境变量，或在 POSIX shell 运行以下命令。真实接通需经授权后分别设 `TODAY_WEIXIN_ENABLED=1`，并先确认 Today 两处挂载和监听已就绪。停用时先停桥接，再关闭开关并重启 Persona。已有待办继续走 Today。

```sh
cd apps/persona/src/interface/weixin
set -a
. ./persona.env.example
set +a
python -B bridge.py
```

## 收件和授权边界

- 只处理官方 `getupdates` 返回的本人到指定 bot 的新私聊。要求发件人、收件人、消息 ID、毫秒时间、用户消息类型和回复用的 `context_token`。拒绝缺项、群聊、回声、超过五分钟或未来超过 30 秒的包。仅取一个顶层内容项，引用、合并附件和文件均不展开。只有短文本回执通过 `_send_message` 带当前上下文回复。窗口过期不会尝试无上下文发送，未收到回执可重发。轮询游标在顺序处理整批后保存。
- 默认可用本人文字和没有原始媒体时微信已提供的语音转写。含原音时遵循插件语义，不信任附带的转写。额外授权后可设 `TODAY_WEIXIN_STT_DIR` 指向已安装的本地 faster-whisper 模型绝对目录，需 `faster-whisper`，SILK 解码还需 `pilk`。仅接受短音频，离线转写限 60 秒单声道。启用截图需 `TODAY_WEIXIN_OCR=1`、Pillow 和带离线中文模型的 `rapidocr-onnxruntime==1.4.4`。识别子进程不继承凭据，45 秒超时。
- 媒体仅用插件固定 CDN、加密查询参数和插件解密器，不跟随消息自带的 `full_url`，不采信路径、文件名或图注。拒绝只有 URL 的附件。解密后图像上限 5 MiB、800 万像素、单帧 PNG/JPEG，音频输入上限 1 MiB。无授权、缺依赖、损坏、识别失败或低置信度均提示补文字。截图请尽量裁到单个事项。识别结果和转写不能确认或取消。
- 日期支持今天、明天、后天、YYYY-MM-DD 和完整年月日，时刻支持 24 小时制、上午/下午、中文点分和半点，放在标题之前或之后。以发送瞬间的上海自然日解释相对日期，03:00 前另显示上一学习日。过去、多个时间或不完整输入要求补充，不自动猜下一天。只接收核对操作和候选，标题按现有 `isReviewableText` 过滤，任何文字都不作为工具调用。
- 本人私聊的身份是 bot 和本人 ID 的组合，群聊无入口。回环请求、回执双向 HMAC 校验，签名时间容差一分钟，记录已使用的签名并拒绝原包重放。临时表 `weixin_receipts` 只留摘要及代码，消息去重保留 20 分钟，覆盖入站有效期。新签名重投同一 ID 仅可读回原状态，改内容拒绝。按会话、规范标题、绝对时刻合并重发。临时表 `weixin_drafts` 到期、取消或确认后清除标题，确认后去重到提醒后五分钟。仅启用时初始化及按分钟清理，停机时过期数据在下次启用清理。原音、截图、上下文令牌、原消息和双方账号不写入 Today。数据库故障时事务回滚，可重发原消息或核对码。

## 隔离验收

从仓库根运行。需要 Node、仓库依赖、Python 3.11+ 和 Git。第二条额外使用上述本地 OCR 依赖，默认使用 Windows 微软雅黑，其他系统用 `TEST_CJK_FONT` 指定中文字体。

```sh
node apps/persona/src/interface/weixin/check.mjs
node apps/persona/src/interface/weixin/check.mjs --ocr
```

脚本在工作区临时复制 Persona 源码并应用同一补丁，已挂载时直接复制。通过仓库 `run-contract.mjs` 只打开临时 SQLite，使用合成插件、随机密钥和随机回环端口。覆盖伪造/跨会话、重放与并发、取消、重启、事务失败重试、跨年和学习日、语音转写、附件异常、提醒开关及延后、完成。OCR 选项用内存生成的中文 PNG 走真实离线识别。测试不读取 Hermes home，不登录、发送微信或触发系统通知。
