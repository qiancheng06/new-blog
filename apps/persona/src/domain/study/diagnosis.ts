import { classifyTodayItems, type CumulativeMasteredCounts } from "./lexicon.js"
import { addDays, daysBetween, studyDay } from "./time.js"

export type Word = {
  voc_id: string
  voc_spelling: string
  first_response: "WELL_FAMILIAR" | "FAMILIAR" | "VAGUE" | "FORGET" | "CANCEL_WELL_FAMILIAR" | "STUDY_RESPONSE_UNSPECIFIED"
  is_new: boolean
  is_finished: boolean
}
export type RecordRow = {
  voc_id: string
  add_date?: string
  next_study_date?: string
  last_response?: string
  tags?: string[] | null
}
const clock = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai" })
export const shanghai = (date: string) => clock.format(Date.parse(date))

function counts(words: Word[]) {
  const count = (response: Word["first_response"]) => words.filter(w => w.first_response === response).length
  const wellFamiliar = count("WELL_FAMILIAR"), familiar = count("FAMILIAR")
  const vague = count("VAGUE"), forget = count("FORGET")
  const attempted = wellFamiliar + familiar + vague + forget
  const knownRate = attempted ? (wellFamiliar + familiar) / attempted : 0
  const trueNewDensity = attempted ? (vague + forget) / attempted : 0
  const kind = knownRate >= 0.65 ? "screening" :
    trueNewDensity >= 0.65 && wellFamiliar / attempted < 0.05 ? "high_density" : "mixed"
  return { total: words.length, finished: words.filter(w => w.is_finished).length,
    wellFamiliar, familiar, vague, forget, unstarted: words.length - attempted, knownRate, trueNewDensity, kind }
}

// Irregular root changes that simple suffix removal cannot recover.
const families = [
  ["exhibit", "exhibition"], ["history", "historian", "historical"], ["identify", "identity", "identification"],
  ["justify", "justice", "prejudice", "justification"], ["religion", "religious"],
  ["intelligent", "intelligence", "intellectual", "intellect"],
]
function stem(word: string) {
  const family = families.find(group => group.includes(word))
  if (family) return family[0]
  const base = word.replace(/(?:ations?|ative|ate|itions?|ions?|ives?|ments?|ness|able|ally|ly|ed|ing|ers?|s)$/, "")
  return base.length >= 4 ? base : word
}

function clusters(words: Word[]) {
  const groups = new Map<string, Set<string>>()
  for (const w of words) {
    if (w.is_finished && w.first_response !== "VAGUE" && w.first_response !== "FORGET") continue
    const word = w.voc_spelling.toLowerCase()
    if (!/^[a-z]{2,40}$/.test(word)) continue
    const key = stem(word)
    const group = groups.get(key) ?? new Set<string>()
    group.add(word)
    groups.set(key, group)
  }
  return Array.from(groups.values(), g => [...g].sort()).filter(g => g.length >= 2)
    .sort((a, b) => b.length - a.length || a[0].localeCompare(b[0], "en")).slice(0, 8).map(g => g.slice(0, 3))
}

function advice(risk: string, cliff: boolean) {
  const rows: { code: string; level: string; title: string; detail: string }[] = []
  const stop = risk === "avalanche_risk"
  if (stop) rows.push({ code: "pause", level: "alert", title: "停新保复习", detail: "立即暂停两轨新词，先清复习积压，压力回落后再恢复下列额度。" })
  rows.push(
    { code: "cap", level: risk === "safe" ? "info" : "watch", title: "按真生词控量", detail: "两轨合计每天以模糊和忘记 80–100 词为上限，达到上限就停新。" },
    { code: "screen", level: cliff ? "watch" : "info", title: cliff ? "筛选后难度上升" : "熟词筛选",
      detail: "每天限时 45–60 分钟，熟词快速标记太简单或认识。筛选时每分钟 3–4 词不能外推到密集批次。" },
    { code: "dense", level: "info", title: "密集轨轻量首轮",
      detail: "纯生词每词 1–2.5 分钟属常见节奏。每天 60 分钟、30–50 新词，首轮每词 40–60 秒，只记发音和一个核心考义，拼写与偏义留给复习。" },
    { code: "sleep", level: "info", title: "守住就寝时间", detail: "按作息截止，最后 10 分钟回忆薄弱词，未开始的词移到明天。" },
  )
  return rows
}

export function diagnose(asOf: string, progress: { finished: number; total: number; study_time: number },
  words: Word[], records: RecordRow[], stickingCount: number, incomplete = false,
  cumulative: CumulativeMasteredCounts = { highschool3500: 0, kaoyanCore: 0 }) {
  const { vague, forget, knownRate, trueNewDensity, finished } = counts(words)
  const { breakdown: lexiconBreakdown } = classifyTodayItems(words, cumulative)
  const newCount = words.filter(w => w.is_new).length
  const unfinished = words.filter(w => !w.is_finished)
  const unstartedCount = unfinished.filter(w => w.first_response === "STUDY_RESPONSE_UNSPECIFIED").length
  const summary = { finished: progress.finished, total: progress.total, studyMinutes: Math.round(progress.study_time / 60000),
    newCount, reviewCount: words.length - newCount, unstartedCount, inProgressCount: unfinished.length - unstartedCount,
    trueNewCount: vague + forget, knownRate, trueNewDensity }
  const day = studyDay(Date.parse(asOf))
  const due = Array<number>(7).fill(0)
  const added = new Map<string, string>()
  for (const record of records) {
    if (record.add_date) added.set(record.voc_id, new Date(record.add_date).toISOString())
    if (!record.next_study_date) continue
    const offset = daysBetween(day, shanghai(record.next_study_date))
    if (record.last_response === "WELL_FAMILIAR" && offset > 365) continue
    if (offset >= 1 && offset <= 7) due[offset - 1]++
  }
  const groups = new Map<string, Word[]>()
  // progress.total is the app's loose upper bound; only mark partial when items cannot cover finished or upstream/records are incomplete.
  let partial = incomplete || words.length < progress.finished || finished < progress.finished
  for (const word of words) {
    const date = added.get(word.voc_id)
    if (!date) {
      // Unstarted/unfinished words today may not have a study record yet; do not fabricate a batch or degrade healthy accounts.
      if (word.is_finished) partial = true
      continue
    }
    const group = groups.get(date) ?? []
    group.push(word)
    groups.set(date, group)
  }
  const batches = [...groups.keys()].sort().map(addedAt => ({ addedAt, ...counts(groups.get(addedAt)!) }))
  const firstScreen = batches.findIndex(b => b.kind === "screening")
  const cliff = firstScreen >= 0 && batches.slice(firstScreen + 1).some(b => b.trueNewDensity >= 0.65)
  const backlog = unfinished.filter(w => !w.is_new).length
  const riskLevel = backlog >= 250 || due.slice(0, 3).some(n => n >= 250) ? "avalanche_risk" :
    partial || cliff || due.some(n => n >= 150) || summary.trueNewCount > 100 ? "watch" : "safe"
  const forecast = {
    next3Days: due.slice(0, 3).map((due, i) => ({ date: addDays(day, i + 1), due })),
    next3dTotal: due[0] + due[1] + due[2], next7dTotal: due.reduce((a, b) => a + b), stickingCount, riskLevel,
  }
  return { asOf, partial, summary, batches, forecast, cognateClusters: clusters(words), recommendations: advice(riskLevel, cliff), lexiconBreakdown }
}
