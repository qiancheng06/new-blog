"use client"

import { Suspense, useEffect, useId, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react"
import {
  Archive,
  BrainCircuit,
  CalendarDays,
  Check,
  Download,
  FolderKanban,
  GraduationCap,
  History,
  Home,
  ImagePlus,
  ListTodo,
  MessageSquare,
  Monitor,
  MoreHorizontal,
  Pencil,
  Plus,
  QrCode,
  RotateCcw,
  Search,
  Settings,
  X,
} from "lucide-react"
import Link from "next/link"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { MOBILE_PAIRING_FOCUS_EVENT, MOBILE_PAIRING_HREF } from "@/features/ai-console/mobilePairingQr"
import {
  isProtectedDefaultConversation,
  validateConversationTitle,
  type ChatConversationSummary,
} from "@/features/chat/chatSyncApi"
import { useOptionalWorkspaceChatContext } from "@/features/chat/WorkspaceChatProvider"
import {
  CLIENT_DOWNLOADS_FOCUS_EVENT,
  CLIENT_DOWNLOADS_HREF,
  formatReleaseVersion,
} from "@/features/releases/releasesApi"
import { getPersonaJson } from "@/shared/api/personaApi"
import { DESKTOP_UPDATE_FOCUS_EVENT, DESKTOP_UPDATE_HREF } from "@/shared/desktop/desktopBridge"
import { normalizeWorkspacePathname } from "@/shared/navigation/pathname"
import { useDesktopSession } from "./DesktopPairingGate"
import {
  fetchProfileAvatar,
  processAvatarFile,
  readLocalAvatarCache,
  resetProfileAvatar,
  subscribeProfileAvatarChanges,
  uploadProfileAvatar,
} from "./profileAvatarApi"
import { useWorkspaceSnapshot } from "./WorkspaceDataProvider"

export interface PrimaryNavItem {
  id: "today" | "plan" | "calendar" | "study" | "review"
  href: string
  label: string
  icon: typeof Home
  matches: (pathname: string, activeProjectId?: string) => boolean
}

export const PRIMARY_NAV_ITEMS: PrimaryNavItem[] = [
  {
    id: "today",
    href: "/",
    label: "今日",
    icon: Home,
    matches: (pathname) => {
      const normalized = normalizeWorkspacePathname(pathname)
      return normalized === "/" || normalized === "/focus"
    },
  },
  {
    id: "plan",
    href: "/plan",
    label: "计划",
    icon: ListTodo,
    matches: (pathname, activeProjectId) => {
      const normalized = normalizeWorkspacePathname(pathname)
      return !activeProjectId && (
        normalized === "/plan" ||
        normalized === "/projects" ||
        normalized === "/actions" ||
        normalized === "/waiting" ||
        normalized === "/archive"
      )
    },
  },
  {
    id: "calendar",
    href: "/calendar",
    label: "日历",
    icon: CalendarDays,
    matches: (pathname) => normalizeWorkspacePathname(pathname) === "/calendar",
  },
  {
    id: "study",
    href: "/study",
    label: "考研",
    icon: GraduationCap,
    matches: (pathname) => normalizeWorkspacePathname(pathname) === "/study",
  },
  {
    id: "review",
    href: "/ai/review",
    label: "复盘与记忆",
    icon: BrainCircuit,
    matches: (pathname) => {
      const normalized = normalizeWorkspacePathname(pathname)
      return (
        normalized === "/ai" ||
        normalized.startsWith("/ai/memory") ||
        normalized.startsWith("/ai/review") ||
        normalized === "/review"
      )
    },
  },
]

const MAX_SIDEBAR_CONVERSATIONS = 5
const MAX_SIDEBAR_PROJECTS = 5

function isSystemRoute(pathname: string): boolean {
  const normalized = normalizeWorkspacePathname(pathname)
  return (
    normalized === "/system" ||
    normalized === "/tools" ||
    normalized.startsWith("/ai/settings") ||
    normalized.startsWith("/ai/models")
  )
}

function TodayBrandIcon() {
  const gradientId = useId()
  return (
    <svg
      className="brand-emblem"
      width="20"
      height="20"
      viewBox="0 0 20 20"
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradientId} x1="2" y1="1" x2="18" y2="19" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="var(--brand-badge-start, var(--accent, #4A6349))" />
          <stop offset="100%" stopColor="var(--brand-badge-end, var(--accent, #4A6349))" />
        </linearGradient>
      </defs>
      <rect x="1" y="1" width="18" height="18" rx="5.25" fill={`url(#${gradientId})`} />
      <rect
        x="1.5"
        y="1.5"
        width="17"
        height="17"
        rx="4.75"
        stroke="var(--brand-badge-rim, rgba(255, 255, 255, 0.22))"
        strokeWidth="0.75"
      />
      <path
        d="M5.5 6.8H14.5M10 6.8V14.1"
        stroke="var(--brand-badge-fg, var(--accent-on, #FCFAF6))"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <path
        d="M14.1 11.65L14.52 12.78L15.65 13.2L14.52 13.62L14.1 14.75L13.68 13.62L12.55 13.2L13.68 12.78Z"
        fill="var(--brand-badge-fg, var(--accent-on, #FCFAF6))"
      />
    </svg>
  )
}

