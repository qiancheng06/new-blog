const words = new Intl.Segmenter("zh", { granularity: "word" })
const stop = new Set((
  "我 你 他 它 的 了 吗 呢 啊 有 在 是 和 与 或 也 想 请 这 那 能 要 用 把 做 里 中 对 将 并 会 可以 一个 我们 应该 " +
  "为 等 时 个 先 再 该 来 先把 怎么 什么 如何 哪些 多少 怎样 为什么 多久 什么时候 " +
  "the an a are is was were how what when where which why who to for of on in at by with from and or " +
  "do does did i we you can should please"
).split(" "))

export function normalize(value: string): string {
  return value.normalize("NFKC").toLowerCase().trim().replace(/\s+/gu, " ")
}

// Segment only bounded queries and summary candidates. Adjacent single Han
// characters often form one term (考研、离线) that ICU doesn't recognize.
export function terms(text: string): string[] {
  const result = new Set<string>()
  for (const [run] of text.matchAll(/\p{Script=Han}+|[\p{Script=Latin}\d_]+(?:\.[\p{Script=Latin}\d_]+)*(?:\+\+|#)?/gu)) {
    if (!/\p{Script=Han}/u.test(run)) {
      if (!stop.has(run)) result.add(run)
      continue
    }
    let previous = ""
    let pending = ""
    // Keep a trailing single character with its word (数据/库, 计算/机).
    function flush() {
      if (previous && pending.length === 1) result.add(previous + pending)
      else {
        if (previous) result.add(previous)
        if (pending) result.add(pending)
      }
      previous = pending = ""
    }
    for (const { segment } of words.segment(run)) {
      if (stop.has(segment)) flush()
      else if (segment.length === 1) pending += segment
      else {
        flush()
        previous = segment
      }
    }
    flush()
  }
  return [...result]
}

// Keep raw offsets for verbatim quotations, including original whitespace,
// full-width punctuation and case. Avoid splitting a UTF-16 surrogate pair.
function boundary(text: string, offset: number): number {
  return /[\uD800-\uDBFF]/u.test(text.charAt(offset - 1)) && /[\uDC00-\uDFFF]/u.test(text.charAt(offset))
    ? offset - 1 : offset
}

export function* passages(content: string, overlap = 0): Generator<string> {
  let start = 0
  function* through(end: number) {
    while (start < end) {
      const next = boundary(content, Math.min(start + 160, end))
      const raw = content.slice(start, next).trim()
      if (raw && /[\p{L}\p{N}]/u.test(raw)) yield raw
      start = next === end ? end : boundary(content, next - overlap)
    }
  }
  for (const match of content.matchAll(/[。！？!?]+|\.(?=\s|$)|[\r\n]+/gu)) {
    yield* through(match.index + match[0].length)
  }
  yield* through(content.length)
}

export function key(text: string): string {
  return normalize(text).replace(/[。.!?]+$/u, "").trim()
}
