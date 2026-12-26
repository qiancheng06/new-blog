"use client"

import { useCallback, useEffect, useState, type FormEvent } from "react"
import {
  Bot,
  History,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  User,
  Users,
  X,
} from "lucide-react"
import {
  addProjectProgress,
  formatProgressAuthorBadge,
  formatProjectOrcaBindingBadge,
  listProjectProgress,
  patchRuntimeProjectProgressSettings,
  projectStatusLabel,
  revertProjectProgressEntry,
  runtimeApiErrorMessage,
  updateProjectProgressEntry,
  type ProjectProgressEntry,
  type RuntimeProject,
} from "@/features/workspace/runtimeWorkApi"
import { ProjectOrcaBridgeSection } from "./ProjectOrcaBridgeSection"

interface EditEntryDraft {
  summary: string
  stage: string
  progressPercent: string
  nextStep: string
}

export function ProjectProgressSection({
  project,
  onProjectUpdated,
  onClose,
  defaultOrcaConfigOpen = false,
}: {
  project: RuntimeProject
  onProjectUpdated?: (project: RuntimeProject) => void
  onClose?: () => void
  defaultOrcaConfigOpen?: boolean
}) {
  const [localProject, setLocalProject] = useState<RuntimeProject>(project)
  const [showReverted, setShowReverted] = useState(false)
  const [entries, setEntries] = useState<ProjectProgressEntry[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")
  const [togglingBot, setTogglingBot] = useState(false)

  // Add progress inline form
  const [addOpen, setAddOpen] = useState(false)
  const [addSummary, setAddSummary] = useState("")
  const [addStage, setAddStage] = useState("")
  const [addPercent, setAddPercent] = useState("")
  const [addNextStep, setAddNextStep] = useState("")
  const [addSaving, setAddSaving] = useState(false)

  // Edit entry inline form
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null)
  const [editDraft, setEditDraft] = useState<EditEntryDraft | null>(null)
  const [mutatingId, setMutatingId] = useState<string | null>(null)

  // Inline revert confirmation (ZERO window.confirm)
  const [revertConfirmId, setRevertConfirmId] = useState<string | null>(null)

  useEffect(() => {
    setLocalProject(project)
  }, [project])

  const loadProgress = useCallback(async () => {
    setLoading(true)
    setError("")
    try {
      const page = await listProjectProgress(localProject.id, {
        status: showReverted ? "reverted" : "active",
        limit: 30,
        offset: 0,
      })
      setEntries(page.items)
      setTotal(page.total)
    } catch (cause) {
      setError(runtimeApiErrorMessage(cause, "暂无法读取项目进展时间线。"))
      setEntries([])
      setTotal(0)
    } finally {
      setLoading(false)
    }
  }, [localProject.id, showReverted])

  useEffect(() => {
    void loadProgress()
  }, [loadProgress])

  const allowBot = localProject.allowBotAutoProgress !== false
  const percentValue = typeof localProject.progressPercent === "number" ? localProject.progressPercent : null
  const orcaBindingBadge = formatProjectOrcaBindingBadge(localProject.orcaBinding)

  function syncUpdatedProject(next: RuntimeProject) {
    setLocalProject(next)
    onProjectUpdated?.(next)
  }

  async function handleToggleBotAutoProgress() {
    if (togglingBot) return
    setTogglingBot(true)
    setError("")
    setNotice("")
    const nextValue = !allowBot
    try {
      const res = await patchRuntimeProjectProgressSettings(localProject.id, {
        allowBotAutoProgress: nextValue,
      })
      syncUpdatedProject(res.project)
      setNotice(nextValue ? "已允许 Bot 自动补全此项目进展。" : "已关闭此项目的 Bot 自动补全进展。")
    } catch (cause) {
      setError(runtimeApiErrorMessage(cause, "更新 Bot 自动补全开关失败。"))
    } finally {
      setTogglingBot(false)
    }
  }

  async function handleAddSubmit(event: FormEvent) {
    event.preventDefault()
    if (addSaving) return
    const summary = addSummary.trim()
    if (!summary) {
      setError("请填写进展摘要。")
      return
    }
    let parsedPercent: number | undefined
    if (addPercent.trim()) {
      const n = Number(addPercent.trim())
      if (!Number.isInteger(n) || n < 0 || n > 100) {
        setError("进度百分比需为 0–100 的整数。")
        return
      }
      parsedPercent = n
    }

    setAddSaving(true)
    setError("")
    setNotice("")
    try {
      const res = await addProjectProgress(localProject.id, {
        summary,
        ...(addStage.trim() ? { stage: addStage.trim() } : {}),
        ...(parsedPercent !== undefined ? { progressPercent: parsedPercent } : {}),
        ...(addNextStep.trim() ? { nextStep: addNextStep.trim() } : {}),
      })
      syncUpdatedProject(res.project)
      setAddSummary("")
      setAddStage("")
      setAddPercent("")
      setAddNextStep("")
      setAddOpen(false)
      setShowReverted(false)
      setNotice("已记录新进展。")
      await loadProgress()
    } catch (cause) {
      setError(runtimeApiErrorMessage(cause, "新增进展失败，请检查输入后重试。"))
    } finally {
      setAddSaving(false)
    }
  }

  function startEdit(entry: ProjectProgressEntry) {
    setRevertConfirmId(null)
    setEditingEntryId(entry.id)
    setEditDraft({
      summary: entry.summary,
      stage: entry.stage ?? "",
      progressPercent: entry.progressPercent !== null ? String(entry.progressPercent) : "",
      nextStep: entry.nextStep ?? "",
    })
  }

  async function handleSaveEdit(entry: ProjectProgressEntry) {
    if (!editDraft || mutatingId) return
    const summary = editDraft.summary.trim()
    if (!summary) {
      setError("进展摘要不能为空。")
      return
    }
    let progressPercent: number | null | undefined
    if (editDraft.progressPercent.trim()) {
      const n = Number(editDraft.progressPercent.trim())
      if (!Number.isInteger(n) || n < 0 || n > 100) {
        setError("进度百分比需为 0–100 的整数。")
        return
      }
      if (n !== entry.progressPercent) progressPercent = n
    } else if (entry.progressPercent !== null) {
      progressPercent = null
    }

    const patch: {
      summary?: string
      stage?: string | null
      progressPercent?: number | null
      nextStep?: string | null
    } = {}
    if (summary !== entry.summary) patch.summary = summary
    const nextStage = editDraft.stage.trim() || null
    if (nextStage !== entry.stage) patch.stage = nextStage
    if (progressPercent !== undefined) patch.progressPercent = progressPercent
    const nextStep = editDraft.nextStep.trim() || null
    if (nextStep !== entry.nextStep) patch.nextStep = nextStep

    if (Object.keys(patch).length === 0) {
      setEditingEntryId(null)
      setEditDraft(null)
      return
    }

    setMutatingId(entry.id)
    setError("")
    setNotice("")
    try {
      const res = await updateProjectProgressEntry(localProject.id, entry.id, patch)
      syncUpdatedProject(res.project)
      setEditingEntryId(null)
      setEditDraft(null)
      setNotice("已更新进展条目。")
      await loadProgress()
    } catch (cause) {
      setError(runtimeApiErrorMessage(cause, "更新进展条目失败。"))
    } finally {
      setMutatingId(null)
    }
  }

  async function handleConfirmRevert(entryId: string) {
    if (mutatingId) return
    setMutatingId(entryId)
    setError("")
    setNotice("")
    try {
      const res = await revertProjectProgressEntry(localProject.id, entryId)
      syncUpdatedProject(res.project)
      setRevertConfirmId(null)
      setNotice("已撤回该进展条目，项目进度与阶段已同步更新。")
      await loadProgress()
    } catch (cause) {
      setError(runtimeApiErrorMessage(cause, "撤回进展条目失败。"))
    } finally {
      setMutatingId(null)
    }
  }

  return (
    <section
      className="feature-panel project-progress-panel"
      data-project-progress-panel={localProject.id}
      aria-label={`项目 ${localProject.name} 进展详情`}
    >
      <header className="project-progress-head">
        <div className="project-progress-title-row">
          <div className="project-progress-title-group">
            <span className={`runtime-status ${localProject.status}`}>
              <span aria-hidden="true" />
              {projectStatusLabel(localProject.status)}
            </span>
            <h2>{localProject.name}</h2>
            {localProject.stage ? (
              <span className="project-stage-pill" data-project-stage="true">{localProject.stage}</span>
            ) : null}
            {percentValue !== null ? (
              <span className="project-percent-pill tabular-nums" data-project-percent="true">{percentValue}%</span>
            ) : null}
            {orcaBindingBadge ? (
              <span className="project-orca-binding-pill" data-project-detail-orca-badge="true">
                {localProject.orcaBinding?.targetType === "group"
                  ? <Users size={11} aria-hidden="true" />
                  : <Bot size={11} aria-hidden="true" />}
                <span>{orcaBindingBadge}</span>
              </span>
            ) : null}
          </div>

          <div className="project-progress-head-actions">
            <button
              type="button"
              role="switch"
              aria-checked={allowBot}
              data-bot-auto-progress-switch="true"
              className={`project-bot-switch${allowBot ? " is-on" : ""}`}
              disabled={togglingBot}
              onClick={() => void handleToggleBotAutoProgress()}
            >
              <Bot size={12} aria-hidden="true" />
              <span>允许 Bot 自动补全进展</span>
              <span className="project-bot-switch-track" aria-hidden="true">
                <i />
              </span>
            </button>
            {onClose ? (
              <button type="button" className="memory-v2-icon-btn" aria-label="关闭进展详情" onClick={onClose}>
                <X size={13} aria-hidden="true" />
              </button>
            ) : null}
          </div>
        </div>

        {percentValue !== null ? (
          <div className="project-progress-bar-wrap" aria-label={`项目进度 ${percentValue}%`}>
            <div className="project-progress-bar-track">
              <div className="project-progress-bar-fill" style={{ width: `${percentValue}%` }} />
            </div>
          </div>
        ) : null}
      </header>

      <ProjectOrcaBridgeSection
        project={localProject}
        onProjectUpdated={syncUpdatedProject}
        defaultConfigOpen={defaultOrcaConfigOpen}
      />

      <div className="project-progress-toolbar">
        <div className="project-progress-toolbar-left">
          <span className="project-progress-timeline-title">
            <History size={12} aria-hidden="true" />
            <span>进展时间线</span>
            <small className="tabular-nums">{total}</small>
          </span>
          <div className="memory-v2-filter-group" role="group" aria-label="进展条目状态筛选">
            <button
              type="button"
              className={`memory-v2-pill${!showReverted ? " active" : ""}`}
              aria-pressed={!showReverted}
              onClick={() => { setShowReverted(false); setRevertConfirmId(null); setEditingEntryId(null) }}
            >
              生效中
            </button>
            <button
              type="button"
              className={`memory-v2-pill${showReverted ? " active" : ""}`}
              aria-pressed={showReverted}
              data-progress-show-reverted="true"
              onClick={() => { setShowReverted(true); setRevertConfirmId(null); setEditingEntryId(null) }}
            >
              显示已撤回
            </button>
          </div>
        </div>
        <div className="project-progress-toolbar-right">
          <button
            type="button"
            className="compact-button active"
            data-progress-add-toggle="true"
            onClick={() => { setAddOpen((open) => !open); setError("") }}
          >
            <Plus size={12} aria-hidden="true" />
            <span>{addOpen ? "收起表单" : "新增进展"}</span>
          </button>
          <button
            type="button"
            className="compact-button"
            disabled={loading}
            onClick={() => void loadProgress()}
          >
            <RefreshCw size={12} aria-hidden="true" />
            <span>刷新</span>
          </button>
        </div>
      </div>

      {addOpen ? (
        <form className="project-progress-form" onSubmit={(event) => void handleAddSubmit(event)}>
          <div className="project-progress-form-grid">
            <label className="project-progress-field-wide">
              <span>进展摘要（必填）</span>
              <input
                required
                maxLength={2000}
                value={addSummary}
                placeholder="如：完成接口联调与验收"
                aria-label="新增进展摘要"
                disabled={addSaving}
                onChange={(event) => setAddSummary(event.target.value)}
              />
            </label>
            <label>
              <span>阶段（可选）</span>
              <input
                maxLength={120}
                value={addStage}
                placeholder="如：联调 / 验证"
                aria-label="新增进展阶段"
                disabled={addSaving}
                onChange={(event) => setAddStage(event.target.value)}
              />
            </label>
            <label>
              <span>进度 %（0–100）</span>
              <input
                type="number"
                min={0}
                max={100}
                value={addPercent}
                placeholder="如：80"
                aria-label="新增进展百分比"
                disabled={addSaving}
                onChange={(event) => setAddPercent(event.target.value)}
              />
            </label>
            <label className="project-progress-field-wide">
              <span>下一步（可选）</span>
              <input
                maxLength={1000}
                value={addNextStep}
                placeholder="如：准备灰度发布"
                aria-label="新增进展下一步"
                disabled={addSaving}
                onChange={(event) => setAddNextStep(event.target.value)}
              />
            </label>
          </div>
          <div className="project-progress-form-foot">
            <button type="button" className="memory-v2-ghost-btn" onClick={() => setAddOpen(false)}>取消</button>
            <button type="submit" className="memory-v2-primary-btn" disabled={addSaving || !addSummary.trim()}>
              {addSaving ? "保存中…" : "保存进展"}
            </button>
          </div>
        </form>
      ) : null}

      {error ? <p className="project-progress-alert is-error" role="alert">{error}</p> : null}
      {notice ? <p className="project-progress-alert" role="status">{notice}</p> : null}

      <div className="project-progress-list">
        {loading ? (
          <p className="today-empty">正在读取进展时间线…</p>
        ) : entries.length === 0 ? (
          <p className="today-empty">{showReverted ? "暂无已撤回进展记录" : "暂无进展记录"}</p>
        ) : (
          entries.map((entry) => {
            const isBot = entry.authorType === "bot"
            const isEditing = editingEntryId === entry.id && editDraft !== null
            const isReverting = revertConfirmId === entry.id
            const isBusy = mutatingId === entry.id
            return (
              <article
                key={entry.id}
                data-progress-entry-id={entry.id}
                data-progress-author-type={entry.authorType}
                className={`project-progress-item${isBot ? " is-bot" : ""}${entry.status === "reverted" ? " is-reverted" : ""}`}
              >
                <div className="project-progress-item-head">
                  <div className="project-progress-item-badges">
                    <span className={`project-author-badge ${isBot ? "bot" : "user"}`}>
                      {isBot ? <Bot size={11} aria-hidden="true" /> : <User size={11} aria-hidden="true" />}
                      <span>{formatProgressAuthorBadge(entry)}</span>
                    </span>
                    {entry.stage ? <span className="project-stage-pill">{entry.stage}</span> : null}
                    {entry.progressPercent !== null ? (
                      <span className="project-percent-pill tabular-nums">{entry.progressPercent}%</span>
                    ) : null}
                    {entry.sourceRef ? (
                      <span className="project-source-ref" title="来源引用">{entry.sourceRef}</span>
                    ) : null}
                    {entry.status === "reverted" ? (
                      <span className="ai-memory-badge suppressed">已撤回</span>
                    ) : null}
                  </div>
                  <div className="project-progress-item-right">
                    <time className="memory-v2-time tabular-nums">{formatProgressTime(entry.createdAt)}</time>
                    {entry.status === "active" ? (
                      <div className="project-progress-item-actions">
                        <button
                          type="button"
                          className="memory-v2-action-btn"
                          disabled={mutatingId !== null}
                          onClick={() => (isEditing ? setEditingEntryId(null) : startEdit(entry))}
                        >
                          <Pencil size={11} aria-hidden="true" />
                          <span>编辑</span>
                        </button>
                        <button
                          type="button"
                          className="memory-v2-action-btn warn"
                          disabled={mutatingId !== null}
                          onClick={() => {
                            setEditingEntryId(null)
                            setRevertConfirmId(isReverting ? null : entry.id)
                          }}
                        >
                          <RotateCcw size={11} aria-hidden="true" />
                          <span>撤回</span>
                        </button>
                      </div>
                    ) : null}
                  </div>
                </div>

                {isEditing && editDraft ? (
                  <div className="project-progress-inline-edit">
                    <input
                      value={editDraft.summary}
                      maxLength={2000}
                      aria-label={`编辑进展 ${entry.id} 摘要`}
                      disabled={isBusy}
                      onChange={(event) => setEditDraft({ ...editDraft, summary: event.target.value })}
                    />
                    <div className="project-progress-inline-edit-row">
                      <input
                        value={editDraft.stage}
                        maxLength={120}
                        placeholder="阶段（留空清除）"
                        aria-label="编辑阶段"
                        disabled={isBusy}
                        onChange={(event) => setEditDraft({ ...editDraft, stage: event.target.value })}
                      />
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={editDraft.progressPercent}
                        placeholder="进度 %"
                        aria-label="编辑进度百分比"
                        disabled={isBusy}
                        onChange={(event) => setEditDraft({ ...editDraft, progressPercent: event.target.value })}
                      />
                      <input
                        value={editDraft.nextStep}
                        maxLength={1000}
                        placeholder="下一步（可选）"
                        aria-label="编辑下一步"
                        disabled={isBusy}
                        onChange={(event) => setEditDraft({ ...editDraft, nextStep: event.target.value })}
                      />
                      <button type="button" className="memory-v2-ghost-btn" disabled={isBusy} onClick={() => setEditingEntryId(null)}>取消</button>
                      <button type="button" className="memory-v2-primary-btn" disabled={isBusy} onClick={() => void handleSaveEdit(entry)}>
                        {isBusy ? "保存中…" : "保存"}
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <p className="project-progress-summary">{entry.summary}</p>
                    {entry.nextStep ? (
                      <p className="project-progress-next">下一步：{entry.nextStep}</p>
                    ) : null}
                  </>
                )}

                {isReverting ? (
                  <div className="system-confirm-bar project-revert-confirm" role="region" aria-label="确认撤回进展条目">
                    <span>确认撤回这条进展记录？项目阶段与进度将自动按有效历史重新计算。</span>
                    <div className="system-confirm-actions">
                      <button type="button" className="system-mini-btn" disabled={isBusy} onClick={() => setRevertConfirmId(null)}>取消</button>
                      <button
                        type="button"
                        className="system-mini-btn danger active"
                        data-progress-revert-confirm={entry.id}
                        disabled={isBusy}
                        onClick={() => void handleConfirmRevert(entry.id)}
                      >
                        {isBusy ? "撤回中…" : "确认撤回"}
                      </button>
                    </div>
                  </div>
                ) : null}
              </article>
            )
          })
        )}
      </div>
    </section>
  )
}

function formatProgressTime(value: string): string {
  if (!value) return ""
  const normalized = value.includes("T") || value.endsWith("Z")
    ? value
    : `${value.replace(" ", "T")}Z`
  const date = new Date(normalized)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  })
}
