import { query, run } from "../../infra/db/pool.js"
import { classifyWord, isKnownResponse, type CumulativeMasteredCounts, type MasteredWordEntry } from "./lexicon.js"
import { shanghai } from "./diagnosis.js"
import { studyDay } from "./time.js"
import type { fetchDiagnosis } from "../../infra/maimemo-diagnosis.js"

// StudyRecord is the latest feedback per word, not a daily completion log.
// Only a timestamp with an offset can place feedback on one side of 03:00.
export function recordHistoricalFamiliarWords(
  account: string,
  records: Awaited<ReturnType<typeof fetchDiagnosis>>["records"],
  asOf: string,
) {
  const today = studyDay(Date.parse(asOf))
  for (const row of records) {
    if (!row.voc_spelling || !row.last_response || !isKnownResponse(row.last_response) ||
      !row.last_study_date?.includes("T") || row.study_count === 0) continue
    const last = Date.parse(row.last_study_date)
    if (!Number.isFinite(last)) continue
    const first = row.first_study_date
    if (first && (first.includes("T") ? Date.parse(first) > last : first > shanghai(row.last_study_date))) continue
    const date = studyDay(last)
    if (date >= today) continue
    const { canonical, track } = classifyWord(row.voc_spelling)
    if (!canonical || track === "extended") continue
    recordMasteredLexiconWords(account, date, [{ canonical, track, masteryState: "familiar" }], asOf)
  }
}

export function recordMasteredLexiconWords(
  account: string,
  studyDate: string,
  entries: ReadonlyArray<MasteredWordEntry>,
  updatedAt: string,
): void {
  if (!account || entries.length === 0) return
  for (const entry of entries) {
    run(
      `INSERT INTO study_vocab_mastered_words(
         account, track, canonical_word, mastery_state, first_seen_date, last_seen_date, updated_at
       ) VALUES (?,?,?,?,?,?,?)
       ON CONFLICT(account, track, canonical_word) DO UPDATE SET
         mastery_state = CASE
           WHEN study_vocab_mastered_words.mastery_state = 'finished' OR excluded.mastery_state = 'finished'
           THEN 'finished'
           ELSE 'familiar'
         END,
         first_seen_date = CASE
           WHEN excluded.first_seen_date < study_vocab_mastered_words.first_seen_date
           THEN excluded.first_seen_date
           ELSE study_vocab_mastered_words.first_seen_date
         END,
         last_seen_date = CASE
           WHEN excluded.last_seen_date > study_vocab_mastered_words.last_seen_date
           THEN excluded.last_seen_date
           ELSE study_vocab_mastered_words.last_seen_date
         END,
         updated_at = CASE
           WHEN excluded.updated_at >= study_vocab_mastered_words.updated_at
           THEN excluded.updated_at
           ELSE study_vocab_mastered_words.updated_at
         END
       WHERE excluded.first_seen_date < study_vocab_mastered_words.first_seen_date
          OR excluded.last_seen_date > study_vocab_mastered_words.last_seen_date
          OR (excluded.mastery_state = 'finished' AND study_vocab_mastered_words.mastery_state = 'familiar')`,
      [account, entry.track, entry.canonical, entry.masteryState, studyDate, studyDate, updatedAt],
    )
  }
}

export function getCumulativeMasteredCounts(account: string): CumulativeMasteredCounts {
  if (!account) return { highschool3500: 0, kaoyanCore: 0 }
  const rows = query<{ track: string; total: number }>(
    `SELECT track, COUNT(*) AS total
     FROM study_vocab_mastered_words
     WHERE account=?
     GROUP BY track`,
    [account],
  )
  let highschool3500 = 0
  let kaoyanCore = 0
  for (const row of rows) {
    if (row.track === "highschool_3500") highschool3500 = row.total
    else if (row.track === "kaoyan_core") kaoyanCore = row.total
  }
  return { highschool3500, kaoyanCore }
}
