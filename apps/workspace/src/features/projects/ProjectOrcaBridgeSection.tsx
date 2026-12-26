"use client"

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react"
import {
  AlertCircle,
  Bot,
  CheckCircle2,
  Clock3,
  Link2,
  Radio,
  RefreshCw,
  Send,
  Settings2,
  Unlink2,
  Users,
} from "lucide-react"
import {
  formatProjectOrcaBindingBadge,
  type ProjectOrcaBinding,
  type ProjectOrcaTargetType,
  type RuntimeProject,
} from "@/features/workspace/runtimeWorkApi"
import {
  buildAnswerNeedsYouCommand,
  buildDispatchTaskCommand,
  buildRequestSyncCommand,
  createDegradedProjectOrcaOverview,
  describeProjectOrcaError,
  fetchProjectOrcaOverview,
  formatOrcaCommandActionLabel,
  formatOrcaCommandStatus,
  formatOrcaRequestedByLabel,
  formatProjectOrcaStatusBadge,
  formatProjectOrcaTime,
  isProjectOrcaItemNeedsYou,
  resolveGroupBotCandidates,
  sendProjectOrcaCommand,
  updateProjectOrcaBinding,
  type ProjectOrcaCommand,
  type ProjectOrcaItem,
  type ProjectOrcaOverview,
} from "./projectOrcaApi"

interface ProjectOrcaBridgeSectionProps {
  project: RuntimeProject
  onProjectUpdated?: (project: RuntimeProject) => void
  defaultConfigOpen?: boolean
}

