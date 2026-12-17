# Persona Android Client

这是 Persona 的独立 Android 客户端项目，使用 Kotlin 和 Jetpack Compose。它与
`apps/workspace/` 的 Next.js 工作台、`apps/blog/` 的公开博客是三个不同的前端项目。

## 职责

- 提供 Android 原生的 Today、Tools、快速记录、Chat 和 Settings 五段式界面。
- 通过 Mobile API v1 完成设备配对、Chat、Capture 与 Calendar 同步。
- 未配对时保持本地演示模式；配对后走 Bearer Token 与服务端事实源。
- 负责系统分享与日历提醒体验。

## 不负责

- 不直接访问 SQLite、Obsidian Vault 或生成的 Web 读模型。
- 不实现 Conversation、Memory、Calendar 等服务端业务规则。
- 不复用 Workspace 的 React 组件、CSS、页面路由或博客皮肤。
- 不在客户端保存 LLM API key，也不直接调用 LLM Provider。

## 协作边界

Android 客户端只能依赖 `docs/04-application/mobile-api-v1.md` 中记录的接口。接口字段或认证流程变化时，由 Application Agent 先更新 Mobile API 合同和服务端 contract，再由 Android Client Agent 适配客户端。

Android 的本地数据模型、缓存策略和 UI 可以独立演进，但不能把客户端缓存或
Demo 数据当作 Persona 的事实源。重要写入必须通过 Mobile API，由 Persona
Application 处理 Event、版本校验和持久化。

## 当前接入范围

| 能力 | 接口 | 客户端入口 |
| --- | --- | --- |
| 配对 / 刷新 / 撤销 | `POST /pair`、`/token/refresh`、`/session/revoke` | Settings → 输入配对码 |
| 聊天 | `POST /chat` | Chat 页 |
| 速记 | `POST /captures` | 中央 `+` Capture Sheet |
| 日历只读同步 | `GET /calendar` | Today 页 + WorkManager 同步 |
| 设备同步 | `GET /bootstrap` | 配对成功后可扩展使用 |

未配对时 Chat / Capture 使用本地演示回执，Today 显示示例数据并标注「演示数据」。
配对后 Today 立即从服务端读取日历，已连接但没有日程的日期会显示空状态。
日历缓存保存在应用私有存储中，按配对设备隔离。会话凭据由 Android Keystore 加密保存。
断开设备时清除本机凭据、日历缓存、提醒和内存中的聊天及速记。若服务端未确认撤销，请在工作台设备列表中撤销该设备。

## 开发与验证

在 Android Studio 中打开本目录，使用 JDK 17、Android SDK 35 和仓库内的 Gradle Wrapper。
Windows PowerShell 可在本目录下执行以下命令（确保 `JAVA_HOME` 指向 JDK 17）。

```powershell
.\gradlew.bat :app:assembleDebug
```

调试包默认 `API_BASE_URL=http://10.0.2.2:3001/`，只适合 Android 模拟器访问本机 Persona API。
真机使用时通过 Gradle 参数指定受保护的 HTTPS 服务地址并重新构建。将下面的示例域名替换成自己的网关域名，保留末尾斜杠。不要直接开放本机 Persona API 端口。

```powershell
.\gradlew.bat :app:assembleDebug "-PpersonaApiBaseUrl=https://workspace.example.com/persona-api/"
```

在仓库根目录启动本机演示服务。

```powershell
npm.cmd run dev:mock
```

1. 打开工作台 `http://127.0.0.1:5173/ai/settings`，生成 12 位一次性配对码。
2. 在模拟器中打开 Persona → Settings → 输入配对码连接，5 分钟内完成配对。
3. 回到 Today 查看服务端日历。在 Chat 发一条测试消息，点中央 `+` 保存一条速记。
4. 在 Settings 断开设备，确认 Today 回到演示模式，刷新工作台设备列表后该设备不再出现。

服务端合同由仓库根目录覆盖：

```bash
npm.cmd run contract:mobile
```

Android 改动不需要运行 Next.js 构建，但涉及 Mobile API 合同的改动必须同时通知 Application Agent。
