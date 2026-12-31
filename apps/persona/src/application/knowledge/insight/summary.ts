import { key, normalize, passages, terms } from "./text.js"

interface Summary {
  summary: string
  points: string[]
  tags: string[]
  suggestedCategory?: string
}

const categories: [string, RegExp][] = [
  ["技术", /编程|代码|数据库|算法|前端|后端|机器学习|人工智能|\b(?:python|typescript|javascript|sqlite|sql|programming|database)\b/u],
  ["学习", /考研|备考|复习|考试|背诵|单词|英语|\b(?:study|exam|vocabulary)\b/u],
  ["美食", /食谱|烹饪|炒菜|烘焙|食材|\b(?:recipe|cooking|baking)\b/u],
  ["运动", /跑步|健身|游泳|骑行|\b(?:running|workout|swimming)\b/u],
  ["旅行", /旅行|旅游|景点|行程|\b(?:travel|itinerary)\b/u],
]

const filler = new Set((
  "需要 这个 那个 通过 使用 进行 没有 大家 大家好 今天 一些 非常 本期 讲解 介绍 聊聊 随后 " +
  "this that these it as be"
).split(" "))

export async function summarize(input: { title: string, url: string, content: string }): Promise<Summary> {
  const candidates = []
  const seen = new Set<string>()
  const frequency = new Map<string, number>()
  for (const raw of passages(input.content)) {
    const identity = key(raw)
    if (seen.has(identity) || /^(?:大家好|谢谢大家|感谢观看|欢迎回来)$/u.test(identity)) continue
    seen.add(identity)
    const tokens = terms(identity).filter(term =>
      term.length > 1 && term.length <= 24 && !/^\d+$/u.test(term) && !filler.has(term))
    for (const term of tokens) frequency.set(term, (frequency.get(term) ?? 0) + 1)
    candidates.push({ raw, tokens, index: candidates.length })
    if (candidates.length === 256) break
  }
  if (!candidates.length) return { summary: "", points: [], tags: [] }

  // Title overlap only boosts words already present in the source.
  const title = new Set(terms(normalize(input.title.slice(0, 512))))
  const weight = (term: string) => Math.min(frequency.get(term)!, 5) + (title.has(term) ? 3 : 0)
  const tags = [...frequency.keys()].sort((a, b) => weight(b) - weight(a)).slice(0, 5)
  const scored = candidates.map(({ raw, tokens, index }) => ({
    raw, index,
    score: tokens.reduce((sum, token) => sum + weight(token), 0) / Math.sqrt(1 + tokens.length),
  })).sort((a, b) => b.score - a.score)
  const inOrder = (start: number, count: number) => scored.slice(start, start + count)
    .sort((a, b) => a.index - b.index).map(item => item.raw)
  const summary = inOrder(0, candidates.length >= 5 ? 2 : 1)
  const points = inOrder(summary.length, 4)
  const topic = normalize([...tags, ...summary, ...points].join(" "))
  const suggestedCategory = categories.find(([, pattern]) => pattern.test(topic))?.[0]
  return { summary: summary.join(" "), points, tags, ...(suggestedCategory ? { suggestedCategory } : {}) }
}
