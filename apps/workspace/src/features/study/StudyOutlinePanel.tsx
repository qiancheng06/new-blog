"use client"

import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from "react"
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Flag,
  Pencil,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  X,
} from "lucide-react"
import { writeClipboardText } from "@/features/workspace/clipboardUtils"
import { useWorkspaceContextMenu } from "@/features/workspace/WorkspaceContextMenu"
import {
  createStudyOutlineNode,
  deleteStudyOutlineNode,
  extractStudyOutlineDeleteErrorMessage,
  formatOutlineNodeSourceBadge,
  patchStudyOutlineNode,
  STUDY_ACTIVATION_STATE_OPTIONS,
  type StudyOutlineNode,
  type StudyOutlineResponse,
  type StudySubject,
  type StudySubjectActivationState,
} from "./studyApi"

export interface StudyOutlinePanelProps {
  subject: StudySubject
  outline: StudyOutlineResponse | null
  loading: boolean
  busyActivation: boolean
  onChangeActivationState: (state: StudySubjectActivationState) => Promise<void>
  onMutated: () => Promise<void>
}

interface NodeEditDraft {
  id: string
  title: string
  notes: string
}

export function StudyOutlinePanel({
  subject,
  outline,
  loading,
  busyActivation,
  onChangeActivationState,
  onMutated,
}: StudyOutlinePanelProps) {
  const { openContextMenu } = useWorkspaceContextMenu()
  const [collapsedModuleIds, setCollapsedModuleIds] = useState<Set<string>>(() => new Set())
  const [addingRoot, setAddingRoot] = useState(false)
  const [rootTitle, setRootTitle] = useState("")
  const [rootNotes, setRootNotes] = useState("")

  const [addingParentId, setAddingParentId] = useState<string | null>(null)
  const [childTitle, setChildTitle] = useState("")
  const [childNotes, setChildNotes] = useState("")

  const [editDraft, setEditDraft] = useState<NodeEditDraft | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [busyNodeId, setBusyNodeId] = useState<string | null>(null)
  const [submittingNew, setSubmittingNew] = useState(false)
  const [nodeError, setNodeError] = useState<{ nodeId: string | null; text: string } | null>(null)
  const [highlightedNodeId, setHighlightedNodeId] = useState<string | null>(null)

  const highlightTimerRef = useRef<number | null>(null)

  useEffect(() => {
    setAddingRoot(false)
    setAddingParentId(null)
    setEditDraft(null)
    setConfirmDeleteId(null)
    setNodeError(null)
    setHighlightedNodeId(null)
  }, [subject.id])

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current)
      }
    }
  }, [])

  function toggleModuleCollapse(moduleId: string) {
    setCollapsedModuleIds((prev) => {
      const next = new Set(prev)
      if (next.has(moduleId)) {
        next.delete(moduleId)
      } else {
        next.add(moduleId)
      }
      return next
    })
  }

  function focusOutlineNode(node: StudyOutlineNode) {
    if (node.parentId) {
      setCollapsedModuleIds((prev) => {
        if (!prev.has(node.parentId!)) return prev
        const next = new Set(prev)
        next.delete(node.parentId!)
        return next
      })
    }
    setHighlightedNodeId(node.id)
    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current)
    }
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedNodeId(null)
    }, 2200)
    const target = document.querySelector(`[data-outline-node-id="${CSS.escape(node.id)}"]`)
    if (target instanceof HTMLElement) {
      target.scrollIntoView({ behavior: "smooth", block: "nearest" })
    }
  }

  async function handleAddRoot(event: FormEvent) {
    event.preventDefault()
    const trimmed = rootTitle.trim()
    if (!trimmed || submittingNew) return
    setSubmittingNew(true)
    setNodeError(null)
    try {
      await createStudyOutlineNode({
        subjectId: subject.id,
        parentId: null,
        title: trimmed.slice(0, 120),
        ...(rootNotes.trim() ? { notes: rootNotes.trim().slice(0, 500) } : {}),
      })
      setRootTitle("")
      setRootNotes("")
      setAddingRoot(false)
      await onMutated()
    } catch {
      setNodeError({ nodeId: null, text: "新增父模块失败，请检查标题或服务连接" })
    } finally {
      setSubmittingNew(false)
    }
  }

  async function handleAddChild(event: FormEvent, parentId: string) {
    event.preventDefault()
    const trimmed = childTitle.trim()
    if (!trimmed || submittingNew) return
    setSubmittingNew(true)
    setNodeError(null)
    try {
      await createStudyOutlineNode({
        subjectId: subject.id,
        parentId,
        title: trimmed.slice(0, 120),
        ...(childNotes.trim() ? { notes: childNotes.trim().slice(0, 500) } : {}),
      })
      setChildTitle("")
      setChildNotes("")
      setAddingParentId(null)
      setCollapsedModuleIds((prev) => {
        const next = new Set(prev)
        next.delete(parentId)
        return next
      })
      await onMutated()
    } catch {
      setNodeError({ nodeId: parentId, text: "新增子章节失败，请稍后重试" })
    } finally {
      setSubmittingNew(false)
    }
  }

  async function handleToggleFlag(
    node: StudyOutlineNode,
    field: "lectureDone" | "practiceDone" | "reviewDone" | "needsReview",
  ) {
    if (busyNodeId) return
    setBusyNodeId(node.id)
    setNodeError(null)
    try {
      await patchStudyOutlineNode(node.id, { [field]: !node[field] })
      await onMutated()
    } catch {
      setNodeError({ nodeId: node.id, text: "更新打卡状态失败，请重试" })
    } finally {
      setBusyNodeId(null)
    }
  }

  async function handleSaveEdit(event: FormEvent) {
    event.preventDefault()
    if (!editDraft || busyNodeId) return
    const trimmedTitle = editDraft.title.trim()
    if (!trimmedTitle) {
      setNodeError({ nodeId: editDraft.id, text: "节点标题不能为空" })
      return
    }
    setBusyNodeId(editDraft.id)
    setNodeError(null)
    try {
      const trimmedNotes = editDraft.notes.trim()
      await patchStudyOutlineNode(editDraft.id, {
        title: trimmedTitle.slice(0, 120),
        notes: trimmedNotes ? trimmedNotes.slice(0, 500) : null,
      })
      setEditDraft(null)
      await onMutated()
    } catch {
      setNodeError({ nodeId: editDraft.id, text: "保存大纲节点失败，请重试" })
    } finally {
      setBusyNodeId(null)
    }
  }

  async function handleConfirmDelete(node: StudyOutlineNode) {
    if (busyNodeId) return
    setBusyNodeId(node.id)
    setNodeError(null)
    try {
      await deleteStudyOutlineNode(node.id)
      setConfirmDeleteId(null)
      await onMutated()
    } catch (error) {
      setConfirmDeleteId(null)
      setNodeError({
        nodeId: node.id,
        text: extractStudyOutlineDeleteErrorMessage(error),
      })
    } finally {
      setBusyNodeId(null)
    }
  }

  const progress = outline?.progress ?? {
    totalNodes: subject.totalNodes,
    lectureDoneCount: subject.lectureDoneCount,
    practiceDoneCount: subject.practiceDoneCount,
    reviewDoneCount: subject.reviewDoneCount,
    needsReviewCount: subject.needsReviewCount,
    weightedProgressPercent: subject.weightedProgressPercent,
  }
  const needsReviewItems = outline?.needsReview ?? []
  const nodes = outline?.nodes ?? []

  function renderNodeRow(node: StudyOutlineNode, isRoot: boolean, childCount = 0) {
    const isEditing = editDraft?.id === node.id
    const isDeleting = confirmDeleteId === node.id
    const isBusy = busyNodeId === node.id
    const isCollapsed = isRoot && collapsedModuleIds.has(node.id)
    const botBadge = formatOutlineNodeSourceBadge(node)
    const isAutoMaimemo = node.autoTrackedBy === "maimemo"
    const autoProgress = isAutoMaimemo ? node.autoProgress : null
    const isHighlighted = highlightedNodeId === node.id
    const rowError = nodeError?.nodeId === node.id ? nodeError.text : null

    return (
      <div
        className={`study-outline-row${isRoot ? " is-root" : " is-child"}${isAutoMaimemo ? " is-auto-tracked" : ""}${node.needsReview ? " is-weak" : ""}${isHighlighted ? " is-highlighted" : ""}`}
        data-outline-node-id={node.id}
        data-outline-depth={isRoot ? "0" : "1"}
        data-outline-auto-tracked={isAutoMaimemo ? "maimemo" : undefined}
        onContextMenu={(event) => {
          if (isEditing) return
          openContextMenu(
            event,
            [
              ...(isRoot
                ? [
                    {
                      id: "outline-add-child",
                      label: "新增子节点",
                      icon: <Plus size={12.5} />,
                      disabled: isBusy,
                      onSelect: () => {
                        setAddingParentId(node.id)
                        setChildTitle("")
                        setChildNotes("")
                        setConfirmDeleteId(null)
                      },
                    },
                  ]
                : []),
              {
                id: "outline-edit",
                label: "编辑节点",
                icon: <Pencil size={12.5} />,
                disabled: isBusy,
                onSelect: () => {
                  setEditDraft({ id: node.id, title: node.title, notes: node.notes ?? "" })
                  setConfirmDeleteId(null)
                },
              },
              {
                id: "outline-copy-title",
                label: "复制标题",
                icon: <Copy size={12.5} />,
                onSelect: () => writeClipboardText(node.title),
              },
              { type: "separator", id: "outline-sep-1" },
              {
                id: "outline-delete",
                label: "删除节点",
                icon: <Trash2 size={12.5} />,
                danger: true,
                disabled: isBusy,
                onSelect: () => {
                  setConfirmDeleteId(node.id)
                  setNodeError(null)
                },
              },
            ],
            { label: `大纲节点：${node.title}` },
          )
        }}
      >
        {isEditing && editDraft ? (
          <form className="study-outline-inline-edit" onSubmit={(event) => void handleSaveEdit(event)}>
            <input
              type="text"
              maxLength={120}
              required
              value={editDraft.title}
              aria-label="编辑大纲节点标题"
              placeholder="节点标题"
              onChange={(event) => setEditDraft((prev) => (prev ? { ...prev, title: event.target.value } : null))}
            />
            <input
              type="text"
              maxLength={500}
              value={editDraft.notes}
              aria-label="编辑大纲节点备注"
              placeholder="备注（可选）"
              onChange={(event) => setEditDraft((prev) => (prev ? { ...prev, notes: event.target.value } : null))}
            />
            <div className="study-outline-inline-edit-actions">
              <button type="submit" className="study-btn-primary" disabled={isBusy}>
                <Check size={11} aria-hidden="true" />
                保存
              </button>
              <button
                type="button"
                className="study-btn-quiet"
                disabled={isBusy}
                onClick={() => setEditDraft(null)}
              >
                取消
              </button>
            </div>
          </form>
        ) : (
          <div className="study-outline-row-main">
            <div className="study-outline-title-group">
              {isRoot ? (
                <button
                  type="button"
                  className="study-outline-expand-btn"
                  aria-expanded={!isCollapsed}
                  aria-label={isCollapsed ? `展开 ${node.title}` : `收起 ${node.title}`}
                  onClick={() => toggleModuleCollapse(node.id)}
                >
                  {isCollapsed ? <ChevronRight size={12} aria-hidden="true" /> : <ChevronDown size={12} aria-hidden="true" />}
                </button>
              ) : (
                <span className="study-outline-child-dot" aria-hidden="true" />
              )}

              <div className="study-outline-text-col">
                <div className="study-outline-title-line">
                  <strong className={isRoot ? "is-root-title" : "is-child-title"}>{node.title}</strong>
                  {isRoot && childCount > 0 ? (
                    <span className="study-outline-child-count tabular-nums">{childCount} 节</span>
                  ) : null}
                  {botBadge ? (
                    <span className="study-outline-bot-badge" data-outline-source="bot">
                      <Sparkles size={9.5} aria-hidden="true" />
                      {botBadge}
                    </span>
                  ) : null}
                  {isAutoMaimemo ? (
                    <span className="study-outline-auto-badge" data-outline-auto-badge="maimemo">
                      <RefreshCw size={9} aria-hidden="true" />
                      墨墨自动追踪
                    </span>
                  ) : null}
                </div>
                {node.notes ? <p className="study-outline-notes">{node.notes}</p> : null}
              </div>
            </div>

            <div className="study-outline-controls">
              {isAutoMaimemo ? (
                <div
                  className="study-outline-auto-progress tabular-nums"
                  data-outline-auto-progress="true"
                  aria-label={`${node.title} 墨墨自动追踪进度`}
                >
                  {autoProgress ? (
                    <>
                      <div className="study-outline-auto-bar-wrap">
                        <div className="study-outline-auto-bar-track" aria-hidden="true">
                          <i style={{ width: `${Math.max(0, Math.min(100, autoProgress.percent))}%` }} />
                        </div>
                        <strong className="study-outline-auto-pct">{autoProgress.percent}%</strong>
                      </div>
                      <span className="study-outline-auto-meta">
                        已打卡 {autoProgress.checkedInDays}/{autoProgress.targetDays} 天
                        {" · "}
                        {autoProgress.todayCompleted
                          ? "今日已达标"
                          : autoProgress.todayCheckedIn
                            ? "今日已自动打卡"
                            : `今日 ${autoProgress.todayStudyMinutes}分`}
                        {autoProgress.totalStudyMinutes > 0 ? ` · 累计 ${autoProgress.totalStudyMinutes}分` : ""}
                      </span>
                    </>
                  ) : (
                    <span className="study-outline-auto-meta">由墨墨每日同步自动更新，无需手动打勾</span>
                  )}
                </div>
              ) : (
                <div className="study-outline-steps" role="group" aria-label={`${node.title} 三步打卡`}>
                  <button
                    type="button"
                    className={`study-step-pill${node.lectureDone ? " is-done" : ""}`}
                    aria-pressed={node.lectureDone}
                    disabled={isBusy}
                    onClick={() => void handleToggleFlag(node, "lectureDone")}
                  >
                    {node.lectureDone ? <Check size={9.5} aria-hidden="true" /> : null}
                    听课
                  </button>
                  <button
                    type="button"
                    className={`study-step-pill${node.practiceDone ? " is-done" : ""}`}
                    aria-pressed={node.practiceDone}
                    disabled={isBusy}
                    onClick={() => void handleToggleFlag(node, "practiceDone")}
                  >
                    {node.practiceDone ? <Check size={9.5} aria-hidden="true" /> : null}
                    刷题
                  </button>
                  <button
                    type="button"
                    className={`study-step-pill${node.reviewDone ? " is-done" : ""}`}
                    aria-pressed={node.reviewDone}
                    disabled={isBusy}
                    onClick={() => void handleToggleFlag(node, "reviewDone")}
                  >
                    {node.reviewDone ? <Check size={9.5} aria-hidden="true" /> : null}
                    二刷
                  </button>
                  <button
                    type="button"
                    className={`study-step-pill is-weak-toggle${node.needsReview ? " is-active" : ""}`}
                    aria-pressed={node.needsReview}
                    title={node.needsReview ? "取消需二刷薄弱标记" : "标记为需二刷薄弱项"}
                    disabled={isBusy}
                    onClick={() => void handleToggleFlag(node, "needsReview")}
                  >
                    <Flag size={9.5} aria-hidden="true" />
                    需二刷
                  </button>
                </div>
              )}

              <div className="study-outline-row-actions">
                {isRoot ? (
                  <button
                    type="button"
                    className="study-outline-icon-btn"
                    title="新增子章节"
                    aria-label={`在 ${node.title} 下新增子章节`}
                    disabled={isBusy}
                    onClick={() => {
                      setAddingParentId((curr) => (curr === node.id ? null : node.id))
                      setChildTitle("")
                      setChildNotes("")
                      setConfirmDeleteId(null)
                    }}
                  >
                    <Plus size={11.5} aria-hidden="true" />
                  </button>
                ) : null}

                <button
                  type="button"
                  className="study-outline-icon-btn"
                  title="编辑标题与备注"
                  aria-label={`编辑 ${node.title}`}
                  disabled={isBusy}
                  onClick={() => {
                    setEditDraft({ id: node.id, title: node.title, notes: node.notes ?? "" })
                    setConfirmDeleteId(null)
                  }}
                >
                  <Pencil size={11} aria-hidden="true" />
                </button>

                {isDeleting ? (
                  <div className="study-inline-confirm" role="group" aria-label={`确认删除 ${node.title}`}>
                    <button
                      type="button"
                      className="study-confirm-danger-btn"
                      disabled={isBusy}
                      onClick={() => void handleConfirmDelete(node)}
                    >
                      确认删除
                    </button>
                    <button
                      type="button"
                      className="study-confirm-cancel-btn"
                      disabled={isBusy}
                      onClick={() => setConfirmDeleteId(null)}
                    >
                      取消
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="study-outline-icon-btn is-danger"
                    title="删除节点"
                    aria-label={`删除 ${node.title}`}
                    disabled={isBusy}
                    onClick={() => {
                      setConfirmDeleteId(node.id)
                      setNodeError(null)
                    }}
                  >
                    <Trash2 size={11} aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {rowError ? (
          <div className="study-outline-row-error" role="alert">
            <AlertCircle size={12} aria-hidden="true" />
            <span>{rowError}</span>
            <button
              type="button"
              className="study-outline-err-close"
              aria-label="关闭提示"
              onClick={() => setNodeError(null)}
            >
              <X size={11} aria-hidden="true" />
            </button>
          </div>
        ) : null}
      </div>
    )
  }

  return (
    <section
      className="study-outline-panel"
      style={{ "--subject-color": subject.color } as CSSProperties}
      aria-label={`${subject.name} 三步大纲树`}
      data-study-outline-subject={subject.id}
    >
      <header className="study-outline-head">
        <div className="study-outline-head-left">
          <span className="study-color-dot" style={{ backgroundColor: subject.color }} aria-hidden="true" />
          <h2>{subject.name} · 知识大纲</h2>
          <span className="study-outline-pct-pill tabular-nums">
            三步进度 {progress.weightedProgressPercent}%
          </span>
          <span className="study-outline-counts tabular-nums">
            听课 {progress.lectureDoneCount}/{progress.totalNodes}
            {" · "}刷题 {progress.practiceDoneCount}/{progress.totalNodes}
            {" · "}二刷 {progress.reviewDoneCount}/{progress.totalNodes}
          </span>
        </div>

        <div className="study-outline-head-right">
          <div className="study-activation-pills" role="group" aria-label={`${subject.name} 激活状态`}>
            {STUDY_ACTIVATION_STATE_OPTIONS.map((option) => {
              const active = subject.activationState === option.value
              return (
                <button
                  key={option.value}
                  type="button"
                  className={`study-activation-pill${active ? " active" : ""}`}
                  aria-pressed={active}
                  disabled={busyActivation}
                  onClick={() => void onChangeActivationState(option.value)}
                >
                  {option.label}
                </button>
              )
            })}
          </div>

          <button
            type="button"
            className="study-btn-primary"
            onClick={() => {
              setAddingRoot((prev) => !prev)
              setNodeError(null)
            }}
          >
            <Plus size={12} aria-hidden="true" />
            新增模块
          </button>
        </div>
      </header>

      <div className="study-outline-progress-bar" aria-hidden="true">
        <i style={{ width: `${progress.weightedProgressPercent}%` }} />
      </div>

      {/* 薄弱待二刷清单 */}
      {needsReviewItems.length > 0 ? (
        <div className="study-needs-review-strip" data-needs-review-count={needsReviewItems.length} aria-label="薄弱待二刷清单">
          <div className="study-needs-review-head">
            <Flag size={11.5} aria-hidden="true" />
            <strong className="tabular-nums">薄弱待二刷（{needsReviewItems.length}）</strong>
          </div>
          <div className="study-needs-review-chips">
            {needsReviewItems.map((item) => (
              <div key={item.id} className="study-needs-review-chip">
                <button
                  type="button"
                  className="study-needs-review-jump"
                  title={`定位到「${item.title}」`}
                  onClick={() => focusOutlineNode(item)}
                >
                  {item.title}
                </button>
                <button
                  type="button"
                  className="study-needs-review-clear"
                  aria-label={`取消 ${item.title} 薄弱标记`}
                  title="取消薄弱标记"
                  disabled={busyNodeId === item.id}
                  onClick={() => void handleToggleFlag(item, "needsReview")}
                >
                  <X size={10} aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {nodeError?.nodeId === null ? (
        <div className="study-outline-row-error" role="alert">
          <AlertCircle size={12} aria-hidden="true" />
          <span>{nodeError.text}</span>
          <button
            type="button"
            className="study-outline-err-close"
            aria-label="关闭提示"
            onClick={() => setNodeError(null)}
          >
            <X size={11} aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {addingRoot ? (
        <form className="study-outline-add-form" onSubmit={(event) => void handleAddRoot(event)}>
          <input
            type="text"
            maxLength={120}
            required
            value={rootTitle}
            placeholder="输入父模块名称，如：完形填空与新题型"
            aria-label="父模块标题"
            onChange={(event) => setRootTitle(event.target.value)}
          />
          <input
            type="text"
            maxLength={500}
            value={rootNotes}
            placeholder="备注（可选）"
            aria-label="父模块备注"
            onChange={(event) => setRootNotes(event.target.value)}
          />
          <div className="study-outline-inline-edit-actions">
            <button type="submit" className="study-btn-primary" disabled={submittingNew || !rootTitle.trim()}>
              <Check size={11} aria-hidden="true" />
              添加模块
            </button>
            <button type="button" className="study-btn-quiet" onClick={() => setAddingRoot(false)}>
              取消
            </button>
          </div>
        </form>
      ) : null}

      {loading && !outline ? (
        <p className="study-day-empty">大纲加载中…</p>
      ) : nodes.length === 0 ? (
        <div className="study-outline-empty">
          <span>当前科目尚无大纲节点</span>
          <button type="button" className="study-btn-quiet" onClick={() => setAddingRoot(true)}>
            <Plus size={11.5} aria-hidden="true" />
            新建模块
          </button>
        </div>
      ) : (
        <ul className="study-outline-tree">
          {nodes.map((moduleNode) => {
            const isCollapsed = collapsedModuleIds.has(moduleNode.id)
            return (
              <li key={moduleNode.id} className="study-outline-module">
                {renderNodeRow(moduleNode, true, moduleNode.children.length)}

                {addingParentId === moduleNode.id ? (
                  <form
                    className="study-outline-add-form is-child-form"
                    onSubmit={(event) => void handleAddChild(event, moduleNode.id)}
                  >
                    <input
                      type="text"
                      maxLength={120}
                      required
                      value={childTitle}
                      placeholder={`在「${moduleNode.title}」下新增子章节`}
                      aria-label="子章节标题"
                      onChange={(event) => setChildTitle(event.target.value)}
                    />
                    <input
                      type="text"
                      maxLength={500}
                      value={childNotes}
                      placeholder="备注（可选）"
                      aria-label="子章节备注"
                      onChange={(event) => setChildNotes(event.target.value)}
                    />
                    <div className="study-outline-inline-edit-actions">
                      <button type="submit" className="study-btn-primary" disabled={submittingNew || !childTitle.trim()}>
                        <Check size={11} aria-hidden="true" />
                        添加章节
                      </button>
                      <button type="button" className="study-btn-quiet" onClick={() => setAddingParentId(null)}>
                        取消
                      </button>
                    </div>
                  </form>
                ) : null}

                {!isCollapsed && moduleNode.children.length > 0 ? (
                  <ul className="study-outline-children">
                    {moduleNode.children.map((child) => (
                      <li key={child.id} className="study-outline-child-item">
                        {renderNodeRow(child, false)}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
