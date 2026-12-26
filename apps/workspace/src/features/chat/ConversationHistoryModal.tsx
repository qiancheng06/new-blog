"use client"

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react"
import { usePathname, useRouter } from "next/navigation"
import {
  Archive,
  Check,
  Copy,
  MessageSquare,
  Pencil,
  Pin,
  PinOff,
  Plus,
  RotateCcw,
  Search,
  X,
} from "lucide-react"
import { useWorkspaceShellControls } from "@/features/workspace/ApplicationFrame"
import { writeClipboardText } from "@/features/workspace/clipboardUtils"
import { useWorkspaceContextMenu } from "@/features/workspace/WorkspaceContextMenu"
import {
  formatOriginBadge,
  isProtectedDefaultConversation,
  validateConversationTitle,
  type ChatConversationSummary,
} from "./chatSyncApi"
import { normalizeWorkspacePathname } from "@/shared/navigation/pathname"
import { useOptionalWorkspaceChatContext } from "./WorkspaceChatProvider"

const SEARCH_DEBOUNCE_MS = 220

function formatRelativeUpdatedAt(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ""
  const now = new Date()
  const sameDay =
    date.getFullYear() === now.getFullYear()
    && date.getMonth() === now.getMonth()
    && date.getDate() === now.getDate()
  if (sameDay) {
    return date.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false })
  }
  return date.toLocaleDateString("zh-CN", { month: "2-digit", day: "2-digit" })
}

