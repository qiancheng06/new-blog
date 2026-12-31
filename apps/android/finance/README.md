# 本机分卡账本试用

当前作为独立源码目录交付，默认应用和正式清单不变。试用使用原项目的 Compose、PersonaTheme 和财务业务代码。仅在预览构建中提供 `fixtures`，其中取件为接口空壳，解析器只接受 `demo.*` 下的少量自造动账句式。示例从这些通知经过解析、核对与手动确认生成，退出即丢弃，不能说明真实银行通知覆盖率。

## 本地验证

在 `apps/android` 使用 JDK 17、SDK 35 和已缓存依赖。仅对 Debug 使用预览脚本。

```powershell
.\gradlew.bat --offline -I finance/preview.gradle :app:testDebugUnitTest --tests 'site.knotcloud.persona.finance.*' :app:assembleDebug
```

预览包名为 `site.knotcloud.persona.financepreview`，唯一启动页是本机账本示例，未注册通知监听。进入后可从「未归卡」选卡、分类、确认，在「分卡账本」点卡查看明细。点「疑似重复」选择合并，在「已处理」拆分或撤销。「隐私」展示独立授权、来源和清除操作。试用不会跳到系统授权页面。

可选的无设备 Compose 验证使用已缓存的 Robolectric 4.14.1 和 Android 15 测试运行时。将已核验的 `android-all-instrumented-15-robolectric-12650502-i7.jar` 放入本地 `build/probe`，执行以下命令。输出在 `app/build/finance`，只包含示例。运行时、截图与 APK 不提交。

```powershell
$sdk = (Resolve-Path build/probe).Path
.\gradlew.bat --offline -I finance/preview.gradle "-PfinanceSdk=$sdk" :app:testDebugUnitTest --tests 'site.knotcloud.persona.finance.*'
```

## 正式接入边界

1. 引入同一基线的 `finance.rules` 和唯一的 `pickup.PickupListener`，取件须含支持代次失效的 `PickupRoutes`。在上面的无设备命令加 `-PfinanceIntegrated`，会排除全部替身与示例清单，附加 `integration` 中的合成签名、权限和分流联测。正式接入只把 `finance/src/main` 和 `finance/src/test` 分别加入 app 的 main、test Kotlin 源集，如下所示。正常构建无需预览脚本。

   ```kotlin
   android.sourceSets["main"].java.srcDir("../finance/src/main")
   android.sourceSets["test"].java.srcDir("../finance/src/test")
   ```
2. Application 创建一个进程共享的 `FinanceRoute(applicationContext)`，交给 `PickupRoutes.installFinance(route)`。同一实例用于今日、设置或复盘的二级页面 `FinanceScreen(route, state.calendarKey, onBack, privacy = true/false)`。未配对只打开内存示例。实际设置使用 Android 8+ 的通知访问状态，拒绝时仍可手工核对已保存记录。
3. 保留取件的唯一清单入口。Android 11+ 只为 `bankPackages` 中支持的包声明逐项 `<queries><package android:name="…" /></queries>`，不查询整个应用列表。包名只是候选，正式发布前逐项核实。用户自主选择已安装的应用、确认关联银行和当前签名，单签名 SHA-256 绑定。首次信任依赖用户核对安装来源，未内置银行权威证书目录。签名不符或无法读取均停收，不接微信或支付宝应用。
4. 会话切换或断开前，宿主先同步取 `val token = route.invalidate()`，修改会话后在 `finally` 调用挂起函数 `route.gateChanged(context, token)`，释放会话锁后执行。切换时关闭旧页面，传入新的 owner。账本内部已对来源、开关、清除和从授权页返回做相同处理。取件入口丢弃失效代次，账本在处理与写入前复核代次、授权、签名和当前账户。撤权时关闭账本总开关，恢复系统权限后须重新启用。停收设置写入失败后本进程保持停收，应重试保存。未完成宿主挂接前不能视作系统通知联调通过。
5. 会话按 `Session.calendarKey()` 的服务器和设备标识分区。每个分区单独使用 AndroidKeyStore AES-GCM，密文以同目录临时文件替换保存至 noBackupFilesDir。清除只销毁当前分区密钥及数据，不修改取件开关。JVM 测试使用临时目录和临时 AES 密钥，未验证实体设备密钥库。

## 数据语义

总开关、来源、保存待核对均需单独启用。观察模式最多保留最近 100 条临时结构化记录，关闭、变更来源、失权和进程结束会丢弃未处理观察。明确手工处理（含忽略与合并）会保存结构化结果。开启保存待核对后支持跨重启复核。仅本机签名绑定无法证明银行官方身份，所有交易都需本人确认，只有唯一匹配、无风险提示或候选的明确人民币消费扣款才会建议卡片。未解析、无金额或未知来源不会补猜。没有通知原文、完整卡号、凭证、联网或模型调用。账本不发送提醒，不修改取件和提醒开关。

每卡按币种汇总已确认流出和流入，转账与还款保留类型，不推断余额。退款可手工关联同卡已确认消费。合并保留指定记录，拆分、取消确认和取消忽略都退回待核对，防止重复计入。已确认记录可更改卡片与分类。
