# 2028 考研计划与学期课表

## 接入入口

工作台前缀 W 为 `/api`，配对设备前缀 M 为 `/api/mobile/v1`。表中的路径接在前缀后。首次进入先请求 `GET /study/overview`，再并行读取日期区间与课表。日历和今日轴使用同一份学习块和课次投影，和已有 `GET /calendar` 结果按时间合并。学习占用不写入日历表，避免重复显示。

| 方法和路径 | 开放端 | 成功结果 |
| --- | --- | --- |
| GET /study/overview | W、M | 200 概览，唯一可初始化计划的读取 |
| PATCH /study/plan | W、M | 200 `{plan}` |
| POST /study/subjects | W、M | 201 `{subject}` |
| PATCH /study/subjects/:id | W、M | 200 `{subject}` |
| GET /study/blocks | W、M | 200 `{blocks,courses,freeSlots}` |
| POST /study/blocks | W、M | 201 `{block}` |
| PATCH /study/blocks/:id | W、M | 200 `{block}`，包括打卡 |
| DELETE /study/blocks/:id | W、M | 200 `{id,deleted}`，无需请求体 |
| POST /study/schedule/generate | W、M | 200 预览或提交结果 |
| POST /study/blocks/:id/carryover | W、M | 200 原块 block 和可选新块 replacement |
| POST /study/carryover/reschedule | W、M | 200 批量顺延明细 |
| GET /study/maimemo | W、M | 200 [实时进度与昨日余词](mobile-api-v1.md#英语一与墨墨今日进度) |
| GET /study/timetable | W、M | 200 `{activeSemester,courses,overrides}`，这里的 courses 为规则 |
| PUT /study/timetable | 仅 W | 200 与 GET 相同，整体写入指定学期 |
| POST /study/timetable/overrides | 仅 W | 201 `{override}` |
| GET /reviews/daily | W、M | 200 既有复盘增加可选 studySummary |

W 使用既有网关和可信 Origin 限制。直连脚本仅在受保护的本机环境使用，省略 Origin 和 Authorization。携带设备凭据访问 W 返回 403。新增的 PUT 预检仅对 `/api/study/timetable` 开放。M 在解析请求体前检查 [配对 Bearer](mobile-api-v1.md)，缺失、错误、过期、撤销均为 401，有效令牌加不可信 Origin 或尝试课表管理写入为 403。M 延用设备敏感字符串脱敏。学习及复盘路由不更新设备最近访问时间。

写入提交 `Content-Type: application/json` 对象，最大 64 KiB。布尔值使用 JSON true/false，分钟、计数、周次、排序、年份为整数，日期是 `YYYY-MM-DD`，时分是 `HH:mm`，时间戳为带偏移的字符串。所有 ID 都按不透明字符串处理。下例将服务端生成的 UUID 缩为 p、s1、b 等，调用时使用实际响应值。示例均为模拟数据，按节独立说明。

## 概览与统计

`GET /study/overview?date=2027-03-01&weekStart=2027-03-01`。date 默认 `PERSONA_TIME_ZONE` 的今天（默认 Asia/Shanghai），weekStart 默认该日所在周周一。可独立传另一周的周一，影响周统计。日期按公历校验，学习接口年份范围 1900–9998。首次读取在同一立即事务内复查、创建计划与四科。重复读取不补种、不重置编辑。学校、专业、激活学期缺失时为 null。

```json
{
  "plan":{"id":"p","title":"2028 考研","examYear":2028,"examDate":"2027-12-18","targetSchool":null,"targetMajor":null,"stage":"foundation","dailyTargetMinutes":360,"createdAt":"2027-03-01T00:00:00.000Z","updatedAt":"2027-03-01T00:00:00.000Z"},
  "daysUntilExam":292,
  "subjects":[
    {"id":"s1","planId":"p","key":"math1","name":"数学一","color":"#4A6349","weeklyTargetMinutes":900,"preferredSlot":"morning","unitLabel":"讲","totalUnits":36,"completedUnits":0,"currentFocus":"","sortOrder":0,"archived":false,"updatedAt":"2027-03-01T00:00:00.000Z","weekScheduledMinutes":0,"weekDoneMinutes":0,"totalDoneMinutes":0},
    {"id":"s2","planId":"p","key":"english1","name":"英语一","color":"#3F6F8C","weeklyTargetMinutes":420,"preferredSlot":"afternoon","unitLabel":"单元","totalUnits":30,"completedUnits":0,"currentFocus":"","sortOrder":1,"archived":false,"updatedAt":"2027-03-01T00:00:00.000Z","weekScheduledMinutes":0,"weekDoneMinutes":0,"totalDoneMinutes":0},
    {"id":"s3","planId":"p","key":"politics","name":"政治","color":"#A25E44","weeklyTargetMinutes":240,"preferredSlot":"evening","unitLabel":"章","totalUnits":20,"completedUnits":0,"currentFocus":"","sortOrder":2,"archived":false,"updatedAt":"2027-03-01T00:00:00.000Z","weekScheduledMinutes":0,"weekDoneMinutes":0,"totalDoneMinutes":0},
    {"id":"s4","planId":"p","key":"control_eng","name":"控制工程","color":"#6F5B8E","weeklyTargetMinutes":720,"preferredSlot":"afternoon","unitLabel":"章","totalUnits":12,"completedUnits":0,"currentFocus":"","sortOrder":3,"archived":false,"updatedAt":"2027-03-01T00:00:00.000Z","weekScheduledMinutes":0,"weekDoneMinutes":0,"totalDoneMinutes":0}
  ],
  "activeSemester":null,"todayBlocks":[],"todayCourses":[],
  "weekSummary":{"weekStart":"2027-03-01","weekEnd":"2027-03-07","scheduledBlocks":0,"doneBlocks":0,"scheduledMinutes":0,"doneMinutes":0},
  "streakDays":0
}
```

- `daysUntilExam` 为初试日减查询日的自然日差，考后为负。`streakDays` 从查询日回溯连续每天至少一个 done 的天数，当天未完成则为 0。
- 归属日期取学习块的 date。scheduledBlocks、scheduledMinutes 和 weekScheduledMinutes 包括 scheduled 与 done。doneBlocks、doneMinutes、weekDoneMinutes 只算 done。totalDoneMinutes 是全计划该科所有 done 的时长。计数按块相加，显式允许重叠也各计一次。
- skipped 保留在明细中，不占时间、不计目标、不计完成。归档科目保留在概览和历史统计，停止自动分配。科目按 sortOrder 升序、同序按创建顺序排列。周为周一到周日，todayBlocks 和 todayCourses 使用下文区间中的相同对象。

## 修改目标与科目

`PATCH /study/plan` 至少传一项。学校和专业为 1–80 字符或 null，stage 取 foundation、reinforcement、sprint，dailyTargetMinutes 为 0–1440。更改初试日期不改变届别。

```json
{"targetSchool":null,"targetMajor":null,"examDate":"2027-12-19","stage":"reinforcement","dailyTargetMinutes":300}
```

```json
{"plan":{"id":"p","title":"2028 考研","examYear":2028,"examDate":"2027-12-19","targetSchool":null,"targetMajor":null,"stage":"reinforcement","dailyTargetMinutes":300,"createdAt":"2027-03-01T00:00:00.000Z","updatedAt":"2027-03-01T00:01:00.000Z"}}
```

`POST /study/subjects` 最少传 key、name。key 在计划内唯一，匹配 `^[a-z][a-z0-9_]{0,39}$`，name 为 1–80 字符。其余默认值见新增响应，sortOrder 默认为已有科目数。

```json
{"key":"reading","name":"阅读"}
```

```json
{"subject":{"id":"s5","planId":"p","key":"reading","name":"阅读","color":"#4A6349","weeklyTargetMinutes":0,"preferredSlot":"morning","unitLabel":"章","totalUnits":1,"completedUnits":0,"currentFocus":"","sortOrder":4,"archived":false,"updatedAt":"2027-03-01T00:02:00.000Z"}}
```

`PATCH /study/subjects/s5` 至少传一个可写字段。新增和修改都可传 key、name、六位十六进制色值（含 #）、weeklyTargetMinutes 0–10080、preferredSlot（morning、afternoon、evening）、unitLabel 1–16 字符、totalUnits 1–1000000、completedUnits 0–totalUnits、currentFocus 最长 300 字符、sortOrder 0–1000000 和 archived 布尔值。写响应不含概览的三个统计字段。

```json
{"weeklyTargetMinutes":90,"preferredSlot":"afternoon","totalUnits":12,"completedUnits":2,"currentFocus":"第二章"}
```

```json
{"subject":{"id":"s5","planId":"p","key":"reading","name":"阅读","color":"#4A6349","weeklyTargetMinutes":90,"preferredSlot":"afternoon","unitLabel":"章","totalUnits":12,"completedUnits":2,"currentFocus":"第二章","sortOrder":4,"archived":false,"updatedAt":"2027-03-01T00:03:00.000Z"}}
```

## 时间盒、课次与空档

`GET /study/blocks?startDate=2027-03-01&endDate=2027-03-01&dayStart=08:00&dayEnd=12:00`。区间含首尾，最多 400 日。startDate 默认本地今天，endDate 默认 startDate。时间窗默认 08:00–22:30，必须同日递增，仅限制空档和自动排程。请求整周传周一到周日。未导入课表时 courses 为空数组。

```json
{
  "blocks":[{"id":"b","planId":"p","subjectId":"s1","title":"数学一","date":"2027-03-01","startsAt":"2027-03-01T08:00:00+08:00","endsAt":"2027-03-01T09:00:00+08:00","durationMinutes":60,"status":"scheduled","notes":"","source":"manual","completedAt":null,"createdAt":"2027-03-01T00:05:00.000Z","updatedAt":"2027-03-01T00:05:00.000Z"}],
  "courses":[{"occurrenceId":"demo:2027-03-01","courseId":"demo","name":"示例课程","teacher":"","location":"示例教室","date":"2027-03-01","startsAt":"2027-03-01T10:00:00+08:00","endsAt":"2027-03-01T11:40:00+08:00","weekNumber":1,"overridden":false,"color":"#4A6349"}],
  "freeSlots":[
    {"date":"2027-03-01","startsAt":"2027-03-01T09:15:00+08:00","endsAt":"2027-03-01T10:00:00+08:00","durationMinutes":45},
    {"date":"2027-03-01","startsAt":"2027-03-01T11:40:00+08:00","endsAt":"2027-03-01T12:00:00+08:00","durationMinutes":20}
  ]
}
```

空档按半开区间计算，裁剪窗口并合并相邻或重叠占用。扣除投影课程、所有相交且未删除的定时日历事件（含跨日及已完成，不含全天）、非 skipped 学习块及其前后各 15 分钟、午休 12:00–13:30、晚餐 18:00–19:00。非整分钟占用向外取整。空档不足 60 分钟仍展示。

`POST /study/blocks` 最小请求和 201 响应如下。时间戳用带偏移 RFC3339，支持 Z，精确到整分钟。服务端按真实瞬间转换到配置时区，普通块在 date 当天开始，最晚结束于次日 00:00，结束晚于开始。新建或改时自动计算 durationMinutes，传入时须与实际差值相同。已有块仅打卡等不改时操作保留原计划分钟。可显式传 dayOffset=1 将次日收尾归属 date，实际起止须在次日，最晚到再下一天零点。默认 dayOffset=0。手动块不受自动时长或作息限制。title 默认科目名，最长 80 字符，notes 最长 1000 字符，status 默认 scheduled，也可为 done 或 skipped。source 由服务端决定，只可能为 manual 或 auto。

```json
{"subjectId":"s1","date":"2027-03-01","startsAt":"2027-03-01T08:00:00+08:00","endsAt":"2027-03-01T09:00:00+08:00"}
```

```json
{"block":{"id":"b","planId":"p","subjectId":"s1","title":"数学一","date":"2027-03-01","startsAt":"2027-03-01T08:00:00+08:00","endsAt":"2027-03-01T09:00:00+08:00","durationMinutes":60,"status":"scheduled","notes":"","source":"manual","completedAt":null,"createdAt":"2027-03-01T00:05:00.000Z","updatedAt":"2027-03-01T00:05:00.000Z"}}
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
{"block":{"id":"b","planId":"p","subjectId":"s1","title":"数学一","date":"2027-03-01","startsAt":"2027-03-01T08:00:00+08:00","endsAt":"2027-03-01T09:00:00+08:00","durationMinutes":60,"status":"done","notes":"","source":"manual","completedAt":"2027-03-01T01:00:00.000Z","createdAt":"2027-03-01T00:05:00.000Z","updatedAt":"2027-03-01T01:00:00.000Z"}}
```

重复 done 保留完成时间，不补记或重复加单位。改回 scheduled 或 skipped 清空 completedAt。重开和删除都移除该块的完成时长，不扣已计入的单位。曾记过单位的块不能更换科目，再次完成也不加单位。需纠正单位时单独 PATCH 科目。新建或改绑只接受当前计划未归档的科目。打卡后刷新概览取得进度。`DELETE /study/blocks/b` 返回 `{"id":"b","deleted":true}`。

## 排程预览和提交

`POST /study/schedule/generate` 最少传 `{}`。日期和窗口默认值与区间读取相同。dryRun 默认 true，replaceAuto 默认 false。以下独立示例从未排过块的默认四科开始，窗口只有一小时。

```json
{"startDate":"2027-03-01","endDate":"2027-03-01","dayStart":"08:00","dayEnd":"09:00","dryRun":true,"replaceAuto":false}
```

```json
{
  "dryRun":true,"replaceAuto":false,"startDate":"2027-03-01","endDate":"2027-03-01","dayStart":"08:00","dayEnd":"09:00",
  "replacedIds":[],
  "blocks":[{"id":null,"planId":"p","subjectId":"s1","title":"数学一","date":"2027-03-01","startsAt":"2027-03-01T08:00:00+08:00","endsAt":"2027-03-01T09:00:00+08:00","durationMinutes":60,"status":"scheduled","notes":"","source":"auto","completedAt":null,"createdAt":null,"updatedAt":null}],
  "generatedMinutes":60,
  "weeks":[{"weekStart":"2027-03-01","bySubject":[{"subjectId":"s1","remainingMinutes":840},{"subjectId":"s2","remainingMinutes":420},{"subjectId":"s3","remainingMinutes":240},{"subjectId":"s4","remainingMinutes":720}]}]
}
```

确认时将同一请求中的 dryRun 改成 false。服务端在立即事务内重新读取占用、计算并落库。预览不预留资源，中间有修改时以提交结果为准。两次响应都只返回拟新增或实际新增的块，按开始时间排序。提交时 dryRun 为 false，块的 id、createdAt、updatedAt 为实际字符串。generatedMinutes 仅合计新增分钟。replacedIds 列出拟移除或已移除的块，开启替换且窗口太窄时可能只删除而没有新增。

- 只替换指定日期范围的 auto 且 scheduled 的块。manual、done、skipped 及日期范围外的块均保留。时间窗只约束新排班，替换按日期执行。
- 每周单独从未归档科目的目标中扣除该自然周所有保留占用，包括请求区间外的任务。每天也扣除该日已占用的学习时长。同日优先覆盖可用的偏好时段，其次按较大的剩余缺口、科目顺序分配，无法匹配时使用其他空档。12 点前为上午，12 至 18 点为下午，此后为晚上。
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

`GET /study/overview?date=YYYY-MM-DD` 的 carryover 包含 windowDays=7、unfinishedCount、unfinishedMinutes、blocks 和 bySubject。只计查询日前七个自然日（含第七日、不含查询日）归属的 scheduled 块，按日期倒序、开始时间升序。块返回 id、date、subjectId、subjectName、title、startsAt、endsAt、dayOffset、durationMinutes、status、notes（空为 null）。bySubject 按 subjectId 和 subjectName 汇总数量与计划分钟。空队列返回两个 0 和两个空数组。

单条 POST 传 `{"action":"complete"}` 补勾并记录 completedAt，按原日累计完成分钟，不额外增加科目单位。传 `{"action":"dismiss"}` 跳过并追加备注。传 `{"action":"reschedule","targetDate":"2026-12-25"}` 保留科目、标题和计划分钟，新建 manual 块并跳过原块，两边备注记录来源或去向。返回 `{block}`，顺延另含 replacement。实际写入要求原块仍为 scheduled、归属日早于当地今天且实际已结束。重复处理或未过期返回 409，缺失为 404。

targetDate 默认当地今天，不能早于今天。可成对指定 startsAt 和 endsAt，按普通块校验实际时长、课表、定时日历和学习块冲突。省略时从 09:30–23:30 尚未过去的空档中选第一个足够长的时段，沿用用餐和学习块间隔规则。参数非法为 400，冲突或无空档为 409，原块不变。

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
