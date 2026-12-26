import { normalizeMaimemoKey } from "../infra/maimemo.js"
import { createHash, timingSafeEqual } from "node:crypto"
import { z } from "zod"
import { config } from "../infra/config/index.js"
import { unsafeDisplayText } from "../domain/event/visibility.js"
import { queryOne } from "../infra/db/pool.js"

const botIdentity = z.strictObject({
  name: z.string().trim().min(1).max(64).regex(/^[\p{L}\p{N}][\p{L}\p{N} _.-]*$/u)
    .refine(name => !unsafeDisplayText(name) && name.toLowerCase() !== "user"),
  token: z.string().trim().min(32).max(4096).regex(/^[!-~]+$/),
})

// A roster replaces the single credential. Never fall back to the previous
// token on a malformed or ambiguous configuration.
export function botIdentities() {
  const roster = process.env.PROJECT_PROGRESS_BOTS
  try {
    const result = z.array(botIdentity).min(1).max(64).safeParse(roster === undefined
      ? [{ name: process.env.PROJECT_PROGRESS_BOT_NAME ?? "Bot", token: process.env.PROJECT_PROGRESS_BOT_TOKEN }]
      : JSON.parse(roster))
    if (result.success && new Set(result.data.map(bot => bot.token)).size === result.data.length &&
        new Set(result.data.map(bot => bot.name)).size === result.data.length) return result.data
  } catch {
    // Never log configuration or parser errors containing credentials.
  }
  return []
}

export function authorizeBot(supplied: string | undefined, scope: "study" | "project") {
  if (!supplied) return null
  const digest = createHash("sha256").update(supplied).digest()
  const identities = botIdentities()
  if (scope === "study") {
    const planner = botIdentity.safeParse({ name: "考研规划师", token: process.env.STUDY_PLANNER_BOT_TOKEN })
    if (planner.success) identities.push(planner.data)
  }
  const match = identities.find(bot => timingSafeEqual(digest, createHash("sha256").update(bot.token).digest()))
  if (!match) return null
  if ([config.orcaSyncToken, normalizeMaimemoKey(process.env.MAIMEMO_API_TOKEN), config.telegramToken, config.analysisApiKey,
      config.hermesApiKey, config.openaiApiKey, config.analysisFallbackKey,
      normalizeMaimemoKey(queryOne("SELECT api_key FROM maimemo_config WHERE id=1")?.api_key)].includes(supplied)) return null
  const hash = digest.toString("hex")
  if (queryOne(`SELECT 1 FROM mobile_access_tokens WHERE token_hash=?
    UNION ALL SELECT 1 FROM mobile_refresh_tokens WHERE token_hash=?`, [hash, hash])) return null
  return { name: match.name }
}

export function containsBotCredential(payload: unknown) {
  const tokens = [...botIdentities().map(bot => bot.token), process.env.STUDY_PLANNER_BOT_TOKEN?.trim()]
  const serialized = JSON.stringify(payload)
  return tokens.some(token => token && token.length >= 32 && serialized.includes(JSON.stringify(token).slice(1, -1)))
}
