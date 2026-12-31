# Android 视频待看与分享入口

[手机浅色 · 抖音短链已保存](preview/phone.png) · [平板暗色 · B站分 P 回顾](preview/tablet.png)

- 系统分享一条 B站或抖音 HTTPS 视频链接到 Today，或在 Today → 待办 → 视频待看粘贴后点「预览」。中央「＋」粘贴后也可转待看。普通纯文本仍进随手记。客户端不访问剪贴板，不抓取网页、标题、收藏或登录状态。
- 预览只展示重新构造的链接和平台、作品号或短码。自行填写名称，选择学习或休闲，按上海自然日期设置提醒。只有「确认加入待看」才写入。点击「打开原视频」才把 HTTPS 地址交给系统。按平台、作品 ID 和 B站分 P 去重，P1 与未指定相同。短链只去除跟踪与尾斜线，保留路径大小写及有效分 P，无法离线判定与长链是否相同。
- 再次分享不会覆盖已有记录。「延后 15 分钟」从原来的未来时间或现在起算。完成停止提醒。回顾按上海 03:00 切换学习日，不计学习时长。已完成的视频须主动重新加入，过期时间默认清空，也可指定复看时间。
- 未配对仅本地预览。离线或服务不可用时暂停提交，可点重试。草稿只留在当前绑定的内存中，关闭、断开、换绑或进程退出后丢弃。分享文本上限 8192 字符，单链接 2048 字符。不在系统保存状态中保留原始分享。

## 集成

沿用 MobileApi 的服务前缀、设备 Bearer 和 401 刷新。GET 和 POST `api/mobile/v1/life/videos`，PATCH `api/mobile/v1/life/videos/{id}`。按 revision 修改，省略提醒保留、显式 null 取消。首次 201 和重复 200 都使用服务回执。冲突或结果未知仅重读核对，不重发写入。服务端负责跨端唯一性、待办和提醒投影。写后刷新 Todos 并触发 SyncWorker，继续使用统一提醒开关、免打扰及系统通知权限。客户端不再创建单独待办、日程或闹钟。部署旧服务会提示不支持待看。

### 取件模块合入时

继续使用 MainActivity 单一 SEND 入口。把本机取件模块的事件处理函数传给 PersonaApp 的 `pickupText: (String) -> Unit` 和 `pickupImage: (ByteArray) -> Unit`。例如 `pickupText = pickup::previewText, pickupImage = pickup::previewBytes`，方法名以取件模块为准。文字由随手记中的「在本机识别取件信息」主动转交，图片需再次确认。取件模块消费后释放字节，不上传。模块未装配时不要注册图片分享。接通回调的同时在 MainActivity 现有 text/plain 过滤器旁加入以下片段，不再注册第二个接收 Activity。

```xml
<intent-filter>
  <action android:name="android.intent.action.SEND" />
  <category android:name="android.intent.category.DEFAULT" />
  <data android:mimeType="image/png" />
  <data android:mimeType="image/jpeg" />
  <data android:mimeType="image/webp" />
</intent-filter>
```

仅接受一张 content URI，要求临时读取授权、非自身提供方、声明类型和解码类型一致，流上限 8 MiB，像素上限 2000 万。拒绝文件路径、多项、嵌套 Intent 和不一致的 ClipData。发送方身份和文案均不作为授权凭据。

## 隔离复验

在 apps/android 使用 JDK 17 和 SDK 35，执行 `.\gradlew.bat --offline :app:testDebugUnitTest :app:assembleDebug`。测试只使用本机 MockWebServer、合成设备与内存状态。用空白模拟器及本机替身再次检查窄屏、宽屏、浅暗色、重复投递、取消、断网重试和配对失效。拒绝通知权限，不点击外部视频链接。不要对日常设备或生产实例执行。

本次 API 36 空白模拟器通过专用 ADB 端口转发到本机回环替身。手机 375 dp，平板 960 dp。B站合成文案保留 P3，断线后重试只发 GET，确认后仅创建一次，延后和完成分别携带 revision 1 和 2。冷启动重发同一作品返回已完成原记录，回顾可见。平板手动输入抖音短链并预览后取消，替身无新增。手机模拟授权过期后禁止确认，恢复后可重试，改名并保存后取消提醒发送显式 null。未连接真实平台、跨端正式服务或实际触发通知。
