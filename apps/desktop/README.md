# today · Persona Workspace 桌面端（Windows）

产品名和窗口标题均为小写 `today`，应用标识保持 `site.knotcloud.persona.workspace`。应用图标与 Android 共用头像，Windows 打包使用 `src-tauri/icons/icon.ico` 的多尺寸图标。

当前桌面端是一个 Tauri 2 窗口外壳：启动后显示本地静态连接页，再通过 HTTPS 打开受 Cloudflare Access 保护的 Workspace。页面、登录和 Persona API 均来自远程服务；它不是独立部署的 Workspace，也不启动本地 Persona 后端。

## 当前范围

```text
today
  └─ Tauri / WebView2
      └─ 本地连接页 → https://workbench.knotcloud.me
                         └─ Cloudflare Access → Workspace 与 Persona API
```

| 能力 | 当前行为 |
| --- | --- |
| 桌面窗口 | Tauri 2；已配置 Windows NSIS 打包目标 |
| 工作台页面 | 加载远程 HTTPS Workspace，不在安装包内构建 Next.js |
| 登录 | 用户在 WebView 中完成 Cloudflare Access 登录；没有独立账号系统 |
| 服务与数据 | Persona API、SQLite 和 Obsidian Vault 均留在服务端/原有数据主机 |
| 原生权限 | 没有注册 Tauri 命令或插件，`capabilities` 为空 |
| 断网处理 | 连接页提示失败并允许重试；没有离线业务数据或离线写入 |

连接页向目标站点发送带 8 秒超时的 HTTPS `HEAD` 探测（不携带凭据），然后在 WebView 内导航到 Workspace。该探测只用于判断网络请求是否能发出，不验证 Access 登录是否成功；需要时由用户在 WebView 中完成登录。目标地址目前写在 `frontend/index.html` 的链接和脚本中，变更域名时须同时更新两处。

登录后可从工作台「系统」`/system` →「外观与服务」→「移动设备」生成 Android 配对码或撤销设备。跨端验收步骤见 [Android README](../android/README.md#跨端验收p0-02)。

## Windows 开发与打包

在 Windows 10/11 上准备 Node.js（版本遵循仓库 CI 的 Node 22）、Rust 1.90+ 的 MSVC 工具链、Visual Studio C++ Build Tools（“使用 C++ 的桌面开发”工作负载）和 WebView2 Runtime。WebView2 通常已随 Windows 安装；精简系统可能需要单独准备。

从仓库根目录运行：

```powershell
npm.cmd ci
npm.cmd run desktop:dev
npm.cmd run desktop:build
```

- `desktop:dev` 直接以 `apps/desktop/frontend/` 静态连接页启动 Tauri，不会启动 Next.js、Persona API 或本地 mock 服务。
- `desktop:build` 生成 Windows NSIS 安装程序；产物位于 `apps/desktop/src-tauri/target/release/bundle/nsis/`。
- Windows 安装包应在 Windows + MSVC 环境构建。`apps/desktop/src-tauri/tauri.conf.json` 是产品名、版本、窗口、权限和打包目标的配置来源；Rust crate 的版本也应与之保持一致。

## 安全与发布边界

- 客户端仅连接 HTTPS 地址，不配置 HTTP 降级，也不读取 SQLite、Vault、`.env` 或服务端密钥。
- 不要把 LLM Key、Telegram Token、数据库凭据或 Access 密码写进前端、安装包或仓库。
- 新增 Tauri 命令、插件、文件系统访问、Credential Manager、系统托盘等原生能力前，先明确数据流、威胁面和最小权限，并同步架构文档。
- 当前仓库尚未配置桌面端自动更新、代码签名或独立的安装包发布工作流；生成 NSIS 安装包不等于已建立正式分发渠道。
- 桌面客户端不是服务器组件。发布客户端本身不需要部署 Workspace/API，也不得仅为桌面端交付创建会触发服务器部署的 `v*` tag。

后续如需设备凭据、Vault Sync Agent、系统托盘、通知或离线能力，应作为单独阶段评估；桌面端继续复用 Persona API 和既有业务逻辑，不复制一份后端或事实数据库。
