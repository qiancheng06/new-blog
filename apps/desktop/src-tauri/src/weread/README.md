# 微信读书 · 本机查看

隔离浏览器合成数据预览（本地 IPC 替身 → Rust 适配器 → 回环网关）　[浅色](./weread-light.png) · [暗色窄屏](./weread-dark.png)

仅用于本人授权的个人非商业场景。在用户选定的本机 Agent 中依照[官方 Skill](https://weread.qq.com/r/weread-skills) 运行。使用前须确认[用户协议 §6.4](https://cdn.weread.qq.com/app/weread_user_agreement_ios.html)、[API 使用许可及服务协议](https://weread.qq.com/policy?type=api_agreement)（特别是 §2、3、5、6、9）和[开源许可](https://github.com/Tencent/WeChatReading/blob/main/LICENSE)。只在官方 Skill 及授权范围内启用。禁止作为公共服务、商用、共享 Key 或将数据交给模型。无腾讯背书。用户未确认、授权条件不符或许可终止时须保持关闭。

## 本机配置与撤权

1. 先确认 Today 本机桌面已配对并彻底退出（含托盘）。仅在本人选定、已配置官方 Skill 的可信本机环境中，按官方说明从微信读书 App「设置 → 微信读书 Skill」或网页版头像菜单取得自己的 Key。请勿把 Key 发到聊天、页面、命令行、日志、源码、系统持久环境或明文文件。Key 权限由官方决定，可能包括写入。本模块仅允许下列查询。
2. 用本机加密凭据管理器仅向这次 Today 子进程注入 `WEREAD_API_KEY`。例如已使用 PowerShell 7 SecretManagement 和受保护的本机保管库时，在已安全保存名为 `Today-WeRead` 的本人密钥后，核对并替换下方程序路径，避免调用别的程序。此示例不安装工具、不保存凭据。

   ```powershell
   $start = [System.Diagnostics.ProcessStartInfo]::new('C:\已核验的安装目录\Today.exe')
   $start.UseShellExecute = $false
   try {
     $start.Environment['WEREAD_API_KEY'] = Get-Secret -Name Today-WeRead -AsPlainText -ErrorAction Stop
     [System.Diagnostics.Process]::Start($start) | Out-Null
   } finally {
     [void]$start.Environment.Remove('WEREAD_API_KEY')
   }
   ```

3. 程序在创建 WebView 前取走进程变量并删除它。未勾选授权并点「查看本周」前不发请求。没有定时同步、自动翻页或自动重试。选择「从书架选书」后单独点击查看进度或回顾本人想法。收起即清除页面想法。页面隐藏或卸载清除展示数据、选书映射及本次查看授权，进程内凭证保留至主动清除、换绑、拒绝访问或进程退出。仅关闭至托盘不等于退出。
4. 点「停用并清除」清空页面和本次凭证，忽略未完成请求的迟到结果。已发出的请求无法收回。要撤销官方授权，在微信读书 Skill 设置中「重置 Key」，并删除本机保管库中的旧值与启动注入。许可终止须立即停止使用并清除所有副本。外部重置没有推送，程序在下次请求获拒时才可发现。401/403、其他非限流 4xx 或非零 errcode 均丢弃凭证，不推测专属过期码。限流、网络和格式异常允许手动重试。未提供有效凭证或已清除时需重新安全启动。不会注销 Persona。

## 集成人接入

Windows 桌面静态包使用本地 CSP 和 IPC。新增一条受限命令，避免给 WebView 网络、文件、Shell 或任意 URL 能力。微信请求不走配对服务器。模块不修改共享入口，需集成人按下列清单接入并同步桌面权限、架构和工作台文档。

- 在 `src/main.rs` 声明 `mod weread;`，在 `tauri::generate_handler!` 加 `weread::desktop_weread`。在 `build.rs` 的 commands 加 `"desktop_weread"`，仅给 `capabilities/main-local.json` 的 Windows 本地 main 加 `"allow-desktop-weread"`。不改 CSP、远程权限、Mobile v1 白名单或服务端配置。
- 在 `src/session.rs` 的 `Bridge` 增加 `pub weread: crate::weread::WeRead,`，构造器内默认 `weread: Default::default(),`（测试不会读取环境）。在成功配对替换会话和 `detach` 两处更改 generation 前，均在会话锁内调用 `self.weread.clear();`。命令同时校验本地窗口、配对和完成时的会话代次。
- 在 `main()` 第一行执行 `let weread = weread::WeRead::from_process();`。在现有 `setup(move |app|` 内替换原 Bridge 创建块，未配对时立即丢弃凭证。

  ```rust
  let mut bridge = Bridge::new(
      app.path().app_local_data_dir()?,
      app.path().app_cache_dir()?,
      app.package_info().version.to_string(),
  )?;
  if bridge.is_paired() {
      bridge.weread = weread;
  }
  app.manage(bridge);
  ```

- 在现有 DesktopPairingGate 下的生活或复盘区域按需挂载一个实例。复用工作台已解析的学习日，独立展示本机卡片。普通网页及未配对时组件返回空。不要把卡片数据读入服务端复盘、日程、待办、提醒、剪贴板、日志、模型或同步层。本模块不发通知。Android 不通过 Persona 取桌面数据，若要接入须另行提供本机原生授权及隔离实现。

  ```tsx
  import { WeReadCard } from "@/features/life/weread/WeReadCard"
  // 在桌面组件 JSX 内
  <WeReadCard studyDate={effectiveStudyDate} />
  ```

## 读取口径与验证

按 [Skill 1.0.7](https://github.com/Tencent/WeChatReading/blob/main/skills/SKILL.md) 将业务参数与 api_name、skill_version 在同层提交给固定官方 Agent Gateway。API Key 绑定本人，禁止传 vid。使用独立 reqwest 客户端，无代理、重定向、Cookie 或通用请求透传，12 秒超时，响应上限 8 MiB。仅在内存中投影允许字段，不落盘。不展示原始错误和升级消息，不自动下载更新。

| 调用 | 本机结果 |
| --- | --- |
| [阅读统计](https://github.com/Tencent/WeChatReading/blob/main/skills/readdata.md) `/readdata/detail` | weekly，baseTime 为上海周一 00:00 Unix 秒。仅按对应午夜秒戳取 readTimes 读听合计，缺桶显示无数据，0 保留。全周用 totalReadTime，阅读和听书分项只显示官方可选周值。无法拆分每日读听，也无法折算 03:00 学习日。 |
| [书架](https://github.com/Tencent/WeChatReading/blob/main/skills/shelf.md) `/shelf/sync` | 从 books 按 readUpdateTime 取最近最多 30 个可选条目，无专辑或全量统计。前端只收到标题，按序号选书。 |
| [进度](https://github.com/Tencent/WeChatReading/blob/main/skills/book.md) `/book/getprogress` | 传 bookId，book.progress 为整数百分比，1 表示 1%。累计阅读秒取 book.recordReadingTime。 |
| [本人想法](https://github.com/Tencent/WeChatReading/blob/main/skills/notes.md) `/review/list/mine` | 传小写 bookid，synckey 为 0，count 为 3。仅显示本人 review.content 前 280 字符，忽略 abstract、公开点评、链接等，不取划线正文。 |

接线后在仓库根运行以下命令。Rust 测试只用合成密钥和随机端口回环 HTTP 替身，无需实际 Key 或配对。核对请求和回包裁剪、时间缺失与零值、过期拒绝、撤权、清除竞争及手动重试。集成验收另需确认本地 main ACL、换绑清除和正式静态包交互。

```powershell
cargo test --locked --manifest-path apps/desktop/src-tauri/Cargo.toml weread::
node --import tsx --test apps/workspace/src/features/life/weread/reading.test.ts
npm.cmd run verify:local
```
