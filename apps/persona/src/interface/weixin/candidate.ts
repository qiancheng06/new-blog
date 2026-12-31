import { isReviewableText } from "../../domain/event/visibility.js"
import { addDays, dateField, instant, minute, studyDay, timestamp, timeField } from "../../domain/study/time.js"

const dayOffsets = { 今天: 0, 明天: 1, 后天: 2 }
const day = /今天|明天|后天|\d{4}-\d{2}-\d{2}|\d{4}年\d{1,2}月\d{1,2}日/
const clock = /(?:(凌晨|早上|上午|中午|下午|晚上)\s*)?(\d{1,2}|[零一二两三四五六七八九十]{1,3})\s*(?::\s*(\d{2})|点(?:(半)|(\d{1,2}分?|[零一二两三四五六七八九十]{1,3}分))?)/
const when = new RegExp("(" + day.source + ")\\s*" + clock.source, "g")
const otherTime = /今天|明天|后天|昨天|大后天|今晚|明晚|周[一二三四五六日天]|星期|每天|每月|早上|凌晨|上午|中午|下午|晚上|[零一二两三四五六七八九十\d]点|\d\s*(?:[:年月日号]|分钟后|小时后)|时区|时间|UTC|GMT|[+-]\d\d:?\d\d/i

function number(s: string) {
  if (/^\d+$/.test(s)) return Number(s)
  const digits = "零一二三四五六七八九"
  if (s === "两") return 2
  const tens = /^([二三四五]?)十([一二三四五六七八九]?)$/.exec(s)
  if (tens) return (tens[1] ? digits.indexOf(tens[1]) : 1) * 10 + digits.indexOf(tens[2])
  return /^零?[一二三四五六七八九零]$/.test(s) ? digits.indexOf(s.slice(-1)) : NaN
}

const pad = (n: number) => String(n).padStart(2, "0")

// Relative dates refer to the sender's Shanghai calendar day, even across midnight.
// The study-day boundary only affects how the confirmed reminder is grouped.
export function candidate(text: string, sentAt: number, now: number) {
  const value = text.normalize("NFKC").replace(/\s+/g, " ").trim()
    .replace(/^(?:请)?(?:帮我)?(?:提醒我|添加待办|待办)[: ]*/, "")
    .replace(/[。！!]$/, "")
  if (!isReviewableText(value) || /[\p{Cc}\p{Cf}]|(?:^|\s)[/!]|MEDIA:|https?:|确认|取消|大后天|[;；]/iu.test(value)) return
  const matches = [...value.matchAll(when)]
  if (matches.length !== 1) return
  const [part, dateWord, period, hour, minutes, half, pointMinutes] = matches[0]
  if (!value.startsWith(part) && !value.endsWith(part)) return
  let date = dateWord
  if (Object.hasOwn(dayOffsets, dateWord)) {
    const local = timestamp(Math.floor(sentAt / minute) * minute)
    date = addDays(local.slice(0, 10), dayOffsets[dateWord as keyof typeof dayOffsets])
  } else if (dateWord.includes("年")) {
    const [y, m, d] = dateWord.split(/[年月日]/)
    date = [y, pad(Number(m)), pad(Number(d))].join("-")
  }
  let h = number(hour)
  if (period) {
    if (h < 0 || h > 12) return
    if (period === "中午" && h !== 12) return
    if (period === "下午" || period === "晚上") {
      if (h === 0 || h === 12) return
      h += 12
    } else if (period === "凌晨" && h === 12) h = 0
    else if (period !== "中午" && h === 12) return
  }
  const time = pad(h) + ":" + (minutes ?? (half ? "30" : pad(number(pointMinutes?.replace("分", "") ?? "0"))))
  if (!dateField.safeParse(date).success || !timeField.safeParse(time).success) return
  const fireAt = instant(date, time)
  if (fireAt <= now) return
  const title = value.replace(part, "").replace(/^[,、: ]*(?:提醒我)?[,、: ]*|[,、: ]+$/g, "")
  if (!title || title.length > 120 || otherTime.test(title) ||
    /^[\d:/+!.-]|^(?:[零一二两三四五六七八九十]|半|分|秒|或|到|至|am|pm)|\b[A-Z]{2,3}[T]\b/i.test(title)) return
  return { title, date, time, fireAt, studyDate: studyDay(fireAt) }
}
