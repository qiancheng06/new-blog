import { Resolver } from "node:dns/promises"
import * as http from "node:http"
import * as https from "node:https"
import { BlockList, isIP, SocketAddress } from "node:net"
import { networkInterfaces } from "node:os"

const maxBytes = 1024 * 1024
const maxRedirects = 3
const excluded = new BlockList()
for (const cidr of [
  "0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8", "169.254.0.0/16",
  "172.16.0.0/12", "192.0.0.0/24", "192.0.2.0/24", "192.31.196.0/24", "192.52.193.0/24",
  "192.88.99.0/24", "192.168.0.0/16", "192.175.48.0/24", "198.18.0.0/15",
  "198.51.100.0/24", "203.0.113.0/24", "224.0.0.0/4", "240.0.0.0/4",
  "168.63.129.16/32", // Azure platform virtual address
  "2001::/23", "2001:db8::/32", "2002::/16", "3ffe::/16", "3fff::/20",
]) {
  const [ip, bits] = cidr.split("/")
  excluded.addSubnet(ip, Number(bits), isIP(ip) === 4 ? "ipv4" : "ipv6")
}
const globalV6 = new BlockList()
globalV6.addSubnet("2000::", 3, "ipv6")

export class Unavailable extends Error {}

const blocked = "仅支持无需凭据的公开 HTTP(S) 标准端口地址。"
export const videoReason = "未确认可公开授权获取的字幕或文字稿。请在正文中粘贴有权使用的字幕或文字稿。"

function canonical(ip: string) {
  const family = isIP(ip)
  if (!family || ip.includes("%")) throw new Unavailable(blocked)
  return new SocketAddress({ address: ip, family: family === 4 ? "ipv4" : "ipv6" }).address
}

function validateAddress(ip: string, local: Set<string>) {
  const address = canonical(ip)
  const v6 = isIP(address) === 6
  if (local.has(address) || (v6 && !globalV6.check(address, "ipv6")) ||
      excluded.check(address, v6 ? "ipv6" : "ipv4")) throw new Unavailable(blocked)
  return address
}

function destination(raw: string, previous?: URL) {
  if (!raw || raw.length > 4096 || /[\s\\\x00-\x1f\x7f]/.test(raw) ||
      (!previous && !/^https?:\/\/[^/]/i.test(raw)) || /^(?:https?:)?\/{2,}[^/?#]*@/i.test(raw)) {
    throw new Unavailable(blocked)
  }
  const url = new URL(raw, previous)
  if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || url.port ||
      (previous?.protocol === "https:" && url.protocol !== "https:")) throw new Unavailable(blocked)
  for (const key of url.searchParams.keys()) {
    if (/(?:^|[_-])(?:auth|authorization|(?:access|auth|refresh|id)?token|secret|password|passwd|pwd|session|sessionid|sessdata|sid|jwt|clientsecret|signature|sig|(?:api[_-]?)?key|credential|cookie|accesskey|bearer)(?:$|[_-])/i.test(key)) {
      throw new Unavailable(blocked)
    }
  }
  const host = url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "")
  const video = /(^|\.)(bilibili\.com|b23\.tv|douyin\.com|iesdouyin\.com)$/i.test(host)
  if (!isIP(host) && (!host.includes(".") || host.length > 253 ||
      host.split(".").some(label => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label)) ||
      /(^|\.)(localhost|local|localdomain|lan|home|internal|corp|intranet|invalid|test|onion|arpa|metadata\.google\.com)$/i.test(host))) {
    throw new Unavailable(blocked)
  }
  url.hash = ""
  return { url, host, video }
}

export interface Network {
  resolve(host: string, signal: AbortSignal): Promise<string[]>
  localAddresses(): string[]
  request(options: https.RequestOptions): http.ClientRequest
}

