import { key, normalize, passages, terms } from "./text.js"

export { summarize } from "./summary.js"

export interface Doc {
  id: string
  title: string
  url: string
  content: string
  summary: string
  tags: string[]
  note: string
}

function queryTerms(input: string): RegExp[] {
  const cleaned = normalize(input).replace(/请问|帮我|告诉我|一下|关于|有没有|怎么样|是什么|如何|怎样|怎么|为什么|什么时候|什么|哪些|多少|哪里|多久/gu, " ")
  return terms(cleaned).map(term => {
    if (/\p{Script=Han}/u.test(term)) return new RegExp(term, "u")
    // Match AI in AI笔记, but not in email. Only the literal token can vary.
    const literal = term.replace(/[.+]/gu, "\\$&")
    return new RegExp(`(?<![\\p{Script=Latin}\\d_])${literal}(?![\\p{Script=Latin}\\d_])`, "u")
  })
}

export async function rank(query: string, docs: Doc[]): Promise<string[]> {
  if (!query.trim()) return docs.map(doc => doc.id)
  if (query.length > 512) return []
  const matches = queryTerms(query)
  if (!matches.length) return []
  const phrase = normalize(query)
  const scores = docs.map(doc => {
    const fields = [doc.title, doc.tags.join(" "), doc.note, doc.summary, doc.content].map(normalize)
    let coverage = 0
    let score = 0
    // Each distinct term votes once, in its strongest field. Repeating a
    // keyword in the body (or copying it into a summary) adds no votes.
    for (const match of matches) {
      const field = fields.findIndex(text => match.test(text))
      if (field < 0) continue
      coverage++
      score += fields.length - field
    }
    if (coverage === matches.length && fields.some(text => text.includes(phrase))) score += fields.length
    return { id: doc.id, coverage, score }
  })
  return scores.filter(hit => hit.coverage > 0)
    .sort((a, b) => b.coverage - a.coverage || b.score - a.score)
    .map(hit => hit.id)
}

type Source = Pick<Doc, "id" | "title" | "url"> & { quote: string }

// Prefer a window with context on both sides. A cut immediately after the
// last keyword can omit the value that answers the question.
function evidenceScore(quote: string, matches: RegExp[]): number {
  const text = normalize(quote)
  if (text.endsWith("?")) return -1
  let first = text.length
  let last = 0
  for (const pattern of matches) {
    const hit = pattern.exec(text)
    if (!hit) return -1
    first = Math.min(first, hit.index)
    last = Math.max(last, hit.index + hit[0].length)
  }
  return Math.min(16, first) + Math.min(32, text.length - last)
}

export async function ask(question: string, docs: Doc[]): Promise<{ answer: string, sources: Source[] }> {
  const missing = { answer: "未找到相关原文。仅检索了所选资料中的正文或字幕。", sources: [] }
  if (question.length > 512) return missing
  const matches = queryTerms(question)
  if (!matches.length) return missing

  const hits = []
  for (const { id, title, url, content } of docs) {
    // A title, generated summary or personal note is never source evidence.
    // Require all terms in the same excerpt, not scattered across a document.
    const body = normalize(content)
    if (!matches.every(match => match.test(body))) continue
    const heading = normalize(title)
    const relevance = matches.filter(match => match.test(heading)).length
    let best: Source | undefined
    let score = -1
    for (const quote of passages(content, 64)) {
      const value = evidenceScore(quote, matches)
      if (value > score) {
        score = value
        best = { id, title, url, quote }
      }
    }
    if (best) hits.push({ source: best, score, relevance })
  }

  const sources: Source[] = []
  const seen = new Set<string>()
  for (const { source } of hits.sort((a, b) => b.relevance - a.relevance || b.score - a.score)) {
    const identity = key(source.quote)
    if (seen.has(identity)) continue
    seen.add(identity)
    sources.push(source)
    if (sources.length === 3) break
  }
  if (!sources.length) return missing
  const excerpts = sources.map(({ quote }, index) => `[${index + 1}] 「${quote}」`)
  return { answer: ["正文或字幕原文摘录", ...excerpts].join("\n"), sources }
}
