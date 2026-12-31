export interface Week {
  days: (number | null)[]
  total: number | null
  reading: number | null
  listening: number | null
}

export interface Progress {
  percent: number | null
  seconds: number | null
}

export type Query =
  | { kind: "week"; monday: number; consent: true }
  | { kind: "shelf" }
  | { kind: "progress" | "notes"; index: number }
  | { kind: "clear" | "close" }

const shanghai = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit",
})

export function naturalDate(time = Date.now()): string {
  return shanghai.format(time)
}

// Align to the official week containing the requested civil date, even across New Year.
export function mondayOf(date: string): number {
  const midnight = Date.parse(date + "T00:00:00+08:00") / 1000
  const weekday = new Date(date + "T00:00:00Z").getUTCDay()
  return midnight - ((weekday + 6) % 7) * 86400
}

export function duration(seconds: number | null): string {
  if (seconds == null) return "无数据"
  if (seconds < 60) return seconds + " 秒"
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor(seconds / 60) % 60
  const rest = seconds % 60
  return [hours && hours + " 小时", minutes && minutes + " 分钟", rest && rest + " 秒"]
    .filter(Boolean).join(" ")
}
