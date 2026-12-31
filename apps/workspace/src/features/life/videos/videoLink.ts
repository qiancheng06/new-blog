export interface VideoLink {
  platform: "bilibili" | "douyin"
  url: string
  key: string
  label: string
}

function numberParam(params: URLSearchParams, name: string) {
  const values = params.getAll(name)
  if (!values.length) return undefined
  if (values.length !== 1 || !/^\d{1,9}$/.test(values[0])) return null
  return Number(values[0])
}

/** Rebuild from known path shapes. Never follow a redirect or carry opaque query data. */
export function parseVideoUrl(input: string): VideoLink | null {
  const match = /^https:\/\/([a-z0-9.]+)(\/[a-z0-9_/-]*)(?:\?([^#\s\\]*))?(?:#[^\s\\]*)?$/i.exec(input)
  if (!match || /[\u0000-\u001f\u007f]/.test(input)) return null
  const [, host, path, query] = match
  const domain = host.toLowerCase()
  const params = new URLSearchParams(query)
  if (domain === "b23.tv" || domain === "v.douyin.com") {
    const code = /^\/([a-zA-Z0-9_-]{1,80})\/?$/.exec(path)?.[1]
    if (!code) return null
    const bili = domain === "b23.tv"
    const url = "https://" + domain + "/" + code
    return { platform: bili ? "bilibili" : "douyin", key: "short:" + url, url, label: (bili ? "B站" : "抖音") + "短链 · " + code }
  }
  if (["bilibili.com", "www.bilibili.com", "m.bilibili.com"].includes(domain)) {
    const id = /^\/video\/(BV[A-Za-z0-9]{10})\/?$/.exec(path)?.[1]
    const part = numberParam(params, "p")
    const time = numberParam(params, "t")
    if (!id || part === null || part === 0 || time === null) return null
    const keep = new URLSearchParams()
    if (part && part > 1) keep.set("p", String(part))
    if (time) keep.set("t", String(time))
    return {
      platform: "bilibili",
      key: "bilibili:" + id + ":p" + (part ?? 1),
      url: "https://www.bilibili.com/video/" + id + (keep.size ? "?" + keep : ""),
      label: "B站 · " + id + (part ? " · P" + part : ""),
    }
  }
  if (["douyin.com", "www.douyin.com", "m.douyin.com", "www.iesdouyin.com"].includes(domain)) {
    const video = /^\/(?:share\/)?video\/(\d{1,20})\/?$/.exec(path)?.[1]
    const modal = params.getAll("modal_id")
    const id = video ?? (domain !== "www.iesdouyin.com" && /^\/(?:discover|jingxuan|user\/[a-zA-Z0-9_-]+)?\/?$/.test(path)
      && modal.length === 1 ? modal[0] : "")
    if (!/^[1-9]\d{0,19}$/.test(id)) return null
    return { platform: "douyin", key: "douyin:" + id, url: "https://www.douyin.com/video/" + id, label: "抖音 · " + id }
  }
  return null
}

/** Accept one explicit share at a time, including a bare BV number. */
export function parseVideoShare(text: string): VideoLink | null {
  const value = text.trim()
  if (/^BV[A-Za-z0-9]{10}(?:\?[pt]=\d+(?:&[pt]=\d+)?)?$/.test(value)) {
    return parseVideoUrl("https://www.bilibili.com/video/" + value)
  }
  const links = value.match(/https?:\/\/[^\s，。！？、；：”“‘’《》【】（）<>"']+/gi)
  if (links?.length !== 1 || (value.match(/https?:\/\//gi)?.length ?? 0) !== 1) return null
  const before = value.slice(0, value.indexOf(links[0]))
  if (/[A-Za-z0-9_:/\\@=.?&-]$/.test(before)) return null
  return parseVideoUrl(links[0].replace(/[.,!;)\]]+$/, ""))
}
