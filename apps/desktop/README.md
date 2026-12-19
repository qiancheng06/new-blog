# today · Persona Workspace 桌面端（Windows）

产品名和窗口标题均为小写 `today`，应用标识保持 `site.knotcloud.persona.workspace`。应用图标与 Android 共用头像，Windows 打包使用 `src-tauri/icons/icon.ico` 的多尺寸图标。

当前桌面端是一个 Tauri 2 窗口外壳：启动后显示本地静态连接页，再通过 HTTPS 打开受 Cloudflare Access 保护的 Workspace。页面、登录和 Persona API 均来自远程服务；它不是独立部署的 Workspace，也不启动本地 Persona 后端。

## 当前范围

方案 B 启动底色为 `#F2EDE4`。Rust 入口通过 `tauri::generate_context!()` 使用 `tauri.conf.json`，主窗口的 `backgroundColor` 同时设置窗口和 WebView 底色。默认入口由 `frontendDist` 指向的 `frontend/index.html` 提供，连接、离线重试和系统深色模式都沿用这一底色。导航成功后由远程页面控制外观。

```text
today
  └─ Tauri / WebView2
      └─ 本地连接页 → https://workbench.knotcloud.me
                         └─ Cloudflare Access → Workspace 与 Persona API
```

| 能力 | 当前行为 |
| --- | --- |
| 桌面窗口 | Windows 主窗口 `main` 使用无边框、阴影和可调大小的配置，打包目标为 NSIS |
| 工作台页面 | 加载远程 HTTPS Workspace，不在安装包内构建 Next.js |
| 登录 | 在同一 WebView 中完成 Cloudflare Access 登录，外部登录域使用系统标题栏 |
| 服务与数据 | Persona API、SQLite 和 Obsidian Vault 均留在服务端/原有数据主机 |
| 原生权限 | 只开放下列五项内置窗口操作，未注册自定义命令或额外插件 |
| 断网处理 | 连接页提示失败并允许重试；没有离线业务数据或离线写入 |

连接页向目标站点发送带 8 秒超时的 HTTPS `HEAD` 探测（不携带凭据），然后在 WebView 内导航到 Workspace。该探测只用于判断网络请求是否能发出，用户按需在 WebView 内完成 Access 登录。探测、自动跳转和手动打开共用 `frontend/index.html` 的 `#open` 链接 `https://workbench.knotcloud.me/`。

