import { NodeTypes, parse, parserOptions, type ElementNode, type TemplateChildNode } from "@vue/compiler-dom"
import { Unavailable } from "./public-http.js"

const omit = /^(script|noscript|style|template|nav|footer|aside|form|input|button|select|textarea|dialog|iframe|object|embed|svg|canvas|video|audio|picture|img|link)$/i
const noise = /(?:^|[\s_-])(?:ad|ads|advert|advertisement|advertising|adslot|adbox|adsbygoogle|sponsored|promo|banner|navbar|nav|navigation|menu|breadcrumb[s]?|sidebar|share|social|comment[s]?|related|recommend(?:ed|ations)?|cookie|newsletter|footer|pagination|toc|广告)(?:$|[\s_-])/i
const block = /^(article|main|section|p|div|blockquote|pre|li|ul|ol|br|hr|h[2-6]|figure|figcaption|tr|td|th|dl|dt|dd)$/i
const contentClass = /(?:^|\s)(?:article|story|post|entry|news)[_-]?(?:body|text|content)(?:$|\s)/i
const complex = "网页结构过于复杂，请手动补充正文。"

function attributes(node: ElementNode) {
  const values: Record<string, string> = Object.create(null)
  for (const prop of node.props) {
    if (prop.type === NodeTypes.ATTRIBUTE) values[prop.name.toLowerCase()] = prop.value?.content ?? ""
  }
  return values
}

function inline(text: string) {
  return text.replace(/[\x00-\x1f\x7f\s]+/g, " ").trim()
}

function heading(nodes: TemplateChildNode[], depth: number): string {
  if (depth > 100) throw new Unavailable(complex)
  return nodes.map(node => {
    if (node.type === NodeTypes.TEXT) return node.content
    if (node.type === NodeTypes.ELEMENT && !omit.test(node.tag)) return heading(node.children, depth + 1)
    return ""
  }).join("")
}

export function article(source: string, video: boolean) {
  // Parse only. Never compile, evaluate directives, load resources, or follow document links.
  if ((source.match(/</g)?.length ?? 0) > 16000 || (source.match(/=/g)?.length ?? 0) > 32000) {
    throw new Unavailable(complex)
  }
  const root = parse(source, {
    delimiters: ["\0{", "}\0"], comments: false, onWarn() {}, onError() {},
    isVoidTag: tag => parserOptions.isVoidTag!(tag.toLowerCase()),
  })
  let title = "", socialTitle = "", firstHeading = ""
  let track = ""
  let winner = "", priority = 0
  const pieces: string[] = []
  const paragraphs: string[] = []

  function visit(nodes: TemplateChildNode[], depth: number, inHeader = false, inParagraph = false) {
    if (depth > 100) throw new Unavailable(complex)
    for (const node of nodes) {
      if (node.type === NodeTypes.TEXT) {
        if (!inHeader) pieces.push(node.content.replace(/\s+/g, " "))
        continue
      }
      if (node.type !== NodeTypes.ELEMENT) continue
      const tag = node.tag.toLowerCase()
      if (tag === "video") {
        video = true
        for (const child of node.children) {
          if (child.type !== NodeTypes.ELEMENT || child.tag.toLowerCase() !== "track") continue
          const { kind, src } = attributes(child)
          if (src && /^(captions|subtitles)$/i.test(kind ?? "subtitles")) track ||= src
        }
      }
      if (omit.test(tag)) continue
      const attr = attributes(node)
      const label = [attr.class, attr.id, attr.role, attr["aria-label"]].join(" ")
      if ("hidden" in attr || attr["aria-hidden"] === "true" || noise.test(label) ||
          /(?:display\s*:\s*none|visibility\s*:\s*hidden)/i.test(attr.style ?? "")) continue
      if (tag === "meta") {
        const key = (attr.property ?? attr.name)?.toLowerCase()
        if (key === "og:title") socialTitle ||= inline(attr.content ?? "")
        if ((key === "og:type" && /^video\b/i.test(attr.content)) || key === "og:video") video = true
        continue
      }
      if (tag === "title" || tag === "h1") {
        if (tag === "title") title ||= inline(heading(node.children, depth + 1))
        else firstHeading ||= inline(heading(node.children, depth + 1))
        continue
      }
      if (block.test(tag)) pieces.push("\n")
      const start = pieces.length
      visit(node.children, depth + 1, inHeader || tag === "header", inParagraph || tag === "p")
      const score = attr.itemprop === "articleBody" || contentClass.test(label) ? 3
        : tag === "article" || attr.role === "article" ? 2
        : tag === "main" || attr.role === "main" || /(?:^|\s)(?:main-)?content(?:$|\s)/i.test(label) ? 1 : 0
      // HTML permits omitting a </p>. Do not repeat the inner paragraphs in the fallback.
      const paragraph = tag === "p" && !inParagraph
      if (paragraph || (score && score >= priority)) {
        const text = pieces.slice(start).join("").split("\n").map(inline).filter(Boolean).join("\n")
        if (paragraph && text) paragraphs.push(text)
        if (score && text && (score > priority || text.length > winner.length)) {
          priority = score
          winner = text
        }
      }
      if (block.test(tag)) pieces.push("\n")
    }
  }
  visit(root.children, 0)
  const name = (socialTitle || title || firstHeading).slice(0, 200)
  const text = winner || paragraphs.join("\n")
  return { ...(name && { title: name }), video, track, content: video || text === name ? "" : text }
}
