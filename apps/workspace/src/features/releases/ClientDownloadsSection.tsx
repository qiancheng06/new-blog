"use client"

import { useEffect, useRef, useState } from "react"
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Monitor,
  RefreshCw,
  Smartphone,
} from "lucide-react"
import {
  CLIENT_DOWNLOADS_ANCHOR,
  formatReleasePublishedAt,
  formatReleaseSize,
  formatReleaseVersion,
  formatShortSha256,
  getReleaseDownloadUrl,
  type ClientReleaseInfo,
  type LatestReleasesSnapshot,
  type ReleasePlatform,
} from "./releasesApi"

interface ClientDownloadsSectionProps {
  releases: LatestReleasesSnapshot
  loading: boolean
  initialized: boolean
  onRefresh: () => void
}

const LONG_CHANGELOG_THRESHOLD = 72
const COPY_FEEDBACK_MS = 2000

const PLATFORM_META: Record<
  ReleasePlatform,
  {
    labelPrefix: string
    icon: typeof Smartphone
    hint?: string
  }
> = {
  android: {
    labelPrefix: "Android",
    icon: Smartphone,
    hint: "安装后可在 App 设置页内直接检查并覆盖更新",
  },
  windows: {
    labelPrefix: "Windows 桌面端",
    icon: Monitor,
  },
}