export function ProjectOrcaBridgeSection({
  project,
  onProjectUpdated,
  defaultConfigOpen = false,
}: ProjectOrcaBridgeSectionProps) {
  const [overview, setOverview] = useState<ProjectOrcaOverview>(() =>
    createDegradedProjectOrcaOverview("offline", project.orcaBinding ?? null),
  )
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")

  // Inline binding configuration state (ZERO window.confirm / alert / prompt)
  const [configOpen, setConfigOpen] = useState(defaultConfigOpen)
  const [draftTargetType, setDraftTargetType] = useState<ProjectOrcaTargetType>(
    project.orcaBinding?.targetType ?? "group",
  )
  const [draftTargetName, setDraftTargetName] = useState(project.orcaBinding?.targetName ?? "")
  const [draftBotNames, setDraftBotNames] = useState<string[]>(project.orcaBinding?.botNames ?? [])
  const [draftAutoWriteProgress, setDraftAutoWriteProgress] = useState(
    project.orcaBinding?.autoWriteProgress === true,
  )
  const [savingBinding, setSavingBinding] = useState(false)
  const [unbindConfirmOpen, setUnbindConfirmOpen] = useState(false)

  // Needs you interactive answer drafts & in-flight state
  const [replyDrafts, setReplyDrafts] = useState<Record<number, string>>({})
  const [answeringItemNumber, setAnsweringItemNumber] = useState<number | null>(null)
  const [queuedItemLabels, setQueuedItemLabels] = useState<Record<number, string>>({})

  // Dispatch task inline form state
  const [dispatchSubject, setDispatchSubject] = useState("")
  const [dispatchBody, setDispatchBody] = useState("")
  const [dispatchBotName, setDispatchBotName] = useState("")
  const [dispatching, setDispatching] = useState(false)
  const [syncing, setSyncing] = useState(false)

  useEffect(() => {
    if (defaultConfigOpen) {
      setConfigOpen(true)
    }
  }, [defaultConfigOpen, project.id])

  const syncDraftFromBinding = useCallback((binding: ProjectOrcaBinding | null) => {
    setDraftTargetType(binding?.targetType ?? "group")
    setDraftTargetName(binding?.targetName ?? "")
    setDraftBotNames(binding?.botNames ? [...binding.botNames] : [])
    setDraftAutoWriteProgress(binding?.autoWriteProgress === true)
    setUnbindConfirmOpen(false)
  }, [])

  const loadOverview = useCallback(async (opts?: { silent?: boolean }) => {
    if (opts?.silent) {
      setRefreshing(true)
    } else {
      setLoading(true)
    }
    try {
      const data = await fetchProjectOrcaOverview(project.id, {
        fallbackBinding: project.orcaBinding ?? null,
      })
      setOverview(data)
      if (!opts?.silent) {
        syncDraftFromBinding(data.binding ?? project.orcaBinding ?? null)
      }
    } catch (cause) {
      setError(describeProjectOrcaError(cause, "暂无法读取项目 Orca 协同状态。"))
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [project.id, project.orcaBinding, syncDraftFromBinding])

  useEffect(() => {
    setError("")
    setNotice("")
    setQueuedItemLabels({})
    setReplyDrafts({})
    setDispatchBotName("")
    void loadOverview()
  }, [loadOverview])

  const activeBinding = overview.available ? overview.binding : (project.orcaBinding ?? overview.binding)
  const bindingBadge = formatProjectOrcaBindingBadge(activeBinding)
  const statusBadge = formatProjectOrcaStatusBadge(overview.orcaStatus)

  const selectedGroupRoster = useMemo(() => {
    if (draftTargetType !== "group") return null
    return overview.availableGroups.find((group) => group.name === draftTargetName.trim()) ?? null
  }, [draftTargetType, draftTargetName, overview.availableGroups])

  const dispatchTargets = useMemo(
    () => resolveGroupBotCandidates(activeBinding, overview.availableGroups),
    [activeBinding, overview.availableGroups],
  )

  const { needsYouItems, otherItems } = useMemo(() => {
    const needs: ProjectOrcaItem[] = []
    const others: ProjectOrcaItem[] = []
    for (const item of overview.matchedItems) {
      if (isProjectOrcaItemNeedsYou(item)) {
        needs.push(item)
      } else {
        others.push(item)
      }
    }
    return { needsYouItems: needs, otherItems: others }
  }, [overview.matchedItems])

  const canSendCommands = overview.available
    && activeBinding !== null
    && overview.orcaStatus.configured
    && overview.orcaStatus.enabled

  function handleOpenConfig() {
    setError("")
    setNotice("")
    if (!configOpen) {
      syncDraftFromBinding(activeBinding)
      if (!activeBinding) {
        if (overview.availableGroups.length > 0) {
          setDraftTargetType("group")
          setDraftTargetName(overview.availableGroups[0]?.name ?? "")
          setDraftBotNames([])
        } else if (overview.availableBots.length > 0) {
          setDraftTargetType("bot")
          setDraftTargetName(overview.availableBots[0]?.name ?? "")
          setDraftBotNames([])
        }
      }
    }
    setConfigOpen((open) => !open)
  }

  function handleDraftTargetTypeChange(nextType: ProjectOrcaTargetType) {
    setDraftTargetType(nextType)
    setDraftBotNames([])
    setUnbindConfirmOpen(false)
    if (nextType === "group") {
      const exists = overview.availableGroups.some((g) => g.name === draftTargetName)
      if (!exists) {
        setDraftTargetName(overview.availableGroups[0]?.name ?? "")
      }
    } else {
      const exists = overview.availableBots.some((b) => b.name === draftTargetName)
      if (!exists) {
        setDraftTargetName(overview.availableBots[0]?.name ?? "")
      }
    }
  }

  function handleToggleMemberBot(botName: string) {
    const fullRoster = selectedGroupRoster?.botNames ?? []
    setDraftBotNames((current) => {
      if (current.length === 0 && fullRoster.length > 0) {
        return fullRoster.filter((name) => name !== botName)
      }
      if (current.includes(botName)) {
        const next = current.filter((name) => name !== botName)
        return next.length === 0 ? current : next
      }
      const next = [...current, botName]
      if (fullRoster.length > 0 && fullRoster.every((name) => next.includes(name))) {
        return []
      }
      return next
    })
  }

  async function handleSaveBinding(event: FormEvent) {
    event.preventDefault()
    if (savingBinding) return
    setSavingBinding(true)
    setError("")
    setNotice("")
    try {
      const nextBinding: ProjectOrcaBinding = {
        targetType: draftTargetType,
        targetName: draftTargetName.trim(),
        ...(draftTargetType === "group" && draftBotNames.length > 0 ? { botNames: draftBotNames } : {}),
        autoWriteProgress: draftAutoWriteProgress,
      }
      const res = await updateProjectOrcaBinding(project.id, nextBinding)
      onProjectUpdated?.(res.project)
      setConfigOpen(false)
      setUnbindConfirmOpen(false)
      setNotice(`已绑定 ${formatProjectOrcaBindingBadge(res.project.orcaBinding) ?? nextBinding.targetName}。`)
      await loadOverview({ silent: true })
    } catch (cause) {
      setError(describeProjectOrcaError(cause, "保存 Orca 绑定失败，请检查目标名称或先同步快照。"))
    } finally {
      setSavingBinding(false)
    }
  }

  async function handleConfirmUnbind() {
    if (savingBinding) return
    setSavingBinding(true)
    setError("")
    setNotice("")
    try {
      const res = await updateProjectOrcaBinding(project.id, null)
      onProjectUpdated?.(res.project)
      setUnbindConfirmOpen(false)
      setConfigOpen(false)
      setDispatchBotName("")
      setNotice("已解除该项目的 Orca 绑定。")
      await loadOverview({ silent: true })
    } catch (cause) {
      setError(describeProjectOrcaError(cause, "解除 Orca 绑定失败，请稍后重试。"))
    } finally {
      setSavingBinding(false)
    }
  }

  async function handleAnswerNeedsYou(itemNumber: number, answerText: string) {
    if (answeringItemNumber !== null) return
    setError("")
    setNotice("")
    let command
    try {
      command = buildAnswerNeedsYouCommand({ itemNumber, answerText })
    } catch (cause) {
      setError(describeProjectOrcaError(cause, "答复内容不符合规范。"))
      return
    }
    setAnsweringItemNumber(itemNumber)
    try {
      await sendProjectOrcaCommand(project.id, command)
      setReplyDrafts((prev) => ({ ...prev, [itemNumber]: "" }))
      setQueuedItemLabels((prev) => ({
        ...prev,
        [itemNumber]: `已入队「${command.payload.answerText}」`,
      }))
      setNotice(`事项 #${itemNumber} 的答复已入队，等待本机 Orca 桥接投递。`)
      await loadOverview({ silent: true })
    } catch (cause) {
      setError(describeProjectOrcaError(cause, "提交待确认答复失败，请刷新后重试。"))
    } finally {
      setAnsweringItemNumber(null)
    }
  }

  async function handleDispatchSubmit(event: FormEvent) {
    event.preventDefault()
    if (dispatching) return
    setError("")
    setNotice("")
    let command
    try {
      command = buildDispatchTaskCommand({
        subject: dispatchSubject,
        body: dispatchBody,
        botName: activeBinding?.targetType === "group" ? (dispatchBotName || undefined) : undefined,
      })
    } catch (cause) {
      setError(describeProjectOrcaError(cause, "任务标题或内容不符合规范。"))
      return
    }
    setDispatching(true)
    try {
      await sendProjectOrcaCommand(project.id, command)
      setDispatchSubject("")
      setDispatchBody("")
      setNotice("新任务已入队，等待本机 Orca 桥接投递。")
      await loadOverview({ silent: true })
    } catch (cause) {
      setError(describeProjectOrcaError(cause, "派发任务失败，请检查 Orca 同步状态后重试。"))
    } finally {
      setDispatching(false)
    }
  }

  async function handleRequestSync() {
    if (syncing) return
    setSyncing(true)
    setError("")
    setNotice("")
    try {
      await sendProjectOrcaCommand(project.id, buildRequestSyncCommand())
      setNotice("已提交 Orca 同步请求，将在下次认领时刷新快照。")
      await loadOverview({ silent: true })
    } catch (cause) {
      setError(describeProjectOrcaError(cause, "请求 Orca 同步失败，请稍后重试。"))
    } finally {
      setSyncing(false)
    }
  }

  return (
    <section
      className="project-orca-section"
      data-project-orca-section={project.id}
      aria-label={`项目 ${project.name} Orca 协同`}
    >
      <header className="project-orca-bar">
        <div className="project-orca-bar-left">
          <span className="project-orca-title">
            <Radio size={12} aria-hidden="true" />
            <span>Orca 协同</span>
          </span>
          {bindingBadge ? (
            <span className="project-orca-binding-pill" data-project-orca-binding-badge="true">
              {activeBinding?.targetType === "group"
                ? <Users size={11} aria-hidden="true" />
                : <Bot size={11} aria-hidden="true" />}
              <span>{bindingBadge}</span>
            </span>
          ) : (
            <span className="project-orca-unbound-pill" data-project-orca-binding-badge="false">
              未绑定 Orca
            </span>
          )}
          {overview.available ? (
            <span className={`project-orca-status-pill tone-${statusBadge.tone}`} data-project-orca-status={overview.orcaStatus.status}>
              <i aria-hidden="true" />
              <span>{statusBadge.label}</span>
              {overview.orcaStatus.lastSyncAt ? (
                <small className="tabular-nums">{formatProjectOrcaTime(overview.orcaStatus.lastSyncAt)}</small>
              ) : null}
            </span>
          ) : null}
          {activeBinding?.autoWriteProgress ? (
            <span className="project-orca-auto-pill" title="已开启结项自动回写项目进展">
              自动回写进展
            </span>
          ) : null}
        </div>

        <div className="project-orca-bar-actions">
          <button
            type="button"
            className={`compact-button${configOpen ? " active" : ""}`}
            data-orca-config-toggle="true"
            onClick={handleOpenConfig}
            disabled={loading}
          >
            <Settings2 size={12} aria-hidden="true" />
            <span>{activeBinding ? "绑定 / 调整 Orca" : "绑定 Orca"}</span>
          </button>
          {activeBinding && overview.available ? (
            <button
              type="button"
              className="compact-button"
              data-orca-request-sync="true"
              disabled={syncing || !canSendCommands}
              onClick={() => void handleRequestSync()}
            >
              <RefreshCw size={12} className={syncing ? "is-spinning" : undefined} aria-hidden="true" />
              <span>{syncing ? "请求中…" : "请求 Orca 同步"}</span>
            </button>
          ) : null}
          <button
            type="button"
            className="compact-button"
            data-orca-refresh="true"
            disabled={loading || refreshing}
            onClick={() => void loadOverview({ silent: true })}
          >
            <RefreshCw size={12} aria-hidden="true" />
            <span>刷新</span>
          </button>
        </div>
      </header>

      {configOpen ? (
        <form className="project-orca-config-card" data-orca-config-form="true" onSubmit={(event) => void handleSaveBinding(event)}>
          <div className="project-orca-config-row">
            <div className="project-orca-type-switch" role="group" aria-label="Orca 绑定类型">
              <button
                type="button"
                className={`memory-v2-pill${draftTargetType === "group" ? " active" : ""}`}
                aria-pressed={draftTargetType === "group"}
                data-orca-target-type="group"
                onClick={() => handleDraftTargetTypeChange("group")}
              >
                <Users size={11} aria-hidden="true" />
                <span>Orca 群组</span>
              </button>
              <button
                type="button"
                className={`memory-v2-pill${draftTargetType === "bot" ? " active" : ""}`}
                aria-pressed={draftTargetType === "bot"}
                data-orca-target-type="bot"
                onClick={() => handleDraftTargetTypeChange("bot")}
              >
                <Bot size={11} aria-hidden="true" />
                <span>单个 Bot</span>
              </button>
            </div>

            <div className="project-orca-target-fields">
              {draftTargetType === "group" && overview.availableGroups.length > 0 ? (
                <label className="project-orca-field">
                  <span>从快照选择群组</span>
                  <select
                    aria-label="选择 Orca 群组"
                    value={overview.availableGroups.some((g) => g.name === draftTargetName) ? draftTargetName : ""}
                    onChange={(event) => {
                      setDraftTargetName(event.target.value)
                      setDraftBotNames([])
                    }}
                  >
                    <option value="">手动输入或选择…</option>
                    {overview.availableGroups.map((group) => (
                      <option key={group.name} value={group.name}>
                        {group.name}（{group.botNames.length} 个 Bot{group.controller ? ` · 主控 ${group.controller}` : ""}）
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}

              {draftTargetType === "bot" && overview.availableBots.length > 0 ? (
                <label className="project-orca-field">
                  <span>从快照选择 Bot</span>
                  <select
                    aria-label="选择 Orca Bot"
                    value={overview.availableBots.some((b) => b.name === draftTargetName) ? draftTargetName : ""}
                    onChange={(event) => setDraftTargetName(event.target.value)}
                  >
                    <option value="">手动输入或选择…</option>
                    {overview.availableBots.map((bot) => (
                      <option key={bot.name} value={bot.name}>
                        {bot.name}{bot.role ? ` · ${bot.role}` : ""}{bot.paused ? "（已暂停）" : ""}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}

              <label className="project-orca-field">
                <span>目标名称（须与快照完全一致）</span>
                <input
                  required
                  maxLength={64}
                  value={draftTargetName}
                  aria-label="Orca 目标名称"
                  placeholder={draftTargetType === "group" ? "如：person agent" : "如：泽矩官网开发"}
                  disabled={savingBinding}
                  onChange={(event) => setDraftTargetName(event.target.value)}
                />
              </label>
            </div>
          </div>

          {draftTargetType === "group" && selectedGroupRoster && selectedGroupRoster.botNames.length > 0 ? (
            <div className="project-orca-members-box">
              <span className="project-orca-members-label">
                授权成员范围（{draftBotNames.length === 0 ? "全部成员" : `已选 ${draftBotNames.length}/${selectedGroupRoster.botNames.length}`}）：
              </span>
              <div className="project-orca-member-chips">
                {selectedGroupRoster.botNames.map((name) => {
                  const included = draftBotNames.length === 0 || draftBotNames.includes(name)
                  const isController = selectedGroupRoster.controller === name
                  return (
                    <button
                      key={name}
                      type="button"
                      className={`project-orca-member-chip${included ? " is-active" : ""}`}
                      aria-pressed={included}
                      onClick={() => handleToggleMemberBot(name)}
                    >
                      <span>{name}</span>
                      {isController ? <small>主控</small> : null}
                    </button>
                  )
                })}
              </div>
            </div>
          ) : null}

          <div className="project-orca-config-foot">
            <label className="project-orca-checkbox">
              <input
                type="checkbox"
                checked={draftAutoWriteProgress}
                disabled={savingBinding}
                onChange={(event) => setDraftAutoWriteProgress(event.target.checked)}
              />
              <span>结项自动回写项目进展</span>
              {project.allowBotAutoProgress === false ? (
                <small>（需同时开启上方「允许 Bot 自动补全进展」）</small>
              ) : null}
            </label>

            <div className="project-orca-config-actions">
              {activeBinding ? (
                <button
                  type="button"
                  className="memory-v2-action-btn warn"
                  data-orca-unbind-trigger="true"
                  disabled={savingBinding}
                  onClick={() => setUnbindConfirmOpen((open) => !open)}
                >
                  <Unlink2 size={11} aria-hidden="true" />
                  <span>解除绑定</span>
                </button>
              ) : null}
              <button
                type="button"
                className="memory-v2-ghost-btn"
                disabled={savingBinding}
                onClick={() => { setConfigOpen(false); setUnbindConfirmOpen(false) }}
              >
                取消
              </button>
              <button
                type="submit"
                className="memory-v2-primary-btn"
                data-orca-save-binding="true"
                disabled={savingBinding || !draftTargetName.trim()}
              >
                <Link2 size={11} aria-hidden="true" />
                <span>{savingBinding ? "保存中…" : "保存绑定"}</span>
              </button>
            </div>
          </div>

          {unbindConfirmOpen && activeBinding ? (
            <div className="system-confirm-bar project-orca-unbind-confirm" role="region" aria-label="确认解除 Orca 绑定">
              <span>确认解除与「{bindingBadge}」的绑定？未执行的排队指令将自动失效。</span>
              <div className="system-confirm-actions">
                <button
                  type="button"
                  className="system-mini-btn"
                  disabled={savingBinding}
                  onClick={() => setUnbindConfirmOpen(false)}
                >
                  取消
                </button>
                <button
                  type="button"
                  className="system-mini-btn danger active"
                  data-orca-unbind-confirm="true"
                  disabled={savingBinding}
                  onClick={() => void handleConfirmUnbind()}
                >
                  {savingBinding ? "解绑中…" : "确认解除绑定"}
                </button>
              </div>
            </div>
          ) : null}
        </form>
      ) : null}

      {error ? <p className="project-progress-alert is-error" role="alert">{error}</p> : null}
      {notice ? <p className="project-progress-alert" role="status">{notice}</p> : null}

      {loading ? (
        <p className="today-empty">正在读取 Orca 协同状态…</p>
      ) : !overview.available ? (
        <p className="project-orca-degraded" data-orca-degraded={overview.degradedReason ?? "offline"}>
          {overview.degradedReason === "unsupported"
            ? "当前服务端暂未启用项目 Orca 桥接接口，升级后端后即可在此绑定群组/Bot 并直接协同。"
            : "暂无法连接 Orca 桥接状态，请确认 Persona 服务在线后点击刷新。"}
        </p>
      ) : !activeBinding ? (
        <div className="project-orca-empty-bind">
          <span>尚未绑定 Orca 群组或 Bot。绑定后可在此直接答复 Needs you 决策卡、派发新任务并追踪指令回执。</span>
          {!overview.orcaStatus.configured || !overview.orcaStatus.enabled ? (
            <small>提示：服务端当前 Orca 同步为「{statusBadge.label}」，请先完成快照同步后再绑定。</small>
          ) : null}
        </div>
      ) : (
        <div className="project-orca-grid">
          <div className="project-orca-column project-orca-tasks-col">
            <div className="project-orca-subhead">
              <div className="project-orca-subhead-left">
                <h3>实时 Orca 任务</h3>
                <span className="today-count-pill tabular-nums">{overview.matchedItems.length}</span>
                {needsYouItems.length > 0 ? (
                  <span className="project-orca-needs-count tabular-nums">
                    Needs you {needsYouItems.length}
                  </span>
                ) : null}
              </div>
              {overview.orcaStatus.status === "stale" ? (
                <span className="project-orca-inline-warn">快照已过期，请先同步</span>
              ) : null}
            </div>

            {needsYouItems.length > 0 ? (
              <div className="project-orca-needs-list">
                {needsYouItems.map((item) => {
                  const isSending = answeringItemNumber === item.number
                  const draft = replyDrafts[item.number] ?? ""
                  const queuedTip = queuedItemLabels[item.number]
                  return (
                    <article
                      key={`needs-${item.number}`}
                      className="project-orca-needs-card"
                      data-orca-needs-you-card={item.number}
                    >
                      <div className="project-orca-needs-head">
                        <div className="project-orca-needs-meta">
                          <span className="project-orca-item-num tabular-nums">#{item.number}</span>
                          <span className="project-author-badge bot">
                            <Bot size={10} aria-hidden="true" />
                            <span>{item.botName}</span>
                          </span>
                          <span className="project-orca-needs-badge">Needs you</span>
                        </div>
                        {item.updatedAt ? (
                          <time className="memory-v2-time tabular-nums">{formatProjectOrcaTime(item.updatedAt)}</time>
                        ) : null}
                      </div>

                      <p className="project-orca-item-title">{item.title}</p>
                      {item.waitsOn ? (
                        <p className="project-orca-waits-on">等待：{item.waitsOn}</p>
                      ) : null}
                      {item.askQuestion ? (
                        <p className="project-orca-ask-question">{item.askQuestion}</p>
                      ) : null}

                      {item.askOptions.length > 0 ? (
                        <div className="project-orca-options" role="group" aria-label={`事项 #${item.number} 快捷选项`}>
                          {item.askOptions.map((option) => (
                            <button
                              key={option}
                              type="button"
                              className="project-orca-option-btn"
                              data-orca-option-btn={item.number}
                              disabled={!canSendCommands || isSending}
                              onClick={() => void handleAnswerNeedsYou(item.number, option)}
                            >
                              {isSending ? "发送中…" : option}
                            </button>
                          ))}
                        </div>
                      ) : null}

                      <form
                        className="project-orca-reply-row"
                        onSubmit={(event) => {
                          event.preventDefault()
                          void handleAnswerNeedsYou(item.number, draft)
                        }}
                      >
                        <input
                          maxLength={1000}
                          value={draft}
                          aria-label={`事项 #${item.number} 自定义回复`}
                          placeholder="输入自定义回复并发送…"
                          disabled={!canSendCommands || isSending}
                          onChange={(event) =>
                            setReplyDrafts((prev) => ({ ...prev, [item.number]: event.target.value }))
                          }
                        />
                        <button
                          type="submit"
                          className="memory-v2-primary-btn"
                          data-orca-answer-submit={item.number}
                          disabled={!canSendCommands || isSending || !draft.trim()}
                        >
                          <Send size={11} aria-hidden="true" />
                          <span>{isSending ? "入队中…" : "回复"}</span>
                        </button>
                      </form>

                      {queuedTip ? (
                        <p className="project-orca-queued-tip" role="status">
                          <CheckCircle2 size={11} aria-hidden="true" />
                          <span>{queuedTip}，等待本机 Orca 投递</span>
                        </p>
                      ) : null}
                    </article>
                  )
                })}
              </div>
            ) : null}

            {otherItems.length > 0 ? (
              <ul className="project-orca-item-list">
                {otherItems.map((item) => (
                  <li key={`item-${item.number}`} className="project-orca-item-row">
                    <div className="project-orca-item-main">
                      <span className="project-orca-item-num tabular-nums">#{item.number}</span>
                      <span className="project-orca-item-bot">{item.botName}</span>
                      <span className="project-orca-item-name">{item.title}</span>
                    </div>
                    <div className="project-orca-item-right">
                      {item.waitsOn ? <span className="project-orca-item-wait" title={item.waitsOn}>{item.waitsOn}</span> : null}
                      <span className={`project-orca-item-state state-${item.status}`}>
                        {formatMatchedItemStatus(item.status)}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            ) : null}

            {overview.matchedItems.length === 0 ? (
              <p className="today-empty">当前绑定范围内暂无开放 Orca 事项</p>
            ) : null}
          </div>

          <div className="project-orca-column project-orca-ops-col">
            <form
              className="project-orca-dispatch-card"
              data-orca-dispatch-form="true"
              onSubmit={(event) => void handleDispatchSubmit(event)}
            >
              <div className="project-orca-subhead">
                <h3>派发任务给{activeBinding.targetType === "group" ? "绑定群组" : "绑定 Bot"}</h3>
                <span className="project-orca-dispatch-target">{activeBinding.targetName}</span>
              </div>

              <div className="project-orca-dispatch-row">
                <label className="project-orca-field project-orca-field-grow">
                  <span>任务标题</span>
                  <input
                    required
                    maxLength={120}
                    value={dispatchSubject}
                    aria-label="派发任务标题"
                    placeholder="如：核对上线前验收清单"
                    disabled={!canSendCommands || dispatching}
                    onChange={(event) => setDispatchSubject(event.target.value)}
                  />
                </label>

                {activeBinding.targetType === "group" ? (
                  <label className="project-orca-field project-orca-field-bot">
                    <span>接收 Bot（可选）</span>
                    <select
                      aria-label="派发目标 Bot"
                      value={dispatchBotName}
                      disabled={!canSendCommands || dispatching}
                      onChange={(event) => setDispatchBotName(event.target.value)}
                    >
                      <option value="">
                        默认群主控{dispatchTargets.controller ? `（${dispatchTargets.controller}）` : ""}
                      </option>
                      {dispatchTargets.botNames.map((name) => (
                        <option key={name} value={name}>{name}</option>
                      ))}
                    </select>
                  </label>
                ) : null}
              </div>

              <label className="project-orca-field">
                <span>任务内容（单行）</span>
                <input
                  required
                  maxLength={2000}
                  value={dispatchBody}
                  aria-label="派发任务内容"
                  placeholder="清晰描述目标与期望回报…"
                  disabled={!canSendCommands || dispatching}
                  onChange={(event) => setDispatchBody(event.target.value)}
                />
              </label>

              <div className="project-orca-dispatch-foot">
                <span className="project-orca-hint">
                  {activeBinding.targetType === "group"
                    ? "留空接收 Bot 将默认投递群主控"
                    : `将直接投递至 ${activeBinding.targetName}`}
                </span>
                <button
                  type="submit"
                  className="memory-v2-primary-btn"
                  data-orca-dispatch-submit="true"
                  disabled={!canSendCommands || dispatching || !dispatchSubject.trim() || !dispatchBody.trim()}
                >
                  <Send size={11} aria-hidden="true" />
                  <span>{dispatching ? "派发中…" : "派发任务"}</span>
                </button>
              </div>
            </form>

            <div className="project-orca-receipts-card" data-orca-commands-list="true">
              <div className="project-orca-subhead">
                <div className="project-orca-subhead-left">
                  <h3>近期指令回执</h3>
                  <span className="today-count-pill tabular-nums">{overview.recentCommands.length}</span>
                </div>
                <span className="project-orca-receipt-note">「已投递」仅表送达，以任务状态为准</span>
              </div>

              {overview.recentCommands.length === 0 ? (
                <p className="today-empty">暂无近期指令记录</p>
              ) : (
                <ul className="project-orca-receipt-list">
                  {overview.recentCommands.slice(0, 8).map((cmd) => {
                    const badge = formatOrcaCommandStatus(cmd.status)
                    const detail = summarizeCommandPayload(cmd)
                    const timeStr = formatProjectOrcaTime(cmd.completedAt || cmd.claimedAt || cmd.createdAt)
                    return (
                      <li
                        key={cmd.id}
                        className="project-orca-receipt-item"
                        data-orca-command-id={cmd.id}
                        data-orca-command-status={cmd.status}
                      >
                        <div className="project-orca-receipt-top">
                          <div className="project-orca-receipt-badges">
                            <span className={`project-orca-cmd-status tone-${badge.tone}`}>
                              {badge.label}
                            </span>
                            <span className="project-orca-cmd-action">
                              {formatOrcaCommandActionLabel(cmd.action)}
                            </span>
                            {detail ? (
                              <span className="project-orca-cmd-detail" title={detail}>{detail}</span>
                            ) : null}
                          </div>
                          <div className="project-orca-receipt-meta">
                            <span className="project-orca-origin-pill">
                              {formatOrcaRequestedByLabel(cmd.requestedBy)}
                            </span>
                            {timeStr ? (
                              <time className="memory-v2-time tabular-nums">
                                <Clock3 size={10} aria-hidden="true" />
                                {timeStr}
                              </time>
                            ) : null}
                          </div>
                        </div>

                        {cmd.resultSummary ? (
                          <p className="project-orca-receipt-summary">{cmd.resultSummary}</p>
                        ) : null}
                        {cmd.errorMessage ? (
                          <p className="project-orca-receipt-error">
                            <AlertCircle size={11} aria-hidden="true" />
                            <span>{cmd.errorMessage}</span>
                          </p>
                        ) : null}
                      </li>
                    )
                  })}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  )
}

function formatMatchedItemStatus(status: string): string {
  if (status === "needs_you") return "待确认"
  if (status === "in_progress") return "进行中"
  if (status === "waiting") return "等待中"
  if (status === "planned") return "计划中"
  return status || "跟进中"
}

function summarizeCommandPayload(cmd: ProjectOrcaCommand): string {
  const payload = cmd.payload ?? {}
  if (cmd.action === "answer_needs_you") {
    const num = typeof payload.itemNumber === "number" ? `#${payload.itemNumber}` : ""
    const ans = typeof payload.answerText === "string" ? payload.answerText.trim() : ""
    return [num, ans].filter(Boolean).join(" · ")
  }
  if (cmd.action === "dispatch_task") {
    const subject = typeof payload.subject === "string" ? payload.subject.trim() : ""
    const bot = typeof payload.botName === "string" ? payload.botName.trim() : ""
    return bot ? `${subject} → ${bot}` : subject
  }
  return ""
}
