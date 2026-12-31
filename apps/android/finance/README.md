# Android 本机分卡账本

从 Tools → 本机账本进入待核对页。配对用户可从 Settings → 账本隐私直接管理权限。未配对只可试用内存示例，退出后丢弃，不能开启通知读取。示例和正式页面都使用应用中的解析规则。fixtures 目录的旧替身、清单和独立 Activity 不进应用或测试。

## 应用接入

- app/build.gradle.kts 已加入 finance/src/main 和 finance/src/test。PersonaApplication.onCreate 创建唯一 FinanceRoute 并交给 PickupRoutes.installFinance，冷启动时也安装。FinanceScreen 与唯一的 PickupListener 共用它。取件和账本各自开关，系统授权覆盖两路。撤权后开关关闭，再次授权需手动启用。
- 仅对 bankPackages 中的候选银行声明五个精确 queries。包名仅用于缩小候选范围。首次使用由用户核实来源，确认银行和当前安装包单签名 SHA-256，后续事件逐条比对。没有厂商证书目录，签名变更、无法核实、微信或支付宝应用通知不接收。未验证任何实际银行。
- Pairing 在收到有效回执后、断开在清理旧数据前，通过 PersonaApplication.changeAccount 同步调用 finance.invalidate()。Session.save 或 Session.clear 释放会话锁后，在 finally 中执行 finance.gateChanged，即使变更失败也重新核对。普通令牌刷新不切换账户。来源、开关和清除操作同样在修改前失效。取件路由先验证事件代次才允许读取正文，账本回调和写入前再次检查权限、当前账户和代次。
- 会话按 Session.calendarKey() 的服务器地址和设备标识分区。每个分区使用独立 AndroidKeyStore AES-GCM 密钥，密文在 noBackupFilesDir 下原子替换。切换前要彻底删除请先清除账本。清除只销毁当前分区密钥及数据，不改变取件开关。停收设置写入失败后本进程保持停收，应重试保存。

## 本地验证

在 apps/android 使用 JDK 17、SDK 35、已缓存的依赖和已校验的 OCR 原件。

```powershell
.\gradlew.bat --offline :app:testDebugUnitTest :app:assembleDebug
```

使用空白隔离模拟器，在 Tools 打开示例，选「未归卡」补充卡片、分类并确认，查看「分卡账本」，在「已处理」撤销或拆分。返回后重新打开应复原。通知联测只用合成数据，不在个人设备执行，不投递真实通知。

可选的 Robolectric 4.14.1 测试需本地 build/probe 中预置已核验的 android-all-instrumented-15-robolectric-12650502-i7.jar。下列命令启用 render 和 integration 的测试源码，不替换应用清单、服务或规则。渲染结果写入 app/build/finance。

```powershell
$sdk = (Resolve-Path build/probe).Path
.\gradlew.bat --offline -I finance/preview.gradle "-PfinanceSdk=$sdk" :app:testDebugUnitTest --tests 'site.knotcloud.persona.finance.*'
```

在断网 API 36 空白模拟器上，用独立测试程序向实际应用的 PickupRoutes.dispatchBank 传入合成事件。本地签名的空包只用来校验来源，不包含银行代码。取件开启时关闭记账再开启、切换来源或切换账户后，旧事件的读取次数为零。关闭取件后新的合法事件读取一次，重复投递只留一条待核对。设备标识及服务地址分别隔离。撤销再授予系统权限，两边开关保持关闭，已确认记录仍在。手动确认、分类、分卡汇总、撤销及示例退出已在界面核验。没有投递系统通知或调用真实服务。

## 数据语义

总开关、来源、保存待核对均需单独启用。观察模式最多保留最近 100 条临时结构化记录，关闭、变更来源、失权和进程结束会丢弃未处理观察。明确手工处理（含忽略与合并）会保存结构化结果。开启保存待核对后支持跨重启复核。仅本机签名绑定无法证明银行官方身份，所有交易都需本人确认，只有唯一匹配、无风险提示或候选的明确人民币消费扣款才会建议卡片。未解析、无金额或未知来源不会补猜。没有通知原文、完整卡号、凭证、联网或模型调用。账本不发送提醒，不修改取件和提醒开关。

每卡按币种汇总已确认流出和流入，转账与还款保留类型，不推断余额。退款可手工关联同卡已确认消费。合并保留指定记录，拆分、取消确认和取消忽略都退回待核对，防止重复计入。已确认记录可更改卡片与分类。