export function ClientDownloadsSection({
  releases,
  loading,
  initialized,
  onRefresh,
}: ClientDownloadsSectionProps) {
  const [expandedChangelog, setExpandedChangelog] = useState<Record<ReleasePlatform, boolean>>({
    android: false,
    windows: false,
  })
  const [copiedPlatform, setCopiedPlatform] = useState<ReleasePlatform | null>(null)
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current)
      }
    }
  }, [])

  async function handleCopySha256(platform: ReleasePlatform, sha256: string) {
    if (!sha256) return
    const copied = await copyTextToClipboard(sha256)
    if (!copied) return
    setCopiedPlatform(platform)
    if (copyTimerRef.current) {
      clearTimeout(copyTimerRef.current)
    }
    copyTimerRef.current = setTimeout(() => {
      setCopiedPlatform((current) => (current === platform ? null : current))
      copyTimerRef.current = null
    }, COPY_FEEDBACK_MS)
  }

  function toggleChangelog(platform: ReleasePlatform) {
    setExpandedChangelog((current) => ({
      ...current,
      [platform]: !current[platform],
    }))
  }

  const cards: ClientReleaseInfo[] = [releases.android, releases.windows]

  return (
    <section
      id={CLIENT_DOWNLOADS_ANCHOR}
      className="system-section client-downloads-section"
      aria-label="客户端下载"
    >
      <header className="system-section-head">
        <div>
          <Download size={14} aria-hidden="true" />
          <strong>客户端下载</strong>
        </div>
        <button
          type="button"
          className="client-downloads-refresh-btn"
          disabled={loading}
          onClick={onRefresh}
        >
          <RefreshCw size={12} className={loading ? "spin" : undefined} aria-hidden="true" />
          <span>{loading ? "刷新中…" : "刷新版本"}</span>
        </button>
      </header>

      <div className="client-downloads-grid">
        {cards.map((release) => {
          const meta = PLATFORM_META[release.platform]
          const Icon = meta.icon
          const appName = release.available ? release.appName : "today"
          const cardTitle = `${meta.labelPrefix}（${appName}）`

          if (!release.available) {
            return (
              <article
                key={release.platform}
                className="client-download-card unavailable"
                data-platform={release.platform}
              >
                <div className="client-download-top">
                  <div className="client-download-title">
                    <Icon size={14} aria-hidden="true" />
                    <strong>{cardTitle}</strong>
                  </div>
                  <span className="system-badge tone-unknown">
                    {!initialized && loading ? "检查中" : "未上架"}
                  </span>
                </div>

                <p className="client-download-placeholder">
                  {!initialized && loading
                    ? "正在获取最新安装包信息…"
                    : "尚未上架安装包，将在下次发版构建后自动可用"}
                </p>

                <div className="client-download-footer">
                  <button
                    type="button"
                    className="client-download-btn disabled"
                    disabled
                  >
                    <Download size={13} aria-hidden="true" />
                    <span>下载安装包</span>
                  </button>
                </div>
              </article>
            )
          }

          const versionLabel = formatReleaseVersion(release.version)
          const sizeLabel = formatReleaseSize(release.sizeBytes)
          const publishedLabel = formatReleasePublishedAt(release.publishedAt)
          const shortSha = formatShortSha256(release.sha256)
          const downloadUrl = getReleaseDownloadUrl(release)
          const isLongChangelog =
            release.changelog.length > LONG_CHANGELOG_THRESHOLD
            || release.changelog.includes("\n")
          const isExpanded = expandedChangelog[release.platform]
          const isCopied = copiedPlatform === release.platform

          return (
            <article
              key={release.platform}
              className="client-download-card available"
              data-platform={release.platform}
            >
              <div className="client-download-top">
                <div className="client-download-title">
                  <Icon size={14} aria-hidden="true" />
                  <strong>{cardTitle}</strong>
                </div>
                <span className="system-badge tone-ok">{versionLabel}</span>
              </div>

              <div className="client-download-meta">
                <span>{versionLabel}</span>
                {sizeLabel ? <span>{sizeLabel}</span> : null}
                {publishedLabel ? <time dateTime={release.publishedAt}>{publishedLabel}</time> : null}
              </div>

              {release.changelog ? (
                <div className="client-download-changelog-wrap">
                  <p
                    className={`client-download-changelog ${isLongChangelog && !isExpanded ? "clamped" : ""}`}
                  >
                    {release.changelog}
                  </p>
                  {isLongChangelog ? (
                    <button
                      type="button"
                      className="client-download-toggle"
                      aria-expanded={isExpanded}
                      onClick={() => toggleChangelog(release.platform)}
                    >
                      {isExpanded ? (
                        <>
                          <span>收起</span>
                          <ChevronUp size={12} aria-hidden="true" />
                        </>
                      ) : (
                        <>
                          <span>展开</span>
                          <ChevronDown size={12} aria-hidden="true" />
                        </>
                      )}
                    </button>
                  ) : null}
                </div>
              ) : null}

              {shortSha ? (
                <div className="client-download-sha-row">
                  <code className="client-download-sha" title={release.sha256}>
                    SHA256 {shortSha}
                  </code>
                  <button
                    type="button"
                    className={`client-download-copy-btn ${isCopied ? "copied" : ""}`}
                    aria-label={`复制 ${meta.labelPrefix} 完整 SHA256`}
                    onClick={() => void handleCopySha256(release.platform, release.sha256)}
                  >
                    {isCopied ? (
                      <>
                        <Check size={11} aria-hidden="true" />
                        <span>已复制</span>
                      </>
                    ) : (
                      <>
                        <Copy size={11} aria-hidden="true" />
                        <span>复制 SHA256</span>
                      </>
                    )}
                  </button>
                </div>
              ) : null}

              <div className="client-download-footer">
                <a
                  className="client-download-btn primary"
                  href={downloadUrl}
                  download={release.fileName}
                >
                  <Download size={13} aria-hidden="true" />
                  <span>下载安装包</span>
                </a>
                {meta.hint ? <small className="client-download-hint">{meta.hint}</small> : null}
              </div>
            </article>
          )
        })}
      </div>
    </section>
  )
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      // Fallback to execCommand below when clipboard permissions are restricted.
    }
  }

  if (typeof document === "undefined") return false

  try {
    const textarea = document.createElement("textarea")
    textarea.value = text
    textarea.setAttribute("readonly", "")
    textarea.style.position = "fixed"
    textarea.style.top = "-9999px"
    textarea.style.left = "-9999px"
    textarea.style.opacity = "0"
    document.body.appendChild(textarea)
    textarea.focus()
    textarea.select()
    const copied = document.execCommand("copy")
    document.body.removeChild(textarea)
    return copied
  } catch {
    return false
  }
}
