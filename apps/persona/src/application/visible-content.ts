import { config } from "../infra/config/index.js"

const localPath = /\\|file:\/|[a-z]:\/(?!\/)|(?:~|\.\.?)\/|(?:^|\s)\/\/|\/(?:users|home|root|tmp|var|etc|opt|mnt|usr|volumes|private|workspaces?|srv|data)\//i
const assignment = /(?:token|secret|password|(?:api|secret|private)[-_ ]?key|authorization|密钥|密码|令牌)["']?\s*[:=]\s*\S/i
const credential = /bearer\s+\S|-----BEGIN .*PRIVATE KEY|:\/\/[^/\s]+@/i
const keyPrefix = /(?:^|[^a-z0-9])(?:sk-|gh[pousr]_|github_pat_|xox[baprs]-|AKIA|eyJ[\w-]+\.)[\w-]{6,}|\d{6,}:[\w-]{20,}/i

export function containsSecret(value: string): boolean {
  return [config.orcaSyncToken, config.openaiApiKey, config.hermesApiKey, config.analysisApiKey, config.telegramToken]
    .some(secret => secret && value.includes(secret))
}

export function unsafeDisplayText(value: string): boolean {
  const normalized = value.normalize("NFKC")
  return containsSecret(value) || [localPath, assignment, credential, keyPrefix].some(pattern => pattern.test(normalized))
}

const privateFields = /(?:telegram|chat|user|message|device)[_ -]?id\b|reply_to\b|memory_patch|hidden_assumptions|(?:^|\W)(?:critic|research(?:er)?|archivist|payload|metadata|authorization|api[_ -]?key|password|secret|token)\b|密码|密钥|令牌|验证码|身份证|银行卡/i
const personalData = /\d{11,}|[\w.+-]{1,64}@[\w.-]{1,253}\.\w+/

export function isReviewableText(value: string): boolean {
  const normalized = value.normalize("NFKC")
  return Boolean(value.trim()) && !unsafeDisplayText(value) && !privateFields.test(normalized) && !personalData.test(normalized)
}
