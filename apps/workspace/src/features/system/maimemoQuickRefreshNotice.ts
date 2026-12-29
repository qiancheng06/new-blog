import type { DesktopMaimemoQuickRefreshResult } from "../../shared/desktop/desktopBridge"

export const MAIMEMO_DIRECT_TOKEN_URL = "https://open.maimemo.com/open/api/v1/tokens/openapi"

export type MaimemoQuickRefreshNoticeTone = "ok" | "info" | "warn" | "error"

export interface DesktopMaimemoQuickRefreshOutcome {
  tone: MaimemoQuickRefreshNoticeTone
  text: string
  shouldClearInput: boolean
  shouldReloadAll: boolean
}

const LEGACY_SHELL_MANUAL_NOTICE =
  `当前桌面壳版本暂不支持本机更新墨墨授权，请升级桌面端，或复制 ${MAIMEMO_DIRECT_TOKEN_URL} 到系统浏览器领取，再回到下方输入框粘贴保存。`

const MANUAL_FALLBACK_SUFFIX =
  `请重试，或复制 ${MAIMEMO_DIRECT_TOKEN_URL} 到系统浏览器领取，再回到下方输入框粘贴保存。`

/**
 * Resolves the user-visible feedback notice and exact frontend side effects
 * from a sanitized native `desktop_maimemo_quick_refresh` result (or `null` for legacy shells).
 *
 * Semantics:
 * - `null`: legacy desktop shell without IPC support -> actionable manual copy/paste guidance, no side effects.
 * - `cancelled` takes precedence over `ok`: never clears input or reloads config/topology.
 * - `ok === true`: token was already saved by native -> always clears input and reloads config/topology/status
 *   (frontend must not send a duplicate PUT).
 * - `testOk` is evaluated independently:
 *   - `ok && testOk`: tested OK; MUST always preserve native sanitized `message` (e.g. plan refresh failure warning).
 *   - `ok && !testOk`: explicitly informs user token was saved but connection test failed (never claims tested OK).
 * - `expiresAt` is `null` by contract and is never inferred or estimated; validity follows the official site.
 */
export function resolveDesktopMaimemoQuickRefreshOutcome(
  result: DesktopMaimemoQuickRefreshResult | null,
): DesktopMaimemoQuickRefreshOutcome {
  if (!result) {
    return {
      tone: "info",
      text: LEGACY_SHELL_MANUAL_NOTICE,
      shouldClearInput: false,
      shouldReloadAll: false,
    }
  }

  const msg = typeof result.message === "string" ? result.message.trim() : ""

  if (result.cancelled === true) {
    const text = msg
      ? (msg.includes("取消") ? msg : `已取消更新墨墨授权（${msg}）`)
      : "已取消更新墨墨授权。"
    return {
      tone: "info",
      text,
      shouldClearInput: false,
      shouldReloadAll: false,
    }
  }

  if (result.ok) {
    if (result.testOk) {
      const hasSavedPhrase = msg.includes("已保存") || msg.includes("保存成功")
      const hasTestedPhrase = msg.includes("测通") || msg.includes("测试通过")
      const text = !msg
        ? "墨墨授权已保存并测通。"
        : hasSavedPhrase && hasTestedPhrase
          ? msg
          : `墨墨授权已保存并测通：${msg}`
      return {
        tone: "ok",
        text,
        shouldClearInput: true,
        shouldReloadAll: true,
      }
    }

    const alreadyStatesSavedAndTestFailed =
      (msg.includes("已保存") || msg.includes("保存成功"))
      && (msg.includes("测试未通过") || msg.includes("测试失败") || msg.includes("连通失败"))
      && !msg.includes("已测通")
    const text = !msg
      ? "墨墨授权已保存，但连接测试未通过，请确认 Token 有效或稍后点击「测试连通」。"
      : alreadyStatesSavedAndTestFailed
        ? msg
        : `墨墨授权已保存，但连接测试未通过：${msg}`
    return {
      tone: "warn",
      text,
      shouldClearInput: true,
      shouldReloadAll: true,
    }
  }

  const reason = msg ? `${msg}；` : ""
  return {
    tone: "error",
    text: `更新墨墨授权失败：${reason}${MANUAL_FALLBACK_SUFFIX}`,
    shouldClearInput: false,
    shouldReloadAll: false,
  }
}

export function resolveDesktopMaimemoQuickRefreshErrorOutcome(
  error: unknown,
): DesktopMaimemoQuickRefreshOutcome {
  const detail = error instanceof Error && error.message.trim()
    ? error.message.trim()
    : typeof error === "string" && error.trim()
      ? error.trim()
      : "本机更新墨墨授权异常"
  return {
    tone: "error",
    text: `更新墨墨授权失败：${detail}；${MANUAL_FALLBACK_SUFFIX}`,
    shouldClearInput: false,
    shouldReloadAll: false,
  }
}