function SidebarContent({ activeProjectId }: { activeProjectId: string }) {
  const pathname = normalizeWorkspacePathname(usePathname())
  const router = useRouter()
  const { isDesktop, appInfo, updateCheck } = useDesktopSession()
  const {
    runtimeTodos,
    runtimeProjects,
    pendingProposalsCount,
    runtimeLoading,
    runtimeErrors,
  } = useWorkspaceSnapshot()
  const chat = useOptionalWorkspaceChatContext()
  const [apiOnline, setApiOnline] = useState<boolean | null>(null)
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null)
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [renameDraft, setRenameDraft] = useState("")
  const [avatarDataUrl, setAvatarDataUrl] = useState<string | null>(null)
  const [avatarMenuOpen, setAvatarMenuOpen] = useState(false)
  const [avatarBusy, setAvatarBusy] = useState(false)
  const [avatarFeedback, setAvatarFeedback] = useState<{ tone: "info" | "error"; text: string } | null>(null)

  const renameInputRef = useRef<HTMLInputElement>(null)
  const conversationsSectionRef = useRef<HTMLElement>(null)
  const avatarSectionRef = useRef<HTMLDivElement>(null)
  const avatarTriggerRef = useRef<HTMLButtonElement>(null)
  const avatarFileInputRef = useRef<HTMLInputElement>(null)

  const openRuntimeTodoCount = useMemo(
    () => runtimeTodos.filter((todo) => todo.status === "open").length,
    [runtimeTodos],
  )
  const activeProjects = useMemo(
    () => runtimeProjects.filter((project) => project.status === "active").slice(0, MAX_SIDEBAR_PROJECTS),
    [runtimeProjects],
  )
  const recentConversations = useMemo(
    () => (chat?.conversations ?? []).slice(0, MAX_SIDEBAR_CONVERSATIONS),
    [chat?.conversations],
  )

  useEffect(() => {
    let active = true
    void getPersonaJson("/health").then(
      () => {
        if (active) setApiOnline(true)
      },
      () => {
        if (active) setApiOnline(false)
      },
    )
    return () => {
      active = false
    }
  }, [pathname])

  useEffect(() => {
    if (!menuOpenId) return
    const onPointerDown = (event: MouseEvent) => {
      if (
        conversationsSectionRef.current
        && !conversationsSectionRef.current.contains(event.target as Node)
      ) {
        setMenuOpenId(null)
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpenId(null)
    }
    window.addEventListener("mousedown", onPointerDown)
    window.addEventListener("keydown", onKeyDown)
    return () => {
      window.removeEventListener("mousedown", onPointerDown)
      window.removeEventListener("keydown", onKeyDown)
    }
  }, [menuOpenId])

  useEffect(() => {
    let active = true
    const cached = readLocalAvatarCache()
    if (cached) {
      setAvatarDataUrl(cached)
    }
    void fetchProfileAvatar().then((state) => {
      if (active) {
        setAvatarDataUrl(state.dataUrl)
      }
    })
    const unsubscribe = subscribeProfileAvatarChanges((nextDataUrl) => {
      if (active) {
        setAvatarDataUrl(nextDataUrl)
      }
    })
    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  useEffect(() => {
    if (!avatarMenuOpen) return
    const onPointerDown = (event: MouseEvent) => {
      if (avatarSectionRef.current && !avatarSectionRef.current.contains(event.target as Node)) {
        setAvatarMenuOpen(false)
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setAvatarMenuOpen(false)
        window.requestAnimationFrame(() => avatarTriggerRef.current?.focus())
      }
    }
    window.addEventListener("mousedown", onPointerDown)
    window.addEventListener("keydown", onKeyDown)
    return () => {
      window.removeEventListener("mousedown", onPointerDown)
      window.removeEventListener("keydown", onKeyDown)
    }
  }, [avatarMenuOpen])

  useEffect(() => {
    if (!renamingId) return
    const frame = window.requestAnimationFrame(() => {
      renameInputRef.current?.focus()
      renameInputRef.current?.select()
    })
    return () => window.cancelAnimationFrame(frame)
  }, [renamingId])

  const effectiveOnline = apiOnline !== null ? apiOnline : !(runtimeErrors.todos && runtimeErrors.projects)
  const systemActive = isSystemRoute(pathname)

  const ensureChatRoute = () => {
    if (pathname !== "/" && pathname !== "/ai") {
      router.push("/")
    }
  }

  const handleSelectConversation = (conv: ChatConversationSummary) => {
    setMenuOpenId(null)
    chat?.selectConversation(conv.conversationId, conv)
    ensureChatRoute()
  }

  const handleCreateConversation = async () => {
    if (!chat) return
    setMenuOpenId(null)
    const created = await chat.createConversation()
    if (created) {
      ensureChatRoute()
    }
  }

  const startInlineRename = (conv: ChatConversationSummary) => {
    setMenuOpenId(null)
    setRenamingId(conv.conversationId)
    setRenameDraft(conv.title)
  }

  const submitInlineRename = async (event: FormEvent, conversationId: string) => {
    event.preventDefault()
    if (!chat) return
    const validation = validateConversationTitle(renameDraft)
    if (!validation.valid) {
      setRenamingId(null)
      return
    }
    await chat.renameConversation(conversationId, validation.title)
    setRenamingId(null)
  }

  const handleArchiveConversation = async (conv: ChatConversationSummary) => {
    if (!chat || isProtectedDefaultConversation(conv.conversationId, conv)) return
    setMenuOpenId(null)
    await chat.archiveConversation(conv.conversationId, { switchIfActive: true })
  }

  const handleAvatarFileSelected = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ""
    if (!file || avatarBusy) return

    setAvatarBusy(true)
    setAvatarFeedback(null)
    try {
      const processed = await processAvatarFile(file)
      const saved = await uploadProfileAvatar(processed.dataUrl)
      setAvatarDataUrl(saved.dataUrl)
      if (saved.degraded) {
        setAvatarFeedback({ tone: "info", text: "已保存到本地" })
      } else {
        setAvatarMenuOpen(false)
      }
    } catch (error) {
      const message = error instanceof Error && error.message ? error.message : "更换头像失败，请重试"
      setAvatarFeedback({ tone: "error", text: message })
    } finally {
      setAvatarBusy(false)
    }
  }

  const handleResetAvatar = async () => {
    if (avatarBusy) return
    setAvatarBusy(true)
    setAvatarFeedback(null)
    try {
      await resetProfileAvatar()
      setAvatarDataUrl(null)
      setAvatarMenuOpen(false)
    } catch (error) {
      const message = error instanceof Error && error.message ? error.message : "恢复默认头像失败"
      setAvatarFeedback({ tone: "error", text: message })
    } finally {
      setAvatarBusy(false)
    }
  }

  return (
    <aside className="sidebar left-sidebar workspace-sidebar" aria-label="主导航">
      <Link href="/" className="brand-mark" aria-label="返回工作台首页">
        <TodayBrandIcon />
        <span className="brand-wordmark">Today</span>
      </Link>

      <div className="sidebar-scroll">
        {/* Section 1: Daily Core */}
        <nav className="nav-group sidebar-core-nav" aria-label="日常核心">
          {PRIMARY_NAV_ITEMS.map(({ id, href, label, icon: Icon, matches }) => {
            const active = matches(pathname, activeProjectId)
            const badge = id === "plan" && !runtimeLoading
              ? openRuntimeTodoCount
              : id === "review" && pendingProposalsCount > 0
                ? pendingProposalsCount
                : null
            const accessibleLabel = id === "plan" && badge !== null
              ? `${label}，${badge} 项待处理`
              : id === "review" && badge !== null
                ? `${label}，${badge} 项待审提案`
                : label
            return (
              <Link
                key={id}
                href={href}
                aria-label={accessibleLabel}
                title={accessibleLabel}
                aria-current={active ? "page" : undefined}
                className={`nav-item ${active ? "active" : ""}`}
              >
                <Icon size={14} strokeWidth={1.75} aria-hidden="true" />
                <span>{label}</span>
                {badge !== null ? (
                  <span
                    className={`nav-count ${id === "review" ? "nav-count-accent" : ""}`}
                    aria-hidden="true"
                  >
                    {badge}
                  </span>
                ) : null}
              </Link>
            )
          })}
        </nav>

        {/* Section 2: Recent Conversations */}
        {chat ? (
          <section
            ref={conversationsSectionRef}
            className="sidebar-section sidebar-conversations-section"
            aria-label="对话列表"
          >
            <div className="sidebar-section-head">
              <span>对话</span>
              <div className="sidebar-section-actions">
                <button
                  type="button"
                  className="sidebar-section-action"
                  title="搜索历史对话"
                  aria-label="搜索历史对话"
                  onClick={chat.openHistoryModal}
                >
                  <Search size={11.5} strokeWidth={2} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="sidebar-section-action"
                  title="新建对话"
                  aria-label="新建对话"
                  disabled={chat.conversationMutating}
                  onClick={() => void handleCreateConversation()}
                >
                  <Plus size={12} strokeWidth={2} aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="nav-group sidebar-conversations-list" role="list" aria-label="最近对话">
              {recentConversations.map((conv) => {
                const isSelected = conv.conversationId === chat.activeConversationId
                const isProtected = isProtectedDefaultConversation(conv.conversationId, conv)
                const isRenaming = renamingId === conv.conversationId
                const isMenuOpen = menuOpenId === conv.conversationId

                return (
                  <div
                    key={conv.conversationId}
                    role="listitem"
                    className={`sidebar-conv-row${isSelected ? " active" : ""}${isMenuOpen ? " menu-open" : ""}`}
                    data-conversation-id={conv.conversationId}
                  >
                    {isRenaming ? (
                      <form
                        className="sidebar-conv-rename-form"
                        onSubmit={(event) => void submitInlineRename(event, conv.conversationId)}
                      >
                        <input
                          ref={renameInputRef}
                          type="text"
                          maxLength={60}
                          value={renameDraft}
                          aria-label="重命名对话"
                          onChange={(event) => setRenameDraft(event.target.value)}
                          onKeyDown={(event) => {
                            if (event.key === "Escape") {
                              event.preventDefault()
                              setRenamingId(null)
                            }
                          }}
                        />
                        <button type="submit" className="sidebar-conv-mini-btn" aria-label="保存">
                          <Check size={11} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className="sidebar-conv-mini-btn"
                          aria-label="取消"
                          onClick={() => setRenamingId(null)}
                        >
                          <X size={11} aria-hidden="true" />
                        </button>
                      </form>
                    ) : (
                      <>
                        <button
                          type="button"
                          className={`nav-item sidebar-conv-btn${isSelected ? " active" : ""}`}
                          title={conv.title}
                          aria-current={isSelected ? "true" : undefined}
                          onClick={() => handleSelectConversation(conv)}
                        >
                          <MessageSquare size={12.5} strokeWidth={1.7} aria-hidden="true" />
                          <span className="sidebar-item-ellipsis">{conv.title}</span>
                        </button>
                        <button
                          type="button"
                          className="sidebar-conv-more-btn"
                          title="对话操作"
                          aria-label={`更多操作：${conv.title}`}
                          aria-expanded={isMenuOpen}
                          onClick={(event) => {
                            event.stopPropagation()
                            setMenuOpenId((current) => (current === conv.conversationId ? null : conv.conversationId))
                          }}
                        >
                          <MoreHorizontal size={12} aria-hidden="true" />
                        </button>

                        {isMenuOpen ? (
                          <div className="sidebar-conv-menu" role="menu" aria-label={`${conv.title}操作`}>
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => startInlineRename(conv)}
                            >
                              <Pencil size={11} aria-hidden="true" />
                              <span>重命名</span>
                            </button>
                            {!isProtected ? (
                              <button
                                type="button"
                                role="menuitem"
                                className="danger"
                                onClick={() => void handleArchiveConversation(conv)}
                              >
                                <Archive size={11} aria-hidden="true" />
                                <span>归档</span>
                              </button>
                            ) : null}
                          </div>
                        ) : null}
                      </>
                    )}
                  </div>
                )
              })}

              <button
                type="button"
                className="nav-item sidebar-conv-history-btn"
                onClick={chat.openHistoryModal}
              >
                <History size={12.5} strokeWidth={1.7} aria-hidden="true" />
                <span>历史</span>
              </button>
            </div>
          </section>
        ) : null}

        {/* Section 3: Active Projects (live SQLite) */}
        <section className="sidebar-section sidebar-projects-section" aria-label="活跃项目">
          <div className="sidebar-section-head">
            <span>项目</span>
            <Link
              href="/plan?tab=projects&new=1"
              className="sidebar-section-action"
              title="新建项目"
              aria-label="新建项目"
            >
              <Plus size={12} strokeWidth={2} aria-hidden="true" />
            </Link>
          </div>
          <nav className="nav-group sidebar-projects-list" aria-label="项目列表">
            {activeProjects.length > 0 ? (
              activeProjects.map((project) => {
                const selected = pathname === "/plan" && activeProjectId === project.id
                return (
                  <Link
                    key={project.id}
                    href={`/plan?project=${encodeURIComponent(project.id)}`}
                    title={project.name}
                    aria-current={selected ? "page" : undefined}
                    className={`nav-item sidebar-project-item ${selected ? "active" : ""}`}
                  >
                    <FolderKanban size={13} strokeWidth={1.7} aria-hidden="true" />
                    <span className="sidebar-item-ellipsis">{project.name}</span>
                  </Link>
                )
              })
            ) : !runtimeLoading ? (
              <Link href="/plan?tab=projects&new=1" className="nav-item sidebar-project-empty">
                <Plus size={13} strokeWidth={1.75} aria-hidden="true" />
                <span>新建项目</span>
              </Link>
            ) : null}
          </nav>
        </section>

        {/* Section 4: Devices & Tools */}
        <section className="sidebar-section sidebar-devices-section" aria-label="设备">
          <div className="sidebar-section-head">
            <span>设备</span>
          </div>
          <nav className="nav-group" aria-label="设备入口">
            {isDesktop ? (
              <Link
                href={DESKTOP_UPDATE_HREF}
                className="nav-item sidebar-desktop-version-item"
                title={updateCheck?.available ? "发现新版本，前往检查更新" : "桌面端版本与更新"}
                onClick={() => {
                  if (typeof window !== "undefined") {
                    window.dispatchEvent(new Event(DESKTOP_UPDATE_FOCUS_EVENT))
                  }
                }}
              >
                <Monitor size={13} strokeWidth={1.75} aria-hidden="true" />
                <span className="sidebar-desktop-version-label">
                  {appInfo?.version ? formatReleaseVersion(appInfo.version) : "桌面端"}
                </span>
                {updateCheck?.available ? (
                  <span className="sidebar-update-badge">有更新</span>
                ) : null}
              </Link>
            ) : (
              <>
                <Link
                  href={CLIENT_DOWNLOADS_HREF}
                  className="nav-item"
                  onClick={() => {
                    if (typeof window !== "undefined") {
                      window.dispatchEvent(new Event(CLIENT_DOWNLOADS_FOCUS_EVENT))
                    }
                  }}
                >
                  <Download size={13} strokeWidth={1.75} aria-hidden="true" />
                  <span>客户端下载</span>
                </Link>
                <Link
                  href={MOBILE_PAIRING_HREF}
                  className="nav-item"
                  onClick={() => {
                    if (typeof window !== "undefined") {
                      window.dispatchEvent(new Event(MOBILE_PAIRING_FOCUS_EVENT))
                    }
                  }}
                >
                  <QrCode size={13} strokeWidth={1.75} aria-hidden="true" />
                  <span>扫码配对</span>
                </Link>
              </>
            )}
          </nav>
        </section>
      </div>

      {/* Bottom single-row footer: personal avatar with online status dot + System settings */}
      <div ref={avatarSectionRef} className="sidebar-footer sidebar-bottom-row">
        <button
          ref={avatarTriggerRef}
          type="button"
          className={`sidebar-avatar-trigger${avatarMenuOpen ? " active" : ""}`}
          aria-label={`个人头像（${effectiveOnline ? "在线" : "离线"}），点击更换头像`}
          title={`个人头像 · ${effectiveOnline ? "在线" : "离线"}`}
          aria-expanded={avatarMenuOpen}
          aria-haspopup="menu"
          onClick={() => {
            setAvatarFeedback(null)
            setAvatarMenuOpen((current) => !current)
          }}
        >
          <span className="sidebar-avatar-circle">
            {avatarDataUrl ? (
              <img src={avatarDataUrl} alt="个人头像" className="sidebar-avatar-img" />
            ) : (
              <span className="sidebar-avatar-fallback" aria-hidden="true">我</span>
            )}
          </span>
          <span
            className={`sidebar-avatar-status-dot ${effectiveOnline ? "online" : "offline"}`}
            aria-hidden="true"
          />
        </button>

        <Link
          href="/system"
          aria-current={systemActive ? "page" : undefined}
          aria-label="系统设置"
          className={`sidebar-bottom-system-link ${systemActive ? "active" : ""}`}
        >
          <Settings size={13} strokeWidth={1.75} aria-hidden="true" />
          <span>系统</span>
        </Link>

        <input
          ref={avatarFileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          hidden
          onChange={(event) => void handleAvatarFileSelected(event)}
        />

        {avatarMenuOpen ? (
          <div className="sidebar-avatar-popover" role="menu" aria-label="个人头像菜单">
            <div className="sidebar-avatar-popover-head">
              <span className="sidebar-avatar-preview">
                {avatarDataUrl ? (
                  <img src={avatarDataUrl} alt="当前头像" className="sidebar-avatar-img" />
                ) : (
                  <span className="sidebar-avatar-fallback" aria-hidden="true">我</span>
                )}
              </span>
              <span className="sidebar-avatar-popover-status">
                <span className={`sidebar-status-dot ${effectiveOnline ? "online" : "offline"}`} aria-hidden="true" />
                <span>{effectiveOnline ? "在线" : "离线"}</span>
              </span>
            </div>

            <div className="sidebar-avatar-popover-actions">
              <button
                type="button"
                role="menuitem"
                className="sidebar-avatar-menu-item"
                disabled={avatarBusy}
                onClick={() => {
                  setAvatarFeedback(null)
                  avatarFileInputRef.current?.click()
                }}
              >
                <ImagePlus size={12.5} strokeWidth={1.75} aria-hidden="true" />
                <span>{avatarBusy ? "处理中…" : "更换头像"}</span>
              </button>

              {avatarDataUrl ? (
                <button
                  type="button"
                  role="menuitem"
                  className="sidebar-avatar-menu-item danger"
                  disabled={avatarBusy}
                  onClick={() => void handleResetAvatar()}
                >
                  <RotateCcw size={12.5} strokeWidth={1.75} aria-hidden="true" />
                  <span>恢复默认</span>
                </button>
              ) : null}
            </div>

            {avatarFeedback ? (
              <p
                className={`sidebar-avatar-feedback${avatarFeedback.tone === "error" ? " is-error" : ""}`}
                role={avatarFeedback.tone === "error" ? "alert" : "status"}
              >
                {avatarFeedback.text}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
    </aside>
  )
}

function SidebarWithParams() {
  const searchParams = useSearchParams()
  const activeProjectId = searchParams.get("project") ?? ""
  return <SidebarContent activeProjectId={activeProjectId} />
}

/** Plan B R3 workspace sidebar: Core / Conversations / Active Projects / Devices + compact bottom status/system row. */
export function WorkspaceSidebar() {
  return (
    <Suspense fallback={<SidebarContent activeProjectId="" />}>
      <SidebarWithParams />
    </Suspense>
  )
}
