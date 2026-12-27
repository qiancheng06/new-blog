"use client"

import { useState } from "react"
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  LoaderCircle,
  Monitor,
  RefreshCw,
  RotateCw,
} from "lucide-react"
import {
  formatReleasePublishedAt,
  formatReleaseSize,
  formatReleaseVersion,
} from "@/features/releases/releasesApi"
import { useDesktopSession } from "@/features/workspace/DesktopPairingGate"
import {
  computeUpdateProgressPercent,
  formatDesktopUpdateProgressLabel,
} from "@/features/workspace/desktopPairingHelpers"
import { DESKTOP_UPDATE_ANCHOR } from "@/shared/desktop/desktopBridge"

const LONG_CHANGELOG_THRESHOLD = 72

export function DesktopUpdateSection() {
  const {
    appInfo,
    updateCheck,
    checkingUpdate,
    updateChecked,
    updateCheckError,
    updateProgress,
    installingUpdate,
    checkForUpdate,
    startUpdateInstall,
  } = useDesktopSession()

  const [changelogExpanded, setChangelogExpanded] = useState(false)

  const currentVersionLabel = appInfo?.version ? formatReleaseVersion(appInfo.version) : "v0.0.0"
  const hasUpdate = Boolean(updateCheck?.available && updateCheck.version)
  const unavailableMessage = !hasUpdate ? (updateCheck?.message ?? "").trim() : ""
  const nextVersionLabel = hasUpdate ? formatReleaseVersion(updateCheck?.version) : ""
  const sizeLabel = hasUpdate ? formatReleaseSize(updateCheck?.sizeBytes ?? null) : ""
  const publishedLabel = hasUpdate ? formatReleasePublishedAt(updateCheck?.publishedAt ?? null) : ""
  const changelog = hasUpdate ? (updateCheck?.changelog ?? "").trim() : ""
  const isLongChangelog = changelog.length > LONG_CHANGELOG_THRESHOLD || changelog.includes("\n")

  const isProgressActive =
    installingUpdate
    || updateProgress?.phase === "downloading"
    || updateProgress?.phase === "verifying"
    || updateProgress?.phase === "installing"

  const percent = updateProgress
    ? computeUpdateProgressPercent(updateProgress.receivedBytes, updateProgress.totalBytes)
    : null

  const receivedSizeLabel = updateProgress && updateProgress.receivedBytes > 0
    ? formatReleaseSize(updateProgress.receivedBytes)
    : ""
  const totalSizeLabel = updateProgress && updateProgress.totalBytes > 0
    ? formatReleaseSize(updateProgress.totalBytes)
    : sizeLabel

  const progressText = updateProgress ? formatDesktopUpdateProgressLabel(updateProgress) : ""
  const showRetry =
    updateProgress?.phase === "cancelled" || updateProgress?.phase === "error"

  return (
    <section
      id={DESKTOP_UPDATE_ANCHOR}
      className="system-section desktop-update-section"
      aria-label="桌面端版本与更新"
    >
      <header className="system-section-head">
        <div>
          <Monitor size={14} aria-hidden="true" />
          <strong>桌面端版本</strong>
        </div>
        <button
          type="button"
          className="client-downloads-refresh-btn"
          disabled={checkingUpdate || isProgressActive}
          onClick={() => void checkForUpdate()}
        >
          <RefreshCw size={12} className={checkingUpdate ? "spin" : undefined} aria-hidden="true" />
          <span>{checkingUpdate ? "检查中…" : "检查更新"}</span>
        </button>
      </header>

      <div className="desktop-update-card">
        <div className="desktop-update-top">
          <div className="desktop-update-version-row">
            <span className="desktop-update-current">当前版本</span>
            <strong className="desktop-update-version-code">{currentVersionLabel}</strong>
          </div>

          {hasUpdate ? (
            <span className="system-badge tone-ok">发现新版本 {nextVersionLabel}</span>
          ) : updateChecked && !checkingUpdate && !updateCheckError && unavailableMessage ? (
            <span className="system-badge tone-warn desktop-update-notice-badge">
              <AlertCircle size={11} aria-hidden="true" />
              <span>暂不支持自动更新</span>
            </span>
          ) : updateChecked && !checkingUpdate && !updateCheckError ? (
            <span className="system-badge tone-unknown desktop-update-latest-badge">
              <CheckCircle2 size={11} aria-hidden="true" />
              <span>已是最新版本</span>
            </span>
          ) : checkingUpdate ? (
            <span className="system-badge tone-unknown">检查中</span>
          ) : null}
        </div>

        {updateCheckError ? (
          <p className="desktop-update-feedback is-error" role="alert">
            {updateCheckError}
          </p>
        ) : unavailableMessage && !checkingUpdate ? (
          <p
            className="desktop-update-feedback is-warning"
            role="status"
            data-desktop-update-message="true"
          >
            {unavailableMessage}
          </p>
        ) : null}

        {hasUpdate ? (
          <div className="desktop-update-release">
            {(sizeLabel || publishedLabel) ? (
              <div className="client-download-meta">
                {sizeLabel ? <span>{sizeLabel}</span> : null}
                {publishedLabel ? (
                  <time dateTime={updateCheck?.publishedAt}>{publishedLabel}</time>
                ) : null}
              </div>
            ) : null}

            {changelog ? (
              <div className="client-download-changelog-wrap">
                <p
                  className={`client-download-changelog ${isLongChangelog && !changelogExpanded ? "clamped" : ""}`}
                >
                  {changelog}
                </p>
                {isLongChangelog ? (
                  <button
                    type="button"
                    className="client-download-toggle"
                    aria-expanded={changelogExpanded}
                    onClick={() => setChangelogExpanded((open) => !open)}
                  >
                    {changelogExpanded ? (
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

            {updateProgress ? (
              <div
                className={`desktop-update-progress-box phase-${updateProgress.phase}`}
                role={updateProgress.phase === "error" ? "alert" : "status"}
              >
                <div className="desktop-update-progress-head">
                  <span className="desktop-update-progress-label">
                    {isProgressActive ? (
                      <LoaderCircle size={12} className="spin" aria-hidden="true" />
                    ) : null}
                    <span>{progressText}</span>
                  </span>
                  {updateProgress.phase === "downloading" ? (
                    <span className="desktop-update-progress-metrics">
                      {receivedSizeLabel && totalSizeLabel
                        ? `${receivedSizeLabel} / ${totalSizeLabel}`
                        : totalSizeLabel || ""}
                      {percent !== null ? ` · ${percent}%` : ""}
                    </span>
                  ) : null}
                </div>

                {(updateProgress.phase === "downloading"
                  || updateProgress.phase === "verifying"
                  || updateProgress.phase === "installing") ? (
                  <div
                    className="desktop-update-progress-track"
                    role="progressbar"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={
                      updateProgress.phase === "downloading"
                        ? (percent ?? 0)
                        : 100
                    }
                    aria-label="更新下载进度"
                  >
                    <div
                      className={`desktop-update-progress-fill${
                        updateProgress.phase !== "downloading" ? " is-complete" : ""
                      }`}
                      style={{
                        width: `${
                          updateProgress.phase === "downloading"
                            ? (percent ?? 8)
                            : 100
                        }%`,
                      }}
                    />
                  </div>
                ) : null}
              </div>
            ) : null}

            <div className="desktop-update-actions">
              <button
                type="button"
                className="client-download-btn primary"
                disabled={isProgressActive}
                onClick={() => void startUpdateInstall()}
              >
                {showRetry ? (
                  <RotateCw size={13} aria-hidden="true" />
                ) : (
                  <Download size={13} aria-hidden="true" />
                )}
                <span>
                  {isProgressActive
                    ? "更新中…"
                    : showRetry
                      ? "重新下载并安装"
                      : `更新至 ${nextVersionLabel}`}
                </span>
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </section>
  )
}
