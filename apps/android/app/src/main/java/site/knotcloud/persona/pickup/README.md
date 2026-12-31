# Android 取件与取餐

此目录是 app 内的独立 Kotlin 包。它不创建云端待办或日程，不使用 Mobile API。到站提醒复用 Today 提醒渠道、不可变 PendingIntent 标志和本地 ReminderStore 的总开关及免打扰快照。未配对或没有该快照时仅依赖本机设置。上海 03:00 换日按 wordDay 统计当前保留记录中的已取数。取餐 2 小时、包裹 72 小时自动移除，按通知发布时间或主动保存时间计算，并非商家承诺的有效期。

## 集成人操作

1. 把 service.xml 的单个 service 放入现有 application，queries.xml 的 queries 放在 manifest 直接子级，已有 queries 则合并 package。不要注册另一份分享 Activity 或监听服务。app/build.gradle.kts 最后添加如下行。

```kotlin
apply(from = "src/main/java/site/knotcloud/persona/pickup/pickup.gradle")
```

2. 现有 Today 列表可插入 `item { PickupPanel() }`，无待领取时隐藏。在设置或生活页滚动容器挂 `PickupPanel(settings = true)`，该入口常驻。宽度达到 600dp 时待领取列表分两栏。通知点击使用 `OPEN_PICKUPS`，在 MainActivity 的初始 Intent 及 onNewIntent 分支消费该 action，清空旧 Intent 并导航到常驻入口。不要转给 ReminderScheduler.OPEN。
3. 在共用 ACTION_SEND 分流中由用户选择本机取件，支持 text/plain 或有临时读取权限的单张 content:// 图片。不要预先交给随手记、联网解析、日志或可恢复状态。消费后清空原 Intent，取消、失败及未命中都不回落到自动上传。按每次分享独立的内存对象挂载，例子如下。

```kotlin
import site.knotcloud.persona.pickup.*

pendingPickup?.let { input ->
  key(input) {
    PickupImport(
      text = input.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString(),
      image = IntentCompat.getParcelableExtra(input, Intent.EXTRA_STREAM, Uri::class.java),
      onDismiss = { pendingPickup = null },
    )
  }
}
```

4. 切换本机使用者、断开或清除设备数据时，在已有 IO 清理路径调用 `PickupStore.clear(context)`。手动清除可在设置完成，即使密文失效也可执行。清除只影响本机取件，系统授权由用户在通知读取设置中另行撤销。

## 唯一通知入口与可选记账适配器

服务类为 `site.knotcloud.persona.pickup.PickupListener`。取件只允许列表中用户勾选的包，勾选时固定当前安装签名，后续逐次比对。这是首次选择信任，不是厂商证书目录。不能验证、多签名或换签一律跳过，需用户核实安装来源后重新选择。不要添加 QUERY_ALL_PACKAGES。

没有记账团队的实现时无需初始化。接入时由现有 Application.onCreate 调用 `PickupRoutes.installFinance(route)`，保证系统冷启服务也安装同一适配器。接口在 PickupRoutes.kt。

- `FinanceNotificationRoute.sources(context)` 同步返回用户已明确开启且选择的可信银行来源列表，其余情况返回空列表。每个 TrustedBankSource 来自记账团队已验证的银行包名、签名证书 SHA-256（64 位十六进制，无冒号）和可核验渠道 ID 集合。空集合只用于已可信且没有可靠渠道标识的银行。由集成人为这些包补精确 queries。禁止用用户任意输入的包名或首次安装签名当银行信任依据。
- 银行开关、来源、账号、清除或系统授权变化时，在写入前同步执行 `val token = PickupRoutes.invalidateFinance()`。该调用只更新代次，不等待路由锁或回调，可在账本锁内调用。配置写完并释放账本锁后执行 `PickupRoutes.financeChanged(context, token)`（suspend）。取消或失败也按当前真实配置复核；未复核期间不接收。每次变更独立配对，迟到的完成通知不能恢复旧授权。撤权时记账模块应关闭自己的开关，要求重新确认。
- 监听器在入队前捕获代次；读取正文前核对连接、权限、来源、签名及代次，交付前再次核对。账本在回调内必须持有与切换账号或配置时相同的锁，在入队或持久化前检查 `PickupRoutes.isFinanceCurrent(event.generation)`。回调已经开始后仍可能等待该锁，不能改用新的代次。手工构造的默认代次 0 不可写入。不要在账本锁内调用挂起的配置完成接口。
- 断开与重连同时使两路旧事件失效。取件的开关、来源和清除仅更新取件代次，普通到件、完成与延期不切换代次。记账的变更仅更新记账代次。两路都关闭时才解绑。
- `onNotification(context, event)` 仅在内存中观察，不能存储或转发通知键、标题与正文，不能直接记账。重复更新、字段缺失和入账判断由记账模块负责。`clearPending(context)` 必须幂等，仅清理未确认的临时观察；不得清理账本。入口不访问其他用户、对话类通知、聚合摘要、已知私密渠道、微信或支付宝。系统没有可靠的正文前验证码标志，无法验证为业务来源的包或渠道不要开通，正文出现敏感词时再整条丢弃。

## 行为及验证边界

- 默认均关闭。用户选择来源、在系统授予通知读取、返回明确开启自动识别。到站提醒另行开启，发通知还受系统权限和渠道开关控制。无需短信、无障碍、相册权限。授权可覆盖其他应用的通知，服务只处理允许来源的新事件，不补读历史。缺失、折叠、隐藏、被系统过滤或格式不明确的通知可能漏收，可主动分享并确认。
- 原文和截图不写盘。Android Keystore 独立 AES-GCM 密钥保护本机设置及最多 128 条记录。只有解锁前台的安全弹窗显示地点及号码。提醒始终为通用文案且锁屏不可见。延期 15 分钟，受 WorkManager 批处理、免打扰等影响可能晚到。失败未记作已送达，后续工作和回前台重新评估。完成项隐藏，保留至过期用于防重。相同类型、号码且地点相同或一方缺失时合并，不能区分完全相同的两件物品。
- 构建时从 JitPack 读取 [Tesseract4Android 4.9.0](https://github.com/adaptech-cz/Tesseract4Android)，从 [tessdata_fast 4.1.0](https://github.com/tesseract-ocr/tessdata_fast) 读取简体中文模型，校验固定 SHA-256，随包提供。首次构建需能读取上述公开依赖，后续保留 build/generated/pickup 可离线重跑。应用不下载模型。发布时保留上游许可和原生库声明。按截图场景识别，限制 12 MiB，解码约 400 万像素以内。
- 隔离副本接线后执行 `gradlew.bat :app:testDebugUnitTest --tests "site.knotcloud.persona.pickup.*" :app:mergeDebugAssets :app:mergeDebugNativeLibs`。合成单测覆盖正文访问顺序、拒绝和撤权、重复、漏收、延迟、过期、误判、延期、免打扰及密文篡改。真实系统绑定、厂商通知差异、Android Keystore 和 native OCR 仍需授权的隔离设备走查。
