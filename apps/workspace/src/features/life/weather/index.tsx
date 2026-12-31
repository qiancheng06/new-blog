"use client"

import { useEffect, useRef, useState } from "react"
import { getPersonaJson, putPersonaJson } from "../../../shared/api/personaApi"
import { REMINDERS_CHANGED_EVENT, notifyRemindersChanged } from "../../reminders/remindersApi"
import { STUDY_DATA_CHANGED_EVENT } from "../../study/studyApi"
import styles from "./Weather.module.css"

const path = "/api/reminders/weather"
const settingsPath = path + "/preferences"
type Report = { text: string; reportedAt: string }
export type WeatherSummary = {
  configured: boolean
  weatherEnabled: boolean
  walkingEnabled: boolean
  city: string | null
  current: Report | null
  forecast: (Report & { date: string }) | null
  next: {
    title: string; destination: string; startsAt: string; departAt: string; studyDate: string
    walkMinutes: number; bufferMinutes: number; hint: string
  } | null
  routeUnavailable: boolean
}
type Place = { name: string; point: string; calendarIds: string[] }
type Preferences = {
  city: string; weatherEnabled: boolean; walkingEnabled: boolean
  origin: string; places: Place[]; bufferMinutes: number
}
type SettingsResponse = {
  settings: Preferences
  calendar: { id: string; title: string; startsAt: string }[]
}

const clock = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
})
function time(value: string) {
  return clock.format(new Date(value)).slice(5)
}

export function WeatherCard() {
  const [data, setData] = useState<WeatherSummary>()
  const [failed, setFailed] = useState(false)
  const [refresh, setRefresh] = useState(0)
  useEffect(() => {
    let revision = 0
    async function load() {
      const request = ++revision
      try {
        const result = await getPersonaJson<WeatherSummary>(path)
        if (request !== revision) return
        setData(result)
        setFailed(false)
      } catch {
        if (request === revision) setFailed(true)
      }
    }
    void load()
    const interval = window.setInterval(() => { if (!document.hidden) void load() }, 60_000)
    const events = [REMINDERS_CHANGED_EVENT, STUDY_DATA_CHANGED_EVENT, "focus"]
    for (const event of events) window.addEventListener(event, load)
    return () => {
      revision++
      window.clearInterval(interval)
      for (const event of events) window.removeEventListener(event, load)
    }
  }, [refresh])

  if (!data?.weatherEnabled && !data?.walkingEnabled) return null
  const { current, forecast, next } = data
  const retry = <button type="button" onClick={() => setRefresh(n => n + 1)}>重试</button>
  if (failed) return <div className={styles.box} role="status">出行信息暂不可用 {retry}</div>
  if (!data.configured) return <div className={styles.box}>高德服务未配置，请联系服务端管理员。</div>
  if (!data.weatherEnabled && !next && !data.routeUnavailable) return null
  return <section className={styles.box} aria-label="天气与出发">
    {data.weatherEnabled && <>
      <div className={styles.row}>
        <strong>{data.city || "天气"} · {current ? current.text : "暂无有效实况"}</strong>
        {current && <small>{time(current.reportedAt)} 实况</small>}
      </div>
      <div>{forecast ? forecast.text : "暂无有效预报"}</div>
      {forecast && <small>高德 · 预报发布于 {time(forecast.reportedAt)}</small>}
    </>}
    {next && <div className={styles.trip}>
      <strong>{time(next.departAt)} 建议出发</strong>
      <div>{next.title} · {next.destination} · {time(next.startsAt)} 开始</div>
      <div>步行约 {next.walkMinutes} 分钟，预留 {next.bufferMinutes} 分钟</div>
      {next.hint && <small>{next.hint}</small>}
    </div>}
    {(data.routeUnavailable || (data.weatherEnabled && (!current || !forecast))) &&
      <div className={styles.row}><small>{data.routeUnavailable ? "部分路线暂无有效耗时" : "天气数据不完整"}，可稍后重试。</small>{retry}</div>}
  </section>
}