登录后可从工作台「系统」`/system` →「外观与服务」→「移动设备」生成 Android 配对码或撤销设备。跨端验收步骤见 [Android README](../android/README.md#跨端验收p0-02)。

## 工作台标题栏接入

`app.withGlobalTauri` 开启后，`window.__TAURI__.window.getCurrentWindow()` 无参数，同步返回当前 Tauri `Window` 对象。前台在客户端挂载后检测，普通浏览器和旧版壳没有该接口时隐藏窗口控件，保持网页原有布局。

```js
const api = typeof window === "undefined" ? undefined : window.__TAURI__?.window
const current = typeof api?.getCurrentWindow === "function" ? api.getCurrentWindow() : null
```

下表中的方法均在 `current` 上调用，均无参数。全局对象存在不代表命令已获授权，调用方应处理 Promise 拒绝，避免影响连接、重试或页面导航。

| 方法 | 返回类型 | 用途 | 权限 |
| --- | --- | --- | --- |
| `minimize()` | `Promise<void>` | 最小化 | `core:window:allow-minimize` |
| `toggleMaximize()` | `Promise<void>` | 在最大化和还原之间切换 | `core:window:allow-toggle-maximize` |
| `isMaximized()` | `Promise<boolean>` | 查询是否最大化 | `core:window:allow-is-maximized` |
| `close()` | `Promise<void>` | 请求关闭窗口 | `core:window:allow-close` |
| `startDragging()` | `Promise<void>` | 开始系统拖动 | `core:window:allow-start-dragging` |

按 [本地连接页](frontend/index.html) 的做法将空白拖动区与按钮、链接、输入框分开。按钮用原生 `button` 的 `click`，提供键盘焦点和可访问名称。初次显示、切换完成和浏览器 `resize` 时查询 `isMaximized()`，用最新结果同步图标、提示和“最大化 / 还原”名称。无需 Tauri 事件订阅权限。

拖动区只处理左键 `mousedown`，阻止默认选字行为。`event.detail === 1` 时立即调用 `startDragging()`，`event.detail === 2` 时只调用一次 `toggleMaximize()`。不要再绑定 `dblclick` 或叠加 `data-tauri-drag-region`。本方案针对 Windows 鼠标操作。

普通的 `data-tauri-drag-region` 仅在直接命中标记元素时生效，不要把标记加在交互元素上。[Tauri 的默认脚本](https://github.com/tauri-apps/tauri/blob/tauri-v2.13.1/crates/tauri/src/window/scripts/drag.js) 在 Windows 第二次按下时会调用 `internal_toggle_maximize`，它与公开的 `toggleMaximize()` 使用不同权限。壳未授予 `core:window:allow-internal-toggle-maximize`，只用该属性会导致默认双击被拒绝。

### 权限与登录边界

- [tauri.conf.json](src-tauri/tauri.conf.json) 内联唯一的 [capability](https://v2.tauri.app/security/capabilities/) `main-titlebar`，只对 Windows 的 `main` 窗口生效。打包页走 `local: true`，远程仅匹配 `https://workbench.knotcloud.me/*`。HTTP、其他端口、子域、Cloudflare Access 域和身份提供商域均无授权。工作台同源的所有路径共享这五项能力，同源错误页或挑战页也在此范围内。
- [Rust 入口](src-tauri/src/main.rs) 在顶层页面加载时用 [`resolve_command_scope`](https://docs.rs/tauri/2.13.1/tauri/webview/struct.Webview.html#method.resolve_command_scope) 查询当前页的 `window / start_dragging` 授权。未授权或查询失败时显示系统标题栏，返回本地页或工作台时恢复无边框。切换只由 Rust 调用 `set_decorations`，不拦截重定向，不向第三方页添加自定义脚本，也不开放修改边框、主题、文件或进程的权限。
- 登录时可用系统标题栏关闭。若工作台尚未接入控件、同源页面未渲染标题栏或切换失败，按 **Alt+F4** 关闭。主窗口允许关闭，应用没有拦截系统关闭请求。

## Windows 开发与打包

在 Windows 10/11 上准备 Node.js（版本遵循仓库 CI 的 Node 22）、Rust 1.92+ 的 MSVC 工具链、Visual Studio C++ Build Tools（“使用 C++ 的桌面开发”工作负载）和 WebView2 Runtime。WebView2 通常已随 Windows 安装；精简系统可能需要单独准备。

根锁文件固定 `@tauri-apps/cli` 2.12.1。全局 JS API 随 Rust `tauri` crate 提供，见 [Window API](https://v2.tauri.app/reference/javascript/api/namespacewindow/)。仓库未提交 `Cargo.lock`，`Cargo.toml` 要求 Tauri 2.13.1 起的兼容 2.x 版本，确保 Windows 本地页按配置的协议识别，详见 [本地 URL 判断](https://github.com/tauri-apps/tauri/blob/tauri-v2.13.1/crates/tauri/src/webview/mod.rs#L2106)。升级时核对实际解析版本的权限和拖动脚本。

从仓库根目录运行：

```powershell
npm.cmd ci
npm.cmd run desktop:dev
npm.cmd run desktop:build
```

- `desktop:dev` 默认由 CLI 内置开发服务器提供 `apps/desktop/frontend/` 静态页。Tauri 在开发模式下将其视为本地页，无需添加远程测试地址。可用 `npm.cmd run desktop:dev -- --no-dev-server` 检查内置页面。
- `desktop:build` 生成 Windows NSIS 安装程序；产物位于 `apps/desktop/src-tauri/target/release/bundle/nsis/`。
- Windows 安装包应在 Windows + MSVC 环境构建。`apps/desktop/src-tauri/tauri.conf.json` 是产品名、版本、窗口、权限和打包目标的配置来源；Rust crate 的版本也应与之保持一致。

### Windows 云端构建

在 `windows-latest` 全新检出中使用 Node 22、稳定版 Rust x86_64 MSVC（至少 1.92）和 Visual Studio C++ Build Tools。仓库根 `package.json` 已提供 Tauri 2 CLI 与 `desktop:build`，无需全局安装。允许构建机获取 npm、Cargo 和 NSIS 打包依赖。保持默认 Cargo 目标目录。

在根目录用 PowerShell 运行以下步骤。将示例版本替换为本次客户端版本，只在构建工作目录同步 Tauri 与 Rust 版本，不回写仓库或根锁文件。

```powershell
npm.cmd ci
if ($LASTEXITCODE) { exit $LASTEXITCODE }
$env:TODAY_VERSION = '1.0.9'
@'
const fs = require('node:fs')
const version = process.env.TODAY_VERSION
if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version)) throw Error('Expected X.Y.Z')
for (const [path, pattern] of [
  ['tauri.conf.json', /("version":\s*")[^"]+"/],
  ['Cargo.toml', /^(version\s*=\s*")[^"]+"/m],
]) {
  const file = 'apps/desktop/src-tauri/' + path
  const data = fs.readFileSync(file, 'utf8')
  if (!pattern.test(data)) throw Error('Missing version in ' + path)
  fs.writeFileSync(file, data.replace(pattern, (_, prefix) => prefix + version + '"'))
}
'@ | node
if ($LASTEXITCODE) { exit $LASTEXITCODE }
npm.cmd run desktop:build -- --bundles nsis
if ($LASTEXITCODE) { exit $LASTEXITCODE }
$setup = @(Get-ChildItem "apps/desktop/src-tauri/target/release/bundle/nsis/today_$($env:TODAY_VERSION)_x64-setup.exe" -File)
if ($setup.Count -ne 1) { throw 'Expected one today NSIS installer' }
```

示例产物为 `apps/desktop/src-tauri/target/release/bundle/nsis/today_1.0.9_x64-setup.exe`。仅收集该安装包。静态入口随包内置，构建无需连接工作台、登录或设置服务端凭据。

## 安全与发布边界

- 客户端仅连接 HTTPS 地址，不配置 HTTP 降级，也不读取 SQLite、Vault、`.env` 或服务端密钥。
- 不要把 LLM Key、Telegram Token、数据库凭据或 Access 密码写进前端、安装包或仓库。
- 新增 Tauri 命令、插件、文件系统访问、Credential Manager、系统托盘等原生能力前，先明确数据流、威胁面和最小权限，并同步架构文档。
- 当前仓库尚未配置桌面端自动更新、代码签名或独立的安装包发布工作流；生成 NSIS 安装包不等于已建立正式分发渠道。
- 桌面客户端不是服务器组件。发布客户端本身不需要部署 Workspace/API，也不得仅为桌面端交付创建会触发服务器部署的 `v*` tag。

后续如需设备凭据、Vault Sync Agent、系统托盘、通知或离线能力，应作为单独阶段评估；桌面端继续复用 Persona API 和既有业务逻辑，不复制一份后端或事实数据库。