export const publicNetwork: Network = {
  async resolve(host, signal) {
    const resolver = new Resolver({ timeout: 2500, tries: 1 })
    const cancel = () => resolver.cancel()
    signal.addEventListener("abort", cancel, { once: true })
    function noData(error: NodeJS.ErrnoException): string[] {
      if (error.code === "ENODATA") return []
      throw error
    }
    try {
      const records = await Promise.all([resolver.resolve4(host).catch(noData), resolver.resolve6(host).catch(noData)])
      return records.flat()
    } finally {
      signal.removeEventListener("abort", cancel)
      cancel()
    }
  },
  localAddresses: () => Object.values(networkInterfaces()).flatMap(list => list?.map(item => item.address) ?? []),
  request: options => options.protocol === "https:" ? https.request(options) : http.request(options),
}

async function get(url: URL, host: string, network: Network, signal: AbortSignal) {
  signal.throwIfAborted()
  const addresses = isIP(host) ? [host] : await network.resolve(host, signal)
  signal.throwIfAborted()
  const local = new Set(network.localAddresses().map(canonical))
  const [ip] = addresses.map(address => validateAddress(address, local))
  if (!ip) throw new Unavailable(blocked)
  const secure = url.protocol === "https:"
  const port = secure ? 443 : 80
  return new Promise<http.IncomingMessage>((resolve, reject) => {
    // Dial the numeric address only. Keep the original authority for Host and TLS validation.
    const request = network.request({
      protocol: url.protocol, hostname: ip, family: isIP(ip), port, agent: false, signal,
      method: "GET", path: url.pathname + url.search, maxHeaderSize: 16 * 1024,
      servername: isIP(host) ? "" : host, rejectUnauthorized: true,
      headers: { Host: url.host, Accept: "text/html, text/plain, text/vtt", "Accept-Encoding": "identity" },
    })
    let verified = false
    request.on("error", reject)
    request.once("close", () => reject(new Error("request closed")))
    request.once("response", response => {
      if (verified) resolve(response)
      else request.destroy(new Unavailable(blocked))
    })
    request.once("socket", socket => {
      socket.once(secure ? "secureConnect" : "connect", () => {
        try {
          if (socket.remotePort !== port || validateAddress(socket.remoteAddress ?? "", local) !== ip) {
            throw new Unavailable(blocked)
          }
          signal.throwIfAborted()
          verified = true
          request.end()
        } catch (error) {
          request.destroy()
          reject(error)
        }
      })
    })
  })
}

async function readPage(response: http.IncomingMessage) {
  const type = response.headers["content-type"] ?? ""
  const mime = type.split(";")[0].trim().toLowerCase()
  const encoding = response.headers["content-encoding"]?.toLowerCase()
  if (response.statusCode !== 200 || !["text/html", "text/plain", "text/vtt"].includes(mime) ||
      (encoding && encoding !== "identity")) throw new Unavailable("无法读取公开网页或纯文本，请手动补充正文。")
  const tooLarge = "网页超过 1 MiB，请手动补充正文。"
  if (Number(response.headers["content-length"]) > maxBytes) throw new Unavailable(tooLarge)
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of response) {
    size += chunk.length
    if (size > maxBytes) throw new Unavailable(tooLarge)
    chunks.push(chunk)
  }
  const charset = /charset\s*=\s*["']?([\w-]+)/i.exec(type)?.[1] ?? "utf-8"
  const text = new TextDecoder(charset, { fatal: true }).decode(Buffer.concat(chunks))
  if (!response.complete || text.includes("\0")) throw new Unavailable("未能读取完整的文字内容。")
  return { text, mime }
}

export async function fetchPage(raw: string, network: Network, signal: AbortSignal, trackParent?: URL) {
  let target = destination(raw, trackParent)
  let video = target.video
  for (let hop = 0; ; hop++) {
    if (trackParent && target.url.origin !== trackParent.origin) throw new Unavailable(videoReason)
    const response = await get(target.url, target.host, network, signal)
    try {
      if (![301, 302, 303, 307, 308].includes(response.statusCode ?? 0)) {
        return { ...await readPage(response), video, url: target.url }
      }
      if (hop >= maxRedirects || !response.headers.location) throw new Unavailable("网页跳转次数过多或缺少目标地址。")
      target = destination(response.headers.location, target.url)
      video ||= target.video
    } finally {
      response.destroy()
    }
  }
}
