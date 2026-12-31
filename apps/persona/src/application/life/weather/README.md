# 天气与步行出发提醒

本模块供集成人注册，未改公共路由、设置、投影或客户端入口。Persona 为单用户运行库。桌面和 Android 复用已认证的 Mobile v1，Web 门户不增加设置、卡片或新接口。

## 授权与数据

- 部署者在 Persona 进程提供 `AMAP_WEB_SERVICE_KEY`（高德 Web 服务类型），重启生效。不放进 `NEXT_PUBLIC_*`、桌面包或 Android。高德的 GET 需要查询串密钥，服务内固定 HTTPS 主机、禁止跟随重定向、丢弃异常原文；出口代理与 APM 也必须关闭完整 URL 和请求参数采集。
- 用户分别开启天气、步行，默认均关闭。只用手选城市或区县的六位 adcode，以及高德坐标系下手填的固定起点、目的地。无定位权限、地理编码、连续跟踪。单独开启步行不查询天气，单独开启天气不发坐标。设置经现有 `persist` 在 SQLite `runtime_settings` 的 `life.weather` 保存，私有审计 Event 只含 scope。清除地点会移除其日程绑定。
- 按[高德天气查询](https://lbs.amap.com/api/webservice/guide/api/weatherinfo)请求 `/v3/weather/weatherInfo`，只传 key、city 和 base/all 对应的 extensions，分别读 lives 与 forecasts.casts。按上海自然日显示昼夜天气，用 reporttime 标注实况和预报发布时间；雨雪只作带伞提示。实况满 2 小时、预报满 24 小时、未来发布时间或城市不匹配均弃用。按[高德路径规划 2.0](https://lbs.amap.com/api/webservice/guide/api/newroute)请求 `/v5/direction/walking`，仅传 key、origin、destination、show_fields=cost，要求方案存在、距离为正和有效的 paths[0].cost.duration 秒数。无步行方案时保持原生提醒，卡片无虚构的耗时和出发时间。
- 进程缓存合并相同查询，实况 15 分钟、预报 1 小时、步行 6 小时；单次请求限 3 秒，失败冷却 1 分钟。仅已匹配且未来 48 小时内的行程请求路线。查日程与课表后再取高德数据，返回前复核设置和有效行程，取消或变动时丢弃旧结果。下一次同步按最新参数重算。
- 出发时间取开始时间向下整分，减去向上取整的步行分钟和用户预留的 0–120 分钟。天气按出发自然日，`next.studyDate` 按上海 03:00 切日供复盘读取，不写复盘、待办或记忆。日期型待办和全天日程没有可靠的出发时刻。课表通过 `projectTimetableRange` 匹配调课后的教室全名；定时日程没有地点字段，仅使用明确绑定的日程 ID，且须开启提前提醒。完成、删除、停课、未匹配项均不创建出发提示。
- 出发计划调整原 calendar/timetable 候选的 fireAt、fireAtMs 和 body。沿用来源开关、静音、稍后、忽略、排序、条数上限、客户端去重和下一次同步撤销机制。无独立定时器或额外通知通道。

## 重启与去重

设备提醒投影调用 adjust 时，已绑定的行程用现有 `reminder_states` 的 active 行保存排程时间 `effective_fire_at`，包括暂时没有路线时的原生提醒时间。只存来源键和时间，不存地点、天气或路线。仅查看天气卡片不落排程。首次排程和未到期时间发生变化时才写，重复轮询不改行。排程时间与用户动作共用主键，条件更新不会覆盖稍后、忽略和未到期静音。未启用且没有既有排程时不写。

- 未到期时路线、目的地和预留变化可重排，旧闹钟按原有同步逻辑撤销。Android 可能在服务停机期间按上次收到的 upcoming 本地响铃，因此保存未来排程，不能只记服务端见过的 due。
- 已到期时固定原 `reminderKey@effectiveFireAt`，用户仍可操作，未收到的设备仍能收取。路线重算仅更新建议文案，失效时撤下路线文案；开课后不补发已调整的出发提示。全局免打扰仍返回带 muted 标记的条目，稍后提醒仍按 snoozed_until 产生新键。
- 同一日程改期会改变 startIso，同一门课改期或进入下一周会改变生效日期或开始时间，因此产生不同的 reminderKey。只按当前候选查询状态，删除、完成、取消后历史行不生成候选。
- 这是排程记录，没有设备实际送达回执。依赖客户端保留已通知键并同步新排程，不保证设备丢失本地记录、错过重排同步或升级前已投递而服务端尚无记录时仍只响一次。

## 最小接线

1. 在 `interface/api/server.ts` 导入下列函数。将两个精确路径加入 `desktopPath`，给 preferences 路径的 OPTIONS 加 `GET, PUT, OPTIONS`。仅在 `handleSharedRoutes` 的现有 reminders 分支中、来源校验和 no-store 之后加入以下逻辑，保留设备 Bearer、桌面来源白名单和 SettingsError 映射。不加入公开 Web/Bot 路由。

```ts
import { weatherService, getWeatherSettings, putWeatherSettings } from "../../application/life/weather/index.js"

if (device && route === "/reminders/weather" && method === "GET") {
  return json(res, 200, await weatherService.summary())
}
if (device && route === "/reminders/weather/preferences") {
  if (method === "GET") return json(res, 200, getWeatherSettings())
  if (method === "PUT") {
    const body = await readJsonObject(req, res)
    if (body) return json(res, 200, putWeatherSettings(body))
    return
  }
}
```

2. 在 `application/reminders.ts` 的 getReminders 与 applyReminderAction 选项各加 `adjust?: import("./life/weather/index.js").AdjustReminder`。getReminders 转发 `adjust: options.adjust` 给 projectReminders。applyReminderAction 在即时查询后、404 判断前调整一次，保持动作返回时间一致。

```ts
const raw = findLiveReminderCandidate(reminderKey, nowMs, prefs)
const candidate = raw && options.adjust ? options.adjust(raw) : raw
```

3. 在 `domain/reminders/projection.ts` 的 projectReminders 选项加 `adjust?: (item: ReminderCandidate) => ReminderCandidate | null`，把合并状态的循环开头改为以下形式。仍由原逻辑完成状态合并及分桶。

```ts
for (const original of candidates) {
  const candidate = options.adjust ? options.adjust(original) : original
  if (!candidate) continue
  // 接原 mergeCandidateWithState(candidate, ...) 及其余代码
}
```

4. 在 server 的原列表 GET 和动作 POST 通过参数校验后，分别传入回调，立即同步使用，勿跨请求保存。可仅在 calendar/timetable 动作时准备回调。

```ts
getReminders({ windowHours, adjust: device ? await weatherService.prepareReminders() : undefined })
applyReminderAction({ reminderKey, input: body, adjust: device ? await weatherService.prepareReminders() : undefined })
```

重启修复沿用以上接线，无额外共享文件改动、数据库迁移或客户端协议变化。总集成同步 `management.md` 和 `mobile-api-v1.md` 时请注明，启用设备出发提醒后列表 GET 可按需查询高德与维护派生排程，用户动作仍由原 store 审计。

5. 桌面专属今日区域挂载 `<WeatherCard />`，设置页提醒区之后挂载 `<WeatherSettings />`，均从 `@/features/life/weather` 导入，避免嵌在另一个 form 中。组件复用 personaApi 经桌面桥映射 Mobile v1，保存后广播 notifyRemindersChanged。Android 直接复用原 reminders，消费设置/卡片时使用相同的下列 DTO，无需地图 SDK。

- `GET /api/mobile/v1/reminders/weather` 返回 Workspace 导出的 WeatherSummary。current/forecast/next 可分别为空，configured 只表示服务端提供密钥。next 含 startsAt、departAt（UTC）、studyDate、title、destination、walkMinutes、bufferMinutes、hint；routeUnavailable 表示有行程查不到有效路线。
- `GET /api/mobile/v1/reminders/weather/preferences` 返回 `{ settings, calendar: [{ id, title, startsAt }] }`，列出未来 14 天可绑定日程。PUT 只发完整 settings，成功返回同结构，参数无效报 400。例子使用关闭状态，地点最多 12 个，名称及绑定 ID 不重复，坐标格式为 `经度,纬度`，最多 6 位小数。

```json
{"weatherEnabled":false,"walkingEnabled":false,"city":"","origin":"","bufferMinutes":5,"places":[]}
```

每个地点为 `{name: string, point: string, calendarIds: string[]}`，不上传课程、地点名称、日程或用户标识给高德。

## 离线验证

在仓库根执行 `node apps/persona/scripts/run-contract.mjs apps/persona/src/application/life/weather/weather-contract.ts`。使用新建临时 SQLite、可控时间、内存替身，验证缺配置、出站字段、缓存、有效时间、凌晨、变更、取消、老请求失效、失败重试和去重。共享挂点另以隔离副本和本机 HTTP 设备身份替身检查，桌面组件以合成 IPC 检查保存失败及重试。未使用真实高德、真实设备或通知。

执行 `node apps/persona/scripts/run-contract.mjs apps/persona/src/application/life/weather/restart-contract.ts`，两个独立 Node 进程共用临时库。用上海 08:00 课次核对 07:40 的到期键及离线闹钟，另查未来课次重排、缺密钥、无效路线、重复读取零写入、稍后、静音、忽略、调课、取消和下一周。
