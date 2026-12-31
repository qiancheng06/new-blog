import { createHmac, timingSafeEqual } from "node:crypto"
import { createServer, type IncomingMessage } from "node:http"
import { minute } from "../../domain/study/time.js"
import { delivery, identity, initializeInbox, purge, receive } from "./inbox.js"

async function readBody(req: IncomingMessage) {
  if (req.method !== "POST" || req.url !== "/weixin" || req.headers["content-type"] !== "application/json") return
  const length = Number(req.headers["content-length"])
  if (!Number.isInteger(length) || length <= 0 || length > 16_384) return
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(chunk)
  return Buffer.concat(chunks)
}

// An invalid opt-in must not prevent Today and Telegram from starting.
export function mountWeixin() {
  try {
    return startWeixin()
  } catch {
    console.error("[weixin] invalid binding or storage unavailable, listener disabled")
  }
}

// Private listener in Persona's network namespace, never on the public API/router.
export function startWeixin(env: NodeJS.ProcessEnv = process.env, now = Date.now) {
  if (env.TODAY_WEIXIN_ENABLED !== "1") return
  const account = identity.parse(env.WEIXIN_ACCOUNT_ID)
  const owner = identity.parse(env.WEIXIN_ALLOWED_USERS)
  const secret = env.TODAY_WEIXIN_SECRET ?? ""
  const port = Number(env.TODAY_WEIXIN_PORT ?? "18643")
  if (owner === account || !/^[a-f0-9]{64}$/.test(secret) || new Set(secret).size < 8 ||
    !Number.isInteger(port) || port < 0 || port > 65535) throw new Error("Invalid Weixin binding")
  const sign = (prefix: string, body: Buffer) => createHmac("sha256", secret).update(prefix).update(body).digest()
  initializeInbox()
  purge(now())
  const server = createServer({ requestTimeout: 5000, headersTimeout: 5000 }, async (req, res) => {
    res.setHeader("Cache-Control", "no-store")
    const deny = () => res.writeHead(403).end()
    try {
      const auth = req.headers.authorization?.match(/^Weixin (\d{13})\.([a-f0-9]{32})\.([a-f0-9]{64})$/)
      if (!auth) return deny()
      const [, sent, nonce, signature] = auth
      const body = await readBody(req)
      const ms = now()
      if (!body || Math.abs(Number(sent) - ms) > minute ||
        !timingSafeEqual(sign("persona.weixin." + sent + "." + nonce + ".", body), Buffer.from(signature, "hex"))) return deny()
      let value: unknown
      try { value = JSON.parse(body.toString("utf8")) } catch { return deny() }
      const result = delivery.safeParse(value)
      if (!result.success) return deny()
      const msg = result.data
      if (msg.account !== account || msg.sender !== owner || msg.chat !== owner ||
        msg.sentAt > ms + 30_000 || msg.sentAt < ms - 5 * minute || msg.text.includes(secret)) return deny()
      const reply = receive(msg, signature, ms)
      if (!reply) return deny()
      const output = Buffer.from(reply)
      res.setHeader("Content-Type", "text/plain; charset=utf-8")
      res.setHeader("X-Weixin-Reply", sign("reply." + signature + ".", output).toString("hex"))
      res.end(output)
    } catch {
      res.writeHead(503).end()
    }
  })
  server.on("error", () => console.error("[weixin] private listener unavailable"))
  server.once("listening", () => {
    const timer = setInterval(() => {
      try { purge(now()) } catch { console.error("[weixin] cleanup deferred") }
    }, minute).unref()
    server.once("close", () => clearInterval(timer))
  })
  return server.listen(port, "127.0.0.1")
}
