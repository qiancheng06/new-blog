# Today · Persona Android 客户端

启动器名称为 `Today`，普通及圆形图标使用同一幅头像，包含五档密度和 Android 8+ 自适应前景、背景。包名保持 `site.knotcloud.persona`。正式版首次安装和后续升级方式见下文。

这是 Persona 的独立 Android 客户端项目，使用 Kotlin 和 Jetpack Compose。它与
`apps/workspace/` 的 Next.js 工作台、`apps/blog/` 的公开博客是三个不同的前端项目。

## 系统深浅色

应用跟随系统切换主题。浅色沿用原有配色。暗色启动窗口与页面背景为 #111214，表面与低层容器共用 #16171A，普通、高层、最高层容器依次为 #1B1D21、#22252B、#292C33。Material 叠色与表面同色，避免抬升后偏绿。正文为 #F3F4F6，次要文字为 #A1A7B3。

暗色下，手机底栏和宽度达到 600dp 的侧栏均以 #34D399 标出当前页面，透明系统栏使用浅色图标。课程与科目标记保留业务数据指定的颜色。

## 智能提醒

统一待看提醒只显示通用文字，精确路径 `/` 打开今日。沿用原有待办开关、免打扰及投递去重。见[生活事项与待看](../../docs/04-application/mobile-api-v1.md#生活事项与待看)。

配对后首次在 Android 13 及以上版本申请通知权限。拒绝后可在 Settings → 通知与提醒手动开启。Settings → 智能提醒控制服务端总开关和一小时免打扰，结束免打扰发送显式 null。设备系统权限只影响本机。

- 配对、回到前台、日程写入及开机时触发同步。WorkManager 另以 KEEP 注册 15 分钟周期任务。复用设备基址、Bearer 和 401 刷新读取 `GET /api/mobile/v1/reminders?windowHours=48`，仅集合 404 回退旧日历。网络错误不会切换提醒来源。
- 应用私有 SharedPreferences 按服务器和设备隔离，保存 due、upcoming、静音状态和最近 256 个 deliveryKey。新投影撤销已消失或重排的闹钟与通知。换绑、断开时清理。重启从缓存恢复未来闹钟，已到期项等待服务端复核。离线期间只能依据最后成功同步的状态，其他设备的操作要等下次同步。
- AlarmManager 有权限时精确调度，否则使用允许空闲执行的非精确闹钟。系统省电、通知渠道、工作调度和网络可能影响送达。手机和平板点击通知可定位 Today 日程、待办、考研详情或 Settings 项目面板。打开通知不自动标已读。
- 「标已读」「稍后 15 分钟」由后台任务复核当前 deliveryKey，按 reminderKey 单段编码一次，向 `POST /api/mobile/v1/reminders/{key}/action` 发送 dismiss 或 snooze。成功后回读投影，结果不明时只重读。旧日历通知仅支持打开。设置使用 `PUT /api/mobile/v1/reminders/preferences` 部分更新 enabled、mutedUntil。
- 新建定时日程可选无提醒、准时、提前 5/15/30/60 分钟或 1 天。全天可指定当天时间，统一投影采用上海时区，旧服沿用系统时区。切换全天模式重置提醒。

## 职责

- 提供 Android 原生的 Today、Tools、中央 `＋`、Chat 和 Settings 五段式界面。
- 通过 Mobile API v1 完成设备配对、Chat、Capture、Todo 与 Calendar 同步。
- 未配对时保持本地演示模式；配对后走 Bearer Token 与服务端事实源。
- 负责系统分享、统一提醒与旧服日历提醒。

## 不负责

- 不直接访问 SQLite、Obsidian Vault 或生成的 Web 读模型。
- 不实现 Conversation、Memory、Calendar 等服务端业务规则。
- 不复用 Workspace 的 React 组件、CSS、页面路由或博客皮肤。
- 不在客户端保存 LLM API key，也不直接调用 LLM Provider。

## 协作边界

Android 客户端只依赖 [Mobile API v1](../../docs/04-application/mobile-api-v1.md) 及其中引用的[多级记忆接口](../../docs/04-application/memory-v2.md)和[学习计划与课表契约](../../docs/04-application/study-plan.md)。接口字段或认证流程变化时，由 Application Agent 先更新 Mobile API 合同和服务端 contract，再由 Android Client Agent 适配客户端。

Android 的本地数据模型、缓存策略和 UI 可以独立演进，但不能把客户端缓存或
Demo 数据当作 Persona 的事实源。重要写入必须通过 Mobile API，由 Persona
Application 处理 Event、版本校验和持久化。

## 当前接入范围

| 能力 | 接口 | 客户端入口 |
| --- | --- | --- |
| 配对 / 刷新 / 撤销 | `POST /pair`、`/token/refresh`、`/session/revoke` | Settings → 扫码快速配对或输入配对码连接，也可用系统相机打开链接 |
| 对话管理 | `GET/POST /chat/conversations`、`PATCH/DELETE /chat/conversations/{conversationId}` | Chat 历史、搜索、新建、重命名、归档和恢复 |
| 聊天与历史 | `GET /chat/sync`、`POST /chat`、`POST /chat/actions/{actionId}/confirm`、`/dismiss` 和 `/undo` | Chat 多端历史、回复及日程、待办和记忆提案卡片，支持撤销对话创建的待办 |
| 记忆与偏好 | `GET /memory/proposals?status=pending`、`POST /memory/proposals/{id}/review`、`GET /memory/profile?state=active`、`POST /memory/profile` 和 `/memory/profile/pin` | 已配对的 Settings → 记忆与偏好 |
| 速记 | `POST /captures` | 中央 `＋` → 随手记、系统文本分享后选择随手记 |
| 视频待看 | `GET/POST /life/videos`、`PATCH /life/videos/{id}` | Today 待办 → 视频待看、分享或粘贴 B站和抖音链接 |
| 知识库 | `/knowledge/items`、`/knowledge/categories`、`/knowledge/ask` | 配对后 Tools → 知识库、主动分享网页、视频待看预览 |
| 取件与取餐 | 仅本机 | Today 有待领取时显示，Settings 常驻，主动分享文字或图片 |
| 分卡账本 | 仅本机 | Tools → 本机账本，已配对时也可从 Settings → 账本隐私管理授权 |
| 待办 | `GET /todos`、`POST /todos`、`PATCH /todos/{id}` | Today 全局清单、中央 `＋` → 待办 |
| 日历同步 | `GET /calendar?from=…&to=…` | Today 手动刷新、跨月浏览、WorkManager |
| 考研计划 | `GET /study/overview`、`PATCH /study/plan`、`PATCH /study/subjects/{id}` | Today 顶部胶囊 → 阶段和科目进度 |
| 三步大纲 | `GET /study/outline?subjectId=…`、`POST /study/outline/nodes`、`PATCH/DELETE /study/outline/nodes/{id}` | 考研详情 → 聚焦科目 |
| 自动词汇规划 | `GET/PUT /study/vocab-plan`、`GET /study/overview` 的 `vocabPlan` | 考研详情 → 英语一 · 词汇规划 |
| 墨墨深诊 | `GET /study/maimemo/diagnosis`、手动刷新加 `?refresh=1` | 考研详情 → 墨墨深诊 |
| 项目进展 | `GET /projects`、`GET/POST /projects/{id}/progress`、`POST /projects/{id}/progress/{entryId}/revert` | Settings → 项目进展 |
| 项目与 Orca | `GET /projects/{id}/orca`、`POST /projects/{id}/orca/commands` | Settings → 项目进展 → 选择项目 |
| 墨墨进度 | `GET /study/maimemo`、手动刷新加 `?refresh=1` | Today 紧凑条、考研详情卡片 |
| 弹性补学 | `POST /study/blocks/{id}/carryover`、`POST /study/carryover/reschedule` | 两页单条处理，考研详情可全部顺延今日 |
| 学习块和课次 | `GET /study/blocks?startDate=…&endDate=…`、`POST /study/blocks`、`PATCH/DELETE /study/blocks/{id}` | Today 选日日程、计划详情 |
| 排程 | `POST /study/schedule/generate` | 计划详情 → 今日或本周预览、确认 |
| 新建与勾选 | `POST /calendar/events`、`PATCH /calendar/events/{id}` | Today → ＋日程、中央 `＋` → 日程、时间卡片右侧完成按钮 |
| 设备同步 | `GET /bootstrap` | 配对成功后可扩展使用 |
| 应用内更新 | `GET /releases/latest?platform=android`、`GET /releases/android/download` | Settings → 检查更新 → 立即更新 |

未配对时 Chat / Capture 使用本地演示回执，Today 显示示例数据并标注「演示数据」。日程和待办需要配对，随手记的本地演示只在当前会话保留。Settings 可打开系统通知设置。
配对后 Today 立即从服务端读取日历，已连接但没有日程的日期会显示空状态。
日历缓存保存在应用私有存储中，按配对设备隔离。会话凭据由 Android Keystore 加密保存。
断开设备时清除本机凭据、日历和聊天缓存、提醒及演示速记。断开和换绑也会清除本机取件记录与来源选择。若服务端未确认撤销，请在工作台设备列表中撤销该设备。

### 知识库

沿用设备配对、服务前缀和 Bearer，在 `api/mobile/v1/knowledge` 下访问当前工作区。旧服不支持时显示升级提示。Tools → 知识库可搜索、按分类和标签筛选、按上海 03:00 切换的归档学习日回顾。筛选页可创建、改名、移动或删除分类，删除分类保留资料。提问展示原文引用，点击进入资料，无来源时显示未匹配。详情提供摘要、要点、原链接与可选取的 Markdown。宽度达到 720 dp 后详情和列表并排。

分享一条 HTTPS 网页时可选「预览网页 · 存入知识库」，仅带入链接，不带入周围文字。视频从待看预览进入。未配对只能预览。可以补正文或字幕、批注、分类和逗号分隔的标签。普通保存不请求提取，正文为空时可另选提取并确认单次授权。提取失败后从编辑页重试。重复归档显示服务端原记录。修改及删除带 revision，冲突重读后可核对并手动合并草稿，再次保存。网络异常先刷新核对，不自动重放写入。草稿仅驻留当前配对的内存，关闭窗口、换绑或断开会清空。

### 主动分享与本机识别

MainActivity 是唯一系统分享入口。纯文本中识别到单条有效视频链接时直接打开[待看预览](app/src/main/java/site/knotcloud/persona/video/README.md)。其他文字先选择「取件与取餐」或「随手记」，选择前不把正文放入编辑器。单张 PNG、JPEG 或 WebP 截图仅在确认后读取，在本机离线识别。识别失败、取消或无匹配都不会转存随手记。应用不主动读取剪贴板。

[取件与取餐](app/src/main/java/site/knotcloud/persona/pickup/README.md)无需配对。系统通知读取、来源选择、自动识别和到站提醒相互独立，默认关闭。选择可信的已安装来源并手动授权、开启自动识别后，唯一的 PickupListener 才处理选定来源的新通知。撤权会停止自动识别并移除自动记录，手动确认的记录仍保留。地点和号码仅在解锁后的安全弹窗中显示。

[本机账本](finance/README.md)未配对时只展示可操作的内存示例。配对后按服务地址和设备标识隔离保存。切换设备或断开会丢弃临时观察，已确认记录留在原分区，若要删除请先在账本隐私页清除。账本与取件共用系统通知读取权限，各自选择来源和开关。银行来源、自动识别和保存待核对均需明确开启。[银行识别规则](app/src/main/java/site/knotcloud/persona/finance/rules/README.md)仅为核对提供建议，用户确认后才计入收支。系统撤权影响两路，重新授权不会自行打开开关。

### 窗口布局

同一 APK 在扣除导航栏前测量可用窗口宽度。小于 600dp 仍使用底部四个入口和中央 ＋。从 600dp 起使用可滚动侧栏，Today 左侧约 48% 展示当日日程、学习、墨墨和全局待办，右侧常驻与 Chat 共用的对话。点击考研胶囊进入全页，左侧为阶段、聚焦科目与墨墨，右侧为大纲和今日计划。设置、记忆、项目限制最大阅读宽度。窗口缩放和旋转沿用当前导航、会话草稿、选日和学习状态。

### Today

右上角切换周视图和完整月历。用箭头或在日历上横滑翻页，点年月选年份和日期，点「今」回到今天。日历圆点只依据普通日程计算。选日日程区先列全天事件，定时事件与课程按实际开始时间穿插在服务端有序的学习块之间。普通日程卡片右侧可勾选或重开。全天表单的最后一天包含在内，提交时转为次日的排他 `endDate`。定时事件按设备时区显示，零点结束不占次日。新建从服务端标签中选择 `tagId`，勾选发送 `{version, completed}`，版本冲突会刷新。

默认保留本地今天前 30 天到后 90 天的日程和提醒。可见日期超出默认范围时以所选月份为中心，另读前后各一个月，仅存于当前会话内存。接口日期包含首尾，跨度上限 400 天，无分页。为覆盖定时事件的 UTC 边界，必要时查询多一天，再按本地日期筛选。写入成功后的读取失败可单独刷新。

Today 右上角可手动刷新日历与待办。下方「待办」是全局清单，切换日历选日不会筛选待办或改变截止日提示。按 `limit/offset` 读取全部页，混排 open 和 waiting，按 `due_date` 升序，依设备当地今天提示逾期、今天到期，之后是未来和无日期项。同日保持原顺序。cancelled 不显示，done 默认折叠，可展开后勾选重开。勾选提交 `status`（`done` 或 `open`）和 `reason`，按回执更新计数与分组。只有待办集合首个 GET 返回 404 时提示旧服务不支持待办，手动刷新可重新发现。后续页、写入或网络失败单独提示，不影响日程和随手记。

### Today → 28 考研

手机和平板的阶段名和上方节点共用点击区，翡翠绿空心节点指示当前阶段，线段只表示顺序。读屏可听到名称、位置和当前状态。点击其他阶段立即保存并暂停自动定位。点铅笔可增删、改名、填写开始日期和恢复「按日期定位」。日期可留空，首次填写默认勾选自动定位。长列表可横滑。使用旧服务时仅显示三阶段，继续提交旧 `stage`。与桌面共用计划，另一端刷新后可见。

手机（窗口小于 600dp）在顶部显示距考天数、本周已完成分钟占目标的比例和连卡天数。第二行的阶段导航与平板共用，点科目名可预览大纲、开启、暂停或完成科目。英语一今日词汇只用同一份 `autoCompletion` 展示结算进度，优先词汇计划、缺失时回退概览。点「节奏与设置」查看参考节奏、调整阶段和上限或重试。下滑后分段栏吸顶。

- **大纲**默认选中，章节初始收起。自动追踪节点使用节点自己的进度。
- **深度诊断**展示批次密度趋势、三日复习预测、同根词与分轨详情。仅当每批都有模糊和忘记词数时汇总薄弱词，缺失不补零。
- **今日排程**角标为待补学项数，展开队列可单条处理或全部顺延。切日只改变学习块列表和手动新增的日期，排今日、排本周和补学仍按服务端当前学习日。返回 Today 保留原日历选日。

- 本周学习显示已完成分钟数和周目标。目标优先读 `weekSummary.activeTargetMinutes`，包括 0，仅缺失或为 null 时回退到 `scheduledMinutes`。
- 词汇卡将 `degraded`、`partial`（含 `dataStatus: "partial"`）和 `riskBanner` 合成一行，优先显示风险标题，其次是建议或首条有效原因，窄栏超长省略。`autoCompletion` 可选解析 `maimemoTotalWords` 和 `maimemoFinishedWords`，缺失保持未知。卡片的计划词量、完成量和百分比仍使用原字段。

- 配对后并发读取无选日参数的概览与墨墨进度。学习今日优先采用 `currentStudyDate`，`dayCutoffHour` 为上海 03:00。本周从该学习日所在周一开始。旧服缺字段时按上海 03:00 回退，凌晨补查归属日期。跨上海零点更新自然日课程，03:00 再更新学习、墨墨和周界。设备选日与学习日一致且只覆盖同一上海自然日时复用 `todayBlocks` 和 `todayCourses`，其他情况单独读区间。普通日程和课次按设备时区展示，切日不改变倒计时或「今日 N/M 块」。跳过的块留在列表，不计入 M。课程只读，名称、教室和调课结果直接来自 `courses[]`。
- 两页保持学习块返回顺序，按学习日 `date` 归属，使用时间戳自带的时区偏移显示时段。`dayOffset` 缺省为 0，1 显示「次日 00:30–00:40」等。今日计划只累加实际学习块的 `durationMinutes`。打卡只写状态，保留原学习日和计划时长。
- 墨墨只用设备 Bearer 读取 Mobile v1，不接触墨墨凭据。两页从独立接口显示已完成/目标词数、百分比和已学分钟。过期进度保留数值并标注缓存和设备本地时间。未配置明确提示，无进度的限流、授权失效或请求失败显示固定提示并可重试。专用接口 404 静默隐藏进度，手动刷新可重新探测。
- 冷启动时概览的 `maimemo` 可仅含 `carryover`。昨日余词为正即显示「昨日余 59 词可弹性补学」等提示，同轮独立接口的余词优先，零值清除提示。两页「参考节奏」默认收起，按上海时间 03:00 切换学习日。周一至周六 5 段 185 分钟，周日纯复习 3 段 95 分钟，均含次日 00:30 的错词快刷。仅供参考，不写入计划。
- 概览顶层 `carryover` 是今日之前七日未完成的学习块。缺失或为空时隐藏。Today 可展开「待弹性补学」，两页可顺延今日、补完或放下，详情页还可按列表顺序全部顺延今日。操作期间禁止重复提交，成功后刷新今日时间盒和补学计数，部分成功逐项显示未安排原因。409 提示空档不足、冲突或已处理，操作接口 404 保留主计划。
- 墨墨深诊进入详情时读取。展示真生词/总词量、熟词率、真生词密度与各批对比、未来三天复习量和风险。可展开同根词与控速建议。缺值用「—」，未配置、授权失败、限流、部分数据和历史快照分别提示。历史快照不显示当前风险。409 `configuration_changed` 清空诊断，仅自动重读一次。404 不影响普通进度。
- 点胶囊查看初试日期、连续学习、本周目标和进度，保留基础、强化、冲刺。默认聚焦未归档的进行中科目，待开启条可预览，也可切换激活状态。模块和章节中，`autoTrackedBy == "maimemo"` 的节点显示「墨墨自动追踪」及 `autoProgress`，缺进度时提示暂缺；其他节点保留听课、刷题、二刷。需二刷标记独立。可新增、编辑标题和备注，删除前先移除子级。进度、薄弱数、学习块打卡联动均以写后重读为准。旧服不支持大纲时保留排程及课表。
- 英语一词汇卡在手机单栏、平板左栏。进入详情读取自动规划，手动刷新带 `?refresh=1`。按服务端学习日展示双轨推进、周日纯复习、雪崩保护、今日已达标或未配置。主动停用按 `enabled:false` 或 `dataStatus:"disabled"` 单列。风险原因、结算百分比、词量、剩余时长和四轨状态均来自服务端，缺值留空或显示「—」。打卡只读同学习日概览的 `vocabPlan.checkedInToday`，与达标分开。旧服 404 保留其余学习功能。
- 词汇卡只显示一行「词表分轨」，窄栏可横向滑动。手机首屏显示高中、考研和拓展今日量，在深度诊断查看累计掌握量。平板的高中和考研核心显示累计掌握量／服务端词表总量及今日词量，拓展只显示今日词量。缺项省略，保留零值。计划、概览和深诊分别解析 `todayPlan.lexiconBreakdown`、`vocabPlan.lexiconBreakdown` 和顶层 `lexiconBreakdown`，旧服无数据时隐藏整行。
- 「调整阶段和上限」仅提交改动的 `phase` 和／或 `trueNewDailyCap`（20–200 整数）。切入 1A、1B 时服务端按契约将核心词目标设为 35、60，切入自定义保留原值。以写入回执和刷新结果为准。失败可重读核对后再改。新增接口契约对应 `28ab3115` 版学习计划与 Mobile API v1，基线移动端契约未涵盖的请求由 Android `StudyTest` 用 MockWebServer 验证。
- 「跳过」「重开」写入对应状态，「⋯」可调整时段或确认删除。写后重读概览和所选日。学习写入无 `version`，不发送空字段。
- 「排今日」「排本周」先传 `dryRun:true`，预览块数和分钟数。取消不写入，确认仅把原范围的 `dryRun` 改为 `false`，按服务端实际结果刷新。客户端不生成排程、不导入或编辑课表。
- 「手动新增学习块」默认带入当前学习日（手机已切日时带入所选日期）和聚焦科目，按上海时间填写整分钟起止时间。03:00 前开始的时段落在所选学习日的次日凌晨。新增、改期或重开被跳过的块遇到时段冲突时显示冲突来源与时间。可修改后再试，或点「仍强制写入」为本次请求加 `allowOverlap:true`。改动表单即清除上次强制选项。其他 409 提示核对并刷新。
- 未配对不请求。学习集合或概览 404 静默隐藏，右上角刷新会重新探测并同步日历、学习和待办。单条记录 404 只提示并回读。换绑、断开时清除当前设备内存中的计划、预览和草稿，并丢弃迟到响应。
- 学习写入和排程预览复用配对设备的基址、Bearer 与 401 刷新。为避免在表单停留后复用服务端已关闭的连接，学习非 GET 请求使用独立的无空闲连接池。写入结果不明时只回读，不自动重发。

### 中央 ＋ 与 Tools

中央 `＋` 从任意底栏页打开同一个底部表单，默认是日程，带入 Today 选日。Today 的「＋日程」「＋新建」分别直达日程和待办。切换顶部胶囊共享多行标题或正文，保留各自字段，超长时提示修改，不截断。保存期间禁止重复提交，成功后显示回执并清理该次草稿，取消会放弃草稿。Tools 提供本机账本入口。

- **日程**可修改日期、全天或起止时间、标签与备注。标题必填，最多 80 字，备注最多 500 字。成功后选中目标日期，回显日程和圆点并刷新。
- **待办**提交必填 `title`（最多 500 字）和可选 `dueDate`。可选无日期、设备当地今天、明天或指定日期。收到回执即合入全局清单并重排。
- **随手记**支持笔记、想法、日记。分享后明确选择随手记才预填文本，重试同一类型和内容时复用 `requestId`。

表单明确失败时保留草稿供修改或重试。日程和待办新建没有幂等键，超时等结果不明时只回读，在核对目标日期或全局清单之前禁止再次提交。回读失败可手动刷新。同标题数量仅作核对提示。

### Chat

Chat 与工作台和 Windows 同步个人对话。点顶栏历史图标或标题打开列表，点右上角新建图标或列表中的「新建对话」直接进入空白对话。未配对只在内存中演示。使用系统输入法输入或口述，不申请录音权限。

- 列表按服务端顺序显示标题、预览、来源和最近更新时间。打开列表时刷新最近 50 条（含归档），默认隐藏已归档项。搜索停顿 300 毫秒后联网查询标题和可见消息全文，清空即回到基础列表。搜索结果不替换离线列表。
- 他端消息和对话列表按 `origin.label`、`lastOrigin.label` 显示来源。Windows 为「桌面」，Android 为「手机」，Workspace 为「网页」。旧数据没有标签时按 mobile / web 回退。徽标只用于显示，权限仍由设备 ID 和卡片标志决定。
- 点「⋯」可重命名（去首尾空白后 1–60 个 Unicode 码点）或归档。主对话只能改名。首次发送后刷新服务端标题，手动命名由服务端保留。打开「显示已归档」可查看和恢复对话。已归档时仅可阅读，发送、确认、忽略或撤销遇到 `409 conversation_archived` 时，原对话立即只读并提供「恢复对话」，刷新列表和该对话卡片。普通 409 保留对应冲突提示。
- 新对话由服务端分配 `personal:<UUID>`，发送、重试、历史和增量同步均携带同一 `conversationId`，重试复用原 `requestId`。主对话发送和重试始终显式传 `personal:main`，包括旧服务。裸 UUID 或非法标识不可发送，子对话内容不会转发至主对话。旧服务列表接口返回 404 时隐藏管理入口，无历史同步接口时保留主对话收发和重试。单条 `conversation_not_found` 不触发降级或转发。
- 进入 Chat、切换对话、回到前台或手动刷新时，先显示本机缓存并同步，重叠的轮次读取合并。断网重启仍可打开已缓存的列表和各自消息。

- 首屏默认 30 轮。点顶部「加载更早记录」用 `before` 翻页，保留阅读位置。列表按输入时间和 `jobId` 排序，迟到回复和卡片更新仍在原轮次显示。按 `jobId` 合并，优先较高的 `syncSeq`，仅用本机来源的 `clientRequestId` 对齐乐观消息。
- 应用私有的 `noBackupFilesDir` 缓存按规范化服务基址（含完整路径）和设备 ID 隔离。`conversations/index.json` 保存列表和当前选择，每个会话独立原子保存轮次、卡片、历史游标和水位，主对话沿用 `chat.json`，其他对话使用 `conversations/<UUID>.json`。输入草稿仅在各自会话内存中保留。断开或成功换绑会清理旧数据，换绑失败保留原连接。缓存仅供客户端使用。
- 每个会话的 `/chat/sync` 首屏保存同页 `latestSyncSeq`，包括 0。之后从已保存的水位请求 `afterSeq`，按 `nextAfterSeq` 连续取页，明确取尽才提交新水位。中断后从原水位重拉。列表摘要的 `latestSyncSeq` 可包含元数据变更。列表、历史翻页、发送、确认、忽略和撤销的回执均不推进水位。
- 仅原设备可根据 `canConfirm` 和 `canDismiss` 操作未归档会话中的待处理卡片。日程、待办确认及所有忽略只传 `{requestId}`。确认日程跳到对应日期并重新读取，确认待办刷新全局清单。忽略不创建目标，过期状态由服务端同步。
- 首发、重试和历史同步均读取 `actions[]`。服务端自动创建的待办带 `status=confirmed`、`autoApplied=true`、`confirmedAt` 和 `result.targetId`，显示「已加入待办」。客户端不再调用待办创建接口。自动或手动确认的待办仅在原设备、未归档、`canUndo=true` 且未撤销时提供「撤销」。旧服务和旧缓存缺少撤销权限时只读。
- 点「撤销」通过设备 Bearer 向 `POST /chat/actions/{actionId}/undo` 仅传 `{requestId}`，网络重试沿用同一独立 UUID。首次或重放成功均保留原目标，显示「已撤销」，同步补齐 `dismissedAt`。`undone=true` 优先于其他状态，普通 `dismissed` 仍显示「已忽略」。404 或 409 会提示原因并同步，以服务端状态为准。
- 收到新增或变更的自动待办、撤销回执或同步得知撤销后，Today 自动重读全局待办。相同卡片回显不重复读取，短时间内的多项变化合并刷新。较旧的历史页或列表回包不能恢复已撤销的待办。
- 仅 `memoryProposal` 卡片提供「直接记住」和「加入待审」。核对名称和内容后，两者向同一确认接口分别发送 `{requestId,directApply:true}`、`{requestId,directApply:false}`。同一卡片同一操作的重试复用原键。仅确认回执的 `directApply` 或同步卡片的 `result.directApply` 为 true 时显示「已直接记住」。旧服务忽略参数或重放首次待审结果时显示「已提交待审」。遇到 409 会重新同步，仍可审核的卡片需要用户自行选择加入待审。
- 首发和重放直接从 `POST /chat` 顶层 `injectedMemories` 读取当轮引用，后续同步失败仍可查看。点回复下方「本次引用 N」展开来源和标题。与同步、缓存共用解析规则，支持 profile（画像）、topic（主题）、timeline（时间线）、conversation（对话）、study（考研，含 `maimemo-diagnosis` 墨墨背词诊断）、workspace（工作台）。按来源类别和 ID 去重，忽略空 ID 或空标题。字段缺省或无有效引用时不显示，不额外读取来源内容。

待办读写和确认卡遵循 Mobile v1 配套服务契约。待办响应的 `project_id`、`project_name` 可空。待办写入没有 `version` 或 `requestId`。日程确认卡在设备时区与原时区时间不同时显示两组时间。

### 设备版本上报

配对、业务请求、后台提醒、更新清单和下载共用受限的 OkHttp 传输层。请求只发往配置的同源服务，禁止重定向。每次请求以安装包的 `BuildConfig.VERSION_NAME` 覆写唯一的 `X-Persona-App-Version`。401 后的 `POST /api/mobile/v1/token/refresh` 同时在 JSON 发送 `appVersion`，重试沿用当前版本。覆盖安装后无需重新配对。

### 扫码快速配对

在工作台「系统 → 移动设备」生成五分钟有效的一次性配对码。演示模式和已连接状态下，Settings 都提供相邻的「扫码快速配对」和「输入配对码连接」。配对成功后自动刷新。更换设备前请先同步重要数据，成功后旧设备仍可在原工作台撤销。

- **应用内扫码**只在打开扫码页时请求相机权限。用取景框对准二维码，有闪光灯时可开手电筒。CameraX 采集预览，ZXing 在设备端离线解码，不保存或上传画面，不依赖 GMS、联网模型或云服务。退出即释放相机。配对、同步及更新仍需联网。
- **系统相机**识别链接后，选择用 Today 打开。可冷启动或回到已打开的应用。自定义 scheme 不保证被所有相机识别，也不保证只由 Today 处理。请只扫描可信工作台生成的码，核对打开的应用和服务器，不要转发链接或截图。
- **手动输入**使用当前服务地址，首次使用构建默认值。没有摄像头、相机不可用、拒绝授权或无法识别链接时均可使用。也可到系统设置为 Today 开启相机权限。配对码无效、已使用或过期时请在工作台重新生成，网络故障请先检查网关与证书。

二维码格式为 `today://pair?v=1&code=<PAIRING_CODE>&api=<URL_ENCODED_API_BASE_URL>`。例如 `api=https%3A%2F%2Fworkbench.knotcloud.me%2Fpersona-api%2F`。路径为空，版本可省略或为 `1`，参数不得重复。链接最长 2048 字符，`code` 解码一次并去掉首尾空格后须匹配 `[A-Za-z0-9_-]{4,64}`。纯码二维码仅支持服务端实际生成的 `[A-HJ-NP-Z2-9]{12}`。手输允许小写。

`api` 可省略。基址按协议、主机、端口和完整路径比较，忽略主机大小写、默认端口和末尾斜杠，保留 `/persona-api/` 等前缀。相同或省略时直接配对。不同则先显示完整目标基址，点「确认配对」后才会向目标发出匿名配对请求。拒绝重定向。仅成功后用 Android Keystore 加密保存基址及新凭据，清理旧设备数据和提醒，数据请求、令牌刷新、后台同步和更新统一使用新地址，重启后仍生效。取消或失败保留原连接。断开设备后恢复构建默认值。

公网只接受 HTTPS 和系统信任的证书。基址须使用规范主机名或 IP，路径段限 ASCII 字母数字及 `._~-`，不接受凭据、点路径、空段、查询、片段及反斜线。HTTP 仅支持 `localhost`、`127.0.0.1` 和规范 IPv4 的 `10/8`（含模拟器 `10.0.2.2`）、`192.168/16`、`172.16/12`。明文会暴露配对码与会话，仅在可信隔离环境使用。Android 网络安全配置默认禁止明文，只为内部保留名 `lan.today.invalid` 开例外。每个 HTTP 客户端将它固定解析为已校验的 IPv4，保留实际 Host，禁用代理，不向外部 DNS 查询。手机上的 localhost 指手机自身。

#### 隔离环境与真机复验

1. 用测试工作台和临时设备码，分别从未连接、已连接的 Settings 进入。拒绝、永久拒绝相机权限，验证系统设置入口及手输。授权后核对预览方向、返回、切后台再进入、闪光灯开关与退出熄灯。先扫普通二维码，再连续对准有效码，确认只消费一次。
2. 用系统相机在冷启动、前台运行时分别打开新链接，旋转屏幕并重复投递，核对每次只提交一次。验证同址自动配对、异址完整提示和取消零请求，过期或断网仍能使用原会话。仅在受控假接口上检查请求计数和鉴权是否存在，不记录码、链接或令牌。
3. 切换到带网关前缀的测试地址并重启，检查日历、待办、同步、提醒及更新均属于新设备。再复验系统文本分享、断开设备和手动连接。单元测试的离线二维码往返不能代替真机镜头、光线和厂商系统相机兼容验证。

实现参考 [CameraX 图像分析](https://developer.android.com/media/camera/camerax/analyze)、[可选硬件声明](https://developer.android.com/guide/topics/manifest/uses-feature-element) 和 [网络安全配置](https://developer.android.com/privacy-and-security/security-config)。

### Settings → 项目进展

配对后打开项目页读取列表，展示阶段、百分比和最近进展。点项目读取活动时间线，可翻页、新增摘要（阶段和百分比选填）或确认撤回。`Bot · 名称` 来自服务端作者字段。设备仅以用户身份提交，撤回正文为 `{}`，写后更新项目并回读时间线，结果未知时先刷新核对。旧服缺进展接口时保留项目列表。

手机和平板共用项目页。Android 仅使用配对设备 Bearer，绑定 `orcaBinding` 只读。展开项目读取群组或 Bot、同步状态、匹配任务及当前目标的最近指令。旧服务 404 或未绑定时仍可查看和编辑时间线。Orca 右侧刷新图标只回读状态。

- 待你处理 → 回复决定。快捷选项只填入输入框，可改写。点击发送才提交 `answer_needs_you`（最多 1000 字）。
- 派单提交 `dispatch_task`，标题最多 120 字、正文最多 2000 字。群组可选授权成员，默认主控和单 Bot 均省略 `botName`。仅输入单行文本，避免路径、凭据、CLI 开关及命令连接符。
- 请求同步提交 `request_sync`，载荷为 `{}`，等待桥接端下一次认领。过时的快照可请求同步，刷新到正常后再答复或派单。

发送前复查目标和问题，提交后回读。201 表示已入队，`succeeded` 显示「已投递」，任务结果以刷新后的 `matchedItems` 为准。同一版本的问题被认领后不能重复投递。失败、过期、冲突或结果未知时请到 Orca 人工核对，勿重复提交。

本基线的 `contract:mobile` 不含新增桥接接口。`ProjectOrcaTest` 用本地 MockWebServer 和实际 Mobile 客户端对照后端提交 `ed7dd273` 的 Mobile v1 与 Orca 桥接契约，验证 Bearer、请求正文、回读、目标变化及旧服务降级。

### Settings → 记忆与偏好

进入已配对的 Settings 时读取待审和活跃画像的第一页。角标使用服务端待审 `total`，两组列表分别按 `limit/offset` 加载更多。只在相应集合首屏返回 404 时隐藏该组，两组均不支持时隐藏入口。写入路由缺失时隐藏对应操作，单条记录不可见、重复审核或翻页错误不会关闭整组。可在右上角刷新。

- 待审卡片显示 `proposal_key`、解码一次的 `proposed_value`、有效 `confidence` 百分比和可见的 `source_text` 摘录。通过和拒绝分别提交 `decision=accept` 和 `decision=reject`，省略原因。批准后以重新读取的画像为准。
- 画像按 `pinned` 分为置顶和活跃项。点右上角「＋」输入名称和内容，保存同名项会更新已有内容。提交 `{key,value}`，勾选置顶后用返回的 key 单独提交 `{key,pinned:true}`。保存成功后置顶未确认时，核对画像行并仅重试「置顶」。结果不明时先回读，不自动重发写入。
- 操作后刷新角标和两组列表。设置页的记忆、来源和编辑草稿只保存在当前配对的内存中。切换设备或断开时丢弃数据和迟到响应。Chat 中的引用和确认结果随所属会话缓存。

隔离复验时，用本地合成数据配对，分别确认两张卡片，展开引用，刷新并重启核对终态。在 Settings 对照多页待审总数，通过和拒绝各一项。新增时模拟保存成功、置顶失败，核对重试仅调用 pin。换绑到两个集合都返回 404 的测试服务后，核对入口隐藏且旧设备内容消失。

### Settings 与应用内更新

更新清单中的 `appName` 仍为 `today`，发布文件名仍为 `today-android-vX.Y.Z.apk`。Settings 显示 `Today v版本名 (版本号)`。演示模式不请求更新。配对后启动时静默检查，同一进程内启动检查冷却 30 分钟，失败不弹窗。手动「检查更新」可随时重试，可区分已是最新、尚未上架、旧服务 404、鉴权和网络问题。仅有效 Android 清单且 `versionCode` 高于当前版本时显示 Settings 红点、版本及更新说明。所有更新均由用户选择。

请求复用 Mobile Bearer 和会话刷新，基址下只使用 `api/mobile/v1/releases/` 的上述两个固定路径，拒绝重定向。仅点击「立即更新」后才流式下载到私有 `cacheDir/updates/`，可查看进度或取消。安装前校验响应头、长度、本地 SHA-256、包名、版本和签名。校验失败删除文件。断开或更换设备会取消进行中的更新并清除更新状态和缓存。

首次安装可能需要点「前往授权」，在系统设置中允许 Today 安装来自此来源的应用。返回后点「继续安装」会重新校验原文件，无需重复下载。启动清理半包和过期缓存，缓存有效期 24 小时。仅通过 FileProvider 临时授予系统安装器读取权限，由用户确认安装，不执行静默更新。

**从旧 Debug 版迁移到正式版**时，调试证书和正式证书不同，无法直接覆盖。请先确认重要数据已同步至服务端，核实正式安装包来源并确保可重新配对，再手动卸载旧版、安装正式版并重新配对。卸载会清除本机数据。之后保持包名、正式签名证书相同并递增版本号，可由用户确认覆盖更新。

## 开发与验证

在 Android Studio 中打开本目录，使用 JDK 17、Android SDK 35 和仓库内的 Gradle Wrapper。首次构建还需准备 [OCR 运行库和中文模型](app/src/main/java/site/knotcloud/persona/pickup/README.md)，由 pickup.gradle 校验固定摘要并打包，应用运行时无需下载。
Windows PowerShell 可在本目录下执行以下命令（确保 `JAVA_HOME` 指向 JDK 17）。

```powershell
.\gradlew.bat :app:testDebugUnitTest
.\gradlew.bat :app:assembleDebug
```

调试包默认 `API_BASE_URL=http://10.0.2.2:3001/`，只适合 Android 模拟器访问本机 Persona API。
连接受保护的工作台时，可扫码确认 HTTPS 网关，也可用 Gradle 参数指定初始地址并重新构建。保留 `/persona-api/` 末尾的斜杠，客户端会追加 `api/mobile/v1/…`。不要直接开放本机 Persona API 端口。

```powershell
.\gradlew.bat :app:assembleDebug "-PpersonaApiBaseUrl=https://workbench.knotcloud.me/persona-api/"
```

调试包输出到 `app/build/outputs/apk/debug/app-debug.apk`。Android 原生请求不共享浏览器或 Windows WebView 的 Cloudflare Access 登录态，设备令牌也不能替代网关认证。若移动接口返回登录页、重定向或拒绝访问，请先确认网关支持原生客户端认证。

使用默认地址在模拟器中联调时，在仓库根目录启动本机演示服务，打开 `http://127.0.0.1:5173/system`。

```powershell
npm.cmd run dev:mock
```

### 版本与 Release 签名

Gradle 参数 `-PappVersionName` 默认 `0.2.0`，`-PappVersionCode` 默认 `2`，必须是正整数。它们同时决定 APK 版本和 `BuildConfig.VERSION_NAME`、`BuildConfig.VERSION_CODE`。发布清单的版本名与版本号须和安装包一致。

由构建环境注入以下四个进程环境变量，全部非空时才启用 Release 签名。使用独立、安全的临时绝对路径放置签名文件，构建结束清理。不要打印口令，或将签名文件、口令、构建产物提交到仓库。

| 变量 | 用途 |
| --- | --- |
| `ANDROID_KEYSTORE_PATH` | 签名库文件路径 |
| `ANDROID_KEYSTORE_PASSWORD` | 签名库口令 |
| `ANDROID_KEY_ALIAS` | 密钥别名 |
| `ANDROID_KEY_PASSWORD` | 密钥口令 |

在 `apps/android/` 运行以下命令，生产基址必须保留 `/persona-api/`。缺少签名变量时仍可调试，Release 不回退到调试证书。正式构建请在干净的输出目录中执行，并核对签名证书指纹与批准的正式证书一致。

```powershell
.\gradlew.bat :app:assembleRelease "-PappVersionName=1.0.9" "-PappVersionCode=10009" "-PpersonaApiBaseUrl=https://workbench.knotcloud.me/persona-api/" --no-daemon
if ($LASTEXITCODE) { exit $LASTEXITCODE }
& "$env:ANDROID_HOME\build-tools\35.0.0\apksigner.bat" verify --verbose --print-certs app/build/outputs/apk/release/app-release.apk
```

签名成功后的仓库相对路径为 `apps/android/app/build/outputs/apk/release/app-release.apk`。未签名包、调试包和一次性测试签名包都不可用于正式分发。

## 跨端验收（P0-02）

1. 在 Web/PWA 和 Windows 客户端分别登录 `https://workbench.knotcloud.me`，打开「系统」`/system` →「外观与服务」→「移动设备」（可直达 `/system?tab=settings`，兼容 `/ai/settings`）。确认 Persona API 在线，在一端点击「生成五分钟配对码」。
2. 在连接同一环境的 Android 上打开 Today → Settings → 输入配对码连接，5 分钟内输入 12 位一次性配对码。在另一端刷新设备列表，确认新设备已出现。
3. 在工作台创建今日日程，在 Android 的 Today 核对同步结果。待访问令牌过期（15 分钟）后再次请求数据，确认会话自动刷新且无需重新配对。
4. 在 Chat 发送测试消息并确认收到服务端回复，点中央 `＋` → 随手记保存速记，在工作台核对记录。确认设备令牌不能调用工作台管理接口。
5. 在工作台撤销设备，确认 Android 后续请求和刷新均失效。在 Settings 断开设备，确认 Today 恢复演示模式。重新配对后也可从 Android 主动断开，刷新工作台设备列表确认撤销。

服务端合同由仓库根目录覆盖：

```bash
npm.cmd run contract:mobile
```

Android 改动不需要运行 Next.js 构建，但涉及 Mobile API 合同的改动必须同时通知 Application Agent。
