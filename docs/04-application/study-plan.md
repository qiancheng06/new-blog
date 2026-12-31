# 2028 考研计划与学期课表

## 接入入口

工作台前缀 W 为 `/api`，配对设备前缀 M 为 `/api/mobile/v1`。表中的路径接在前缀后。首次进入先请求 `GET /study/overview`，再并行读取日期区间与课表。日历和今日轴使用同一份学习块和课次投影，和已有 `GET /calendar` 结果按时间合并。学习占用不写入日历表，避免重复显示。

| 方法和路径 | 开放端 | 成功结果 |
| --- | --- | --- |
| GET /study/overview | W、M | 200 概览，唯一可初始化计划的读取 |
| PATCH /study/plan | W、M | 200 `{plan}` |
| POST /study/subjects | W、M | 201 `{subject}` |
| PATCH /study/subjects/:id | W、M | 200 `{subject}` |
| GET /study/outline?subjectId=s2 | W、M | 200 大纲树与进度 |
| POST /study/outline/nodes | W、M | 201 `{node}` |
| PATCH、DELETE /study/outline/nodes/:id | W、M | 200 `{node}` 或 `{id,deleted}` |
| PUT /study/subjects/:id/outline | W、M | 200 整科导入 |
| GET /study/blocks/:id | W、M | 200 `{block}` |
| GET /study/blocks | W、M | 200 `{blocks,courses,freeSlots}` |
| POST /study/blocks | W、M | 201 `{block}` |
| PATCH /study/blocks/:id | W、M | 200 `{block}`，包括打卡 |
| DELETE /study/blocks/:id | W、M | 200 `{id,deleted}`，无需请求体 |
| POST /study/schedule/generate | W、M | 200 预览或提交结果 |
| POST /study/blocks/:id/carryover | W、M | 200 原块 block 和可选新块 replacement |
| POST /study/carryover/reschedule | W、M | 200 批量顺延明细 |
| GET /study/maimemo/diagnosis | W、M | 200 [墨墨深度诊断](#墨墨深度诊断) |
| GET /study/maimemo | W、M | 200 [实时进度与昨日余词](mobile-api-v1.md#英语一与墨墨今日进度) |
| GET、PUT /study/vocab-plan | W、M | 200 [英语一自动词汇规划与结算](#英语一自动词汇规划与结算) |
| GET /study/timetable | W、M | 200 `{activeSemester,courses,overrides}`，这里的 courses 为规则 |
| PUT /study/timetable | 仅 W | 200 与 GET 相同，整体写入指定学期 |
| POST /study/timetable/overrides | 仅 W | 201 `{override}` |
| GET /reviews/daily | W、M | 200 既有复盘增加可选 studySummary |

W 使用既有网关和可信 Origin 限制。直连脚本仅在受保护的本机环境使用，省略 Origin 和 Authorization。携带设备凭据访问 W 返回 403。学习 PUT 预检对 W 课表、标准整科大纲路径及双端 `/study/vocab-plan` 开放，Tauri 可预检 M 整科大纲与 `/study/vocab-plan` 路径。M 在解析请求体前检查 [配对 Bearer](mobile-api-v1.md)，缺失、错误、过期、撤销均为 401，有效令牌加不可信 Origin 或尝试课表管理写入为 403。M 延用设备敏感字符串脱敏。学习及复盘路由不更新设备最近访问时间。

写入提交 `Content-Type: application/json` 对象，除整科大纲外最大 64 KiB。布尔值使用 JSON true/false，分钟、计数、周次、排序、年份为整数，日期是 `YYYY-MM-DD`，时分是 `HH:mm`，时间戳为带偏移的字符串。所有 ID 都按不透明字符串处理。下例将服务端生成的 UUID 缩为 p、s1、b 等，调用时使用实际响应值。示例均为模拟数据，按节独立说明。

## 上海学习日

学习日固定为 Asia/Shanghai 每日 03:00 至次日 03:00 前。2029-01-01 02:59:59.999 仍是 2028-12-31，03:00:00 起进入 2029-01-01 和新一周。W 和 M 的 GET /study/overview 始终返回 `{"dayCutoffHour":3,"currentStudyDate":"2028-12-31"}` 等字段，即使传 date 或 weekStart，currentStudyDate 也只表示请求当时的学习日。

- todayBlocks、周一至周日的周汇总、streakDays、弹性补学、学习上下文和复盘中的 studySummary 按归属日期。显式查询日直接使用。旧记录不批量改写，打卡不重新计算归属。自然日复盘的其他内容、原日历和课程时间不偏移，默认 todayCourses 取当前自然日，显式 date 取该自然日。
- 例如 POST /study/blocks 传 `{"subjectId":"s1","startsAt":"2029-01-01T02:30:00+08:00","endsAt":"2029-01-01T03:30:00+08:00"}`，响应 block 中 date 为 2028-12-31，dayOffset 为 1，时长 60 分钟，真实起止不变。改开始时间和顺延同理。按实际时刻检查相邻日期冲突，自动排程时间窗仍按自然时间，跨 03:00 时拆分空档并分别扣减配额。
- 墨墨今日进度快照、昨日余词、诊断缓存和预测起点都按当前学习日。已缓存的跨日进度标记 stale，跨 03:00 才返回的在途进度、诊断与规划请求返回 409 configuration_changed。

## 概览与统计

`GET /study/overview?date=2027-03-01&weekStart=2027-03-01`。date 默认当前学习日，weekStart 默认该日所在周周一。可独立传另一周的周一，影响周统计。日期按公历校验，学习接口年份范围 1900–9998。首次读取在同一立即事务内复查、创建计划与四科。重复读取不补种、不重置编辑。学校、专业、激活学期缺失时为 null。

```json
{
  "plan":{"id":"p","title":"2028 考研","examYear":2028,"examDate":"2027-12-18","targetSchool":null,"targetMajor":null,"stage":"foundation","dailyTargetMinutes":360,"createdAt":"2027-03-01T00:00:00.000Z","updatedAt":"2027-03-01T00:00:00.000Z"},
  "dayCutoffHour":3,"currentStudyDate":"2027-03-01",
  "daysUntilExam":292,
  "subjects":[
    {"id":"s1","planId":"p","key":"math1","activationState":"planned","totalNodes":3,"lectureDoneCount":0,"practiceDoneCount":0,"reviewDoneCount":0,"needsReviewCount":0,"weightedProgressPercent":0,"name":"数学一","color":"#4A6349","weeklyTargetMinutes":900,"preferredSlot":"morning","unitLabel":"讲","totalUnits":36,"completedUnits":0,"currentFocus":"","sortOrder":0,"archived":false,"updatedAt":"2027-03-01T00:00:00.000Z","weekScheduledMinutes":0,"weekDoneMinutes":0,"totalDoneMinutes":0},
    {"id":"s2","planId":"p","key":"english1","activationState":"active","totalNodes":3,"lectureDoneCount":0,"practiceDoneCount":0,"reviewDoneCount":0,"needsReviewCount":0,"weightedProgressPercent":0,"name":"英语一","color":"#3F6F8C","weeklyTargetMinutes":420,"preferredSlot":"afternoon","unitLabel":"单元","totalUnits":30,"completedUnits":0,"currentFocus":"","sortOrder":1,"archived":false,"updatedAt":"2027-03-01T00:00:00.000Z","weekScheduledMinutes":0,"weekDoneMinutes":0,"totalDoneMinutes":0},
    {"id":"s3","planId":"p","key":"politics","activationState":"planned","totalNodes":3,"lectureDoneCount":0,"practiceDoneCount":0,"reviewDoneCount":0,"needsReviewCount":0,"weightedProgressPercent":0,"name":"政治","color":"#A25E44","weeklyTargetMinutes":240,"preferredSlot":"evening","unitLabel":"章","totalUnits":20,"completedUnits":0,"currentFocus":"","sortOrder":2,"archived":false,"updatedAt":"2027-03-01T00:00:00.000Z","weekScheduledMinutes":0,"weekDoneMinutes":0,"totalDoneMinutes":0},
    {"id":"s4","planId":"p","key":"control_eng","activationState":"planned","totalNodes":3,"lectureDoneCount":0,"practiceDoneCount":0,"reviewDoneCount":0,"needsReviewCount":0,"weightedProgressPercent":0,"name":"控制工程","color":"#6F5B8E","weeklyTargetMinutes":720,"preferredSlot":"afternoon","unitLabel":"章","totalUnits":12,"completedUnits":0,"currentFocus":"","sortOrder":3,"archived":false,"updatedAt":"2027-03-01T00:00:00.000Z","weekScheduledMinutes":0,"weekDoneMinutes":0,"totalDoneMinutes":0}
  ],
  "activeSemester":null,"todayBlocks":[],"todayCourses":[],
  "weekSummary":{"weekStart":"2027-03-01","weekEnd":"2027-03-07","scheduledBlocks":0,"doneBlocks":0,"scheduledMinutes":0,"doneMinutes":0,"activeTargetMinutes":420},
  "streakDays":0,
  "carryover":{"windowDays":7,"unfinishedCount":0,"unfinishedMinutes":0,"blocks":[],"bySubject":[]},
  "vocabPlan":{"enabled":true,"phase":"1A_screening_and_start","currentStudyDate":"2027-03-01","mode":"unconfigured","headline":"尚未配置墨墨凭据，请先导入 OIDC refresh_token 或配置 API Key 以开启英语一自动规划。","dataStatus":"unconfigured","degraded":false,"autoCompletion":{"percent":0,"completed":false,"finishedWords":0,"totalPlannedWords":0,"remainingWords":0,"maimemoTotalWords":0,"maimemoFinishedWords":0,"trueNewCount":0,"trueNewCap":90,"studyMinutes":0,"estimatedRemainingMinutes":0},"tracks":[{"id":"foundation_3500","title":"高中 3500 快筛","recommendedWords":55,"recommendedMinutes":50,"status":"pending","detail":"配置墨墨后自动同步快筛进度","todayTotal":0,"completedWords":0,"knownCount":0,"trueNewCount":0,"cumulativeMastered":0,"lexiconTotal":3674},{"id":"exam_core","title":"考研核心词","recommendedWords":35,"recommendedMinutes":53,"status":"pending","detail":"配置墨墨后按真生词配额自动推进","todayTotal":0,"completedWords":0,"knownCount":0,"trueNewCount":0,"cumulativeMastered":0,"lexiconTotal":2470},{"id":"anti_forgetting_review","title":"抗遗忘复习","recommendedWords":0,"recommendedMinutes":20,"status":"pending","detail":"配置墨墨后自动拉取到期复习量"},{"id":"cognate_wrapup","title":"同根词与薄弱词收尾","recommendedWords":0,"recommendedMinutes":10,"status":"pending","detail":"每晚 01:00 前预留 10 分钟回忆薄弱词"}],"lexiconBreakdown":{"highschool3500":{"lexiconTotal":3674,"todayTotal":0,"todayFinished":0,"todayKnown":0,"todayTrueNew":0,"cumulativeMastered":0},"kaoyanCore":{"lexiconTotal":2470,"todayTotal":0,"todayFinished":0,"todayKnown":0,"todayTrueNew":0,"cumulativeMastered":0},"extended":{"todayTotal":0,"todayFinished":0}},"riskBanner":null,"checkedInToday":false,"checkedInDays":0},
  "maimemo":{"carryover":{"yesterdayDate":null,"yesterdayFinished":0,"yesterdayTotal":0,"yesterdayRemaining":0,"recentUnfinishedDays":0,"recentRemainingTotal":0}}
}
```

- `daysUntilExam` 为初试日减查询日的自然日差，考后为负。`streakDays` 从查询日回溯连续学习日天数，合并当日至少一个 `done` 学习块与墨墨自动打卡日（当日达标或有效学习 ≥15 分钟，启用词汇规划时生效），按上海 03:00 学习日去重，当天无记录则为 0。`overview.vocabPlan` 仅读本地 SQLite 与内存缓存，绝不发起上游请求。
- 归属日期取学习块的 date。`scheduledBlocks`、`scheduledMinutes` 和 `weekScheduledMinutes` 包括 `scheduled` 与 `done`。`doneBlocks` 统计本周 `done` 静态学习块数；各科 `weekDoneMinutes` 已按上海 03:00 学习日合并墨墨有效学习分钟与手工 `done` 块（英语一同日取 `max(当日手工done块分钟, 墨墨学习分钟)`，绝不双计）；`weekSummary.doneMinutes` **严格等于本响应 `subjects[]` 各科 `weekDoneMinutes` 之和**（例如无已完成静态块而 `english1` 墨墨完成 65 分钟、其余科目为 0 时，`weekSummary.doneMinutes` 为 `65`）。`weekSummary.activeTargetMinutes` 为本响应中未归档且 `activationState === "active"` 的各科 `weeklyTargetMinutes` 之和（默认仅 `english1` 激活时为 `420`，其余 `planned`/`completed`/已归档科目不计入）。`totalDoneMinutes` 是全计划该科所有 `done` 与按日去重墨墨有效分钟的累计时长。计数按块相加，显式允许重叠也各计一次。
- skipped 保留在明细中，不占时间、不计目标、不计完成。归档科目保留在概览和历史统计，停止自动分配。科目按 sortOrder 升序、同序按创建顺序排列。周为周一到周日，todayBlocks 和 todayCourses 使用下文区间中的相同对象。

## 修改目标与科目

### 共享阶段导航

`study_plans.stage_schedule` 是可空 JSON 文本，旧库启动时补列。空配置按已有 `stage` 返回基础、强化、冲刺，不预设日期。概览和计划写回的 `plan` 另含 `stages`、当前 `stageId` 与 `autoStage`。示例保留旧字段以说明兼容格式。

- 编辑时 PATCH 提交完整有序 `stages` 和 `autoStage`。1–24 项，每项含唯一稳定 `id`（1–64 个英文字母、数字、下划线或连字符）、`name`（去首尾空白后 1–24 字符）及可省略的 `startDate`（YYYY-MM-DD）。有日期的节点严格递增。删除当前项时优先选原位置，越界取末项。
- 有日期且启用自动定位时，读取按上海 03:00 切日的实际学习日，定位到最近已到达的开始日期，首个日期之前选第一项。空日期不触发跳转。浏览其他日历日期不会改变定位。
- PATCH 单独提交 `stageId` 或旧 `stage` 即手动选择，暂停自动定位，直到再次勾选。旧枚举按同名 ID 匹配，已删除则按原序号就近选择。自定义 ID 按序号映射到旧枚举，第三项起映射为 sprint。新客户端连接旧服务时只提供旧三阶段。
- 双端刷新计划取得共同状态。只改变阶段位置，不推断完成度，不修改科目激活、学习块或词汇节奏。

`PATCH /study/plan` 至少传一项。学校和专业为 1–80 字符或 null，stage 取 foundation、reinforcement、sprint，dailyTargetMinutes 为 0–1440。更改初试日期不改变届别。

```json
{"targetSchool":null,"targetMajor":null,"examDate":"2027-12-19","stage":"reinforcement","dailyTargetMinutes":300}
```

```json
{"plan":{"id":"p","title":"2028 考研","examYear":2028,"examDate":"2027-12-19","targetSchool":null,"targetMajor":null,"stage":"reinforcement","dailyTargetMinutes":300,"createdAt":"2027-03-01T00:00:00.000Z","updatedAt":"2027-03-01T00:01:00.000Z"}}
```

`POST /study/subjects` 最少传 key、name。key 在计划内唯一，匹配 `^[a-z][a-z0-9_]{0,39}$`，name 为 1–80 字符。其余默认值见新增响应，sortOrder 默认为已有科目数。

```json
{"key":"reading","activationState":"active","totalNodes":0,"lectureDoneCount":0,"practiceDoneCount":0,"reviewDoneCount":0,"needsReviewCount":0,"weightedProgressPercent":0,"name":"阅读"}
```

```json
{"subject":{"id":"s5","planId":"p","key":"reading","activationState":"active","totalNodes":0,"lectureDoneCount":0,"practiceDoneCount":0,"reviewDoneCount":0,"needsReviewCount":0,"weightedProgressPercent":0,"name":"阅读","color":"#4A6349","weeklyTargetMinutes":0,"preferredSlot":"morning","unitLabel":"章","totalUnits":1,"completedUnits":0,"currentFocus":"","sortOrder":4,"archived":false,"updatedAt":"2027-03-01T00:02:00.000Z"}}
```

`PATCH /study/subjects/s5` 至少传一个可写字段。新增和修改都可传 key、name、六位十六进制色值（含 #）、weeklyTargetMinutes 0–10080、preferredSlot（morning、afternoon、evening）、unitLabel 1–16 字符、totalUnits 1–1000000、completedUnits 0–totalUnits、currentFocus 最长 300 字符、sortOrder 0–1000000 和 archived 布尔值。写响应不含概览的三个统计字段。

```json
{"weeklyTargetMinutes":90,"preferredSlot":"afternoon","totalUnits":12,"completedUnits":2,"currentFocus":"第二章"}
```

```json
{"subject":{"id":"s5","planId":"p","key":"reading","activationState":"active","totalNodes":0,"lectureDoneCount":0,"practiceDoneCount":0,"reviewDoneCount":0,"needsReviewCount":0,"weightedProgressPercent":0,"name":"阅读","color":"#4A6349","weeklyTargetMinutes":90,"preferredSlot":"afternoon","unitLabel":"章","totalUnits":12,"completedUnits":2,"currentFocus":"第二章","sortOrder":4,"archived":false,"updatedAt":"2027-03-01T00:03:00.000Z"}}
```

## 科目聚焦与三步大纲

3 月前的默认阶段只启动英语一。新计划和首次升级的内置科目按下表初始化。旧别名要求 key 和名称同时符合，避免误判自定义科目。

| key | 兼容的旧 key 和名称 | activationState | 默认一级节点，按顺序 |
| --- | --- | --- | --- |
| english1 | english、english_1、english_one 配英语一 | active | 词汇双轨（墨墨联动）、语法与长难句、真题阅读与写作 |
| math1 | math、math_1、math_one 配数一或数学一 | planned | 基础阶段、强化刷题、真题冲刺 |
| politics | political 配政治 | planned | 基础阶段、强化刷题、真题冲刺 |
| control_eng | control、control_engineering 配控制工程 | planned | 基础阶段、强化刷题、真题冲刺 |

自定义科目默认 active、空树。POST 科目可指定 activationState，PATCH 如 `{"activationState":"completed"}`。可随时在 active（进行中）、planned（待启动）、completed（已完成）间切换，可同时启动多科或全部暂停。界面可折叠待启动科目。归档独立，只有未归档且 active 的科目参与新自动分配和进度提醒。状态变化不改已有块、累计时长、单位或大纲，不按日期自动切换。首次迁移只为新列和新表设置默认值，重复启动及读取不覆盖选择、不回填空树。默认 `english1` 根级节点「词汇双轨（墨墨联动）」在大纲 API 中自动标注 `autoTrackedBy:"maimemo"` 并附 `autoProgress` 供自动进度条使用，其进度由墨墨自动打卡推进且不覆写手工勾选记录；非词汇节点（如「语法与长难句」「真题阅读与写作」）及其他科目 `autoTrackedBy:null`，继续使用原三步手动勾选。

概览 subjects[] 和写科目返回的 subject 都直接附带 activationState 和六个整数。totalNodes 统计全部节点，模块和章节各自独立，只计一次，不把子级进度回加给父级。lectureDoneCount、practiceDoneCount、reviewDoneCount 分别为听课、练习、复习勾选数。weightedProgressPercent 为三项之和乘 100 除以 (3 × totalNodes)，四舍五入至整数，空树为 0。needsReviewCount 单列薄弱数，复习完成不会自动取消薄弱。旧 completedUnits、incrementUnits 可继续使用，不映射到具体节点。

### 读取与单节点写入

`GET /study/outline?subjectId=s2` 返回树 nodes、同口径 progress 和薄弱节点平铺数组 needsReview。根节点有 children 数组，子节点、薄弱项及单节点响应没有 children。每层与薄弱列表分别按 sortOrder、id 升序。

```json
{
  "subjectId":"s2","activationState":"active",
  "nodes":[{"id":"m","subjectId":"s2","parentId":null,"title":"模拟单元","sortOrder":0,"lectureDone":false,"practiceDone":false,"reviewDone":false,"needsReview":false,"notes":null,"source":"user","sourceAuthor":null,"createdAt":"2027-01-01T00:00:00.000Z","updatedAt":"2027-01-01T00:00:00.000Z","autoTrackedBy":null,"autoProgress":null,"children":[
    {"id":"n","subjectId":"s2","parentId":"m","title":"模拟章节","sortOrder":1,"lectureDone":true,"practiceDone":false,"reviewDone":false,"needsReview":true,"notes":null,"source":"user","sourceAuthor":null,"createdAt":"2027-01-01T00:00:00.000Z","updatedAt":"2027-01-01T00:00:00.000Z","autoTrackedBy":null,"autoProgress":null}
  ]}],
  "progress":{"totalNodes":2,"lectureDoneCount":1,"practiceDoneCount":0,"reviewDoneCount":0,"needsReviewCount":1,"weightedProgressPercent":17},
  "needsReview":[{"id":"n","subjectId":"s2","parentId":"m","title":"模拟章节","sortOrder":1,"lectureDone":true,"practiceDone":false,"reviewDone":false,"needsReview":true,"notes":null,"source":"user","sourceAuthor":null,"createdAt":"2027-01-01T00:00:00.000Z","updatedAt":"2027-01-01T00:00:00.000Z","autoTrackedBy":null,"autoProgress":null}]
}
```

`POST /study/outline/nodes` 最少传 `{"subjectId":"s2","title":"模拟单元"}`。新增章节可传 `{"subjectId":"s2","id":"n","parentId":"m","title":"模拟章节"}`。id 可省略自动生成，显式节点 ID 为 1–80 位英文字母、数字、下划线或连字符，全库唯一。parentId 为同科一级节点 ID，默认 null。新节点 sortOrder 默认插入前树中已有数量，四个开关默认 false，notes 默认 null。示例 201 响应如下。

```json
{"node":{"id":"n","subjectId":"s2","parentId":"m","title":"模拟章节","sortOrder":1,"lectureDone":false,"practiceDone":false,"reviewDone":false,"needsReview":false,"notes":null,"source":"user","sourceAuthor":null,"createdAt":"2027-01-01T00:00:00.000Z","updatedAt":"2027-01-01T00:00:00.000Z"}}
```

`PATCH /study/outline/nodes/n` 例如 `{"lectureDone":true,"needsReview":true}`，200 返回上述 {node} 更新值。新增和修改支持 title（去首尾空白后 1–120 字符，无控制字符）、notes（null 或最多 500 字符的字符串，无 NUL）、sortOrder（整数 0–1000000）和四个独立布尔字段 lectureDone、practiceDone、reviewDone、needsReview。PATCH 至少传一项，不改挂接。source 为 default、user 或 bot，sourceAuthor 为 Bot 名字符串或 null，时间为 UTC ISO 字符串。打卡和纯开关 PATCH 保留来源，修改内容或排序标为 user。客户端传来源、时间或其他未知字段返回 400。

`DELETE /study/outline/nodes/n` 无请求体，200 返回 `{"id":"n","deleted":true}`。有子级时 409，先删章节或整科替换。删除解除学习块两项绑定，保留块与历史。

### 整科导入

`PUT /study/subjects/s2/outline` 请求为扁平数组，示例对应上面的 GET，普通用户 200 返回与 GET 相同的结构。请求体最大 1 MiB。

```json
{"mode":"replace","activationState":"active","preserveProgress":true,"nodes":[{"id":"m","title":"模拟单元"},{"id":"n","parentId":"m","title":"模拟章节","lectureDone":true,"needsReview":true}]}
```

- mode 和 nodes 必填。单次及最终每科最多 200 节点，最多两层。节点同新增字段但不传 subjectId，同科已有 ID 可省略 title 和 parentId 沿用原值，显式 null 可移到根层。可先传子级再传父级。activationState 可选，和大纲一起提交。失败连同私有 Event、绑定、激活态全部回滚。
- merge 最小请求 `{"mode":"merge","nodes":[]}`。仅更新命中项，未传字段和其他节点不变。显式新 ID 新增，无 ID 按同一父级唯一标题匹配。replace 只保留传入节点，空数组有意清空。导入项按本次身份记录来源。建议保存稳定 ID。
- preserveProgress 默认 true。同科稳定 ID 优先，改名仍保留。replace 中没有命中 ID 时，先匹配根，再在对应旧父级内按去首尾空白后的完全相同标题匹配。排除已被稳定 ID 占用的节点。剩余候选或对应输入有歧义返回 409，请提供原 ID。跨模块同名不互借。匹配成功沿用未传备注和排序，四个开关按逻辑或保留，匹配换 ID 同步迁移块绑定。无匹配且未再提交的旧节点删除并解除绑定。改名又换 ID 时无法推断对应关系。
- 普通用户可传 false。replace 只按 ID 保留绑定，省略的开关重置为 false。merge 可覆盖指定开关。单独取消勾选也可用 PATCH。跨科 ID 冲突或重复 ID 返回 409，缺少目标科目或节点 404，父级不存在、跨科挂接、循环、超深、超量、非法类型等 400。

### 考研规划师 Bot

专用 `PUT /api/bot/study/subjects/s2/outline` 和带 Authorization 的标准 W PUT 只接受无 Origin 且恰好一个有效的 `Authorization: Bearer <token>`。无效时 403 `{"error":"bot_forbidden"}`，不降级为用户。复用[项目进展身份](management.md)的 PROJECT_PROGRESS_BOT_TOKEN、PROJECT_PROGRESS_BOT_NAME（缺省 Bot）或 PROJECT_PROGRESS_BOTS 名册，配置名册后替代单令牌。可另设独立 STUDY_PLANNER_BOT_TOKEN（32–4096 位可见 ASCII，无空格，绑定“考研规划师”），仅授权这两条 PUT，不能读取或写项目进展。各凭据独立保管，不放 URL、请求体或客户端。设备令牌无法作为 Bot 凭据。

请求同整科导入，允许 replace、merge 和 activationState，preserveProgress 只能省略或传 true。服务端绑定 source=bot 和 sourceAuthor，200 仅返回 `{"subjectId":"s2","updated":true}`。禁止伪造来源。写入追加私有审计，认证头不进入审计。

### 绑定打卡

创建或修改学习块可附 `{"outlineNodeId":"n","outlineStep":"practice"}`。outlineNodeId 为同科节点 ID，outlineStep 取 lecture、practice 或 review。合并 PATCH 后需同时有值或同时为 null，解绑传 `{"outlineNodeId":null,"outlineStep":null}`，孤立、跨科或无效绑定返回 400。详情 `GET /study/blocks/b` 与写入同为 {block}，区间、概览、顺延和排程响应也返回这两项，未绑定为 null。顺延新块继承绑定。

`PATCH /study/blocks/b` 传 `{"status":"completed"}` 与 `{"status":"done"}` 等效。新建也接受两者，统一存储和返回 done。创建已完成块、从非完成切换至完成或补勾时，在同一事务只勾绑定步骤，不需 incrementUnits。重复 done 或仅修改已完成块的绑定不会再次打卡。重开、跳过、删除块不撤销节点勾选，可在节点 PATCH 纠正。

## 时间盒、课次与空档

`GET /study/blocks?startDate=2027-03-01&endDate=2027-03-01&dayStart=08:00&dayEnd=12:00`。区间含首尾，最多 400 日。startDate 默认当前学习日，endDate 默认 startDate。时间窗默认 08:00–22:30，必须同日递增，仅限制空档和自动排程。请求整周传周一到周日。未导入课表时 courses 为空数组。

```json
{
  "blocks":[{"id":"b","planId":"p","subjectId":"s1","title":"数学一","date":"2027-03-01","startsAt":"2027-03-01T08:00:00+08:00","endsAt":"2027-03-01T09:00:00+08:00","durationMinutes":60,"status":"scheduled","notes":"","source":"manual","outlineNodeId":null,"outlineStep":null,"dayOffset":0,"completedAt":null,"createdAt":"2027-03-01T00:05:00.000Z","updatedAt":"2027-03-01T00:05:00.000Z"}],
  "courses":[{"occurrenceId":"demo:2027-03-01","courseId":"demo","name":"示例课程","teacher":"","location":"示例教室","date":"2027-03-01","startsAt":"2027-03-01T10:00:00+08:00","endsAt":"2027-03-01T11:40:00+08:00","weekNumber":1,"overridden":false,"color":"#4A6349"}],
  "freeSlots":[
    {"date":"2027-03-01","startsAt":"2027-03-01T09:15:00+08:00","endsAt":"2027-03-01T10:00:00+08:00","durationMinutes":45},
    {"date":"2027-03-01","startsAt":"2027-03-01T11:40:00+08:00","endsAt":"2027-03-01T12:00:00+08:00","durationMinutes":20}
  ]
}
```

空档按半开区间计算，裁剪窗口并合并相邻或重叠占用。扣除投影课程、所有相交且未删除的定时日历事件（含跨日及已完成，不含全天）、非 skipped 学习块及其前后各 15 分钟、午休 12:00–13:30、晚餐 18:00–19:00。非整分钟占用向外取整。空档不足 60 分钟仍展示。

`POST /study/blocks` 最小请求和 201 响应如下。时间戳用带偏移 RFC3339，支持 Z，精确到整分钟。服务端按真实瞬间转换到 Asia/Shanghai，最晚结束于次日 00:00，结束晚于开始。新建或改时自动计算 durationMinutes，传入时须与实际差值相同。已有块仅打卡等不改时操作保留原计划分钟。date 可省略，也可传开始自然日或已经算好的学习日。新建或移动开始时间时由服务端计算 date 和 dayOffset，不重复减一天。手动块不受自动时长或作息限制。title 默认科目名，最长 80 字符，notes 最长 1000 字符，status 默认 scheduled，也可为 done 或 skipped。source 由服务端决定，只可能为 manual 或 auto。

```json
{"subjectId":"s1","date":"2027-03-01","startsAt":"2027-03-01T08:00:00+08:00","endsAt":"2027-03-01T09:00:00+08:00"}
```

```json
{"block":{"id":"b","planId":"p","subjectId":"s1","title":"数学一","date":"2027-03-01","startsAt":"2027-03-01T08:00:00+08:00","endsAt":"2027-03-01T09:00:00+08:00","durationMinutes":60,"status":"scheduled","notes":"","source":"manual","outlineNodeId":null,"outlineStep":null,"dayOffset":0,"completedAt":null,"createdAt":"2027-03-01T00:05:00.000Z","updatedAt":"2027-03-01T00:05:00.000Z"}}
```

`PATCH /study/blocks/b` 传部分字段。创建、改时段或从 skipped 恢复占用时，检查课程、定时事件及其他非 skipped 学习块，排除自身。首尾相接允许。冲突默认返回 409，type 取 course、calendar、block，id 对应 occurrenceId、日历事件 ID、学习块 ID。仅在请求显式带 `"allowOverlap":true` 时跳过冲突检查。此选项不绕过其他校验。冲突不返回标题、备注、教师或地点。

```json
{"error":"study block overlaps existing time","conflicts":[{"type":"course","id":"demo:2027-03-01","startsAt":"2027-03-01T10:00:00+08:00","endsAt":"2027-03-01T11:40:00+08:00"}]}
```

打卡最少传 `{"status":"done"}`。新增或切换到 done 可带 incrementUnits，必须为 1–100 的整数，累计不能超过 totalUnits。块、进度和私有审计同事务，失败全部回滚。

```json
{"status":"done","incrementUnits":1}
```

```json
{"block":{"id":"b","planId":"p","subjectId":"s1","title":"数学一","date":"2027-03-01","startsAt":"2027-03-01T08:00:00+08:00","endsAt":"2027-03-01T09:00:00+08:00","durationMinutes":60,"status":"done","notes":"","source":"manual","outlineNodeId":null,"outlineStep":null,"dayOffset":0,"completedAt":"2027-03-01T01:00:00.000Z","createdAt":"2027-03-01T00:05:00.000Z","updatedAt":"2027-03-01T01:00:00.000Z"}}
```

重复 done 保留完成时间，不补记或重复加单位。改回 scheduled 或 skipped 清空 completedAt。重开和删除都移除该块的完成时长，不扣已计入的单位。曾记过单位的块不能更换科目，再次完成也不加单位。需纠正单位时单独 PATCH 科目。新建或改绑只接受当前计划未归档的科目。打卡后刷新概览取得进度。`DELETE /study/blocks/b` 返回 `{"id":"b","deleted":true}`。

## 排程预览和提交

`POST /study/schedule/generate` 最少传 `{}`。日期和窗口默认值与区间读取相同。dryRun 默认 true，replaceAuto 默认 false。以下独立示例从已全部启动且未排过块的四科开始，窗口只有一小时。

```json
{"startDate":"2027-03-01","endDate":"2027-03-01","dayStart":"08:00","dayEnd":"09:00","dryRun":true,"replaceAuto":false}
```

```json
{
  "dryRun":true,"replaceAuto":false,"startDate":"2027-03-01","endDate":"2027-03-01","dayStart":"08:00","dayEnd":"09:00",
  "replacedIds":[],
  "blocks":[{"id":null,"planId":"p","subjectId":"s1","title":"数学一","date":"2027-03-01","startsAt":"2027-03-01T08:00:00+08:00","endsAt":"2027-03-01T09:00:00+08:00","durationMinutes":60,"status":"scheduled","notes":"","source":"auto","outlineNodeId":null,"outlineStep":null,"dayOffset":0,"completedAt":null,"createdAt":null,"updatedAt":null}],
  "generatedMinutes":60,
  "weeks":[{"weekStart":"2027-03-01","bySubject":[{"subjectId":"s1","remainingMinutes":840},{"subjectId":"s2","remainingMinutes":420},{"subjectId":"s3","remainingMinutes":240},{"subjectId":"s4","remainingMinutes":720}]}]
}
```

确认时将同一请求中的 dryRun 改成 false。服务端在立即事务内重新读取占用、计算并落库。预览不预留资源，中间有修改时以提交结果为准。两次响应都只返回拟新增或实际新增的块，按开始时间排序。提交时 dryRun 为 false，块的 id、createdAt、updatedAt 为实际字符串。generatedMinutes 仅合计新增分钟。replacedIds 列出拟移除或已移除的块，开启替换且窗口太窄时可能只删除而没有新增。

- 只替换指定日期范围内未绑定节点的 auto 且 scheduled 的块。manual、done、skipped 及日期范围外的块均保留。时间窗只约束新排班，替换按日期执行。
- 每周单独从未归档且 active 科目的目标中扣除该学习周所有保留占用，包括请求区间外的任务。每天也扣除该日已占用的学习时长。同日优先覆盖可用的偏好时段，其次按较大的剩余缺口、科目顺序分配，无法匹配时使用其他空档。12 点前为上午，12 至 18 点为下午，此后为晚上。
- 每块 60–120 分钟，两学习块间至少留 15 分钟，不跨餐休、课程或定时事件。日目标、周目标或空档不足 60 分钟时保留缺口。weeks 每周列出排完后各有效科目的非负剩余分钟。缺口不跨周结转。预览不写表、不追加 Event。

## 课表管理和读取

`GET /study/timetable` 未导入时返回 `{"activeSemester":null,"courses":[],"overrides":[]}`。仅 W 的 `PUT /api/study/timetable` 由工作台管理端或本机脚本整体写入。以下请求可直接用于空测试库。

```json
{
  "semester":{"id":"spring","name":"示例学期","startDate":"2027-03-01","totalWeeks":16,
    "periodTimes":[{"period":1,"startTime":"10:00","endTime":"10:45"},{"period":2,"startTime":"10:55","endTime":"11:40"}]},
  "courses":[{"id":"demo","name":"示例课程","location":"示例教室","dayOfWeek":1,"startPeriod":1,"endPeriod":2,"startWeek":1,"endWeek":16,"weekParity":"odd"}]
}
```

200 响应和 GET 返回相同结构，activeSemester 和概览使用同一结构。

```json
{
  "activeSemester":{"id":"spring","name":"示例学期","startDate":"2027-03-01","totalWeeks":16,"isActive":true,
    "periodTimes":[{"period":1,"startTime":"10:00","endTime":"10:45"},{"period":2,"startTime":"10:55","endTime":"11:40"}],
    "createdAt":"2027-02-28T00:00:00.000Z","updatedAt":"2027-02-28T00:00:00.000Z"},
  "courses":[{"id":"demo","semesterId":"spring","name":"示例课程","teacher":"","location":"示例教室","dayOfWeek":1,
    "startPeriod":1,"endPeriod":2,"startTime":"10:00","endTime":"11:40","startWeek":1,"endWeek":16,"weekParity":"odd","weeks":null,"color":"#4A6349"}],
  "overrides":[]
}
```

- 必填 semester、courses。学期 name 必填，startDate 为第 1 周周一，totalWeeks 默认 16，可取 1–52。学期 ID 省略且首日与激活学期相同时复用当前学期，否则新建。指定 ID 可新建或重写该学期。仅此学期激活，其他学期保留。**重写会替换该学期全部课程并清除其原覆盖**，需要保留的覆盖请使用稳定课程 ID 重新登记。空 courses 明确清空。无效批次全量回滚。
- 可传的学期和课程 ID 为 1–64 个英文字母、数字、下划线或连字符。未传课程 ID 时生成新 ID，课程 ID 全库唯一。单批最多 200 门。学期和课程名均为 1–80 字符，teacher 和 location 最长 120 字符，默认空字符串。color 默认 #4A6349。
- periodTimes 默认空数组，节次 1–32，不重复，按节次时间递增且不重叠。每门课必须给起止节次或起止时间。节次含两端且中间各节都要有定义，显式时间同时出现时必须一致。直接给时间时返回的两个节次可为 null。
- dayOfWeek 从周一 1 至周日 7。startWeek、endWeek 默认 1 和总周数，含两端。weekParity 为 all（默认）、odd 或 even。非空且不重复的 weeks 整数数组覆盖范围与单双周判断，所有周数须在学期内。下例显式选第 2、4 周周日。

```json
{"semester":{"name":"示例学期","startDate":"2027-03-01"},"courses":[{"id":"lab","name":"示例实验","dayOfWeek":7,"startTime":"14:00","endTime":"15:30","weeks":[2,4]}]}
```

仅 W 的 `POST /api/study/timetable/overrides` 以当前学期 courseId 和原始 date 为唯一键。date 必须对应真实规则实例。同一原课重复提交会更新原覆盖，返回 201。reason 可省略，最长 300 字符。

停课请求和响应如下，cancel 不可传新地点或时间。

```json
{"courseId":"demo","date":"2027-03-15","action":"cancel","reason":"示例停课"}
```

```json
{"override":{"id":"o1","courseId":"demo","date":"2027-03-15","action":"cancel","newDate":null,"newStartTime":null,"newEndTime":null,"newLocation":null,"reason":"示例停课"}}
```

调课必填新日期和起止时间。newLocation 省略时沿用原地点。调入日期可跨周或超出原学期，仍只投影激活学期的课程。实例的 occurrenceId 为课程 ID 加冒号和原始日期，weekNumber 保留原周次。投影先执行停调课再按实际日期筛选，因此原日不残留，移入日只出现一次。

```json
{"courseId":"demo","date":"2027-03-01","action":"reschedule","newDate":"2027-03-09","newStartTime":"14:00","newEndTime":"15:40","newLocation":"示例新教室"}
```

```json
{"override":{"id":"o2","courseId":"demo","date":"2027-03-01","action":"reschedule","newDate":"2027-03-09","newStartTime":"14:00","newEndTime":"15:40","newLocation":"示例新教室","reason":""}}
```

## 弹性补学

`GET /study/overview?date=YYYY-MM-DD` 的 carryover 包含 windowDays=7、unfinishedCount、unfinishedMinutes、blocks 和 bySubject。只计查询日前七个学习日（含第七日、不含查询日）归属的 scheduled 块，按日期倒序、开始时间升序。块返回 id、date、subjectId、subjectName、title、startsAt、endsAt、dayOffset、durationMinutes、status、outlineNodeId、outlineStep、notes（空为 null）。bySubject 按 subjectId 和 subjectName 汇总数量与计划分钟。空队列返回两个 0 和两个空数组。

单条 POST 传 `{"action":"complete"}` 补勾并记录 completedAt，按原日累计完成分钟，不额外增加科目单位。传 `{"action":"dismiss"}` 跳过并追加备注。传 `{"action":"reschedule","targetDate":"2026-12-25"}` 保留科目、标题和计划分钟，新建 manual 块并跳过原块，两边备注记录来源或去向。返回 `{block}`，顺延另含 replacement。实际写入要求原块仍为 scheduled、归属日早于当地今天且实际已结束。重复处理或未过期返回 409，缺失为 404。

targetDate 默认当前学习日，手动指定时段则默认按开始时间归属，不能早于当前学习日。凌晨自动顺延在当前自然日剩余的 00:00–03:00 窗口找空档。可成对指定 startsAt 和 endsAt，按普通块校验实际时长、课表、定时日历和学习块冲突。其他情况省略时从 09:30–23:30 尚未过去的空档中选第一个足够长的时段，沿用用餐和学习块间隔规则。参数非法为 400，冲突或无空档为 409，原块不变。

批量 POST 传 `{}` 默认处理今天之前七日队列，或传 `{"targetDate":"2026-12-25","blockIds":["b1","b2"]}` 按指定顺序去重处理。立即事务内逐项分配，返回 targetDate、rescheduledCount、unplacedCount、rescheduled（每项含 block、replacement）、unplaced（每项含 id、reason）。未放入项保留原状态，异常回滚。所有操作均保留历史。

## 只读复盘与 Companion

`GET /reviews/daily?date=2027-03-01` 保留原分页与可见性规则。没有计划时省略 studySummary。查询日的计划目标和阶段使用当前设置，时长按块日期计算，bySubject 只列当日有非 skipped 块的科目，名称沿用复盘安全过滤。

```json
{
  "date":"2027-03-01","timeZone":"Asia/Shanghai",
  "captures":{"items":[],"total":0,"limit":20,"offset":0},
  "dailySummary":null,"pendingProposals":{"items":[],"total":0,"limit":20,"offset":0},
  "studySummary":{"daysUntilExam":292,"stage":"foundation","scheduledBlocks":1,"doneBlocks":1,"doneMinutes":60,"targetMinutes":360,
    "carryover":{"unfinishedCount":0,"unfinishedMinutes":0,"yesterdayRemaining":0},
    "bySubject":[{"subjectId":"s1","name":"数学一","scheduledBlocks":1,"doneBlocks":1,"scheduledMinutes":60,"doneMinutes":60}]}
}
```

复盘 studySummary.carryover 按复盘日期统计前七日未完成块数、分钟和前一学习日余词。Companion 默认对话不注入学习信息。按需工具 get_workspace_status 的 study 和 all 范围只读本地进度，补学摘要使用当地今天和当前墨墨学习日，不附历史块备注，不创建计划，不请求上游。

## 错误与验收

错误体一般为 `{"error":"invalid study request"}` 这样的对象。客户端按 HTTP 状态和可选 conflicts 数组处理，不依赖文案。输入字段、日期、节次、单位和归属校验失败返回 400。未知块、科目或非激活课程返回 404。未初始化就修改计划、科目、时间盒或请求生成返回 409（`{"error":"open study overview first"}`）。重复科目 key、改绑已计入单位的块和时段冲突也返回 409。内容过大为 413，错误媒体类型为 415。认证与来源错误见接入入口。

离线验证使用 `npm.cmd run contract:api`、`npm.cmd run contract:mobile` 和 `npm.cmd run contract:db-schema`。测试只使用临时 SQLite、模拟输入和回环服务。

## 墨墨深度诊断

按[墨墨深度诊断 Skill](skills/maimemo-study-diagnosis/SKILL.md)计算。Web 使用 `GET /api/study/maimemo/diagnosis`，Mobile 使用 `GET /api/mobile/v1/study/maimemo/diagnosis`。均支持 `?refresh=1`，返回 `Cache-Control: no-store`。Web 沿用网关和来源限制，携带设备凭据返回 403。Mobile 先验配对 Bearer，缺失、错误、过期或撤销均返回 401 `{"error":"valid mobile bearer token is required"}`。来源不允许返回 403。诊断不写学习计划或聊天事件，不修改墨墨数据。

### 响应与降级

以下为完整的 HTTP 200 示例。asOf 为 UTC 采样时间。

```json
{
  "configured": true,
  "status": "ok",
  "cached": false,
  "stale": false,
  "errorMessage": null,
  "asOf": "2026-12-24T12:00:00.000Z",
  "partial": false,
  "summary": {"finished":0,"total":2,"studyMinutes":2,"newCount":2,"reviewCount":0,"unstartedCount":1,"inProgressCount":1,"trueNewCount":1,"knownRate":0,"trueNewDensity":1},
  "batches": [{"addedAt":"2026-12-24T08:00:00.000Z","total":2,"finished":0,"wellFamiliar":0,"familiar":0,"vague":1,"forget":0,"unstarted":1,"knownRate":0,"trueNewDensity":1,"kind":"high_density"}],
  "forecast": {"next3Days":[{"date":"2026-12-25","due":2},
    {"date":"2026-12-26","due":0},
    {"date":"2026-12-27","due":0}],"next3dTotal":2,"next7dTotal":2,"stickingCount":1,"riskLevel":"safe"},
  "cognateClusters": [["generate","generation"]],
  "recommendations": [{"code":"cap","level":"info","title":"按真生词控量","detail":"两轨合计每天以模糊和忘记 80–100 词为上限，达到上限就停新。"},
    {"code":"screen","level":"info","title":"熟词筛选","detail":"每天限时 45–60 分钟，熟词快速标记太简单或认识。筛选时每分钟 3–4 词不能外推到密集批次。"},
    {"code":"dense","level":"info","title":"密集轨轻量首轮","detail":"纯生词每词 1–2.5 分钟属常见节奏。每天 60 分钟、30–50 新词，首轮每词 40–60 秒，只记发音和一个核心考义，拼写与偏义留给复习。"},
    {"code":"sleep","level":"info","title":"守住就寝时间","detail":"按作息截止，最后 10 分钟回忆薄弱词，未开始的词移到明天。"}],
  "lexiconBreakdown": {
    "highschool3500": {"lexiconTotal":3674,"todayTotal":1,"todayFinished":0,"todayKnown":0,"todayTrueNew":1,"cumulativeMastered":0},
    "kaoyanCore": {"lexiconTotal":2470,"todayTotal":1,"todayFinished":0,"todayKnown":0,"todayTrueNew":0,"cumulativeMastered":0},
    "extended": {"todayTotal":0,"todayFinished":0}
  }
}
```

未配置与上游失败且无可用快照也返回 HTTP 200，省略 asOf、partial 和五段数据。

```json
{"configured":false,"status":"unconfigured","cached":false,"stale":false,"errorMessage":"尚未配置墨墨凭据"}
```

```json
{"configured":true,"status":"error","cached":false,"stale":false,"errorMessage":"墨墨进度暂时不可用，请稍后重试"}
```

超时、传输、格式错误或上游 HTTP 200 但 errors 非空或 success=false 时使用 error。上游 401/403 使用 unauthorized（墨墨 API Key 无效或已过期，请检查后重试），上游 429 或本地超限使用 rate_limited（墨墨请求过于频繁，请稍后重试）。同配置当天有完整快照时，在上述失败状态下返回原 asOf、partial=false 和原五段，cached 与 stale 均为 true。须展示旧数据提示，不能按当前安全状态解释。请求中切换配置或跨上海 03:00 学习日界返回 HTTP 409 `{"error":"configuration_changed"}`，重新读取。

### 落地口径

- 每次按 DB 优先、MAIMEMO_API_TOKEN 兜底。凭据摘要、配置修订及上海学习日隔离内存快照与在途请求。完整结果缓存 90 秒，命中时 cached=true、stale=false。强刷跳过 TTL，同一在途请求合并。成功读取的进度复用现有每日快照与 03:00 余词口径。原始响应不落盘，仅保存派生快照和下述有证据的规范词头。
- Today 对外保持 GET。后端只读调用墨墨 POST JSON RPC，默认路径前缀为 `https://open.maimemo.com/open/api/v1/memo/study/`。get_study_progress 发送空对象，取 progress 或直接返回的三个字段。get_today_items 取 today_items，query_study_records 取 records，两者均传空 voc_ids、spellings 和 limit=1000。记录默认 as_count=false，兼容单个字符串和数组形式的 tags，标签缺失或记录不完整时在预算内用 tags=["STICKING"] 和 as_count=true 补查 count。三路均优先读取 data，缺失或为 null 时读取外层。
- 官方 SDK 1.3.1 未声明 offset。仅在响应明确提供 next_offset 或回显 offset 时续页，按 voc_id 去重（保留首条有效记录，不虚构批次、缺失字段或精确数字）。`get_study_progress.total` 是墨墨 App 的宽松日上限（例如 400），**绝不因 `today_items.length < progress.total`、今日未开始/未完成新词尚未生成 `records`、或重复行经安全去重后仍完整覆盖 `progress.finished` 而判 `partial`**。三端点均成功、`today_items` 未触达单页上限（`< 1000`）且去重后能够覆盖 `progress.finished` 时，返回 `status="ok"`、`partial=false`、`errorMessage=null`；未产生记录的未完成词计入今日汇总但跳过批次分组（不虚构批次）。仅在真实异常时标 `partial=true` 或降级：上游请求失败/超时/业务错误、`today_items` 达到请求上限（`>= 1000`）且无续页确认（疑似截断）、去重后 `today_items` 数量或其中 `is_finished=true` 数量无法覆盖 `progress.finished`（如 `finished > 0` 但 `today_items` 为空，或去重后不足 `finished`）、已完成词缺失对应记录、非法行、页预算耗尽或 `records` 仅返回非零计数无明细。一次诊断限 8 秒、进度外合计 16 页。进度、配置测试与诊断每次发出前共用 SQLite 滑动窗口，同凭据 10 秒 20 次、60 秒 40 次、5 小时 2000 次，含失败、强刷和分页，窗口左开右闭。
- 满足上述真实异常条件时标 `status=partial`、`partial=true`、`errorMessage=墨墨数据不完整，仅供参考`，`cached` 和 `stale` 为 `false`。只统计有效行，预计到期和顽固词数可能低估，不缓存为健康诊断结果（仍写入账户+学习日诊断快照供概览同步反映降级状态）。
- finished、total 来自 progress，studyMinutes 为 study_time 毫秒除以 60000 后四舍五入。is_new 区分新增和复习。未完成按首次未答和已答拆分。整体和按 add_date 精确时刻升序的各批均以 WELL_FAMILIAR、FAMILIAR、VAGUE、FORGET 四类首次回答之和作分母，前两类合计为熟词，后两类合计为真生词。未答不入分母，分母零时两率为零。熟词率 ≥65% 为 screening，真生词密度 ≥65% 且 WELL_FAMILIAR 占已答 <5% 为 high_density，其余 mixed。
- D 为 asOf 所在的上海学习日（03:00 换日），上游 next_study_date 仍按其上海公历日期归桶，排除超过 365 天的 WELL_FAMILIAR。next3Days 补齐明日起三天，累计分别覆盖 D+1 至 D+3 和 D+1 至 D+7。优先判 avalanche_risk（前三天任一天 ≥250 或今日未完成复习词 ≥250），先停新保复习。其次判 watch（七天任一天 ≥150，包括后四天 ≥250，或今日真生词 >100，或 screening 后任一批真生词密度 ≥65%，或部分数据），其余 safe。
- 从当日模糊、忘记及未完成词中以词缀和不规则词族启发式匹配，按组大小和字母顺序取最多八组，每组 2–3 词，允许空数组。建议 level 为 info、watch 或 alert。诊断与建议均由 TypeScript 计算，不调用模型。
- 仅可信个人会话按本轮墨墨速度、背词进度、复习压力、或高中 3500 / 纯考研词分轨与累计掌握等线索（如「今天扫了多少高中词」「纯考研词累计掌握了几个」）按需开放 `get_maimemo_diagnosis({})`。工具按不可信引用提供紧凑数据（严格在 1500 字符预算内包含与 `GET /study/maimemo/diagnosis` 同构的 `lexiconBreakdown`（`highschool3500` / `kaoyanCore` / `extended`）分轨今日完成/熟词/真生词与累计掌握摘要，不重复输出两套统计也不截断 JSON），普通聊天、显式拒绝检索（「不要查」等）和 `get_workspace_status` 的 `all` 不读取诊断。自定义端点和 Hermes 不开放。只有实际提供时，双端聊天 POST、重放及 sync 的 injectedMemories 才可含 `{"tier":"study","id":"maimemo-diagnosis","label":"墨墨背词诊断"}`，按固定 id 与 label 复核。查询不可用时不添加引用。

离线验收使用 `node apps/persona/scripts/sync-wordlists.mjs --check`、`node apps/persona/scripts/run-contract.mjs apps/persona/src/application/lexicon-contract.ts`、`node apps/persona/scripts/run-contract.mjs apps/persona/src/application/maimemo-contract.ts`、`node apps/persona/scripts/run-contract.mjs apps/persona/src/application/maimemo-oidc-contract.ts`、`node apps/persona/scripts/run-contract.mjs apps/persona/src/application/vocab-plan-contract.ts` 与 `npm.cmd run contract:api`。

## 英语一自动词汇规划与结算

双端开放 `GET /study/vocab-plan`（支持 `?refresh=1`）与 `PUT /study/vocab-plan`（Web `/api` 及所有有效配对设备 `/api/mobile/v1`，含 Android 与 Windows，返回 `Cache-Control: no-store`）。不依赖手动勾选或静态时间块，完全由墨墨实时进度、深度诊断与上海 03:00 学习日确定性计算与自动结算。

### 持久化配置与阶段切换规则

配置保存在 SQLite 单例表 `study_vocab_plan`（首次读取不写库，写入同事务记录私有审计 Event `study_vocab_plan_updated`）：

| 字段 | 类型与校验 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `enabled` | boolean | `true` | 为 `false` 时停用自动规划与自动结算，`todayPlan.mode` 仍返回约定枚举 `unconfigured`（以 `config.enabled:false`、`dataStatus:"disabled"` 及停用文案区分主动关闭与未授权），不请求上游、不影响真实 `authMode`、保留已有历史记录 |
| `phase` | `1A_screening_and_start` \| `1B_maintain_and_boost` \| `custom` | `1A_screening_and_start` | 阶段模式 |
| `trueNewDailyCap` | 整数 `20–200` | `90` | 两轨合计真生词（模糊+忘记）日上限 |
| `foundationTrackMinutes` | 整数 `0–240` | `50` | 高中 3500 基础轨每日建议分钟 |
| `examTrackNewTarget` | 整数 `0–200` | 1A 默认 `35`、1B 默认 `60` | 考研核心词日新词目标 |
| `sundayReviewOnly` | boolean | `true` | 周日（按 03:00 学习日）仅做抗遗忘复习不加新词 |
| `sleepCutoff` | `HH:mm`（00:00–23:59） | `"01:00"` | 作息截止时间 |
| `targetMilestoneDate` | `YYYY-MM-DD` | `"2027-03-01"` | 阶段里程碑目标日期 |
| `targetTotalWords` | 整数 `100–50000` | `4800` | 阶段累计目标词量 |

- **阶段切换规则**：`PUT /study/vocab-plan` 须传非空严格对象（拒绝未知字段，400）。当 `phase` 从其它阶段切入 `1A_screening_and_start` 或 `1B_maintain_and_boost` 且本次未显式传 `examTrackNewTarget` 时，自动切换为对应阶段默认值（`35` 或 `60`）；若本次显式传入 `examTrackNewTarget` 则以显式值为准。切换到 `custom` 或未切换阶段时，所有省略字段均保持已有持久化值。
- **停用行为**：`{"enabled":false}` 保留所有参数与已有打卡历史可随时恢复；`GET/PUT /study/vocab-plan` 与 `GET /study/overview` 不发上游请求、不改变真实 `authMode`、不产生新结算。两处均返回 `mode:"unconfigured"`（严格保持五种枚举不变），通过 `config.enabled:false` / `vocabPlan.enabled:false`、`dataStatus:"disabled"` 与明确的主动停用文案区分「主动关闭」与「从未授权」。

### `todayPlan` 判定优先级、双接口一致性与计算口径

`GET /study/vocab-plan` 复用深度诊断单飞与 90 秒缓存，避免重复拉取 `get_study_progress` 或超额请求；`GET /study/overview` 的 `vocabPlan` 与 `GET /study/vocab-plan` 的 `todayPlan` **共用同一计算函数（`computeVocabTodayPlan`）、同一上海 03:00 学习日与同一账户隔离数据源**。每次诊断完成后在同一事务内按 `(account, date)` 持久化精简快照表 `study_vocab_plan_snapshots`，`GET /study/overview` 仅读取本地 SQLite 与内存缓存、绝不发起上游请求；在相同数据下，两接口（Web `/api` 与 Mobile `/api/mobile/v1`）的 `autoCompletion.percent`、`totalPlannedWords`、`remainingWords`、`estimatedRemainingMinutes`、`maimemoTotalWords`、`maimemoFinishedWords` 逐项严格相等，且在强刷、进程重启、跨 03:00 切日、旧快照回退与切换账户后均不分叉、不泄漏。

- `asOf` 为这轮计划采样开始时刻。仅有独立总量或打卡记录时为 `null`，客户端不得把这些记录的更新时间显示为上次成功采样。独立进度与诊断并发时，先发后到的旧进度复用更新的结果，已被新结果取代的在途诊断返回 409，客户端可重新读取。配置变更或跨日的响应不得写入当前快照、打卡或累计。
- 独立进度的完成数、总量或毫秒数变化后，`maimemo` 提供新总量，计划保留原样本及原采样时间并标记 `stale`，直到重新取得匹配的明细。完整快照超过 90 秒也按过期处理。失败保留当天已有样本并记录失败状态，部分结果保留有效行并标记 `partial`。两者都不能命中健康缓存，普通读取可重新采样。只有总量或打卡记录的旧库按降级展示。
- 即使概览按历史 `date` 查询，`vocabPlan.currentStudyDate` 和 `checkedInToday` 仍对应当前上海学习日。历史查询的学习块、连续天数保持查询日口径。

`todayPlan.mode` 与 `overview.vocabPlan.mode` 任何分支均严格限定在以下五种枚举内，按优先级确定性判定：

1. `unconfigured`：`config.enabled === false`（主动停用，此时 `dataStatus="disabled"`、不误报丢失授权）或未配置墨墨凭据（`authMode === "none"`，`dataStatus="unconfigured"`）。
2. `goal_completed`：非降级（`status==="ok"`、`!partial`、`!stale`）、`totalPlannedWords > 0`，且（全部规划词已完成 `finishedWords >= totalPlannedWords` 或非雪崩状态且待复习清零且 `trueNewCount >= trueNewDailyCap`）。**降级、过期、不完整或零目标绝不虚报达标**（`completed=false`，非零目标未达标时 `percent` 上限 `99`）。
3. `avalanche_protect`：诊断风险为 `avalanche_risk`（今日未完成复习词 ≥250 或未来 3 天单日到期 ≥250），强制暂停两轨新词。
4. `sunday_review_only`：`config.sundayReviewOnly === true` 且 `currentStudyDate` 为周日（`dayOfWeek === 7`），强制不加新词。
5. `normal_dual_track`：其余常态双轨推进日。

- **四轨可执行目标与不反转约束**：停新标记 `pauseNew` 仅由底层风险与周日规则判定（`riskLevel === "avalanche_risk" || (sundayReviewOnly && dayOfWeek === 7)`），不依赖 `mode`，确保周日或雪崩日达标进入 `goal_completed` 后新词轨道仍保持 `0`，不会因模式切换发生计划口径反转。
- **`autoCompletion` 精确计算口径与上下限/取整说明**：
  - `maimemoTotalWords`、`maimemoFinishedWords`：保留墨墨 `get_study_progress` 原始 `total` 与 `finished` 作为参考（未配置/停用为 `0`），`finishedWords` 等于 `maimemoFinishedWords`。
  - `totalPlannedWords`（可执行今日计划词量）：取非重叠三轨之和 `nonOverlappingTrackWords = foundation_3500.recommendedWords + exam_core.recommendedWords + anti_forgetting_review.recommendedWords`（`cognate_wrapup` 与前三轨词量重叠，不重复叠加）；当上游 `maimemoTotalWords > 0` 时取 `Math.min(maimemoTotalWords, nonOverlappingTrackWords)`，兼顾「上游有效目标低（如 40 词）」与「墨墨 App 宽松上限高（如 400 词）」；上游明确返回零目标时即使队列非空也为 `0`，缺失必填总量按取数失败处理。旧库仅存 `maimemo_daily_snapshots` 且无诊断快照时，`anti_forgetting_review` 词量按常态 `0`、停新日 `Math.min(maimemoTotalWords, Math.max(trueNewDailyCap, finishedWords))` 兜底，避免放大至 400 词。
  - `remainingWords`：`completed` 时为 `0`，否则为 `Math.max(0, totalPlannedWords - finishedWords)`。
  - `percent`：`totalPlannedWords <= 0` 时为 `0`；`completed` 时为 `100`；其余取 `Math.min(99, Math.round(100 * max(finishedWords / totalPlannedWords, trueNewCount / trueNewDailyCap, studyMinutes / totalTrackMinutes)))`（其中 `totalTrackMinutes` 为四轨 `recommendedMinutes` 之和，含 10 分钟睡前同根词收尾）。
  - `estimatedRemainingMinutes`（取整统一使用 `Math.round`）：`completed` 或 `remainingWords === 0` 时为 `0`；否则同时受实际/兜底词速估算 `paceMinutes` 与四轨可执行剩余时间预算 `trackBudgetRemaining` 双重约束，取 `Math.max(1, Math.min(paceMinutes, trackBudgetRemaining))`：
    - `paceMinutes`：当 `finishedWords >= 5 && studyMinutes >= 3` 时，实测词速钳制在 `[0.25, 2.5]` 分钟/词，取 `Math.max(1, Math.round(remainingWords * clamp(studyMinutes / finishedWords, 0.25, 2.5)))`；否则按每有效真生词 `1.5` 分钟兜底（`Math.max(1, Math.round(effectiveTrueNew * 1.5))`）。
    - `trackBudgetRemaining`：当 `totalTrackMinutes > 0` 时为 `Math.max(1, totalTrackMinutes - studyMinutes)`（下限 `1` 分钟，避免超时后跳升或未完成却归零；上限不超过四轨总建议剩余时长，避免对 400 词宽松上限线性外推出 455 分钟）。
- `tracks[]` 固定包含 `foundation_3500`（高中 3500 快筛/维护）、`exam_core`（考研核心词）、`anti_forgetting_review`（抗遗忘复习）、`cognate_wrapup`（同根词与薄弱词收尾），给出 `recommendedWords`、`recommendedMinutes` 与自动状态 `auto_done | in_progress | pending | paused_by_risk`；雪崩或周日停新时前两轨为 `paused_by_risk` 且建议词量与时长均为 `0`。其中 `foundation_3500` 与 `exam_core` 由各自词表分类实测计数驱动（附带 `todayTotal`、`completedWords`、`knownCount`、`trueNewCount`、`cumulativeMastered`、`lexiconTotal`），绝不把另一轨或拓展词的完成算作本轨推进。`GET /study/overview` 的 `vocabPlan` 与 `GET /study/vocab-plan` 的 `todayPlan` 返回完全一致的 `tracks` 与 `lexiconBreakdown`，并与 `GET /study/maimemo/diagnosis` 的 `lexiconBreakdown` 保持同一口径。
- `riskBanner` 在 `avalanche_risk`、`watch` 或实时数据降级时返回 `{level,title,reasons[],action}`，安全且无降级时为 `null`。
- **前端与 Android 对齐要点**：进度卡片、概览徽标与词汇规划详情页直接消费服务端 `autoCompletion`、`tracks` 与 `lexiconBreakdown` 字段，无需客户端重算百分比、剩余分钟或词表分类；如需展示墨墨 App 原始设置上限，读取 `maimemoFinishedWords` / `maimemoTotalWords`，主进度分母使用 `totalPlannedWords`。

真实统计样例（2026-12-27 00:54+08:00，上海 03:00 学习日 `2026-12-26`，墨墨 `progress: finished=50, total=400, study_time=3900000` 即 65m，`today_items=77` 中含 3 个高中 3500 词、2 个纯考研词与 72 个拓展词占位示例，四轨总建议 123m）下，`GET /study/vocab-plan` 与 `GET /study/overview` 的 `autoCompletion`、`tracks` 与 `lexiconBreakdown` 完全一致：

```json
{
  "config": {
    "enabled": true,
    "phase": "1A_screening_and_start",
    "trueNewDailyCap": 90,
    "foundationTrackMinutes": 50,
    "examTrackNewTarget": 35,
    "sundayReviewOnly": true,
    "sleepCutoff": "01:00",
    "targetMilestoneDate": "2027-03-01",
    "targetTotalWords": 4800,
    "updatedAt": "2026-12-26T16:54:00.000Z"
  },
  "todayPlan": {
    "currentStudyDate": "2026-12-26",
    "dayOfWeek": 6,
    "mode": "normal_dual_track",
    "headline": "1A 双轨启动：先做 50 分钟高中 3500 快筛，再学考研核心词 35 新词（真生词上限 90），01:00 前停手。",
    "dataStatus": "ok",
    "degraded": false,
    "cached": false,
    "stale": false,
    "partial": false,
    "asOf": "2026-12-26T16:54:00.000Z",
    "autoCompletion": {
      "percent": 53,
      "completed": false,
      "finishedWords": 50,
      "totalPlannedWords": 154,
      "remainingWords": 104,
      "maimemoTotalWords": 400,
      "maimemoFinishedWords": 50,
      "trueNewCount": 25,
      "trueNewCap": 90,
      "studyMinutes": 65,
      "estimatedRemainingMinutes": 58
    },
    "tracks": [
      {"id":"foundation_3500","title":"高中 3500 快筛","recommendedWords":55,"recommendedMinutes":50,"status":"in_progress","detail":"今日高中 3500 队列完成 1/3 词（首答熟词 2、真生词 1），累计熟悉或已完成（仅含已记录，去重） 2/3674","todayTotal":3,"completedWords":1,"knownCount":2,"trueNewCount":1,"cumulativeMastered":2,"lexiconTotal":3674},
      {"id":"exam_core","title":"考研核心词","recommendedWords":35,"recommendedMinutes":53,"status":"in_progress","detail":"今日纯考研词队列完成 1/2 词（首答熟词 0、真生词 1），累计熟悉或已完成（仅含已记录，去重） 1/2470","todayTotal":2,"completedWords":1,"knownCount":0,"trueNewCount":1,"cumulativeMastered":1,"lexiconTotal":2470},
      {"id":"anti_forgetting_review","title":"抗遗忘复习","recommendedWords":64,"recommendedMinutes":10,"status":"in_progress","detail":"当前剩余 14 个待复习词，优先清空防遗忘"},
      {"id":"cognate_wrapup","title":"同根词与薄弱词收尾","recommendedWords":0,"recommendedMinutes":10,"status":"pending","detail":"01:00 前预留 10 分钟快速回忆模糊与忘记词"}
    ],
    "lexiconBreakdown": {
      "highschool3500": {"lexiconTotal":3674,"todayTotal":3,"todayFinished":1,"todayKnown":2,"todayTrueNew":1,"cumulativeMastered":2},
      "kaoyanCore": {"lexiconTotal":2470,"todayTotal":2,"todayFinished":1,"todayKnown":0,"todayTrueNew":1,"cumulativeMastered":1},
      "extended": {"todayTotal":72,"todayFinished":48}
    },
    "riskBanner": null,
    "milestone": {"targetDate":"2027-03-01","daysRemaining":65,"targetTotalWords":4800}
  }
}
```

停用状态（`PUT /study/vocab-plan {"enabled":false}` 或随后 `GET /study/vocab-plan`）精确响应示例如下（`GET /study/overview` 的 `vocabPlan` 同构，含 `enabled:false`、`mode:"unconfigured"`、`dataStatus:"disabled"`、`tracks:[]`、`lexiconBreakdown` 归零但保留真实词表总量与数据库历史累计、`checkedInToday:false`、`checkedInDays:0`）：

```json
{
  "config": {
    "enabled": false,
    "phase": "1A_screening_and_start",
    "trueNewDailyCap": 90,
    "foundationTrackMinutes": 50,
    "examTrackNewTarget": 35,
    "sundayReviewOnly": true,
    "sleepCutoff": "01:00",
    "targetMilestoneDate": "2027-03-01",
    "targetTotalWords": 4800,
    "updatedAt": "2026-12-27T02:00:00.000Z"
  },
  "todayPlan": {
    "currentStudyDate": "2026-12-27",
    "dayOfWeek": 7,
    "mode": "unconfigured",
    "headline": "英语一词汇自动规划已主动停用（不影响墨墨授权状态），启用后将按墨墨实时数据自动安排今日双轨任务。",
    "dataStatus": "disabled",
    "degraded": false,
    "cached": false,
    "stale": false,
    "partial": false,
    "asOf": null,
    "autoCompletion": {
      "percent": 0,
      "completed": false,
      "finishedWords": 0,
      "totalPlannedWords": 0,
      "remainingWords": 0,
      "maimemoTotalWords": 0,
      "maimemoFinishedWords": 0,
      "trueNewCount": 0,
      "trueNewCap": 90,
      "studyMinutes": 0,
      "estimatedRemainingMinutes": 0
    },
    "tracks": [],
    "lexiconBreakdown": {
      "highschool3500": {"lexiconTotal":3674,"todayTotal":0,"todayFinished":0,"todayKnown":0,"todayTrueNew":0,"cumulativeMastered":0},
      "kaoyanCore": {"lexiconTotal":2470,"todayTotal":0,"todayFinished":0,"todayKnown":0,"todayTrueNew":0,"cumulativeMastered":0},
      "extended": {"todayTotal":0,"todayFinished":0}
    },
    "riskBanner": null,
    "milestone": {"targetDate":"2027-03-01","daysRemaining":64,"targetTotalWords":4800}
  }
}
```

### 大纲词表分类、累计掌握与编译保障

#### 数据来源、清洗规则与许可署名

仓库内置两份纯小写 ASCII 词头文本（每行一个词头、LF 换行、严格字典序去重，不含释义、音标或例句），均源自社区公开维护且具明确数据许可的词表项目（非教育部官方授权或官方原版分发）：

| 内置文件 | 来源仓库与直链 | 固定提交 | 数据许可与署名 | 清洗与去重规则 | 精确词数 |
| --- | --- | --- | --- | --- | ---: |
| `apps/persona/src/domain/study/data/highschool-3500.txt` | [skywind3000/ECDICT](https://github.com/skywind3000/ECDICT) · [ecdict.csv](https://raw.githubusercontent.com/skywind3000/ECDICT/39cfb9672c0906b63569e0453c2e6abfb9ab182a/ecdict.csv) | `39cfb9672c0906b63569e0453c2e6abfb9ab182a` | **MIT License**（`Copyright (c) 2025 Linwei`），仅提取 `word` 列，未引入任何释义/音标/例句 | 筛选 `tag` 含 `gk`（高考）共 3,677 行，转小写并仅保留匹配 `/^[a-z]+(?:-[a-z]+)*$/` 的单词头（剔除 `Mr.`、`Ms.`、`no.` 共 3 条带句点缩写），排序去重 | **3,674** |
| `apps/persona/src/domain/study/data/kaoyan-5500.txt` | [exam-data/NETEMVocabulary](https://github.com/exam-data/NETEMVocabulary) · [netem_full_list.json](https://raw.githubusercontent.com/exam-data/NETEMVocabulary/f6e3898c4744dd8ccd32e5acf0662c104d7431e0/netem_full_list.json) | `f6e3898c4744dd8ccd32e5acf0662c104d7431e0` | **CC BY-NC-SA 4.0**（数据许可，署名 `exam-data/NETEMVocabulary`，仅作本个人非商业学习系统使用；未引入任何释义、音标或例句） | 读取主词列 `单词` 共 5,532 行，转小写并仅保留匹配 `/^[a-z]+(?:-[a-z]+)*$/` 的单词头（剔除 7 条多词短语/撇号词 `according to`、`air conditioning`、`ice cream`、`living room`、`o'clock`、`ought to`、`owing to` 及 2 条大小写重复 `march/March`、`may/May`），排序去重 | **5,523** |

- **集合实测关系**（由脚本与契约自动校验，禁止硬编码营销数字）：
  - 高中 3500 词数：`3,674`（`>= 3,000`）
  - 考研 5500 词数：`5,523`（`>= 5,000`）
  - 两表交集（`highschool ∩ kaoyan`）：`3,053`（交集词统一归入 `highschool_3500`）
  - 纯考研核心差集（`kaoyan \ highschool`）：**`2,470`**（`>= 1,500`，即 `kaoyanCore.lexiconTotal`）
  - 仅高中词（`highschool \ kaoyan`）：`621`；两表并集：`6,144`。

#### 确定性分类算法与互斥统计口径

`apps/persona/src/domain/study/lexicon.ts` 对 `get_today_items` 去重后的每条 `voc_spelling` 按以下严格优先级进行确定性分类，三类 `highschool_3500`、`kaoyan_core`、`extended` 严格互斥：

1. **输入规范化**：`trim`、统一 Unicode 连字符（`‐`–`―`、`−`）为 ASCII `-`、折叠空白并转小写。缺失、空白、被脱敏或含非 ASCII 字符的拼写直接归入 `extended`（`canonical: null`），不崩溃且不入库。
2. **精确整词优先**：先查 `highschool-3500`（命中即归 `highschool_3500`，确保交集优先），再查纯考研差集（命中归 `kaoyan_core`）。精确命中即停止，绝不被后续词形还原覆盖（例如 `best` 精确命中 `kaoyan_core`，不误还原为 `good`；`meeting`/`building`/`running` 精确命中 `highschool_3500`）。
3. **连字符规范化**：支持空格复合词转连字符（`well known` → `well-known`）与去连字符查表（`co-operate` → `cooperate`、`e-mail` → `email`）。
4. **常见英美拼写变体**：基于双向规则与词典映射（`-our/-or`、`-re/-er`、`-ise/-ize`、`-yse/-yze`、`-isation/-ization`、`-ogue/-og` 及常见不规则英美对如 `program/programme`、`travelled/traveled`、`cancelled/canceled`、`gray/grey` 等），查表仍保持高中交集优先。
5. **不规则词形与有词典依据的屈折还原**：先查不规则动词/名词/比较级表（`went→go`、`children→child`、`mice→mouse`、`criteria→criterion`、`hypotheses→hypothesis` 等），再尝试 `-s/-es/-ies/-ves`、`-ed/-ied`（含双写辅音与 `-cked`）、`-ing`（含 `-ying`、去 `e` 还原与双写辅音）、`-er/-est/-ier/-iest`（排除非比较级词汇如 `pester`、`divest`、`tempest` 防止过度截断）。所有候选均须实际命中词表方才采纳，否则归入 `extended`。

- **今日分母与字段含义**：
  - 每个经 `voc_id` 去重后的今日单词仅计入三类之一一次，恒满足 `highschool3500.todayTotal + kaoyanCore.todayTotal + extended.todayTotal === deduplicatedTodayItems.length`。
  - `todayFinished` 统计该类内 `is_finished === true` 的词数；`todayKnown` 统计 `first_response ∈ {WELL_FAMILIAR, FAMILIAR}`；`todayTrueNew` 统计 `first_response ∈ {VAGUE, FORGET}`；未开始词计入 `todayTotal` 但不计入熟词或真生词。
  - `highschool3500.lexiconTotal` 为 `3674`，`kaoyanCore.lexiconTotal` 为真实差集 `2470`。
- **累计熟悉或已完成（仅含已记录，去重）与隔离规则**：
  - 持久化表 `study_vocab_mastered_words` 以 `(account, track, canonical_word)` 为主键（`track` 严格限定 `highschool_3500 | kaoyan_core`，绝不写入 `extended` 词、拓展专有名词、原始响应或私密内容），随 `schema.sql` 幂等迁移。
  - 每次深度诊断在同一立即事务中将已达熟悉（`WELL_FAMILIAR`/`FAMILIAR`）或已完成（`is_finished=true`）的高中与纯考研规范词头幂等 upsert（状态仅由 `familiar` 升级为 `finished`，不回退），刷新、重放、跨 03:00 切日及进程重启均不重复计数。
  - 按墨墨 `account` 严格隔离：切换静态 API Key 或导入新 OIDC 账号立即隔离；同 OIDC 账号自动轮换 `refresh_token` 保留原 `oidc_account`，累计掌握数不丢失。
  - 兼容字段 `cumulativeMastered` 表示本账号本轨**已记录**的熟悉或已完成词头数。今日只看 `get_today_items` 首答熟悉或明确完成。建议数、队列出现、未完成的模糊或忘记均不能计入；此数不衡量长期掌握程度。
  - [墨墨官方 OpenAPI](https://open.maimemo.com/api_bundle.yaml) 的 `StudyRecord` 提供上次反馈，未提供逐日完成日志。诊断复用已有 `query_study_records` 有效行，仅对本账号有词 ID、拼写、带时区的 `last_study_date` 可归到此前上海学习日且 `last_response` 为 `FAMILIAR` 或 `WELL_FAMILIAR` 的规范词头补记熟悉。跳过零学习次数及日期矛盾的记录。按真实学习日合并最早、最晚日期，保留已完成状态。不推断历史完成、首答或打卡，不改今日队列、建议和学习记录。
  - 每词仅见最近反馈，存在限页、缺字段、日期无时间及后续反馈覆盖等缺口。本地旧总量、打卡、诊断汇总和词簇都不能复原逐词状态。缺口保持未知，累计为 0 仅表示尚无已记录的合格词头。停用或未配置时沿用兼容占位值，重新启用后可见已有记录。

#### 编译产物与 Docker 独立加载保障

- 根目录 `npm.cmd run build:backend`（`tsc`）及 `Dockerfile` 仅将 `apps/persona/src/**/*.ts` 编译输出至 `dist/`，不会复制 `.txt` 文本文件。
- 因此仓库保留 `highschool-3500.txt` 与 `kaoyan-5500.txt` 作为人类可审计源文件，并由 `node apps/persona/scripts/sync-wordlists.mjs` 生成静态编译模块 `apps/persona/src/domain/study/data/wordlists.generated.ts` 随 `tsc` 直接编译进 `dist/domain/study/data/wordlists.generated.js`。
- 运行时 `lexicon.js` 仅通过 ES import 加载该静态模块，零文件读取、零当前目录依赖、零运行时联网，即使在仅包含编译产物的隔离目录或精简 Docker 容器中也不会出现 `ENOENT`。`sync-wordlists.mjs --check` 与 `lexicon-contract.ts` 自动比对 `.txt` 原文件 SHA-256 与编译数据，杜绝漂移。

### 自动结算口径与大纲联动

- **有效打卡判定**（沿用上海 03:00 学习日）：在 `study_vocab_plan.enabled=true` 且已配置墨墨凭据时，当前账户某学习日在 `maimemo_daily_snapshots` 或 `study_vocab_daily_checkins` 中满足「当日规划达标（非降级）」或「有效学习时长 ≥15 分钟（`study_time_ms >= 900000`）」，即自动认定为有效打卡日。旧库无对应诊断时保留总量完成的兜底。有同账号同日诊断时，仅完整且总量、完成数和时长一致的样本可据总量判定完成。失败、部分或错配不会撤销已有有效打卡，也不阻断独立的 15 分钟判定。
- **去重与幂等**：`streakDays` 对 `study_blocks(status='done')` 与墨墨有效打卡日按 `(account, date)` 取并集去重；英语一 `weekDoneMinutes` / `totalDoneMinutes` 同日取 `max(当日手工done块分钟, 墨墨学习分钟)`，重复查询、跨日历史与进程重启均不重计。
- **大纲自动进度条**：默认 `english1` 根级节点「词汇双轨（墨墨联动）」在 `GET /study/outline` 中返回 `autoTrackedBy:"maimemo"` 和 `autoProgress:{percent,checkedInDays,todayCheckedIn,todayCompleted,todayStudyMinutes,totalStudyMinutes,targetDays,targetTotalWords}`，并自动参与 `english1` 的 `weightedProgressPercent` 计算；手工勾选字段（`lectureDone`、`practiceDone`、`reviewDone`）保持原样绝不覆盖，非词汇节点与其它科目 `autoTrackedBy:null` 继续三步手动勾选。
