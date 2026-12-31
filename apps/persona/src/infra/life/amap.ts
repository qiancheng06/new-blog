import { z } from "zod"

const minute = 60_000
const label = z.string().trim().regex(/^[\p{Script=Han}·（）]+$/u).max(30)
const temperature = z.coerce.number<string | number>().finite().min(-100).max(80)
const degrees = z.union([z.string().regex(/^-?\d+(\.\d+)?$/), z.number()]).pipe(temperature)
const report = z.object({
  adcode: z.string(), city: label,
  reporttime: z.string().regex(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/).transform(value =>
    value.replace(" ", "T") + "+08:00").pipe(z.iso.datetime({ offset: true })),
})
const live = report.extend({ weather: label, temperature: degrees })
const forecast = report.extend({ casts: z.array(z.object({
  date: z.iso.date(), dayweather: label, nightweather: label, daytemp: degrees, nighttemp: degrees,
})).min(1) })
const positive = z.union([z.string().regex(/^\d+$/), z.number()]).pipe(z.coerce.number<string | number>().int().positive())
const walking = z.object({
  count: positive,
  route: z.object({ paths: z.array(z.object({
    distance: positive, cost: z.object({ duration: positive }),
  })).min(1) }),
})
const success = z.object({ status: z.literal("1"), infocode: z.literal("10000") })

export function validPoint(point: string) {
  if (!/^-?\d{1,3}(\.\d{1,6})?,-?\d{1,2}(\.\d{1,6})?$/.test(point)) return false
  const [lng, lat] = point.split(",").map(Number)
  return Math.abs(lng) <= 180 && Math.abs(lat) <= 90 && (lng !== 0 || lat !== 0)
}

export function samePoint(a: string, b: string) {
  return a.split(",").map(Number).join(",") === b.split(",").map(Number).join(",")
}

// Share in-flight reads, cache validated projections only, and briefly cool down failures.
function cached<T>(ttl: number, load: (id: string) => Promise<T>, valid: (data: T) => boolean) {
  const entries = new Map<string, { until: number; pending: Promise<T | null> }>()
  return async (id: string) => {
    const hit = entries.get(id)
    if (hit && hit.until > Date.now()) {
      const data = await hit.pending
      if (!data || valid(data)) return data
    }
    if (entries.size >= 64) entries.delete(entries.keys().next().value!)
    const entry = { until: Infinity, pending: load(id).then(data => {
      if (!valid(data)) throw new Error()
      entry.until = Date.now() + ttl
      return data
    }).catch(() => {
      // Transport exceptions may contain the full URL. Never log, persist or rethrow them.
      entry.until = Date.now() + minute
      return null
    }) }
    entries.set(id, entry)
    return entry.pending
  }
}

function fresh(hours: number) {
  return (value: { reporttime: string }) => {
    const age = Date.now() - Date.parse(value.reporttime)
    return age >= 0 && age < hours * 60 * minute
  }
}

export function createAmap(key: string, request = fetch) {
  async function get(path: string, params: Record<string, string>) {
    const url = new URL(path, "https://restapi.amap.com")
    url.search = new URLSearchParams({ ...params, key }).toString()
    const response = await request(url, { redirect: "error", signal: AbortSignal.timeout(3000) })
    if (!response.ok) throw new Error()
    const data: unknown = await response.json()
    success.parse(data)
    return data
  }

  async function weather(city: string, extensions: "base" | "all") {
    return get("/v3/weather/weatherInfo", { city, extensions })
  }

  const current = cached(15 * minute, async city => {
    const { lives } = z.object({ lives: z.array(live) }).parse(await weather(city, "base"))
    const item = lives.find(row => row.adcode === city)
    if (!item) throw new Error()
    return item
  }, fresh(2))

  const outlook = cached(60 * minute, async city => {
    const { forecasts } = z.object({ forecasts: z.array(forecast) }).parse(await weather(city, "all"))
    const item = forecasts.find(row => row.adcode === city)
    if (!item) throw new Error()
    return item
  }, fresh(24))

  const walk = cached(360 * minute, async id => {
    const [origin, destination] = id.split("|")
    const data = await get("/v5/direction/walking", { origin, destination, show_fields: "cost" })
    const seconds = walking.parse(data).route.paths[0].cost.duration
    if (seconds > 24 * 3600) throw new Error()
    return Math.ceil(seconds / 60)
  }, () => true)

  const configured = Boolean(key.trim())
  return {
    configured,
    async weather(city: string) {
      if (!configured || !/^[1-9]\d{5}$/.test(city)) return null
      const [now, days] = await Promise.all([current(city), outlook(city)])
      return { now, days }
    },
    async walkMinutes(origin: string, destination: string) {
      if (!configured || !validPoint(origin) || !validPoint(destination) || samePoint(origin, destination)) return null
      return walk(origin + "|" + destination)
    },
  }
}