export function ConversationHistoryModal() {
  const chat = useOptionalWorkspaceChatContext()
  const { pinnedSessionIds, togglePinnedSession } = useWorkspaceShellControls()
  const { openContextMenu } = useWorkspaceContextMenu()
  const pathname = normalizeWorkspacePathname(usePathname())
  const router = useRouter()

  const [query, setQuery] = useState("")
  const [includeArchived, setIncludeArchived] = useState(false)
  const [items, setItems] = useState<ChatConversationSummary[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState("")
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingTitle, setEditingTitle] = useState("")
  const [editError, setEditError] = useState("")
  const [busyId, setBusyId] = useState<string | null>(null)

  const searchInputRef = useRef<HTMLInputElement>(null)
  const editInputRef = useRef<HTMLInputElement>(null)
  const abortRef = useRef<AbortController | null>(null)

  const open = Boolean(chat?.historyModalOpen)
  const searchConversations = chat?.searchConversations
  const closeHistoryModal = chat?.closeHistoryModal

  const runSearch = useCallback(
    async (searchText: string, showArchived: boolean) => {
      if (!searchConversations) return
      abortRef.current?.abort()
      const controller = new AbortController()
      abortRef.current = controller
      setLoading(true)
      setError("")
      try {
        const res = await searchConversations({
          q: searchText,
          includeArchived: showArchived,
          limit: 50,
          signal: controller.signal,
        })
        if (controller.signal.aborted) return
        setItems(res.items)
      } catch {
        if (controller.signal.aborted) return
        setError("加载失败")
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false)
        }
      }
    },
    [searchConversations],
  )

  // Focus search input and reset transient edit state when modal opens.
  useEffect(() => {
    if (!open) {
      abortRef.current?.abort()
      setEditingId(null)
      setEditError("")
      return
    }
    const frame = window.requestAnimationFrame(() => searchInputRef.current?.focus())
    return () => window.cancelAnimationFrame(frame)
  }, [open])

  // Debounced live search via GET /api/chat/conversations?q=...&includeArchived=...
  useEffect(() => {
    if (!open) return
    const timer = window.setTimeout(() => {
      void runSearch(query, includeArchived)
    }, query.trim() ? SEARCH_DEBOUNCE_MS : 0)
    return () => window.clearTimeout(timer)
  }, [open, query, includeArchived, runSearch])

  // Escape key handling: cancel inline rename first, otherwise close modal.
  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return
      event.preventDefault()
      if (editingId) {
        setEditingId(null)
        setEditError("")
      } else {
        closeHistoryModal?.()
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [closeHistoryModal, editingId, open])

  useEffect(() => {
    if (!editingId) return
    const frame = window.requestAnimationFrame(() => {
      editInputRef.current?.focus()
      editInputRef.current?.select()
    })
    return () => window.cancelAnimationFrame(frame)
  }, [editingId])

  if (!chat || !open) return null

  const ensureChatRoute = () => {
    if (pathname !== "/" && pathname !== "/ai") {
      router.push("/")
    }
  }

  const handleSelect = (item: ChatConversationSummary) => {
    chat.selectConversation(item.conversationId, item)
    chat.closeHistoryModal()
    ensureChatRoute()
  }

  const handleCreateNew = async () => {
    const created = await chat.createConversation()
    if (created) {
      chat.closeHistoryModal()
      ensureChatRoute()
    }
  }

  const startRename = (item: ChatConversationSummary) => {
    setEditingId(item.conversationId)
    setEditingTitle(item.title)
    setEditError("")
  }

  const submitRename = async (event: FormEvent, conversationId: string) => {
    event.preventDefault()
    const validation = validateConversationTitle(editingTitle)
    if (!validation.valid) {
      setEditError(validation.error)
      return
    }
    setBusyId(conversationId)
    setEditError("")
    const updated = await chat.renameConversation(conversationId, validation.title)
    setBusyId(null)
    if (updated) {
      setItems((prev) => prev.map((item) => (item.conversationId === conversationId ? updated : item)))
      setEditingId(null)
    } else {
      setEditError("重命名失败")
    }
  }

  const handleArchive = async (item: ChatConversationSummary) => {
    if (isProtectedDefaultConversation(item.conversationId, item)) return
    setBusyId(item.conversationId)
    const ok = await chat.archiveConversation(item.conversationId, {
      switchIfActive: !includeArchived,
    })
    setBusyId(null)
    if (ok) {
      void runSearch(query, includeArchived)
    }
  }

  const handleRestore = async (item: ChatConversationSummary) => {
    setBusyId(item.conversationId)
    const restored = await chat.restoreConversation(item.conversationId)
    setBusyId(null)
    if (restored) {
      void runSearch(query, includeArchived)
    }
  }

  return (
    <div
      className="conv-history-backdrop"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          chat.closeHistoryModal()
        }
      }}
    >
      <section
        className="conv-history-modal"
        role="dialog"
        aria-modal="true"
        aria-label="历史对话"
      >
        <header className="conv-history-head">
          <div className="conv-history-title">
            <MessageSquare size={14} aria-hidden="true" />
            <h2>历史对话</h2>
          </div>
          <div className="conv-history-head-actions">
            <button
              type="button"
              className="conv-history-new-btn"
              disabled={chat.conversationMutating}
              onClick={() => void handleCreateNew()}
            >
              <Plus size={12} aria-hidden="true" />
              <span>新对话</span>
            </button>
            <button
              type="button"
              className="conv-history-close-btn"
              aria-label="关闭历史对话"
              onClick={chat.closeHistoryModal}
            >
              <X size={14} aria-hidden="true" />
            </button>
          </div>
        </header>

        <div className="conv-history-toolbar">
          <div className="conv-history-search">
            <Search size={13} aria-hidden="true" />
            <input
              ref={searchInputRef}
              type="search"
              value={query}
              placeholder="搜索标题或消息内容…"
              aria-label="搜索历史对话"
              onChange={(event) => setQuery(event.target.value)}
            />
            {query ? (
              <button
                type="button"
                className="conv-history-search-clear"
                aria-label="清空搜索"
                onClick={() => setQuery("")}
              >
                <X size={11} aria-hidden="true" />
              </button>
            ) : null}
          </div>

          <label className="conv-history-archived-toggle">
            <input
              type="checkbox"
              checked={includeArchived}
              onChange={(event) => setIncludeArchived(event.target.checked)}
            />
            <span>显示已归档</span>
          </label>
        </div>

        <div className="conv-history-list" role="list">
          {error ? <p className="conv-history-state error">{error}</p> : null}
          {!error && loading && items.length === 0 ? (
            <p className="conv-history-state">加载中…</p>
          ) : null}
          {!error && !loading && items.length === 0 ? (
            <p className="conv-history-state">
              {query.trim() ? "没有匹配的对话" : "暂无对话记录"}
            </p>
          ) : null}

          {items.map((item) => {
            const isActive = item.conversationId === chat.activeConversationId
            const isArchived = Boolean(item.archivedAt)
            const isProtected = isProtectedDefaultConversation(item.conversationId, item)
            const isEditing = editingId === item.conversationId
            const isBusy = busyId === item.conversationId
            const isPinned = pinnedSessionIds.includes(item.conversationId)
            const originBadge = formatOriginBadge(item.lastOrigin)
            const timeLabel = formatRelativeUpdatedAt(item.updatedAt)

            return (
              <div
                key={item.conversationId}
                role="listitem"
                className={`conv-history-row${isActive ? " active" : ""}${isArchived ? " archived" : ""}`}
                data-conversation-id={item.conversationId}
                onContextMenu={(event) => {
                  if (isEditing) return
                  openContextMenu(
                    event,
                    [
                      {
                        id: "history-pin",
                        label: isPinned ? "取消置顶" : "置顶对话",
                        icon: isPinned ? <PinOff size={12.5} /> : <Pin size={12.5} />,
                        onSelect: () => togglePinnedSession(item.conversationId),
                      },
                      {
                        id: "history-rename",
                        label: "重命名",
                        icon: <Pencil size={12.5} />,
                        disabled: isBusy,
                        onSelect: () => startRename(item),
                      },
                      {
                        id: "history-copy-title",
                        label: "复制标题",
                        icon: <Copy size={12.5} />,
                        onSelect: () => writeClipboardText(item.title),
                      },
                      { type: "separator", id: "history-sep-1" },
                      isArchived
                        ? {
                            id: "history-restore",
                            label: "恢复对话",
                            icon: <RotateCcw size={12.5} />,
                            disabled: isBusy,
                            onSelect: () => void handleRestore(item),
                          }
                        : {
                            id: "history-archive",
                            label: isProtected ? "默认对话不可归档" : "归档对话",
                            icon: <Archive size={12.5} />,
                            danger: !isProtected,
                            disabled: isProtected || isBusy,
                            onSelect: () => void handleArchive(item),
                          },
                    ],
                    { label: `对话操作：${item.title}` },
                  )
                }}
              >
                {isEditing ? (
                  <form
                    className="conv-history-rename-form"
                    onSubmit={(event) => void submitRename(event, item.conversationId)}
                  >
                    <input
                      ref={editInputRef}
                      type="text"
                      maxLength={60}
                      value={editingTitle}
                      aria-label="对话标题"
                      disabled={isBusy}
                      onChange={(event) => setEditingTitle(event.target.value)}
                    />
                    <button type="submit" className="conv-row-icon-btn confirm" disabled={isBusy} aria-label="保存标题">
                      <Check size={12} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="conv-row-icon-btn"
                      disabled={isBusy}
                      aria-label="取消重命名"
                      onClick={() => {
                        setEditingId(null)
                        setEditError("")
                      }}
                    >
                      <X size={12} aria-hidden="true" />
                    </button>
                    {editError ? <span className="conv-history-edit-error">{editError}</span> : null}
                  </form>
                ) : (
                  <>
                    <button
                      type="button"
                      className="conv-history-row-main"
                      onClick={() => handleSelect(item)}
                    >
                      <div className="conv-history-row-top">
                        <strong title={item.title}>{item.title}</strong>
                        {isProtected ? <span className="conv-pill default">默认</span> : null}
                        {isArchived ? <span className="conv-pill archived">已归档</span> : null}
                        {originBadge ? <span className="conv-pill">{originBadge}</span> : null}
                        <span className="conv-history-row-meta">
                          {item.turnCount > 0 ? `${item.turnCount} 轮` : "空"}
                          {timeLabel ? ` · ${timeLabel}` : ""}
                        </span>
                      </div>
                      {item.lastMessagePreview ? (
                        <p className="conv-history-preview">{item.lastMessagePreview}</p>
                      ) : null}
                    </button>

                    <div className="conv-history-row-actions">
                      <button
                        type="button"
                        className="conv-row-icon-btn"
                        title="重命名"
                        aria-label={`重命名：${item.title}`}
                        disabled={isBusy}
                        onClick={() => startRename(item)}
                      >
                        <Pencil size={12} aria-hidden="true" />
                      </button>
                      {isArchived ? (
                        <button
                          type="button"
                          className="conv-row-restore-btn"
                          title="恢复对话"
                          aria-label={`恢复对话：${item.title}`}
                          disabled={isBusy}
                          onClick={() => void handleRestore(item)}
                        >
                          <RotateCcw size={11} aria-hidden="true" />
                          <span>恢复</span>
                        </button>
                      ) : !isProtected ? (
                        <button
                          type="button"
                          className="conv-row-icon-btn danger"
                          title="归档"
                          aria-label={`归档：${item.title}`}
                          disabled={isBusy}
                          onClick={() => void handleArchive(item)}
                        >
                          <Archive size={12} aria-hidden="true" />
                        </button>
                      ) : null}
                    </div>
                  </>
                )}
              </div>
            )
          })}
        </div>
      </section>
    </div>
  )
}
