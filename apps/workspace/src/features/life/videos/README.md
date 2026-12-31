# Windows 视频待看

仅在已鉴权的桌面工作台挂载。使用者主动粘贴一条分享文案或 BV 号，本地预览后可命名、选择学习或休闲、设置时间并确认。参考[未尽的学习反馈与延后机制](https://github.com/BennJay44/weijin-app#它怎么帮你)，打开、完成和复看各自需要明确操作。组件不读剪贴板、不跟随短链、不获取封面、口令或平台会话。分享文案留在当前输入框，写入只含预览后的结构化字段。

## 挂接

```tsx
import { VideoInbox } from "@/features/life/videos"
import { videoApi } from "@/features/life/videoApi"

// 当日安排按上海自然日筛选，未定时及其他日期在「全部待看」。
<VideoInbox api={videoApi} date={selectedDate} />

// 复盘页传选中的学习日，按 completedAt 归日，03:00 切日。
<VideoInbox api={videoApi} date={selectedDate} reviewOnly />
```

- 由集成层提供稳定的 `videoApi` 实例，切换会话时卸载组件。日期为 YYYY-MM-DD，省略时使用上海当天，独立复盘模式使用当前学习日。组件在日期变化后重读列表，隔离前一天的迟到响应。完成不会计入学习时长。复看可显式选新时间，未设置则清除旧时间。
- [VideoApi 类型](./video.ts) 对应已鉴权的 `/api/mobile/v1/life/videos`。集成层用现有设备桥，GET 解包为数组，POST 直接传 VideoDraft、返回 `{ item, created }`，PATCH `/{id}` 传 `{ revision, ...patch }`、解包为 VideoItem。错误保留数字 status。409 重新读取，不重放旧修改。提醒时间是 UTC ISO 字符串，省略不改，null 清除。写入成功发出既有工作台刷新事件。服务端负责唯一性及待办提醒投影、开关、免打扰和旧提醒失效，组件不创建第二条日程、待办或系统通知。
- B站以 `bilibili:BV号:p整数` 去重，缺省 P1，t 只用于播放位置。抖音以 `douyin:数字作品ID` 去重。无法判定作品的官方短链按 `short:净化后的完整HTTPS地址` 识别，保留短码大小写，去掉尾斜线、查询与片段。短长链不保证互认。服务端需复验地址并推导键，同作品重复保存返回原项，不能覆盖安排或恢复已完成项。
- 集成方在 `apps/desktop/src-tauri/src/main.rs` 声明 `mod life_video;` 并注册 `life_video::desktop_open_video_url`，在 build.rs 的命令列表加入 `desktop_open_video_url`，仅 main-local 授予 `allow-desktop-open-video-url`。现有 desktopBridge 向此命令传 `{ url }`，失败 reject，包装成 `api.openExternal(url): Promise<void>`。缺少能力或打开失败时提供净化地址手动复制。原生只接收四种规范目标，使用系统默认浏览器，不改变 WebView 导航、下载或远程 IPC 权限。短链后续跳转由浏览器处理，未验证落地页。

## 收藏授权边界

[B站开放平台隐私政策](https://open.bilibili.com/agreement/privacy-policy)列出的稿件收藏数反映作品被收藏的次数。[抖音移动和网站应用能力概览](https://developer.open-douyin.com/docs/resource/zh-CN/dop/ability/common-solution)列出投稿数据和抖音内音乐收藏状态。上述公开材料均未确认用于自动同步个人收藏视频列表的权限。保持关闭，后续须取得适用的官方权限、应用审核和用户明确授权。未登录或调用平台业务接口。

## 本地复验

在仓库根目录执行，交互测试需要 Windows Edge 和可解析的 playwright-core，或把 VIDEO_PLAYWRIGHT 指向隔离安装的 playwright-core 绝对路径。设置 VIDEO_PREVIEW 目录可另存合成图。

```powershell
node_modules\.bin\tsc.cmd -p apps/workspace/tsconfig.json --incremental false --noEmit
node --import tsx --test apps/workspace/src/features/life/videos/video.test.ts
node apps/workspace/src/features/life/videos/interaction.test.mjs
# 集成方注册后
cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml --locked life_video::tests
```

本次离线 Edge 使用临时浏览器、纽约时区、合成接口和虚拟打开回调。读取失败后刷新，首次保存服务端替身写入后丢失回包，重试得到同一条。两次打开一次失败一次成功，均未改变完成状态。第一次完成遇到 409 后重读，第二版延至上海次日 02:59，第三版完成归入前一学习日，第四版显式复看清空提醒。另测已完成重发、切换日期迟到响应、295px 宽度和零页面网络请求。原生隔离检查使用 Rust 1.92、锁定版 windows-sys，去除 Tauri 属性后检查真实 Windows 调用类型，以替身运行白名单和打开失败测试。未运行完整桌面壳、真实配对、系统通知或跨端后端。

[浅色预览](./preview-light.png) · [暗色预览](./preview-dark.png)