export function WeatherSettings() {
  const [draft, setDraft] = useState<Preferences>()
  const [calendar, setCalendar] = useState<SettingsResponse["calendar"]>([])
  const [message, setMessage] = useState("")
  const [busy, setBusy] = useState(false)
  const revision = useRef(0)

  async function sync(input?: Preferences) {
    const request = ++revision.current
    setBusy(true)
    setMessage("")
    try {
      const response = input ? await putPersonaJson<SettingsResponse>(settingsPath, input)
        : await getPersonaJson<SettingsResponse>(settingsPath)
      if (revision.current !== request) return
      setDraft(response.settings)
      setCalendar(response.calendar)
      if (input) {
        notifyRemindersChanged()
        setMessage("已保存")
      }
    } catch {
      if (revision.current === request) setMessage(input
        ? "保存失败，请检查城市编码、坐标和地点名称后重试。" : "设置暂不可用。")
    } finally {
      if (revision.current === request) setBusy(false)
    }
  }
  useEffect(() => {
    void sync()
    return () => { revision.current++ }
  }, [])

  if (!draft) return <div className={styles.box}>{busy ? "正在读取出行设置…" :
    <>{message}<button type="button" onClick={() => sync()}>重试</button></>}</div>

  const { places } = draft
  const edit = (patch: Partial<Preferences>) => { setMessage(""); setDraft({ ...draft, ...patch }) }
  const changePlace = (i: number, patch: Partial<Place>) =>
    edit({ places: places.map((place, j) => i === j ? { ...place, ...patch } : place) })
  return <form className={styles.box} onSubmit={event => {
    event.preventDefault()
    void sync(draft)
  }}>
    <strong>天气与出发</strong>
    <small>仅向高德发送城市编码或步行起终点坐标。不持续定位，不发送日程或课程文字。</small>
    <fieldset disabled={busy}>
      <label className={styles.check}><input type="checkbox" checked={draft.weatherEnabled}
        onChange={e => edit({ weatherEnabled: e.target.checked })} />实况与昼夜预报</label>
      <label>城市或区县编码（高德 adcode）
        <input value={draft.city} placeholder="6 位数字" inputMode="numeric" maxLength={6}
          pattern="[1-9][0-9]{5}" required={draft.weatherEnabled} onChange={e => edit({ city: e.target.value.trim() })} />
      </label>
      <label className={styles.check}><input type="checkbox" checked={draft.walkingEnabled}
        onChange={e => edit({ walkingEnabled: e.target.checked })} />按步行时间调整上课和日程提醒</label>
      <small>有有效路线时，原提醒改为建议出发时间。沿用提醒开关和免打扰。</small>
      <div className={styles.fields}>
        <label>常用出发点<input value={draft.origin} placeholder="高德经度,纬度" required={draft.walkingEnabled}
          onChange={e => edit({ origin: e.target.value.trim() })} /></label>
        <label>预留分钟<input type="number" min={0} max={120} required
          value={Number.isNaN(draft.bufferMinutes) ? "" : draft.bufferMinutes}
          onChange={e => edit({ bufferMinutes: e.target.valueAsNumber })} /></label>
      </div>
      <small>高德坐标用英文逗号分隔，最多 6 位小数。课表按当前教室名称精确匹配。</small>
      {places.map((place, i) => <div className={styles.fields} key={i}>
        <label>地点 {i + 1}<input required maxLength={120} value={place.name} placeholder="与课表地点一致"
          onChange={e => changePlace(i, { name: e.target.value })} /></label>
        <label>目的地坐标<input required value={place.point} placeholder="高德经度,纬度"
          onChange={e => changePlace(i, { point: e.target.value.trim() })} /></label>
        <button type="button" onClick={() => edit({ places: places.filter((_, j) => i !== j) })}>移除</button>
      </div>)}
      {places.length < 12 && <button type="button" onClick={() => edit({
        places: [...places, { name: "", point: "", calendarIds: [] }],
      })}>＋ 添加常用地点</button>}
      {places.length > 0 && <details>
        <summary>绑定未来 14 天的日程（{calendar.length}）</summary>
        <small>仅列出已开启提前提醒的定时日程。</small>
        {calendar.map(event => <label key={event.id}>{time(event.startsAt)} · {event.title}
          <select value={places.findIndex(place => place.calendarIds.includes(event.id))}
            onChange={e => edit({ places: places.map((p, i) => {
              const ids = p.calendarIds.filter(id => id !== event.id)
              return { ...p, calendarIds: i === Number(e.target.value) ? [...ids, event.id] : ids }
            }) })}>
            <option value={-1}>不调整</option>
            {places.map((p, i) => <option value={i} key={i}>{p.name || "地点 " + (i + 1)}</option>)}
          </select>
        </label>)}
      </details>}
      <div className={styles.row}>
        <button type="submit" disabled={draft.walkingEnabled && places.length === 0}>保存设置</button>
        <button type="button" onClick={() => sync()}>取消修改</button>
        <span role="status">{message}</span>
      </div>
    </fieldset>
  </form>
}
