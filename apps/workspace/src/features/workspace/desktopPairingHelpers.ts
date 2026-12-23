import { parseMobilePairingQrPayload } from "../ai-console/mobilePairingQr"
import type { DesktopUpdateProgress } from "../../shared/desktop/desktopBridge"

export interface AppliedPairingInput {
  pairingCode: string
  apiBaseUrl: string
  parsedFromUri: boolean
}

/**
 * Accepts either a plain 12-character pairing code or a full `today://pair?v=1&code=...&api=...` URI.
 * When a valid pairing URI is pasted/entered, automatically fills both `pairingCode` and `apiBaseUrl`.
 */
export function applyPairingInputValue(
  rawValue: string,
  currentApiBaseUrl: string,
): AppliedPairingInput {
  const trimmed = rawValue.trim()
  if (trimmed.startsWith("today://pair?")) {
    const parsed = parseMobilePairingQrPayload(trimmed)
    if (parsed) {
      return {
        pairingCode: parsed.pairingCode,
        apiBaseUrl: parsed.apiBaseUrl,
        parsedFromUri: true,
      }
    }
  }
  return {
    pairingCode: rawValue,
    apiBaseUrl: currentApiBaseUrl,
    parsedFromUri: false,
  }
}

export function formatDesktopPairError(error: unknown): string {
  const raw = error instanceof Error ? error.message : typeof error === "string" ? error : ""
  const lower = raw.toLowerCase()
  if (!raw.trim()) {
    return "配对失败，请稍后重试"
  }
  if (lower.includes("invalid or expired") || lower.includes("401")) {
    return "配对码无效或已过期，请重新生成"
  }
  if (lower.includes("too many") || lower.includes("429")) {
    return "尝试次数过多，请稍后再试"
  }
  if (
    lower.includes("unknown command")
    || lower.includes("not found")
    || lower.includes("not allowed")
    || lower.includes("permission")
    || /\bacl\b/.test(lower)
  ) {
    return "当前桌面客户端版本过旧，请前往工作台「客户端下载」安装新版"
  }
  if (
    lower.includes("failed to fetch")
    || lower.includes("network")
    || lower.includes("connect")
    || lower.includes("dns")
    || lower.includes("timeout")
  ) {
    return "无法连接服务端，请检查网络或服务端地址"
  }
  // Keep already-Chinese validation errors concise and readable.
  if (/[\u4e00-\u9fff]/.test(raw)) {
    return raw.trim()
  }
  return "配对失败，请检查配对码与服务端地址"
}

export function computeUpdateProgressPercent(
  receivedBytes: number,
  totalBytes: number,
): number | null {
  if (!Number.isFinite(receivedBytes) || !Number.isFinite(totalBytes) || totalBytes <= 0) {
    return null
  }
  const clamped = Math.max(0, Math.min(receivedBytes, totalBytes))
  return Math.round((clamped / totalBytes) * 100)
}

export function formatDesktopUpdateProgressLabel(progress: DesktopUpdateProgress): string {
  switch (progress.phase) {
    case "downloading": {
      const percent = computeUpdateProgressPercent(progress.receivedBytes, progress.totalBytes)
      return percent !== null ? `正在下载更新（${percent}%）…` : "正在下载更新…"
    }
    case "verifying":
      return "SHA-256 校验中…"
    case "installing":
      return "正在安装并重启…"
    case "cancelled":
      return progress.message || "已取消安装授权，可重新尝试"
    case "error":
      return progress.message || "更新失败，请稍后重试"
    default:
      return "正在处理更新…"
  }
}
