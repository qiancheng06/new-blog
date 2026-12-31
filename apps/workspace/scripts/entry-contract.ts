import { existsSync, readFileSync } from "fs"
import { join } from "path"
import {
  createChatRequest,
  getWorkspaceConversationId,
  isValidPersonalConversationId,
  normalizePersonalConversationId,
  PERSONAL_CONVERSATION_ID,
} from "../src/features/chat/conversationId.js"
import {
  applyDeltaSyncResult,
  applyInitialSyncPage,
  applyLocalSendReceipt,
  applyOlderSyncPage,
  archiveChatConversation,
  buildChatConversationsPath,
  buildChatSyncPath,
  buildTurnFromPostChatResponse,
  createChatConversation,
  createEmptyConversationSyncState,
  fetchAllChatSyncDeltas,
  fetchChatConversations,
  fetchChatSyncInitial,
  formatOriginBadge,
  INJECTED_MEMORY_TIERS,
  injectedMemoryTierLabel,
  isConversationArchivedError,
  isConversationNotFoundError,
  isInjectedMemoryTier,
  isProtectedDefaultConversation,
  mergeSyncedTurns,
  normalizeConversationSummary,
  normalizeInjectedMemories,
  normalizeSyncedTurn,
  patchTurnActionStatus,
  removeOptimisticTurn,
  resolveActiveConversationId,
  turnsToChatMessages,
  updateChatConversation,
  validateConversationTitle,
  type ChatConversationSummary,
  type InjectedMemoryTier,
  type SyncedChatTurn,
} from "../src/features/chat/chatSyncApi.js"
import {
  getInclusiveAllDayEndDate,
  isCalendarEventOnLocalDate,
  isCalendarEventUpcoming,
  msUntilNextLocalMidnight,
  toLocalDateKey,
} from "../src/features/workspace/dateUtils.js"
import {
  addProjectProgress,
  buildProjectStatusReason,
  buildTodoProjectReason,
  buildTodoStatusReason,
  fetchAllRuntimePages,
  formatProgressAuthorBadge,
  formatProjectOrcaBindingBadge,
  listProjectProgress,
  MAX_RUNTIME_REASON_LENGTH,
  normalizeProjectOrcaBinding,
  normalizeProjectProgressEntry,
  normalizeRuntimeProject,
  patchRuntimeProjectProgressSettings,
  revertProjectProgressEntry,
  updateProjectProgressEntry,
} from "../src/features/workspace/runtimeWorkApi.js"
import {
  buildAnswerNeedsYouCommand,
  buildDispatchTaskCommand,
  buildProjectOrcaBindingPatch,
  buildRequestSyncCommand,
  describeProjectOrcaError,
  fetchProjectOrcaCommands,
  fetchProjectOrcaOverview,
  formatOrcaCommandActionLabel,
  formatOrcaCommandStatus,
  formatOrcaRequestedByLabel,
  formatProjectOrcaStatusBadge,
  normalizeProjectOrcaOverview,
  resolveGroupBotCandidates,
  sendProjectOrcaCommand,
  updateProjectOrcaBinding,
} from "../src/features/projects/projectOrcaApi.js"
import {
  formatAnalysisJobErrorCode,
  formatConfigSourceLabel,
  formatMaimemoAuthModeLabel,
  formatMaimemoSourceLabel,
  formatMaimemoStatusLabel,
  formatOrcaTopologyStatusLabel,
  formatQueueFailureError,
  formatQueueKindLabel,
  formatSchedulerLabel,
  normalizeFailedAnalysisJobs,
  normalizeLlmConfig,
  normalizeMaimemoTopology,
  normalizeOrcaConfig,
  normalizeOrcaSyncStatus,
  normalizeOrcaTopology,
  normalizeQueueActionResult,
  normalizeQueueFailuresResponse,
  normalizeSchedulerList,
  normalizeSystemStatus,
  normalizeTelegramConfig,
} from "../src/features/system/systemStatus.js"
import {
  MAIMEMO_DIRECT_TOKEN_URL,
  resolveDesktopMaimemoQuickRefreshErrorOutcome,
  resolveDesktopMaimemoQuickRefreshOutcome,
} from "../src/features/system/maimemoQuickRefreshNotice.js"
import {
  clearSystemQueueFailures,
  describeLlmConfigError,
  describeMaimemoConfigError,
  describeMaimemoRefreshError,
  describeOrcaConfigError,
  describeQueueActionResult,
  describeSchedulerError,
  describeTelegramConfigError,
  fetchSystemQueueFailures,
  isMaskedSecretPlaceholder,
  parseTelegramAllowedChatIds,
  refreshMaimemoOidcToken,
  retrySystemQueueFailure,
  runSystemScheduler,
  syncMaimemoNow,
  testLlmConnection,
  testMaimemoConnection,
  testTelegramConnection,
  updateLlmConfig,
  updateMaimemoConfig,
  updateOrcaConfig,
  updateSystemScheduler,
  updateTelegramConfig,
} from "../src/features/system/systemManagementApi.js"
import {
  clearCommandHotkey,
  filterHotkeyCommands,
  findHotkeyConflicts,
  formatHotkeyDisplay,
  getConflictsForCommand,
  getEffectiveHotkeys,
  matchHotkeyCommand,
  overrideCommandHotkeyResolvingConflicts,
  readHotkeyOverrides,
  resetAllHotkeys,
  resetCommandHotkey,
  saveHotkeyOverrides,
  setCommandHotkey,
  setHotkeyRecordingActive,
} from "../src/features/hotkeys/hotkeys.js"
import {
  CAPTURES_CHANGED_EVENT,
  createCaptureRequest,
  formatCaptureTimestamp,
  normalizeCaptureItems,
  shouldTriggerQuickCaptureShortcut,
} from "../src/features/captures/capturesApi.js"
import {
  buildConfirmChatActionPayload,
  classifyChatActionConfirmError,
  classifyChatActionError,
  collectUnseenAutoAppliedTodoActionIds,
  collectUnseenUndoneTodoActionIds,
  confirmChatAction,
  CONVERSATION_ARCHIVED_ACTION_MESSAGE,
  getOrCreateActionConfirmRequestId,
  getOrCreateActionRequestId,
  getSharedChatActionState,
  isChatActionConversationArchivedError,
  normalizeChatActions,
  resolveChatActionDisplayState,
  setSharedChatActionState,
  summarizeChatAction,
  undoChatAction,
} from "../src/features/chat/chatActionsApi.js"
import {
  changeMemoryState,
  correctMemoryProfile,
  createMemoryProfile,
  createMemoryTimeline,
  formatMemoryJsonValue,
  formatMemoryValueForEdit,
  getMemoryOverview,
  getMemoryWorkingState,
  isMemoryPinned,
  listMemoryProfile,
  listMemoryProposals,
  listMemoryTimeline,
  listMemoryTopics,
  listMemoryWorkingState,
  normalizeMemoryOverview,
  normalizeMemoryWorkingStateRow,
  parseMemoryValueInput,
  patchMemoryWorkingState,
  pinMemoryProfile,
  pinMemoryTimeline,
  pinMemoryTopic,
  QUICK_PROPOSAL_REASONS,
  resetMemoryWorkingState,
  reviewMemoryProposal,
  saveMemoryTopic,
  searchMemory,
  updateMemoryTimeline,
} from "../src/features/memory/memoryApi.js"
import {
  fetchDailyReview,
  formatDailyReviewStudyCarryoverLine,
  normalizeDailyReviewResponse,
  normalizeDailyReviewStudyCarryover,
  normalizeDailyReviewStudySummary,
} from "../src/features/review/dailyReviewApi.js"
import {
  buildLocalRfc3339,
  carryStudyBlock,
  computeStudyBlockDayOffset,
  createStudyBlock,
  createStudyOutlineNode,
  deleteStudyOutlineNode,
  describeStudyConflict,
  extractStudyBlockConflicts,
  extractStudyCarryoverErrorMessage,
  extractStudyOutlineDeleteErrorMessage,
  fetchMaimemoDiagnosis,
  fetchMaimemoProgress,
  fetchStudyOutline,
  fetchStudyVocabPlan,
  flattenStudyOutlineNodes,
  formatCarryoverBatchSummary,
  formatIsoTimeHm,
  formatMaimemoBatchKindLabel,
  formatMaimemoCarryoverHint,
  formatMaimemoRatePercent,
  formatMaimemoRiskBadge,
  formatOutlineNodeSourceBadge,
  formatStudyBlockStartLabel,
  formatStudyBlockTimeRange,
  formatStudyClockHm,
  formatStudyCutoffBadge,
  formatStudyMinutes,
  formatVocabPlanModeBadge,
  formatVocabPlanPhaseLabel,
  formatVocabTrackStatusBadge,
  generateStudySchedule,
  getMaimemoReferenceRhythm,
  getStudyEntrySortKey,
  getWeekEndSunday,
  getWeekStartMonday,
  hasMaimemoStatusPayload,
  isMaimemoConfigurationChangedError,
  isStudyOutlineChildrenConflictError,
  normalizeCarryoverBatchRescheduleResponse,
  normalizeMaimemoCarryover,
  normalizeMaimemoDiagnosisResponse,
  normalizeMaimemoResponse,
  normalizeStudyBlock,
  normalizeStudyBlocksResponse,
  normalizeStudyCarryoverQueue,
  normalizeStudyOutlineResponse,
  normalizeStudyOverview,
  normalizeStudyScheduleGenerateResponse,
  normalizeVocabPlanOverview,
  normalizeVocabPlanResponse,
  partitionSubjectsByActivation,
  patchStudyBlock,
  patchStudyOutlineNode,
  rescheduleStudyCarryoverBatch,
  resolveEffectiveStudyDate,
  resolveMaimemoDisplay,
  resolveStudyVocabPercent,
  STUDY_DATA_CHANGED_EVENT,
  STUDY_OUTLINE_STEP_OPTIONS,
  studyOutlineStepLabel,
  summarizeStudyBlocksDuration,
  updateStudyVocabPlan,
} from "../src/features/study/studyApi.js"
import {
  isWebOnlyDesktopApiPath,
  mapWorkspacePathToDesktopMobilePath,
  PersonaApiError,
} from "../src/shared/api/personaApi.js"
import {
  DEFAULT_DESKTOP_API_BASE_URL,
  DEFAULT_DESKTOP_SUMMON_HOTKEY,
  DESKTOP_QUICK_CAPTURE_EVENT,
  DESKTOP_REMINDER_NOTIFY_EVENT,
  DESKTOP_REMINDERS_UPDATED_EVENT,
  DESKTOP_UPDATE_ANCHOR,
  DESKTOP_UPDATE_HREF,
  DESKTOP_UPDATE_PROGRESS_EVENT,
  desktopApiRequest,
  desktopCheckUpdate,
  desktopDownloadAndInstallUpdate,
  desktopGetAppInfo,
  desktopGetPreferences,
  desktopMaimemoQuickRefresh,
  desktopPair,
  desktopSessionStatus,
  desktopUnpair,
  desktopUpdatePreferences,
  extractDesktopInvokeErrorMessage,
  isDesktopBundle,
  isLegacyMissingDesktopCommandError,
  isLegacyRemoteDesktopShell,
  isLocalDesktopOrigin,
  listenDesktopQuickCapture,
  listenDesktopReminderNotify,
  listenDesktopRemindersUpdated,
  listenDesktopUpdateProgress,
  normalizeDesktopApiBaseInput,
  normalizeDesktopHotkeyStatus,
  normalizeDesktopPreferences,
  normalizeUpdateCheckResult,
  subscribeDesktopAuthInvalidated,
  type DesktopMaimemoQuickRefreshResult,
  type DesktopUpdateProgress,
  type TauriDesktopHostLike,
} from "../src/shared/desktop/desktopBridge.js"
import {
  buildReminderActionPath,
  buildRemindersListPath,
  computeMuteUntilIso,
  createDegradedRemindersFeed,
  DEFAULT_REMINDER_PREFERENCES,
  fetchReminders,
  formatReminderClockTime,
  formatReminderRelativeTime,
  formatReminderSourceBadge,
  isReminderMuted,
  normalizeReminderItem,
  normalizeReminderPreferences,
  normalizeRemindersFeed,
  performReminderAction,
  REMINDERS_CHANGED_EVENT,
  sanitizeReminderTargetRoute,
  updateReminderPreferences,
} from "../src/features/reminders/remindersApi.js"
import {
  detectClientWorkspaceRuntimeMode,
  getBuildWorkspaceRuntimeMode,
  normalizeEnvWorkspaceRuntime,
  resolveWorkspaceRuntimeMode,
} from "../src/shared/runtime/workspaceRuntime.js"
import { normalizeWorkspacePathname } from "../src/shared/navigation/pathname.js"
import {
  applyPairingInputValue,
  computeUpdateProgressPercent,
  formatDesktopPairError,
  formatDesktopUpdateProgressLabel,
} from "../src/features/workspace/desktopPairingHelpers.js"
import { normalizePendingProposals } from "../src/features/workspace/followUpApi.js"
import {
  formatOrcaItemStatus,
  getOrcaSyncState,
  normalizeOrcaSnapshotResponse,
  shouldRenderHomeOrcaSection,
  sortOrcaItems,
} from "../src/features/orca/orcaSnapshotApi.js"
import {
  CLIENT_DOWNLOADS_ANCHOR,
  CLIENT_DOWNLOADS_HREF,
  fetchLatestReleases,
  formatReleaseAppName,
  formatReleasePublishedAt,
  formatReleaseSize,
  formatReleaseVersion,
  formatShortSha256,
  getReleaseDownloadUrl,
  isSafeReleaseDownloadPath,
  normalizeLatestReleasesResponse,
} from "../src/features/releases/releasesApi.js"
import {
  buildMobilePairingQrPayload,
  formatPairingCountdown,
  getPairingCountdownState,
  isPairingCodeExpired,
  MOBILE_PAIRING_QR_SCHEME,
  normalizeMobilePairingApiBase,
  parseMobilePairingQrPayload,
} from "../src/features/ai-console/mobilePairingQr.js"
import {
  computeQrFormatBits,
  computeQrVersionBits,
  encodeQrCodeMatrix,
  renderQrCodeSvg,
} from "../src/features/ai-console/qrCodeEncoder.js"
import {
  closeWindow,
  getWindowMaximized,
  isInteractiveTopbarTarget,
  isTauriDesktop,
  minimizeWindow,
  resolveTopbarMouseDownAction,
  startWindowDragging,
  subscribeWindowMaximized,
  toggleMaximizeWindow,
  type TauriWindowHostLike,
} from "../src/features/workspace/desktopWindowControls.js"
import {
  computeEffectiveShellWidths,
  defaultWorkspaceAppearance,
  moveTodayCard,
  normalizeCollapsedTodayCards,
  normalizeSidebarSectionOrder,
  normalizeTodayColumnCards,
  normalizeWorkspaceBoolean,
  normalizeWorkspaceHomeLayout,
  normalizeWorkspaceTodayCardHeights,
  parseWorkspaceAppearance,
  readWorkspaceAppearance,
  reorderSidebarItemIds,
  resetWorkspacePaneLayout,
  RIGHT_RAIL_WIDTH_AGENT_DEFAULT,
  RIGHT_RAIL_WIDTH_MAX,
  RIGHT_RAIL_WIDTH_MIN,
  RIGHT_RAIL_WIDTH_TODAY_DEFAULT,
  saveWorkspaceAppearance,
  SHELL_MIN_CENTER_WIDTH,
  SIDEBAR_WIDTH_COLLAPSED,
  SIDEBAR_WIDTH_DEFAULT,
  SIDEBAR_WIDTH_MAX,
  SIDEBAR_WIDTH_MIN,
  sortWithPinAndOrder,
  swapSidebarSectionOrder,
  TODAY_CARD_HEIGHT_LIMITS,
  TODAY_SPLIT_PERCENT_DEFAULT,
  TODAY_SPLIT_PERCENT_MAX,
  TODAY_SPLIT_PERCENT_MIN,
  toggleWorkspaceHomeLayoutValue,
  toggleWorkspaceSidebarPin,
  toggleWorkspaceTodayCardCollapsed,
  updateWorkspaceHomeLayout,
  updateWorkspacePaneLayout,
  updateWorkspaceSidebarCollapsed,
  updateWorkspaceSidebarItemOrder,
  updateWorkspaceSidebarProjectsCollapsed,
  updateWorkspaceSidebarSectionOrder,
  updateWorkspaceSidebarSessionsCollapsed,
  updateWorkspaceTodayCardHeight,
  updateWorkspaceTodayColumnCards,
  WORKSPACE_APPEARANCE_CHANGE_EVENT,
  WORKSPACE_APPEARANCE_KEY,
} from "../src/features/workspace/appearance.js"
import {
  computeSectionSwapTarget,
  computeVerticalDropTarget,
  hasExceededPointerThreshold,
  isHoveringDisallowedItem,
  POINTER_REORDER_BODY_CLASS,
  POINTER_REORDER_THRESHOLD_PX,
  reorderIdsByDropEdge,
  resolvePointerContainer,
} from "../src/features/workspace/usePointerReorder.js"
import {
  compressAvatarCanvasToDataUrl,
  computeCenterSquareCrop,
  estimateDataUrlByteLength,
  fetchProfileAvatar,
  normalizeProfileAvatarResponse,
  PROFILE_AVATAR_MAX_CLIENT_BYTES,
  PROFILE_AVATAR_STORAGE_KEY,
  readLocalAvatarCache,
  resetProfileAvatar,
  uploadProfileAvatar,
  validateAvatarDataUrl,
  validateAvatarFile,
  type ProfileAvatarStorageLike,
} from "../src/features/workspace/profileAvatarApi.js"

const workspaceRoot = join(process.cwd(), "apps", "workspace")
const blogRoot = join(process.cwd(), "apps", "blog")
const legacyRoot = join(workspaceRoot, "legacy")

const forbiddenRootHtml = ["index.html", "detail.html", "calendar.html"]
for (const file of forbiddenRootHtml) {
  assert(!existsSync(join(workspaceRoot, file)), `workspace root must not expose ${file} as an app entrypoint`)
}

const legacyHtml = ["index.html", "detail.html", "calendar.html"]
for (const file of legacyHtml) {
  assert(existsSync(join(legacyRoot, file)), `legacy workspace asset is missing: ${file}`)
  const html = readFileSync(join(legacyRoot, file), "utf-8")
  for (const match of html.matchAll(/\/\/ SYNC:(\w+)\s+([\s\S]*?)\/\/ \/SYNC:\1/g)) {
    assert(match[2].trim() === `const ${match[1]} = [];`, `Private data must stay out of legacy/${file}`)
  }
}

const launcher = readFileSync(join(workspaceRoot, "start-blog.bat"), "utf-8")
const demo = readFileSync(join(workspaceRoot, "scripts", "dev-demo.ts"), "utf-8")
assert(demo.includes('script: "dev:backend:mock"'), "dev:mock must launch the mock backend")
assert(launcher.includes("components.llm.mode") && launcher.includes("mockDemo"), "Windows launcher must verify mock services before opening the demo")
assert(launcher.includes("http://127.0.0.1:5173"), "launcher must open the dev-server entrypoint")
assert(launcher.includes("Workspace Next.js"), "launcher must describe the Next.js Workspace entrypoint")
assert(!launcher.includes("legacy\\index.html"), "launcher must not open legacy HTML directly")
assert(!launcher.includes("%DASHBOARD%"), "launcher must not use the old dashboard variable")

const packageJson = readFileSync(join(process.cwd(), "package.json"), "utf-8")
assert(packageJson.includes('"dev": "next dev apps/workspace -H 127.0.0.1 -p 5173"'), "npm run dev must start Next.js Workspace")
assert(packageJson.includes('"dev:blog": "next dev apps/blog -H 127.0.0.1 -p 5175"'), "npm run dev:blog must start the separate Blog app")
assert(packageJson.includes('"dev:lan": "next dev apps/workspace -H 0.0.0.0 -p 5173"'), "Workspace must provide a LAN-safe explicit bind command")
assert(packageJson.includes('"dev:blog:lan": "next dev apps/blog -H 0.0.0.0 -p 5175"'), "Blog must provide a LAN bind command")
assert(packageJson.includes('"build:blog":'), "Blog app must keep a dedicated build script")
assert(packageJson.includes('"dev:content"'), "VitePress content site must keep a dedicated dev script")
assert(packageJson.includes('"build:content"'), "VitePress content site must keep a dedicated build script")

const syncScript = readFileSync(join(workspaceRoot, "scripts", "sync-projects.js"), "utf-8")
assert(!syncScript.includes("legacy"), "sync script must leave tracked legacy HTML untouched")
assert(!syncScript.includes("join(ROOT, 'index.html')"), "sync script must not write root index.html")

const nextPage = readFileSync(join(workspaceRoot, "app", "(workspace)", "page.tsx"), "utf-8")
assert(!nextPage.includes("MemoryPanel"), "Workspace home must not duplicate the AI memory page")
const overview = readFileSync(join(workspaceRoot, "src", "features", "workspace", "WorkspaceOverview.tsx"), "utf-8")
assert(existsSync(join(workspaceRoot, "app", "(modules)", "projects", "page.tsx")), "Workspace must expose the dedicated Projects page")
assert(existsSync(join(workspaceRoot, "app", "(modules)", "actions", "page.tsx")), "Workspace must expose the dedicated Actions page")
assert(overview.includes("DailySummaryPanel"), "Next.js app must preserve Daily Note")
assert(!nextPage.includes("StatusStrip"), "Workspace home must not duplicate runtime diagnostics")
assert(nextPage.includes("ApplicationFrame"), "Next.js app must use the shared Workspace frame")

const workspaceShell = readFileSync(join(workspaceRoot, "src", "features", "workspace", "WorkspaceShell.tsx"), "utf-8")
assert(!workspaceShell.includes("banner-wallpaper"), "Workspace shell must not depend on Firefly wallpaper visuals")
assert(workspaceShell.includes("ApplicationFrame"), "Workspace home must reuse the canonical app frame")
assert(workspaceShell.includes("TodayFocus"), "Workspace shell must expose today's focus")
assert(!workspaceShell.includes("mobile-sidebar-stack"), "Workspace home must not render navigation after page content")
assert(!workspaceShell.includes("AppearanceDrawer"), "Workspace home must not mount a redundant settings drawer")

const mobileWorkspaceNav = readFileSync(join(workspaceRoot, "src", "features", "workspace", "MobileWorkspaceNav.tsx"), "utf-8")
assert(mobileWorkspaceNav.includes("mobile-workspace-drawer"), "Mobile navigation must use a left-side drawer")
assert(mobileWorkspaceNav.includes('href="/"'), "Mobile navigation must keep Persona as a persistent home control")
assert(mobileWorkspaceNav.includes("<WorkspaceSidebar />"), "Mobile navigation must reuse the canonical workspace sidebar")

const workspaceSidebar = readFileSync(join(workspaceRoot, "src", "features", "workspace", "WorkspaceSidebar.tsx"), "utf-8")
assert(workspaceSidebar.includes('href: "/"') && workspaceSidebar.includes('label: "今日"'), "Workspace sidebar must expose Today as entry 1")
assert(workspaceSidebar.includes('href: "/plan"') && workspaceSidebar.includes('label: "计划"'), "Workspace sidebar must expose Plan as entry 2")
assert(workspaceSidebar.includes('href: "/calendar"') && workspaceSidebar.includes('label: "日历"'), "Workspace sidebar must expose Calendar as entry 3")
assert(workspaceSidebar.includes('href: "/ai/review"') && workspaceSidebar.includes('label: "复盘与记忆"'), "Workspace sidebar must expose Review & Memory (/ai/review) as entry 4")
assert(
  workspaceSidebar.includes('"/system"') && workspaceSidebar.includes("系统"),
  "Workspace sidebar must expose System in compact bottom row",
)
assert(
  workspaceSidebar.includes("sidebar-projects-section")
    && workspaceSidebar.includes("sidebar-section-toggle")
    && workspaceSidebar.includes("runtimeProjects")
    && workspaceSidebar.includes("/plan?project=")
    && workspaceSidebar.includes("/plan?tab=projects&new=1")
    && workspaceSidebar.includes("/plan?tab=projects")
    && !workspaceSidebar.includes("sidebar-devices-section")
    && !workspaceSidebar.includes("sidebar-conversations-section")
    && workspaceSidebar.includes("pendingProposalsCount")
    && workspaceSidebar.includes("sidebar-bottom-row"),
  "Workspace sidebar Plan A must expose 5 core nav items + collapsible SQLite projects + compact avatar/system footer without redundant device or conversation lists",
)
assert(!workspaceSidebar.includes('href: "/knowledge"') && !workspaceSidebar.includes('href="/knowledge"'), "Frozen knowledge browsing must stay out of primary sidebar")
assert(!workspaceSidebar.includes('href: "/blog"') && !workspaceSidebar.includes('href="/blog"'), "Frozen blog publishing must stay out of primary sidebar")
assert(workspaceSidebar.includes("runtimeTodos") && !workspaceSidebar.includes("todos.filter"), "Sidebar todo count must come from Persona SQLite runtimeTodos (P1-02)")
assert(workspaceSidebar.includes("sidebar-footer"), "Workspace sidebar must preserve the bottom settings entry")

const applicationFrame = readFileSync(join(workspaceRoot, "src", "features", "workspace", "ApplicationFrame.tsx"), "utf-8")
assert(applicationFrame.includes("<WorkspaceSidebar />"), "Dedicated modules must use the stable workspace sidebar")
assert(applicationFrame.includes("<MobileWorkspaceNav compact"), "Dedicated modules must use the shared mobile navigation drawer")
assert(
  applicationFrame.includes("<ChatDock") && applicationFrame.includes("inline"),
  "Dedicated Workspace modules must expose inline Companion chat",
)
assert(
  applicationFrame.includes("desktopAssistantOpen")
    && applicationFrame.includes("useState(false)")
    && applicationFrame.includes('pathname === "/"')
    && applicationFrame.includes('pathname === "/ai"')
    && applicationFrame.includes("todayRailOpen"),
  "ApplicationFrame must default-collapse non-home desktop ChatDock, avoid duplicate chat on / and /ai, and expose Today rail toggle",
)
const paneResizeHandleSource = readFileSync(
  join(workspaceRoot, "src", "features", "workspace", "PaneResizeHandle.tsx"),
  "utf-8",
)
assert(
  applicationFrame.includes("<PaneResizeHandle") && paneResizeHandleSource.includes('role="separator"'),
  "Workspace columns must expose accessible resize controls via PaneResizeHandle",
)
const compactStyles = readFileSync(join(workspaceRoot, "app", "demo-workspace.css"), "utf-8")
assert(compactStyles.includes("--right-width"), "Shared frame must support adjustable Companion width")
assert(compactStyles.includes('.assistant-shell.mobile-open'), "Narrow screens must have an explicit Companion toggle")

assert(!existsSync(join(workspaceRoot, "src", "features", "workspace", "HomeQuickActions.tsx")), "Redundant HomeQuickActions component must be removed in Sprint 1 Round 3 (Plan A)")
assert(!overview.includes("HomeQuickActions"), "Workspace home must replace redundant HomeQuickActions with Plan A bottom row")
assert(nextPage.includes("today-home-frame"), "Workspace home must mount today-home-frame for elastic desktop viewport fill")

const appearance = readFileSync(join(workspaceRoot, "src", "features", "workspace", "appearance.ts"), "utf-8")
assert(appearance.includes("WorkspaceAppearanceConfig"), "Workspace must define appearance settings")
assert(appearance.includes('theme: "light"'), "Workspace appearance must default to light mode")

const workspaceStyles = readFileSync(join(workspaceRoot, "app", "workspace-theme.css"), "utf-8")
assert(workspaceStyles.includes("grid-template-columns: 240px minmax(0, 1fr)"), "Workspace must expose the desktop operational layout")
assert(!workspaceStyles.includes("wallpaper-desktop.webp"), "Workspace must not depend on Firefly desktop wallpaper")
assert(!workspaceStyles.includes("wallpaper-mobile.webp"), "Workspace must not depend on Firefly mobile wallpaper")
assert(workspaceStyles.includes("@media (max-width: 768px)"), "Workspace must expose a mobile layout")
assert(workspaceStyles.includes(".mobile-workspace-drawer.open"), "Workspace must expose the mobile navigation drawer state")
assert(!workspaceStyles.includes("mobile-sidebar-stack"), "Workspace styles must not restore navigation below mobile content")
assert(!/\.calendar-grid\s*\{\s*grid-template-columns:\s*1fr/.test(workspaceStyles), "Mobile calendar summary must not stack dates vertically")

const workspaceGlobalStyles = readFileSync(join(workspaceRoot, "app", "globals.css"), "utf-8")
assert(!/\.calendar-grid\s*\{\s*grid-template-columns:\s*1fr/.test(workspaceGlobalStyles), "Global mobile styles must preserve the seven-column calendar summary")

const vitepressConfig = readFileSync(join(workspaceRoot, ".vitepress", "config.ts"), "utf-8")
assert(vitepressConfig.includes("blog/**"), "VitePress must exclude public blog content")
assert(!vitepressConfig.includes("SIDEBAR:BLOG"), "VitePress must not generate a blog sidebar")
assert(!vitepressConfig.includes("{ text: '博客', link: '/blog/' }"), "VitePress must not expose the blog navigation")

const calendarTodo = readFileSync(join(workspaceRoot, ".vitepress", "theme", "components", "CalendarTodo.vue"), "utf-8")
assert(calendarTodo.includes("/data/todos.json") && calendarTodo.includes("calendar-day-button"), "VitePress calendar must read synced tasks using keyboard-accessible date controls")
assert(calendarTodo.includes("同步待办索引暂不可用") && calendarTodo.includes("重试"), "VitePress calendar must expose recoverable load errors")
const progressDashboard = readFileSync(join(workspaceRoot, ".vitepress", "theme", "components", "ProgressDashboard.vue"), "utf-8")
assert(progressDashboard.includes("Markdown 来源 · 只读") && !progressDashboard.includes("localStorage"), "VitePress project progress must remain a read-only Markdown view")
assert(!progressDashboard.includes("function addTask") && !progressDashboard.includes("function toggleTask"), "VitePress project progress must not shadow edits in browser storage")
const knowledgeCard = readFileSync(join(workspaceRoot, ".vitepress", "theme", "components", "KnowledgeCard.vue"), "utf-8")
assert(knowledgeCard.includes('<article class="knowledge-card"') && !knowledgeCard.includes('<a v-if="link" :href="link" class="knowledge-card"'), "VitePress knowledge cards must not nest links")

const blogRoutes = [
  join(blogRoot, "app", "layout.tsx"),
  join(blogRoot, "app", "page.tsx"),
  join(blogRoot, "app", "[slug]", "page.tsx"),
  join(blogRoot, "app", "tags", "page.tsx"),
  join(blogRoot, "src", "blogData.server.ts"),
]
for (const file of blogRoutes) assert(existsSync(file), `Blog route or adapter is missing: ${file}`)

const localBlogRoutes = [
  join(workspaceRoot, "app", "(modules)", "blog", "page.tsx"),
  join(workspaceRoot, "app", "api", "blog", "route.ts"),
  join(workspaceRoot, "app", "api", "blog", "[id]", "route.ts"),
  join(workspaceRoot, "src", "features", "blog", "BlogPublishingPage.tsx"),
  join(workspaceRoot, "src", "server", "blogPublishing.js"),
]
for (const file of localBlogRoutes) assert(existsSync(file), `Local blog publishing route is missing: ${file}`)
const blogPublishingServer = readFileSync(join(workspaceRoot, "src", "server", "blogPublishing.js"), "utf-8")
assert(blogPublishingServer.includes('post.status !== "published"'), "Only published posts may enter the public blog reader model")
assert(blogPublishingServer.includes('link(temporaryPath, filePath)'), "Draft creation must use an atomic create-only file operation")
assert(blogPublishingServer.includes('join(canonicalRoot, "blog")'), "Blog writes must stay within the Vault blog directory")
const blogApiRoutes = readFileSync(join(workspaceRoot, "app", "api", "blog", "route.ts"), "utf-8")
assert(blogApiRoutes.includes("127\\.0\\.0\\.1"), "Blog authoring API must reject non-loopback hosts")
assert(blogApiRoutes.includes('parsed.host.toLowerCase() !== host'), "Blog mutations must validate same-origin requests")

const aiRoutes = [
  join(workspaceRoot, "app", "(ai)", "layout.tsx"),
  join(workspaceRoot, "app", "(ai)", "ai", "page.tsx"),
  join(workspaceRoot, "app", "(ai)", "ai", "models", "page.tsx"),
  join(workspaceRoot, "app", "(ai)", "ai", "memory", "page.tsx"),
  join(workspaceRoot, "app", "(ai)", "ai", "review", "page.tsx"),
  join(workspaceRoot, "app", "(ai)", "ai", "settings", "page.tsx"),
  join(workspaceRoot, "app", "(ai)", "review", "page.tsx"),
  join(workspaceRoot, "app", "api", "persona", "runtime", "route.ts"),
]
for (const file of aiRoutes) assert(existsSync(file), `AI route is missing: ${file}`)

const aiShell = readFileSync(join(workspaceRoot, "src", "features", "ai-console", "AiConsoleShell.tsx"), "utf-8")
assert(aiShell.includes('href: "/ai"'), "AI shell must expose the conversation route")
assert(aiShell.includes('href: "/ai/memory"'), "AI shell must expose the memory route")
assert(aiShell.includes('href: "/ai/review"'), "AI shell must expose the daily review route")
assert(!aiShell.includes('href: "/ai/settings"'), "AI shell must not expose a settings entry")
assert(!workspaceSidebar.includes('href: "/ai/settings"'), "Workspace sidebar must not expose the AI settings entry")
assert(aiShell.includes("ApplicationFrame"), "AI shell must use the persistent workspace frame")

const aiChat = readFileSync(join(workspaceRoot, "src", "features", "ai-console", "AiChatPage.tsx"), "utf-8")
assert(aiChat.includes("ai-chat-params-drawer") && aiChat.includes("useState(false)"), "AI chat parameter panel must be collapsed into a secondary drawer by default")
const workspaceChat = readFileSync(join(workspaceRoot, "src", "features", "chat", "useWorkspaceChat.ts"), "utf-8")
const workspaceChatProvider = readFileSync(join(workspaceRoot, "src", "features", "chat", "WorkspaceChatProvider.tsx"), "utf-8")
const chatSyncApiSource = readFileSync(join(workspaceRoot, "src", "features", "chat", "chatSyncApi.ts"), "utf-8")
assert(
  applicationFrame.includes("<WorkspaceChatProvider") && workspaceChat.includes("useOptionalWorkspaceChatContext"),
  "ApplicationFrame must mount a single global WorkspaceChatProvider consumed by useWorkspaceChat",
)
assert(
  aiChat.includes("useWorkspaceChat(settings)") && /postPersonaJson<PostChatResponse>\(\s*"\/api\/chat"/.test(workspaceChatProvider),
  "AI conversation must use the Persona chat API through WorkspaceChatProvider",
)
assert(workspaceChatProvider.includes("buildAiRequest(effectiveSettings)"), "AI conversation must forward governed model settings")
assert(
  chatSyncApiSource.includes("/api/chat/sync?")
    && workspaceChatProvider.includes("PERSONAL_CONVERSATION_ID")
    && !workspaceChatProvider.includes("/api/conversations?source=web"),
  "Unified multi-device chat must use GET /api/chat/sync and personal:main instead of legacy localStorage workspace UUIDs",
)
assert(
  workspaceChatProvider.includes('"Idempotency-Key": request.requestId') && workspaceChatProvider.includes("...request,"),
  "Chat must send the same request ID in the header and body",
)
assert(
  getWorkspaceConversationId() === "personal:main" && PERSONAL_CONVERSATION_ID === "personal:main",
  "Workspace chat must use personal:main as canonical cross-device conversationId",
)
const first = createChatRequest("hello", "/ai", PERSONAL_CONVERSATION_ID, null)
const retry = createChatRequest("hello", "/calendar", PERSONAL_CONVERSATION_ID, first)
assert(retry.requestId === first.requestId && retry.page === first.page, "A failed request must retain its idempotency key and original page on retry")
assert(createChatRequest("hello", "/ai", PERSONAL_CONVERSATION_ID, null).requestId !== first.requestId, "Repeating a successful message must start a new request")
assert(createChatRequest("hello", "/ai", "session-b", first).requestId !== first.requestId, "A different conversation must never reuse the failed request")
assert(createChatRequest("edited", "/ai", PERSONAL_CONVERSATION_ID, first).requestId !== first.requestId, "Editing the message must generate a new request ID")

const aiModels = readFileSync(join(workspaceRoot, "src", "features", "ai-console", "AiModelsPage.tsx"), "utf-8")
assert(aiModels.includes('postPersonaJson<{ reply?: string; latencyMs?: number }>("/api/ai/test"'), "AI models must expose a non-persisting connection test")

const aiSettings = readFileSync(join(workspaceRoot, "src", "features", "ai-console", "AiSettingsPage.tsx"), "utf-8")
assert(aiSettings.includes("<MobileDevicesPanel"), "Settings must mount mobile device management")
const devicePanel = readFileSync(join(workspaceRoot, "src", "features", "ai-console", "MobileDevicesPanel.tsx"), "utf-8")
assert(!/window\.(prompt|confirm)\(/.test(devicePanel), "Device controls must work in embedded browsers without native dialogs")
assert(aiSettings.includes('fetch("/api/persona/runtime", { method: "POST" })'), "AI settings must expose the local Persona API launcher")
assert(aiSettings.includes('fetch("/api/persona/runtime", { method: "DELETE" })'), "AI settings must expose the local Persona API stop control")

const runtimeRoute = readFileSync(join(workspaceRoot, "app", "api", "persona", "runtime", "route.ts"), "utf-8")
assert(runtimeRoute.includes("isLocalRequest"), "Persona API launcher must reject non-local requests")
assert(runtimeRoute.includes('"npm.cmd run dev:backend"'), "Persona API launcher must use the fixed backend command")
assert(runtimeRoute.includes('"npm.cmd run dev:backend:mock"'), "Mock Workspace must restart the mock backend")
assert(runtimeRoute.includes("shutdownUrl"), "Persona API launcher must stop the backend through its governed shutdown endpoint")

const personaApiServer = readFileSync(join(process.cwd(), "apps", "persona", "src", "interface", "api", "server.ts"), "utf-8")
assert(personaApiServer.includes('url === "/api/runtime/shutdown"'), "Persona API must expose the governed runtime shutdown endpoint")
assert(personaApiServer.includes("isLoopbackAddress"), "Persona API shutdown must reject non-local callers")

const aiMemory = readFileSync(join(workspaceRoot, "src", "features", "ai-console", "AiMemoryPage.tsx"), "utf-8")
const memoryApiSource = readFileSync(join(workspaceRoot, "src", "features", "memory", "memoryApi.ts"), "utf-8")
assert(!existsSync(join(workspaceRoot, "src", "features", "memory", "MemoryPanel.tsx")), "Dead code MemoryPanel.tsx must be deleted")
assert(!aiMemory.includes("MemoryPanel") && !/window\.(confirm|alert|prompt)\(/.test(aiMemory), "AiMemoryPage must not use MemoryPanel or native dialogs")
assert(memoryApiSource.includes('"/api/memory/profile"') && memoryApiSource.includes('"/api/memory/topics"') && memoryApiSource.includes('"/api/memory/timeline"') && memoryApiSource.includes('"/api/memory/search"'), "memoryApi must call Memory v2 paged and server-side search endpoints")
assert(memoryApiSource.includes("/api/events/${encodeURIComponent(id)}"), "memoryApi must let users inspect provenance through privacy-safe event APIs")
assert(memoryApiSource.includes('"/api/memory/proposals"') && memoryApiSource.includes("/api/memory/proposals/${encodeURIComponent(proposalId)}/review"), "memoryApi must list proposals and post to the governed review endpoint")
assert(aiMemory.includes("reviewMemoryProposal") && aiMemory.includes("QUICK_PROPOSAL_REASONS") && aiMemory.includes("WorkingStatePage"), "AiMemoryPage must support governed proposal review with quick reasons and embedded WorkingStatePage")
assert(!aiMemory.includes("reviewError.message"), "Review failures must not expose raw service errors")

const aiStyles = readFileSync(join(workspaceRoot, "app", "ai-console.css"), "utf-8")
assert(aiStyles.includes(".application-frame.ai-console-frame"), "AI module must align with the shared desktop frame")
assert(aiStyles.includes("@media (max-width: 680px)"), "AI module must expose a mobile layout")

const blogLayout = readFileSync(join(blogRoot, "app", "layout.tsx"), "utf-8")
assert(blogLayout.includes("blog-body"), "Blog app must expose its independent site shell")

const moduleRoutes = [
  join(workspaceRoot, "app", "(modules)", "layout.tsx"),
  join(workspaceRoot, "app", "(modules)", "plan", "page.tsx"),
  join(workspaceRoot, "app", "(modules)", "projects", "page.tsx"),
  join(workspaceRoot, "app", "(modules)", "actions", "page.tsx"),
  join(workspaceRoot, "app", "(modules)", "waiting", "page.tsx"),
  join(workspaceRoot, "app", "(modules)", "archive", "page.tsx"),
  join(workspaceRoot, "app", "(modules)", "calendar", "page.tsx"),
  join(workspaceRoot, "app", "(modules)", "system", "page.tsx"),
  join(workspaceRoot, "app", "(modules)", "knowledge", "page.tsx"),
  join(workspaceRoot, "app", "(modules)", "tools", "page.tsx"),
]
for (const file of moduleRoutes) assert(existsSync(file), `Workspace module route is missing: ${file}`)

const systemPage = readFileSync(join(workspaceRoot, "src", "features", "system", "SystemWorkspacePage.tsx"), "utf-8")
assert(systemPage.includes('"/api/status"') && systemPage.includes('"/ready"') && systemPage.includes('"/health"'), "System page must inspect /api/status, /ready, and /health")
assert(systemPage.includes("/api/background-jobs?status=failed") && systemPage.includes("/retry"), "System page must support failed background job retry")
assert(systemPage.includes("<AiModelsPage") && systemPage.includes("<AiSettingsPage"), "System page must integrate models and settings tabs")

const calendarWorkspace = readFileSync(join(workspaceRoot, "src", "features", "calendar", "CalendarWorkspace.tsx"), "utf-8")
assert(!calendarWorkspace.includes("getWorkspaceTodos"), "Calendar must use pure Persona SQLite events without Obsidian todo projection")
assert(calendarWorkspace.includes("useLocalNow"), "Calendar must refresh today across local midnight")
assert(calendarWorkspace.includes('type CalendarView = "month" | "week" | "day"'), "Calendar must expose month, week, and day views")
assert(calendarWorkspace.includes("getCalendarRange"), "Calendar must read its server-side range API")
assert(calendarWorkspace.includes("updateServerCalendarEvent"), "Calendar must persist event updates through Persona API")
assert(calendarWorkspace.includes("createServerCalendarEvents"), "Calendar must atomically create recurring event batches")
assert(calendarWorkspace.includes("repeatDates"), "Calendar must generate weekly recurrence dates")
assert(!calendarWorkspace.includes("localStorage"), "Calendar must not use browser storage as its authority")
assert(calendarWorkspace.includes("selectDateFromCalendar"), "Calendar date selection must update the inspector without changing views")
assert(calendarWorkspace.includes("deleteEvent"), "Calendar must support event deletion")
assert(overview.includes('href="/calendar"'), "Home overview must keep a direct link to the dedicated calendar page")

const moduleStyles = readFileSync(join(workspaceRoot, "app", "modules.css"), "utf-8")
assert(moduleStyles.includes(".calendar-month-weekdays, .calendar-month-grid { min-width: 0; width: 100%; }"), "Mobile month view must fit all seven days within the calendar surface")

const knowledgeLibrary = readFileSync(join(workspaceRoot, "src", "features", "knowledge", "KnowledgeLibraryPage.tsx"), "utf-8")
const workspaceDataProvider = readFileSync(join(workspaceRoot, "src", "features", "workspace", "WorkspaceDataProvider.tsx"), "utf-8")
assert(knowledgeLibrary.includes("useWorkspaceSnapshot") && workspaceDataProvider.includes("getWorkspaceKnowledge"), "Knowledge page must read the generated index through the shared workspace provider")
assert(knowledgeLibrary.includes("toggleFavorite"), "Knowledge entries must support sidebar pinning")
assert(knowledgeLibrary.includes("inbox-count-card") && knowledgeLibrary.includes("categories.filter(category => category.category !== \"inbox\")"), "Inbox must show only its count and stay out of the general knowledge index")
assert(syncScript.includes("/knowledge/${config.sub}/${name}.html"), "Knowledge sync must emit public content routes")

const toolsPage = readFileSync(join(workspaceRoot, "src", "features", "tools", "ToolsPage.tsx"), "utf-8")
assert(toolsPage.includes('getPersonaJson<StatusResponse>("/api/status")'), "Tools page must expose live runtime diagnostics")
assert(toolsPage.includes("/api/background-jobs?status=failed"), "Tools page must expose failed durable jobs")
assert(toolsPage.includes("/retry"), "Tools page must expose durable job retry")
assert(toolsPage.includes("DailySummaryPanel"), "Tools page must expose the working Daily Summary tool")

const chatDock = readFileSync(join(workspaceRoot, "src", "features", "chat", "ChatDock.tsx"), "utf-8")
assert(chatDock.includes("useWorkspaceChat(aiSettings, setOnline)") && workspaceChatProvider.includes("CHAT_REQUEST_TIMEOUT_MS") && workspaceChatProvider.includes("EmptyChatReplyError"), "Companion must report timeouts and empty replies instead of fabricating success")
assert(workspaceChatProvider.includes("recovery =") && workspaceChatProvider.includes("current.trim() ? current : text") && chatDock.includes('aria-label="给 Companion 发送消息"'), "Companion must expose a clear recovery path and accessible composer")

const calendarApi = readFileSync(join(workspaceRoot, "src", "features", "calendar", "calendarApi.ts"), "utf-8")
assert(calendarApi.includes("/api/calendar/events"), "Calendar adapter must expose event APIs")
assert(calendarApi.includes("/api/calendar/events/bulk"), "Calendar adapter must expose atomic bulk event creation")
assert(calendarApi.includes("/api/calendar/tags"), "Calendar adapter must expose tag APIs")

const nextConfig = readFileSync(join(workspaceRoot, "next.config.mjs"), "utf-8")
assert(nextConfig.includes("devIndicators: false"), "Workspace must hide the mobile-obstructing Next.js development indicator")

const blogAdapter = readFileSync(join(blogRoot, "src", "blogData.server.ts"), "utf-8")
assert(blogAdapter.includes("public") && blogAdapter.includes("blog-posts.json"), "Blog data must use the generated public manifest")
assert(!blogAdapter.includes("OBSIDIAN_VAULT_PATH"), "Blog adapter must not read the Obsidian vault")
assert(blogAdapter.includes('status: "missing"') && blogAdapter.includes('status: "ready"') && blogAdapter.includes('status: "invalid"'), "Blog reader must distinguish unavailable manifests from a valid empty index")

assert(packageJson.includes('"react-markdown"'), "Blog must declare a Markdown renderer")
assert(packageJson.includes('"remark-gfm"'), "Blog must support GitHub-flavored Markdown")

const workspaceSources = readFileSync(join(workspaceRoot, "src", "shared", "data", "workspaceSources.ts"), "utf-8")
assert(workspaceSources.includes("Obsidian"), "Workspace data layer must describe the Obsidian content source")
assert(workspaceSources.includes("Persona"), "Workspace data layer must describe the Persona memory source")
assert(!workspaceSources.includes("data/persona-os.db"), "Workspace data layer must not point UI at SQLite directly")

const workspaceData = readFileSync(join(workspaceRoot, "src", "shared", "data", "workspaceData.ts"), "utf-8")
assert(workspaceData.includes("/data/projects.json"), "Workspace data layer must expose project JSON")
assert(workspaceData.includes("/data/todos.json"), "Workspace data layer must expose todo JSON")
assert(workspaceData.includes("/data/knowledge.json"), "Workspace data layer must expose knowledge JSON")

const panelUi = readFileSync(join(workspaceRoot, "src", "shared", "ui", "Panel.tsx"), "utf-8")
assert(panelUi.includes("feature-panel"), "Workspace must provide a shared panel shell")

const stateUi = readFileSync(join(workspaceRoot, "src", "shared", "ui", "StateBlock.tsx"), "utf-8")
assert(stateUi.includes("SkeletonRows"), "Workspace must provide a shared loading skeleton")
assert(stateUi.includes("StateBlock"), "Workspace must provide a shared empty/error state block")

const workflowPanels = [
  join(workspaceRoot, "src", "features", "projects", "ProjectsPanel.tsx"),
  join(workspaceRoot, "src", "features", "todos", "TodosPanel.tsx"),
  join(workspaceRoot, "src", "features", "calendar", "CalendarPanel.tsx"),
  join(workspaceRoot, "src", "features", "knowledge", "KnowledgePanel.tsx"),
]

for (const file of workflowPanels) {
  const content = readFileSync(file, "utf-8")
  assert(content.includes("@/shared/ui/Panel"), `${file} must use the shared panel shell`)
  assert(content.includes("SkeletonRows"), `${file} must expose a loading skeleton`)
  assert(content.includes("StateBlock"), `${file} must expose empty/error states`)
}

const nextPersonaApi = readFileSync(join(workspaceRoot, "src", "shared", "api", "personaApi.ts"), "utf-8")
assert(nextPersonaApi.includes("http://127.0.0.1:3001"), "Next Persona API client must default to 127.0.0.1:3001")
assert(!nextPersonaApi.includes("data/persona-os.db"), "Next Persona API client must not read SQLite directly")
assert(nextPersonaApi.includes('cache: init?.cache ?? "no-store"'), "Persona runtime reads must bypass browser caches")

const dailySummaryPanel = readFileSync(
  join(workspaceRoot, "src", "features", "daily-summary", "DailySummaryPanel.tsx"),
  "utf-8",
)
assert(dailySummaryPanel.includes("/api/daily-summaries"), "Daily Note panel must use the Application summary API")
assert(dailySummaryPanel.includes("生成中"), "Daily Note panel must expose summary generation")
assert(dailySummaryPanel.includes("}/archive`"), "Daily Note panel must expose the governed Obsidian archive action")

const collectionPage = readFileSync(join(workspaceRoot, "src", "features", "workspace", "WorkspaceCollectionPage.tsx"), "utf-8")
assert(collectionPage.includes("listRuntimeProjects()") && collectionPage.includes("listRuntimeTodos()"), "Archive page must include read-only runtime API records")
assert(collectionPage.includes("Obsidian · 只读索引") && collectionPage.includes("Persona API"), "Archive must keep runtime records separate from synchronized Markdown")

const layout = readFileSync(join(workspaceRoot, ".vitepress", "theme", "Layout.vue"), "utf-8")
assert(layout.includes("MemoryProfilePanel"), "Workspace layout must expose the Memory/Profile panel")

const personaApi = readFileSync(join(workspaceRoot, ".vitepress", "theme", "api", "personaApi.ts"), "utf-8")
assert(personaApi.includes("http://127.0.0.1:3001"), "Persona API client must default to 127.0.0.1:3001")
assert(!personaApi.includes("data/persona-os.db"), "Persona API client must not read SQLite directly")

const memoryPanel = readFileSync(join(workspaceRoot, ".vitepress", "theme", "components", "MemoryProfilePanel.vue"), "utf-8")
assert(memoryPanel.includes("/api/memory/profile"), "Memory/Profile panel must read the Application memory API")
assert(memoryPanel.includes("/api/memory/profile/corrections"), "Memory/Profile panel must use governed profile corrections")
assert(memoryPanel.includes("/api/memory/profile/state"), "Memory/Profile panel must use governed profile state APIs")
assert(memoryPanel.includes("reason required"), "Memory/Profile state controls must require a reason")
assert(!memoryPanel.includes("legacy/"), "Memory/Profile panel must not depend on legacy HTML")
assert(!memoryPanel.includes("data/persona-os.db"), "Memory/Profile panel must not read SQLite directly")
assert(!memoryPanel.includes("DELETE"), "Memory/Profile panel must not expose delete operations")
assert(!memoryPanel.includes("/api/memory/patch"), "Memory/Profile panel must not write raw memory patches")

const staleEntrypointPatterns = [
  "apps/workspace/index.html",
  "file:// 可打开",
  "当前仪表盘是",
  "仪表盘 index.html",
]

const searchableFiles = [
  join(legacyRoot, "index.html"),
  join(legacyRoot, "detail.html"),
  join(legacyRoot, "calendar.html"),
]

for (const file of searchableFiles) {
  const content = readFileSync(file, "utf-8")
  for (const pattern of staleEntrypointPatterns) {
    assert(!content.includes(pattern), `${file} must not describe legacy HTML as the current entrypoint: ${pattern}`)
  }
}

const todayFocus = readFileSync(join(workspaceRoot, "src", "features", "workspace", "TodayFocus.tsx"), "utf-8")
const todayAgentCanvas = readFileSync(join(workspaceRoot, "src", "features", "workspace", "TodayAgentCanvas.tsx"), "utf-8")
assert(!overview.includes("getWorkspaceTodos") && !overview.includes("getWorkspaceProjects"), "Home overview must not read static todos.json/projects.json")
assert(!todayFocus.includes("getWorkspaceTodos") && !todayFocus.includes("getWorkspaceProjects"), "TodayFocus must not read static todos.json/projects.json")
assert(overview.includes("TodayAgentCanvas") && todayAgentCanvas.includes("TodayFocus") && overview.includes("useLocalNow"), "Home overview must mount TodayAgentCanvas (with TodayFocus) and use local midnight rollover (P1-05)")
assert(todayFocus.includes("useLocalNow"), "TodayFocus must use local midnight rollover (P1-05)")
assert(workspaceDataProvider.includes("RUNTIME_WORK_CHANGED_EVENT"), "WorkspaceDataProvider must react to runtime todo/project mutations (P1-02)")

// Sprint 1 behavioral checks for P1-01 ~ P1-05 and System status normalization
const allPagedItems = Array.from({ length: 235 }, (_, idx) => ({ id: `todo-${idx + 1}` }))
const pagedResult = await fetchAllRuntimePages(async (limit, offset) => ({
  items: allPagedItems.slice(offset, offset + limit),
  limit,
  offset,
  total: allPagedItems.length,
}))
assert(pagedResult.items.length === 235 && pagedResult.total === 235 && !pagedResult.truncated, "P1-01: fetchAllRuntimePages must fetch all pages beyond 100 items")
const legacyPagedResult = await fetchAllRuntimePages(async (limit, offset) => ({
  items: allPagedItems.slice(offset, offset + Math.min(limit, 100)),
  limit: 100,
  offset,
}))
assert(legacyPagedResult.items.length === 235 && legacyPagedResult.total === 235, "P1-01: fetchAllRuntimePages must remain compatible when backend omits total")

assert(getInclusiveAllDayEndDate("2026-12-17", "2026-12-18") === "2026-12-17", "P1-03: single-day allDay endDate is exclusive and must map back to startDate")
assert(getInclusiveAllDayEndDate("2026-12-17", "2026-12-20") === "2026-12-19", "P1-03: multi-day allDay endDate must exclude the exclusive end day")
const singleAllDayEvent = {
  id: "evt-1",
  title: "发布评审",
  notes: "",
  tagId: "focus",
  completed: false,
  schedule: { kind: "allDay" as const, startDate: "2026-12-17", endDate: "2026-12-18" },
  reminder: { kind: "none" as const },
  seriesId: null,
  version: 1,
  createdAt: "2026-12-17T00:00:00Z",
  updatedAt: "2026-12-17T00:00:00Z",
}
assert(isCalendarEventUpcoming(singleAllDayEvent, new Date(2026, 11, 17, 23, 30, 0)), "P1-03: all-day event must be active on its own local day")
assert(!isCalendarEventUpcoming(singleAllDayEvent, new Date(2026, 11, 18, 0, 30, 0)), "P1-03: all-day event must NOT stay upcoming on the next local day")
assert(isCalendarEventOnLocalDate(singleAllDayEvent, "2026-12-17") && !isCalendarEventOnLocalDate(singleAllDayEvent, "2026-12-18"), "P1-03: exclusive endDate must not bleed into next local day")
assert(toLocalDateKey(new Date(2026, 11, 18, 0, 30, 0)) === "2026-12-18", "P1-03: toLocalDateKey must use local calendar date without UTC shift")

const longTitle = "长".repeat(500)
const longWaiting = "等".repeat(500)
const doneReason = buildTodoStatusReason(longTitle, "done")
const assignReason = buildTodoProjectReason(longTitle, "项目".repeat(40))
const waitingReason = buildTodoStatusReason(longTitle, "waiting", longWaiting)
const projectReason = buildProjectStatusReason("项".repeat(100), "archived")
assert(doneReason.length <= MAX_RUNTIME_REASON_LENGTH && doneReason.length > 0, "P1-04: auto status reason for 500-char title must stay within 500 chars")
assert(assignReason.length <= MAX_RUNTIME_REASON_LENGTH && assignReason.length > 0, "P1-04: project assignment reason for 500-char title must stay within 500 chars")
assert(waitingReason === longWaiting, "P1-04: user-entered 500-char waiting reason must be preserved verbatim")
assert(projectReason.length <= MAX_RUNTIME_REASON_LENGTH, "P1-04: project status reason must stay within 500 chars")

const msLate = msUntilNextLocalMidnight(new Date(2026, 11, 17, 23, 59, 59, 0))
assert(msLate >= 1000 && msLate <= 3000, "P1-05: msUntilNextLocalMidnight near 23:59:59 must target next local day +1s buffer")
const msNoon = msUntilNextLocalMidnight(new Date(2026, 11, 17, 12, 0, 0, 0))
assert(msNoon >= 12 * 3600 * 1000 && msNoon <= 12 * 3600 * 1000 + 2000, "P1-05: msUntilNextLocalMidnight at noon must be ~12 hours")

const offlineSys = normalizeSystemStatus({
  apiBaseUrl: "http://127.0.0.1:3001",
  workspaceUrl: "http://127.0.0.1:5173",
  statusPayload: null,
  readyPayload: null,
  healthPayload: null,
  failedJobs: [],
})
assert(!offlineSys.apiOnline && offlineSys.overallTone === "error", "System status must degrade gracefully when API is offline")

const extendedSys = normalizeSystemStatus({
  apiBaseUrl: "http://127.0.0.1:3001",
  workspaceUrl: "http://127.0.0.1:5173",
  statusPayload: {
    status: "ok",
    ready: true,
    uptime: 3665,
    events_today: 7,
    runtime: { apiListening: true, timeZone: "Asia/Shanghai", sqliteConnected: true },
    llm: { provider: "hermes", model: "deepseek-chat", ready: true },
    telegram: { configured: true, enabled: true, status: "running", running: true },
    schedulers: {
      dailySummary: { configuredEnabled: true, enabled: true, status: "idle", lastRun: { date: "2026-12-16", status: "succeeded" } },
      personaSnapshot: { configuredEnabled: false, enabled: false, status: "disabled", lastRun: null },
    },
    queues: { background: { pending: 0, failed: 0 }, analysis: null, conversation: { pending: 1, failed: 0 } },
    recent_events: [{ id: "e1", source: "web", type: "chat", timestamp: "2026-12-17T10:00:00Z", preview: "" }],
  },
  readyPayload: null,
  healthPayload: null,
  failedJobs: [],
})
assert(extendedSys.apiOnline && extendedSys.overallTone === "ok", "System status must recognize Sprint 1 extended /api/status payload")
assert(extendedSys.nodes.some((n) => n.id === "llm" && n.detail.includes("Hermes Agent") && n.detail.includes("deepseek-chat")), "System status must render Hermes/LLM model details")
const nullQueue = extendedSys.queues.find((q) => q.id === "analysis")
assert(nullQueue && nullQueue.pending === null && nullQueue.failed === null && nullQueue.tone === "unknown", "System status must gracefully fallback when a queue is null")
const idleQueue = extendedSys.queues.find((q) => q.id === "background")
assert(idleQueue && idleQueue.pending === 0 && idleQueue.failed === 0 && idleQueue.detail === "", "Idle queue must omit redundant '队列空闲，无积压' copy")
assert(extendedSys.recentEvents[0]?.preview === "", "System status must accept privacy-redacted empty event preview without error")

// Plan B Desktop UI Redesign: Warm Sage tokens, unified topbar+sidebar shell, Agent C-position, collapsible Today rail
assert(
  overview.includes("TodayAgentCanvas")
    && overview.includes('id="today-context-rail"')
    && overview.includes("<DailySummaryPanel")
    && overview.includes("compact")
    && overview.includes("<TodayFollowUpCard")
    && overview.includes("OverviewCalendar"),
  "Today home must implement Plan B Agent C-position + collapsible right Today compact context rail",
)
assert(
  todayAgentCanvas.includes("useWorkspaceChat")
    && todayAgentCanvas.includes("<ChatActionCards")
    && todayAgentCanvas.includes("ReactMarkdown")
    && todayAgentCanvas.includes("today-agent-canvas")
    && todayAgentCanvas.includes("today-agent-composer"),
  "TodayAgentCanvas must reuse useWorkspaceChat + ChatActionCards + ReactMarkdown in center C-position",
)
assert(
  !overview.includes("一步一步，完成计划") && !overview.includes("先把注意力留给这件事") && !overview.includes("PERSONA SQLITE 运行态"),
  "Today home must not reintroduce removed filler slogans or verbose banners",
)
assert(
  !workspaceSidebar.includes("个人工作区")
    && !workspaceSidebar.includes("brand-dot")
    && workspaceSidebar.includes("brand-emblem")
    && workspaceSidebar.includes("brand-wordmark")
    && workspaceSidebar.includes(">Today<"),
  "Workspace sidebar must expose refined 'Today' wordmark with geometric SVG brand emblem without redundant '个人工作区' heading or legacy dot",
)
assert(
  compactStyles.includes("--shell-bg: #F2EDE4")
    && compactStyles.includes("--canvas-bg: #FCFAF6")
    && compactStyles.includes("--surface-2: #F7F3EB")
    && compactStyles.includes("--surface-3: #EFEAE0")
    && compactStyles.includes("--ink: #26231D")
    && compactStyles.includes("--accent: #4A6349")
    && compactStyles.includes("--accent-soft: rgba(74, 99, 73, 0.12)")
    && compactStyles.includes("--accent-ink: #2D422C"),
  "Plan B stylesheet must define warm sage light theme tokens",
)
const compactStylesLower = compactStyles.toLowerCase()
const workspaceStylesLower = workspaceStyles.toLowerCase()
assert(
  compactStylesLower.includes("--canvas-bg: #111214")
    && compactStylesLower.includes("--shell-bg: #16171a")
    && compactStylesLower.includes("--surface: #1b1d21")
    && compactStylesLower.includes("--surface-2: #22252b")
    && compactStylesLower.includes("--popover-bg: #202227")
    && compactStylesLower.includes("--line: #2a2d35")
    && compactStylesLower.includes("--line-strong: #373b46")
    && compactStylesLower.includes("--ink: #f3f4f6")
    && compactStylesLower.includes("--muted: #a1a7b3")
    && compactStylesLower.includes("--faint: #707785")
    && compactStylesLower.includes("--accent: #10b981")
    && compactStylesLower.includes("--accent-ink: #34d399")
    && compactStylesLower.includes("--accent-soft: rgba(16, 185, 129, 0.14)")
    && compactStylesLower.includes("--accent-on: #091310")
    && compactStylesLower.includes("--info: #60a5fa")
    && compactStylesLower.includes("--amber: #f59e0b")
    && compactStylesLower.includes("--red: #f87171")
    && workspaceStylesLower.includes("--bg: #111214")
    && workspaceStylesLower.includes("--panel: #1b1d21")
    && workspaceStylesLower.includes("--green: #10b981"),
  "Item 148: stylesheets must define Neutral Charcoal Minimalist dark theme tokens (Linear/Cursor palette)",
)
assert(
  !compactStylesLower.includes("#191816")
    && !compactStylesLower.includes("#21201d")
    && !compactStylesLower.includes("#272521")
    && !compactStylesLower.includes("#2e2c27")
    && !compactStylesLower.includes("#7da17b")
    && !compactStylesLower.includes("rgba(125, 161, 123")
    && !workspaceStylesLower.includes("#191816")
    && !workspaceStylesLower.includes("#21201d")
    && !workspaceStylesLower.includes("#7da17b")
    && !compactStylesLower.includes("#155eef")
    && !compactStylesLower.includes("#397bf6")
    && !compactStylesLower.includes("#0d1116"),
  "Item 148: stylesheets must not retain legacy warm/brown dark tokens (#191816/#21201d/#7da17b) or legacy cold slate/blue tokens",
)
assert(
  compactStyles.includes("--left-width: 180px")
    && compactStyles.includes("height: 42px")
    && compactStyles.includes("background-color: var(--shell-bg)")
    && compactStyles.includes("border-radius: 10px")
    && compactStyles.includes("font-variant-numeric: tabular-nums")
    && compactStyles.includes(".demo-shell .today-agent-canvas")
    && compactStyles.includes(".demo-shell .today-context-rail")
    && compactStyles.includes(".demo-shell.today-home-frame .workspace-scroll"),
  "Plan B stylesheet must enforce unified shell color, 180px sidebar, 42px topbar, rounded 10px canvas, tabular-nums, and Agent C-position + Today rail geometry",
)
// Plan B R2: /plan?project= filtering + explanatory copy removal
const planPageSource = readFileSync(join(workspaceRoot, "src", "features", "plan", "PlanWorkspacePage.tsx"), "utf-8")
const runtimeTodosSource = readFileSync(join(workspaceRoot, "src", "features", "todos", "RuntimeTodosPanel.tsx"), "utf-8")
const systemStatusSource = readFileSync(join(workspaceRoot, "src", "features", "system", "systemStatus.ts"), "utf-8")
assert(
  planPageSource.includes('searchParams.get("project")')
    && planPageSource.includes("plan-project-filter-bar")
    && planPageSource.includes("全部项目")
    && runtimeTodosSource.includes("todo.project_id === projectId"),
  "PlanWorkspacePage and RuntimeTodosPanel must support /plan?project=<id> filtering with a clear '全部项目' reset control",
)
assert(
  !todayAgentCanvas.includes("Enter 发送 · Shift+Enter 换行")
    && !todayAgentCanvas.includes("today-stat-line")
    && !overview.includes("today-rail-quicklink"),
  "Home / must strip composer teaching hints, redundant top stat clutter, and duplicate right-rail nav links",
)
assert(
  !systemStatusSource.includes("Next.js 前台界面（纯 SQLite 运行数据视图）")
    && !systemStatusSource.includes("默认端口 :5173")
    && !systemStatusSource.includes("核心运行表校验正常")
    && !systemStatusSource.includes("唯一运行态事实源（前端只经 API 读写）")
    && !systemStatusSource.includes("Hermes Agent 会话模式已启用")
    && !systemStatusSource.includes("消息收件与幂等入库运行中")
    && !systemStatusSource.includes("已配置 · 已启用")
    && !systemStatusSource.includes("SQLite Durable Queues")
    && !systemStatusSource.includes("包含每日总结、Obsidian 快照、记忆分析与会话队列")
    && !systemStatusSource.includes("队列空闲，无积压"),
  "System topology and queue cards must strip all architectural/redundant explanatory small copy",
)

const capturesApiSource = readFileSync(join(workspaceRoot, "src", "features", "captures", "capturesApi.ts"), "utf-8")
assert(
  capturesApiSource.includes("/api/captures?limit=") && capturesApiSource.includes('postPersonaJson<CaptureCreateResponse>("/api/captures"'),
  "TodayCapturesCard adapter must read GET /api/captures and submit POST /api/captures",
)
const normalizedCaptures = normalizeCaptureItems({
  items: [
    { id: "cap-1", source: "telegram", type: "idea", text: " 首页接入随手记 ", timestamp: "2026-12-17T08:30:00Z", createdAt: "2026-12-17T08:30:00Z", analysis: null },
    { id: "cap-2", source: "unknown", type: "unknown", text: "兼容未知字段", timestamp: "2026-12-16 09:00:00" },
    { id: "", text: "missing id ignored" },
    { id: "cap-empty", text: "   " },
  ],
})
assert(normalizedCaptures.length === 2, "normalizeCaptureItems must keep valid captures and ignore blank/malformed records")
assert(normalizedCaptures[0]?.source === "telegram" && normalizedCaptures[0]?.type === "idea" && normalizedCaptures[0]?.text === "首页接入随手记", "normalizeCaptureItems must preserve telegram capture metadata")
assert(normalizedCaptures[1]?.source === "web" && normalizedCaptures[1]?.type === "note", "normalizeCaptureItems must fallback unknown source/type safely")
assert(normalizeCaptureItems(null).length === 0 && normalizeCaptureItems({}).length === 0, "normalizeCaptureItems must gracefully degrade on null or empty payloads")
assert(formatCaptureTimestamp("2026-12-17T08:30:00Z", "2026-12-17").length > 0, "formatCaptureTimestamp must format valid timestamps")

const followUpApiSource = readFileSync(join(workspaceRoot, "src", "features", "workspace", "followUpApi.ts"), "utf-8")
const followUpCardSource = readFileSync(join(workspaceRoot, "src", "features", "workspace", "TodayFollowUpCard.tsx"), "utf-8")
assert(
  followUpApiSource.includes("/api/memory/proposals?status=pending"),
  "Follow-up adapter must query pending memory proposals",
)
assert(
  followUpCardSource.includes('href="/plan?tab=waiting"')
    && followUpCardSource.includes('href="/ai/memory"')
    && followUpCardSource.includes("extraSlot"),
  "TodayFollowUpCard must link waiting tasks and pending proposals and preserve Sprint 2 extension slot",
)
const normalizedProposals = normalizePendingProposals({
  items: [
    { id: "prop-1", proposal_type: "profile", proposal_key: "work_focus", proposed_value: "Sprint 1 精修", confidence: 0.9, source_event_id: "ev-1", source_text: null, created_at: "2026-12-17T09:00:00Z" },
    { id: "prop-bad" },
  ],
})
assert(normalizedProposals.length === 1 && normalizedProposals[0]?.proposal_key === "work_focus", "normalizePendingProposals must parse valid pending proposals and drop invalid rows")
assert(normalizePendingProposals(null).length === 0 && normalizePendingProposals({ items: "bad" }).length === 0, "normalizePendingProposals must degrade safely on offline/malformed payloads")

// Orca Level 2 (frontend read-only snapshot) contract checks
const orcaApiSource = readFileSync(join(workspaceRoot, "src", "features", "orca", "orcaSnapshotApi.ts"), "utf-8")
const orcaSectionSource = readFileSync(join(workspaceRoot, "src", "features", "orca", "TodayOrcaFollowUpSection.tsx"), "utf-8")
assert(
  orcaApiSource.includes('personaUrl("/api/orca/snapshot")'),
  "orcaSnapshotApi must reuse personaUrl('/api/orca/snapshot')",
)
assert(
  overview.includes("fetchOrcaSnapshot") && overview.includes("extraSlot=") && overview.includes("TodayOrcaFollowUpSection"),
  "WorkspaceOverview must fetch Orca snapshot and mount TodayOrcaFollowUpSection through TodayFollowUpCard extraSlot",
)
assert(
  orcaSectionSource.includes("操作请前往 Orca"),
  "TodayOrcaFollowUpSection must include the minimal read-only hint '操作请前往 Orca'",
)
assert(
  !/<button\b|<a\b|<Link\b|onClick=/.test(orcaSectionSource),
  "TodayOrcaFollowUpSection must remain strictly read-only without fake interactive buttons or links",
)
assert(
  systemPage.includes("fetchOrcaSnapshot") && systemPage.includes("Orca 同步") && systemPage.includes("snapshot.orcaSync"),
  "SystemWorkspacePage must integrate read-only 'Orca 同步' status in system overview",
)

const validOrcaPayload = normalizeOrcaSnapshotResponse({
  configured: true,
  stale: false,
  staleAfterSeconds: 900,
  receivedAt: "2026-12-17T22:00:00.000Z",
  snapshot: {
    schemaVersion: 1,
    generatedAt: "2026-12-17T21:59:58.000Z",
    sourceHost: "local-pc",
    summary: {
      botsTotal: 8,
      itemsOpen: 3,
      needsYou: 2,
      inProgress: 1,
      waiting: 0,
      planned: 0,
      activeWorkers: 1,
    },
    bots: [
      { name: "架构师", agent: "antigravity", paused: false, openItems: 2, needsYou: 1, activeWorkers: 0 },
      { name: "   ", agent: "bad" },
    ],
    items: [
      { number: 3, botName: "后端", title: "接口实现中", status: "in_progress", needsDecision: false, updatedAt: "2026-12-17T21:59:00.000Z" },
      { number: 6, botName: "架构师", title: "Sprint 1 统筹", status: "needs_you", needsDecision: true, updatedAt: "2026-12-17T21:28:39.000Z" },
      { number: 8, botName: "运维", title: "确认发布窗口", status: "waiting", needsDecision: true, updatedAt: "2026-12-17T21:45:00.000Z" },
      { number: 9, botName: "忽略", title: "   ", status: "waiting", needsDecision: false, updatedAt: "2026-12-17T21:50:00.000Z" },
    ],
  },
})
assert(
  validOrcaPayload.configured
    && !validOrcaPayload.stale
    && validOrcaPayload.snapshot !== null
    && validOrcaPayload.snapshot.bots.length === 1
    && validOrcaPayload.snapshot.items.length === 3,
  "normalizeOrcaSnapshotResponse must parse valid snapshots and filter blank bots/items",
)
assert(
  validOrcaPayload.snapshot.items[0]?.number === 8
    && validOrcaPayload.snapshot.items[1]?.number === 6
    && validOrcaPayload.snapshot.items[2]?.number === 3,
  "sortOrcaItems must prioritize needs_you/needsDecision items first, then sort by updatedAt descending",
)
assert(shouldRenderHomeOrcaSection(validOrcaPayload), "shouldRenderHomeOrcaSection must be true when active items exist")
assert(getOrcaSyncState(validOrcaPayload) === "ready", "getOrcaSyncState must return ready for fresh configured snapshot")
assert(formatOrcaItemStatus(validOrcaPayload.snapshot.items[0]!).label === "待确认", "needsDecision item must display 待确认")
assert(formatOrcaItemStatus(validOrcaPayload.snapshot.items[2]!).label === "进行中", "in_progress item must display 进行中")

const standaloneSortInput = [
  { number: 1, botName: "A", title: "旧等待", status: "waiting", needsDecision: false, updatedAt: "2026-12-17T10:00:00Z" },
  { number: 2, botName: "B", title: "新计划", status: "planned", needsDecision: false, updatedAt: "2026-12-17T12:00:00Z" },
  { number: 3, botName: "C", title: "待确认", status: "needs_you", needsDecision: false, updatedAt: "2026-12-17T08:00:00Z" },
]
const standaloneSorted = sortOrcaItems(standaloneSortInput)
assert(
  standaloneSorted.map((i) => i.number).join(",") === "3,2,1" && standaloneSortInput[0]?.number === 1,
  "sortOrcaItems must prioritize needs_you over newer non-urgent items without mutating input",
)

const staleOrcaPayload = normalizeOrcaSnapshotResponse({
  configured: true,
  stale: true,
  staleAfterSeconds: 900,
  receivedAt: "2026-12-17T20:00:00.000Z",
  snapshot: {
    schemaVersion: 1,
    generatedAt: "2026-12-17T19:59:58.000Z",
    sourceHost: "local-pc",
    summary: { botsTotal: 4, itemsOpen: 0, needsYou: 0, inProgress: 0, waiting: 0, planned: 0, activeWorkers: 1 },
    bots: [],
    items: [],
  },
})
assert(
  staleOrcaPayload.stale && shouldRenderHomeOrcaSection(staleOrcaPayload) && getOrcaSyncState(staleOrcaPayload) === "stale",
  "Stale snapshot with activeWorkers > 0 must be recognized as stale and still render on home",
)

const unconfiguredOrca = normalizeOrcaSnapshotResponse({
  configured: false,
  stale: false,
  staleAfterSeconds: 900,
  receivedAt: null,
  snapshot: { schemaVersion: 1, generatedAt: "2026-12-17T21:00:00Z", items: [{ title: "ignored" }] },
})
assert(
  !unconfiguredOrca.configured && unconfiguredOrca.snapshot === null && !shouldRenderHomeOrcaSection(unconfiguredOrca),
  "configured: false must drop snapshot and hide home Orca section",
)

const nullSnapshotOrca = normalizeOrcaSnapshotResponse({
  configured: true,
  stale: false,
  staleAfterSeconds: 900,
  receivedAt: null,
  snapshot: null,
})
assert(
  nullSnapshotOrca.configured && nullSnapshotOrca.snapshot === null && !shouldRenderHomeOrcaSection(nullSnapshotOrca),
  "snapshot: null must degrade safely and hide home Orca section",
)

const emptyActivityOrca = normalizeOrcaSnapshotResponse({
  configured: true,
  stale: false,
  snapshot: {
    schemaVersion: 1,
    generatedAt: "2026-12-17T21:00:00Z",
    summary: { botsTotal: 2, itemsOpen: 0, needsYou: 0, inProgress: 0, waiting: 0, planned: 0, activeWorkers: 0 },
    bots: [],
    items: [],
  },
})
assert(!shouldRenderHomeOrcaSection(emptyActivityOrca), "Home Orca section must stay hidden when items === 0 and activeWorkers === 0")

const dirtyPayloads = [null, undefined, "not-json", 42, [], { configured: "yes", snapshot: {} }, { configured: true, snapshot: { unknownKey: "x" } }]
for (const dirty of dirtyPayloads) {
  const normalized = normalizeOrcaSnapshotResponse(dirty)
  assert(normalized.snapshot === null && !shouldRenderHomeOrcaSection(normalized), "Malformed Orca payloads must degrade cleanly to null snapshot")
}

const sysOrcaReady = normalizeSystemStatus({
  apiBaseUrl: "http://127.0.0.1:3001",
  workspaceUrl: "http://127.0.0.1:5173",
  statusPayload: { status: "ok", ready: true },
  readyPayload: null,
  healthPayload: null,
  failedJobs: [],
  orcaSnapshot: validOrcaPayload,
})
assert(
  sysOrcaReady.orcaSync.tone === "ok"
    && sysOrcaReady.orcaSync.badge === "已接入"
    && sysOrcaReady.orcaSync.detail.includes("8 个机器人 / 3 项开放")
    && sysOrcaReady.orcaSync.detail.includes("待确认 2")
    && !sysOrcaReady.orcaSync.detail.includes("local-pc"),
  "System status must display ready Orca sync summary without leaking host/path",
)

const sysOrcaStale = normalizeOrcaSyncStatus(staleOrcaPayload)
assert(
  sysOrcaStale.tone === "warn" && sysOrcaStale.badge === "数据已过期" && sysOrcaStale.detail.includes("4 个机器人 / 0 项开放"),
  "System status must display warn badge '数据已过期' for stale snapshots",
)

const sysOrcaDisabled = normalizeOrcaSyncStatus(unconfiguredOrca)
assert(
  sysOrcaDisabled.tone === "unknown" && sysOrcaDisabled.badge === "未启用",
  "System status must display '未启用' when Orca sync is unconfigured or unavailable",
)

// ===== Sprint 2: Global Quick Capture, AI Chat Action Cards, Evening Review =====

// 2.1 Global Quick Capture (topbar trigger, idempotent requestId retry, refresh event)
const globalCaptureSource = readFileSync(join(workspaceRoot, "src", "features", "captures", "GlobalQuickCapture.tsx"), "utf-8")
const todayCapturesSource = readFileSync(join(workspaceRoot, "src", "features", "workspace", "TodayCapturesCard.tsx"), "utf-8")
assert(
  applicationFrame.includes("<GlobalQuickCapture />"),
  "ApplicationFrame topbar must mount GlobalQuickCapture",
)
assert(
  capturesApiSource.includes("CAPTURES_CHANGED_EVENT") && capturesApiSource.includes("notifyCapturesChanged()") && capturesApiSource.includes("requestId"),
  "capturesApi must submit requestId to POST /api/captures and dispatch CAPTURES_CHANGED_EVENT on success",
)
assert(
  globalCaptureSource.includes("createCaptureRequest") && globalCaptureSource.includes("retryRef.current = request") && globalCaptureSource.includes("retryRef.current = null"),
  "GlobalQuickCapture must retain requestId across failure retries and reset only after success",
)
assert(
  todayCapturesSource.includes("CAPTURES_CHANGED_EVENT"),
  "TodayCapturesCard must refresh immediately when CAPTURES_CHANGED_EVENT fires",
)
assert(CAPTURES_CHANGED_EVENT.length > 0, "CAPTURES_CHANGED_EVENT must be non-empty")

const capReq1 = createCaptureRequest("  准备晚间复盘  ", "note", null)
const capReqRetry = createCaptureRequest("准备晚间复盘", "note", capReq1)
const capReqEdited = createCaptureRequest("修改后的随手记", "note", capReq1)
const capReqTypeChanged = createCaptureRequest("准备晚间复盘", "idea", capReq1)
const capReqFresh = createCaptureRequest("准备晚间复盘", "note", null)
assert(capReqRetry.requestId === capReq1.requestId && capReqRetry.text === "准备晚间复盘", "Retrying a failed capture with the same text and type must reuse the exact requestId")
assert(capReqEdited.requestId !== capReq1.requestId, "Editing capture text must generate a new requestId")
assert(capReqTypeChanged.requestId !== capReq1.requestId, "Changing capture type must generate a new requestId")
assert(capReqFresh.requestId !== capReq1.requestId, "Starting a fresh capture after success must generate a new requestId")

assert(
  shouldTriggerQuickCaptureShortcut({ key: "n", altKey: true, ctrlKey: false, metaKey: false, shiftKey: false, target: { tagName: "DIV" } }),
  "Alt+N on a non-editable element must trigger GlobalQuickCapture",
)
assert(
  !shouldTriggerQuickCaptureShortcut({ key: "n", altKey: true, ctrlKey: false, metaKey: false, shiftKey: false, target: { tagName: "INPUT" } })
    && !shouldTriggerQuickCaptureShortcut({ key: "n", altKey: true, ctrlKey: false, metaKey: false, shiftKey: false, target: { tagName: "TEXTAREA" } })
    && !shouldTriggerQuickCaptureShortcut({ key: "n", altKey: true, ctrlKey: false, metaKey: false, shiftKey: false, target: { tagName: "DIV", isContentEditable: true } })
    && !shouldTriggerQuickCaptureShortcut({ key: "n", altKey: false, ctrlKey: true, metaKey: false, shiftKey: false, target: { tagName: "DIV" } }),
  "Quick Capture shortcut must never misfire inside inputs/textareas/contentEditable or conflict with Ctrl+N",
)

// 2.2 AI Chat Confirmable Action Cards (/ai & ChatDock)
const chatActionsApiSource = readFileSync(join(workspaceRoot, "src", "features", "chat", "chatActionsApi.ts"), "utf-8")
const chatActionCardsSource = readFileSync(join(workspaceRoot, "src", "features", "chat", "ChatActionCards.tsx"), "utf-8")
assert(
  aiChat.includes("<ChatActionCards") && chatDock.includes("<ChatActionCards"),
  "Both AiChatPage and ChatDock must render shared ChatActionCards",
)
assert(
  workspaceChatProvider.includes("normalizeChatActions") && chatSyncApiSource.includes("normalizeChatActions"),
  "WorkspaceChatProvider and chatSyncApi must defensively normalize actions[] from /api/chat and /api/chat/sync",
)
assert(
  chatActionsApiSource.includes("/api/chat/actions/${encodeURIComponent(action.actionId)}/confirm")
    && chatActionsApiSource.includes("/api/chat/actions/${encodeURIComponent(action.actionId)}/dismiss")
    && chatActionsApiSource.includes("{ requestId }")
    && chatActionsApiSource.includes("notifyRuntimeWorkChanged()")
    && chatActionsApiSource.includes("notifyMemoryProposalsChanged()"),
  "chatActionsApi must POST { requestId } to both confirm and dismiss endpoints and refresh runtime/proposal views",
)
assert(
  chatActionCardsSource.includes("if (!actions || actions.length === 0) return null")
    && chatActionCardsSource.includes("inFlightRef")
    && chatActionCardsSource.includes("dismissChatAction")
    && chatActionCardsSource.includes("待原设备确认")
    && chatActionCardsSource.includes("已添加")
    && chatActionCardsSource.includes("已忽略")
    && chatActionCardsSource.includes("已过期"),
  "ChatActionCards must take zero space when empty, guard against re-entrancy, call dismiss API, and render all 4 authoritative server states + cross-device readonly state",
)

const normalizedActions = normalizeChatActions([
  {
    actionId: "act-todo-1",
    sourceEventId: "ev-chat-1",
    kind: "todo",
    draft: { title: "整理 Sprint 2 验收清单", dueDate: "2026-12-18", projectId: "proj-1", internalReasoning: "hidden" },
  },
  {
    actionId: "act-todo-1",
    sourceEventId: "ev-chat-1",
    kind: "todo",
    draft: { title: "重复 actionId 应去重" },
  },
  {
    actionId: "act-cal-1",
    sourceEventId: "ev-chat-1",
    kind: "calendar",
    draft: {
      title: "方案评审",
      tagId: "meeting",
      schedule: { kind: "allDay", startDate: "2026-12-18", endDate: "2026-12-19" },
    },
  },
  {
    actionId: "act-cal-2",
    sourceEventId: "ev-chat-1",
    kind: "calendar",
    draft: {
      title: "同步进度",
      tagId: "focus",
      schedule: { kind: "timed", startsAt: "2026-12-18T02:00:00Z", endsAt: "2026-12-18T03:00:00Z", timeZone: "Asia/Shanghai" },
    },
  },
  {
    actionId: "act-mem-1",
    sourceEventId: "ev-chat-1",
    kind: "memoryProposal",
    draft: { key: "evening_review_habit", proposedValue: JSON.stringify("每晚 22:30 复盘") },
  },
  { actionId: "act-bad-1", sourceEventId: "ev-1", kind: "unknown", draft: { title: "bad" } },
  { actionId: "act-bad-2", sourceEventId: "ev-1", kind: "todo", draft: { title: "   " } },
  { actionId: "act-bad-3", sourceEventId: "ev-1", kind: "calendar", draft: { title: "无排期", tagId: "focus" } },
  null,
])
assert(normalizedActions.length === 4, "normalizeChatActions must keep valid deduplicated actions and drop invalid/malformed items")
assert(!("internalReasoning" in normalizedActions[0]!.draft), "normalizeChatActions must strip non-whitelisted internal analysis fields")

const todoSummary = summarizeChatAction(normalizedActions[0]!)
const allDayCalSummary = summarizeChatAction(normalizedActions[1]!)
const timedCalSummary = summarizeChatAction(normalizedActions[2]!)
const memSummary = summarizeChatAction(normalizedActions[3]!)
assert(todoSummary.kindLabel === "待办" && todoSummary.title === "整理 Sprint 2 验收清单" && todoSummary.details.some((d) => d.value === "2026-12-18"), "Todo action summary must include kind label, title, and dueDate")
assert(allDayCalSummary.kindLabel === "日程" && allDayCalSummary.details[0]?.value === "2026-12-18 全天" && allDayCalSummary.details[1]?.value === "会议", "All-day calendar action summary must apply exclusive endDate conversion and tag localization")
assert(timedCalSummary.kindLabel === "日程" && timedCalSummary.details[0]?.value.includes("Asia/Shanghai"), "Timed calendar action summary must preserve timezone label")
assert(memSummary.kindLabel === "记忆提案" && memSummary.title === "evening_review_habit" && memSummary.details[0]?.value === "每晚 22:30 复盘", "Memory proposal action summary must display key and formatted proposedValue")

const confirmIdMap = new Map<string, string>()
const confirmId1 = getOrCreateActionConfirmRequestId("act-todo-1", confirmIdMap)
const confirmIdRetry = getOrCreateActionConfirmRequestId("act-todo-1", confirmIdMap)
const confirmIdOther = getOrCreateActionConfirmRequestId("act-cal-1", confirmIdMap)
const dismissId1 = getOrCreateActionRequestId("act-todo-1", "dismiss", confirmIdMap)
const dismissIdRetry = getOrCreateActionRequestId("act-todo-1", "dismiss", confirmIdMap)
assert(confirmId1 === confirmIdRetry && confirmId1 !== confirmIdOther, "Action confirm retry must reuse the exact requestId per actionId")
assert(dismissId1 === dismissIdRetry && dismissId1 !== confirmId1, "Action dismiss retry must reuse its own idempotent requestId independently of confirm")

const conflictErr = classifyChatActionConfirmError(new PersonaApiError("conflict", 409))
const transientErr = classifyChatActionConfirmError(new PersonaApiError("server error", 503))
const dismissErr = classifyChatActionError(new PersonaApiError("server error", 503), "dismiss")
assert(conflictErr.status === "conflict" && conflictErr.message.includes("409"), "HTTP 409 on action confirm must produce a clear conflict status and message")
assert(transientErr.status === "error" && dismissErr.status === "error" && dismissErr.message.includes("忽略"), "HTTP 5xx on confirm/dismiss must produce retryable error statuses")

// 2.2b Multi-device Chat Sync (/api/chat/sync watermark, pagination, delta loop, merge & origin badges)
assert(
  buildChatSyncPath({ limit: 30 }) === "/api/chat/sync?conversationId=personal%3Amain&limit=30"
    && buildChatSyncPath({ limit: 30, before: "abc123" }) === "/api/chat/sync?conversationId=personal%3Amain&limit=30&before=abc123"
    && buildChatSyncPath({ limit: 50, afterSeq: 12 }) === "/api/chat/sync?conversationId=personal%3Amain&limit=50&afterSeq=12",
  "buildChatSyncPath must format conversationId=personal:main with limit/before/afterSeq cleanly",
)

const initialPage = await fetchChatSyncInitial({
  limit: 30,
  fetcher: async <T,>(path: string): Promise<T> => {
    assert(path === "/api/chat/sync?conversationId=personal%3Amain&limit=30", `Unexpected initial sync path: ${path}`)
    return {
      turns: [
        {
          jobId: "job-2",
          sourceEventId: "ev-2",
          replyEventId: "rep-2",
          clientRequestId: "req-2",
          syncSeq: 10,
          createdAt: "2026-12-19T08:00:00.000Z",
          updatedAt: "2026-12-19T08:00:02.000Z",
          conversationId: "personal:main",
          status: "succeeded",
          origin: { channel: "mobile", label: "Android", deviceId: "dev-1" },
          userText: "提醒我交周报",
          replyText: "已为你生成待办建议",
          errorMessage: null,
          actions: [
            {
              actionId: "act-mobile-1",
              kind: "todo",
              draft: { title: "交周报" },
              status: "pending",
              expiresAt: "2026-12-20T08:00:00.000Z",
              canConfirm: false,
              canDismiss: false,
            },
          ],
        },
      ],
      latestSyncSeq: 10,
      hasMoreBefore: true,
      nextBeforeCursor: "cursor-1",
    } as T
  },
})
assert(
  initialPage.latestSyncSeq === 10
    && initialPage.hasMoreBefore
    && initialPage.nextBeforeCursor === "cursor-1"
    && initialPage.turns.length === 1
    && initialPage.turns[0]?.actions[0]?.canConfirm === false
    && initialPage.turns[0]?.actions[0]?.canDismiss === false,
  "fetchChatSyncInitial must preserve latestSyncSeq, before cursor, and cross-device readonly action flags",
)

const deltaCalls: string[] = []
const drainedDelta = await fetchAllChatSyncDeltas({
  afterSeq: 10,
  limit: 2,
  fetcher: async <T,>(path: string): Promise<T> => {
    deltaCalls.push(path)
    if (path.includes("afterSeq=10")) {
      return {
        turns: [
          {
            jobId: "job-2",
            sourceEventId: "ev-2",
            replyEventId: "rep-2",
            clientRequestId: "req-2",
            syncSeq: 12,
            createdAt: "2026-12-19T08:00:00.000Z",
            updatedAt: "2026-12-19T08:01:00.000Z",
            conversationId: "personal:main",
            status: "succeeded",
            origin: { channel: "mobile", label: "Android", deviceId: "dev-1" },
            userText: "提醒我交周报",
            replyText: "已为你生成待办建议",
            errorMessage: null,
            actions: [
              {
                actionId: "act-mobile-1",
                kind: "todo",
                draft: { title: "交周报" },
                status: "confirmed",
                expiresAt: "2026-12-20T08:00:00.000Z",
                canConfirm: false,
                canDismiss: false,
                confirmedAt: "2026-12-19T08:01:00.000Z",
              },
            ],
          },
        ],
        latestSyncSeq: 15,
        hasMoreAfter: true,
        nextAfterSeq: 12,
      } as T
    }
    if (path.includes("afterSeq=12")) {
      return {
        turns: [
          {
            jobId: "job-3",
            sourceEventId: "ev-3",
            replyEventId: "rep-3",
            clientRequestId: "req-3",
            syncSeq: 15,
            createdAt: "2026-12-19T08:02:00.000Z",
            updatedAt: "2026-12-19T08:02:01.000Z",
            conversationId: "personal:main",
            status: "succeeded",
            origin: { channel: "web", label: "Workspace" },
            userText: "下一条",
            replyText: "收到",
            errorMessage: null,
            actions: [],
          },
        ],
        latestSyncSeq: 15,
        hasMoreAfter: false,
        nextAfterSeq: 15,
      } as T
    }
    throw new Error(`Unexpected delta path: ${path}`)
  },
})
assert(
  deltaCalls.length === 2
    && drainedDelta.pagesFetched === 2
    && drainedDelta.latestSyncSeq === 15
    && drainedDelta.turns.length === 2,
  "fetchAllChatSyncDeltas must loop through nextAfterSeq until hasMoreAfter is false before returning final latestSyncSeq",
)

const optimisticLocal: SyncedChatTurn = {
  jobId: "optimistic:req-3",
  sourceEventId: "optimistic:req-3",
  replyEventId: null,
  clientRequestId: "req-3",
  syncSeq: 0,
  createdAt: "2026-12-19T08:02:00.000Z",
  updatedAt: "2026-12-19T08:02:00.000Z",
  conversationId: "personal:main",
  status: "queued",
  origin: { channel: "web", label: "Workspace" },
  userText: "下一条",
  replyText: null,
  errorMessage: null,
  actions: [],
  optimistic: true,
}
const mergedTurns = mergeSyncedTurns([...initialPage.turns, optimisticLocal], drainedDelta.turns)
assert(
  mergedTurns.length === 2
    && mergedTurns[0]?.jobId === "job-2"
    && mergedTurns[0]?.syncSeq === 12
    && mergedTurns[0]?.actions[0]?.status === "confirmed"
    && mergedTurns[1]?.jobId === "job-3"
    && !mergedTurns[1]?.optimistic,
  "mergeSyncedTurns must keep higher syncSeq for same jobId and reconcile optimistic turns by clientRequestId",
)
// Older lower-syncSeq turn must NOT overwrite newer higher-syncSeq turn
const regressedAttempt = mergeSyncedTurns(mergedTurns, initialPage.turns)
assert(
  regressedAttempt[0]?.syncSeq === 12 && regressedAttempt[0]?.actions[0]?.status === "confirmed",
  "mergeSyncedTurns must never overwrite a higher syncSeq turn with a stale lower syncSeq snapshot",
)
const patchedTurns = patchTurnActionStatus(initialPage.turns, "act-mobile-1", "dismissed")
assert(
  patchedTurns[0]?.actions[0]?.status === "dismissed" && patchedTurns[0]?.actions[0]?.canDismiss === false,
  "patchTurnActionStatus must update target action status and disable further mutations",
)
assert(
  formatOriginBadge({ channel: "web", label: "Workspace" }) === null
    && formatOriginBadge({ channel: "mobile", label: "Android" }) === "手机"
    && formatOriginBadge({ channel: "telegram", label: "Telegram" }) === "Telegram",
  "formatOriginBadge must hide Web origin and display concise labels for mobile/Telegram turns",
)
const renderedMsgs = turnsToChatMessages(mergedTurns)
assert(
  renderedMsgs.length === 4
    && renderedMsgs[0]?.originBadge === "手机"
    && renderedMsgs[2]?.originBadge === null,
  "turnsToChatMessages must map turns into user/assistant messages with non-Web origin badges without 50-item truncation",
)

// 2.3 Evening Review Aggregation Page (/ai/review) & 404 Graceful Degradation
const aiReviewSource = readFileSync(join(workspaceRoot, "src", "features", "ai-console", "AiReviewPage.tsx"), "utf-8")
const dailyReviewApiSource = readFileSync(join(workspaceRoot, "src", "features", "review", "dailyReviewApi.ts"), "utf-8")
assert(
  dailyReviewApiSource.includes("/api/reviews/daily?")
    && dailyReviewApiSource.includes("error.status === 404")
    && dailyReviewApiSource.includes("/api/captures?limit=100&offset=0")
    && dailyReviewApiSource.includes("/api/daily-summaries?limit=30&offset=0")
    && dailyReviewApiSource.includes("/api/memory/proposals?status=pending&limit=100&offset=0"),
  "dailyReviewApi must fetch GET /api/reviews/daily and gracefully degrade on 404 to existing endpoints",
)
assert(
  aiReviewSource.includes("fetchDailyReview")
    && aiReviewSource.includes("useLocalNow")
    && aiReviewSource.includes("CAPTURES_CHANGED_EVENT")
    && aiReviewSource.includes("reviewDailyMemoryProposal")
    && aiReviewSource.includes("QUICK_PROPOSAL_REASONS")
    && !aiReviewSource.includes("if (!reason)")
    && !aiReviewSource.includes("cause.message"),
  "AiReviewPage must wire daily review API, midnight rollover, capture refresh, quick reason pills, and optional-reason proposal review",
)

const directReview = normalizeDailyReviewResponse({
  date: "2026-12-17",
  timeZone: "Asia/Shanghai",
  captures: {
    items: [
      { id: "c-2", source: "web", type: "idea", text: "晚间整理", timestamp: "2026-12-17T12:00:00Z", createdAt: "2026-12-17T12:00:00Z" },
      { id: "c-1", source: "telegram", type: "note", text: "早间灵感", timestamp: "2026-12-17T01:00:00Z", createdAt: "2026-12-17T01:00:00Z" },
    ],
    total: 2,
    limit: 50,
    offset: 0,
  },
  dailySummary: null,
  pendingProposals: {
    items: [
      { id: "p-1", proposalKey: "focus_mode", proposedValue: "番茄钟 45 分钟", confidence: 0.85, sourceEventId: "ev-1", sourceText: "今天试了 45 分钟", createdAt: "2026-12-17T10:00:00Z" },
    ],
    total: 1,
    limit: 50,
    offset: 0,
  },
}, "2026-12-17")
assert(
  !directReview.degraded
    && directReview.captures.items.length === 2
    && directReview.captures.items[0]?.id === "c-1"
    && directReview.captures.items[0]?.source === "telegram"
    && directReview.dailySummary === null
    && directReview.pendingProposals.items[0]?.proposal_key === "focus_mode",
  "normalizeDailyReviewResponse must sort captures ascending, handle null summary, and normalize camelCase/snake_case proposals",
)

const fetchedDirect = await fetchDailyReview("2026-12-17", {
  fetcher: async <T,>(path: string): Promise<T> => {
    assert(path.startsWith("/api/reviews/daily?date=2026-12-17"), "fetchDailyReview must query /api/reviews/daily with date")
    return {
      date: "2026-12-17",
      timeZone: "Asia/Shanghai",
      captures: { items: [], total: 0, limit: 50, offset: 0 },
      dailySummary: { id: "ds-1", date: "2026-12-17", summary: "今日顺利推进 Sprint 2", highlights: ["完成复盘页"], topicDistribution: { 工作: 2 } },
      pendingProposals: { items: [], total: 0, limit: 50, offset: 0 },
    } as T
  },
})
assert(!fetchedDirect.degraded && fetchedDirect.dailySummary?.summary.includes("Sprint 2"), "fetchDailyReview must return non-degraded payload when /api/reviews/daily returns 200")

const fetchedFallback = await fetchDailyReview("2026-12-17", {
  fetcher: async <T,>(path: string): Promise<T> => {
    if (path.startsWith("/api/reviews/daily")) throw new PersonaApiError("Not Found", 404)
    if (path.startsWith("/api/captures")) {
      return {
        items: [
          { id: "cap-other", source: "web", type: "note", text: "前一天记录", timestamp: "2026-12-16T08:00:00Z" },
          { id: "cap-b", source: "web", type: "journal", text: "晚上复盘", timestamp: "2026-12-17T13:00:00Z" },
          { id: "cap-a", source: "telegram", type: "note", text: "早上随记", timestamp: "2026-12-17T02:00:00Z" },
        ],
      } as T
    }
    if (path.startsWith("/api/daily-summaries")) {
      return {
        items: [
          { id: "ds-17", date: "2026-12-17", summary: "降级聚合总结", highlights: ["保留完整可用性"], topicDistribution: { 复盘: 1 } },
        ],
      } as T
    }
    if (path.startsWith("/api/memory/proposals")) {
      return {
        items: [
          { id: "prop-17", proposal_type: "profile", proposal_key: "review_time", proposed_value: "22:30", confidence: 0.9, source_event_id: "ev-17", source_text: "晚上 10 点半复盘", created_at: "2026-12-17T13:30:00Z" },
          { id: "prop-16", proposal_type: "profile", proposal_key: "old_prop", proposed_value: "旧提案", confidence: 0.8, source_event_id: "ev-16", source_text: null, created_at: "2026-12-16T09:00:00Z" },
        ],
      } as T
    }
    throw new Error(`Unexpected path: ${path}`)
  },
})
assert(
  fetchedFallback.degraded
    && fetchedFallback.captures.items.map((c) => c.id).join(",") === "cap-a,cap-b"
    && fetchedFallback.dailySummary?.id === "ds-17"
    && fetchedFallback.pendingProposals.items.length === 1
    && fetchedFallback.pendingProposals.items[0]?.id === "prop-17",
  "fetchDailyReview must gracefully degrade on 404 and assemble date-filtered captures, summary, and proposals",
)

// ===== Client Downloads (/system#client-downloads & Topbar Quick Entry) =====
const releasesApiSource = readFileSync(join(workspaceRoot, "src", "features", "releases", "releasesApi.ts"), "utf-8")
const clientDownloadsSource = readFileSync(join(workspaceRoot, "src", "features", "releases", "ClientDownloadsSection.tsx"), "utf-8")

assert(
  releasesApiSource.includes('LATEST_RELEASES_PATH = "/api/releases/latest"')
    && releasesApiSource.includes("personaUrl(LATEST_RELEASES_PATH)")
    && releasesApiSource.includes('cache: init?.cache ?? "no-store"'),
  "releasesApi must fetch personaUrl('/api/releases/latest') with cache: 'no-store'",
)
assert(
  CLIENT_DOWNLOADS_ANCHOR === "client-downloads" && CLIENT_DOWNLOADS_HREF === "/system#client-downloads",
  "Client downloads anchor and href must target /system#client-downloads",
)
assert(
  clientDownloadsSource.includes("id={CLIENT_DOWNLOADS_ANCHOR}")
    && clientDownloadsSource.includes("客户端下载")
    && clientDownloadsSource.includes("刷新版本")
    && clientDownloadsSource.includes("下载安装包")
    && clientDownloadsSource.includes("download={release.fileName}")
    && !clientDownloadsSource.includes("安装后可在 App 设置页内直接检查并覆盖更新")
    && clientDownloadsSource.includes("暂未上架")
    && clientDownloadsSource.includes("复制 SHA256")
    && clientDownloadsSource.includes("已复制"),
  "ClientDownloadsSection must expose complete available/unavailable states, SHA256 copy, refresh, direct download link, and no redundant hint",
)
assert(
  systemPage.includes("<ClientDownloadsSection")
    && systemPage.includes("fetchLatestReleases")
    && systemPage.includes("CLIENT_DOWNLOADS_ANCHOR")
    && systemPage.includes("CLIENT_DOWNLOADS_FOCUS_EVENT")
    && systemPage.includes("MOBILE_PAIRING_ANCHOR")
    && systemPage.includes("MOBILE_PAIRING_FOCUS_EVENT"),
  "SystemWorkspacePage must mount ClientDownloadsSection in overview and focus both #client-downloads and #mobile-pairing across tabs",
)
assert(
  applicationFrame.includes("href={CLIENT_DOWNLOADS_HREF}")
    && applicationFrame.includes('title="下载客户端"')
    && applicationFrame.includes('aria-label="下载客户端"')
    && applicationFrame.includes("CLIENT_DOWNLOADS_FOCUS_EVENT"),
  "ApplicationFrame topbar must expose the compact download icon button pointing to /system#client-downloads",
)
assert(
  !workspaceSidebar.includes("sidebar-devices-section")
    && !workspaceSidebar.includes("CLIENT_DOWNLOADS_HREF")
    && !workspaceSidebar.includes("MOBILE_PAIRING_HREF")
    && !workspaceSidebar.includes("客户端下载")
    && !workspaceSidebar.includes("扫码配对"),
  "Sidebar Plan A must remove redundant Devices section (Web topbar & /system keep downloads and pairing reachable)",
)

const sampleShaAndroid = "a1b2c3d4e5f60718293a4b5c6d7e8f90123456789abcdef0123456789abcdef0"
const sampleShaWindows = "FEDCBA9876543210FEDCBA9876543210FEDCBA9876543210FEDCBA9876543210"

const bothAvailable = normalizeLatestReleasesResponse({
  android: {
    available: true,
    platform: "android",
    appName: "today",
    version: "1.0.9",
    versionCode: 10009,
    fileName: "today-android-v1.0.9.apk",
    contentType: "application/vnd.android.package-archive",
    sizeBytes: 12345678,
    sha256: sampleShaAndroid,
    publishedAt: "2026-12-19T00:00:00Z",
    changelog: "修复通知提醒并支持应用内覆盖更新",
    minSupportedVersionCode: 1,
    downloadPath: "/api/releases/android/download",
  },
  windows: {
    available: true,
    platform: "windows",
    appName: "today",
    version: "v1.0.9",
    versionCode: 10009,
    fileName: "today-windows-v1.0.9-setup.exe",
    contentType: "application/vnd.microsoft.portable-executable",
    sizeBytes: 24680000,
    sha256: sampleShaWindows,
    publishedAt: "2026-12-19T00:15:00Z",
    changelog: "支持桌面快捷入口与系统托盘",
    minSupportedVersionCode: 1,
    downloadPath: "/api/releases/windows/download",
  },
})
assert(
  !bothAvailable.degraded
    && bothAvailable.android.available
    && bothAvailable.windows.available
    && bothAvailable.android.fileName === "today-android-v1.0.9.apk"
    && bothAvailable.windows.sha256 === sampleShaWindows.toLowerCase(),
  "normalizeLatestReleasesResponse must accept valid Android and Windows release metadata",
)

const singleAvailable = normalizeLatestReleasesResponse({
  android: {
    available: true,
    platform: "android",
    appName: "today",
    version: "1.0.9",
    fileName: "today-android-v1.0.9.apk",
    sizeBytes: 12345678,
    sha256: sampleShaAndroid,
    publishedAt: "2026-12-19T00:00:00Z",
    changelog: "Android 首发",
    downloadPath: "/api/releases/android/download",
  },
  windows: {
    available: false,
    platform: "windows",
  },
})
assert(
  !singleAvailable.degraded && singleAvailable.android.available && !singleAvailable.windows.available,
  "normalizeLatestReleasesResponse must handle single-platform available + single-platform unavailable cleanly",
)

const missingFields = normalizeLatestReleasesResponse({
  android: {
    available: true,
    platform: "android",
    version: "1.0.9",
    fileName: "",
    downloadPath: "/api/releases/android/download",
  },
  windows: {
    available: true,
    platform: "android",
    version: "1.0.9",
    fileName: "today-win.exe",
    downloadPath: "/api/releases/windows/download",
  },
})
assert(
  !missingFields.android.available && !missingFields.windows.available,
  "normalizeLatestReleasesResponse must degrade entries with missing fileName or mismatched platform to available: false",
)

assert(
  isSafeReleaseDownloadPath("/api/releases/android/download")
    && isSafeReleaseDownloadPath("/downloads/today.exe?v=1")
    && !isSafeReleaseDownloadPath("javascript:alert(1)")
    && !isSafeReleaseDownloadPath("https://evil.example/app.apk")
    && !isSafeReleaseDownloadPath("//evil.example/app.apk")
    && !isSafeReleaseDownloadPath("/api/releases/../../etc/passwd")
    && !isSafeReleaseDownloadPath("/api/releases\\evil.apk")
    && !isSafeReleaseDownloadPath(""),
  "isSafeReleaseDownloadPath must allow safe relative paths and reject unsafe schemes or traversal",
)

const unsafeDownloadPaths = normalizeLatestReleasesResponse({
  android: {
    available: true,
    platform: "android",
    version: "1.0.9",
    fileName: "today.apk",
    downloadPath: "javascript:alert(1)",
  },
  windows: {
    available: true,
    platform: "windows",
    version: "1.0.9",
    fileName: "today.exe",
    downloadPath: "//evil.example/today.exe",
  },
})
assert(
  !unsafeDownloadPaths.android.available && !unsafeDownloadPaths.windows.available,
  "normalizeLatestReleasesResponse must degrade unsafe downloadPath values to available: false",
)
assert(
  getReleaseDownloadUrl({ downloadPath: "/api/releases/android/download" }).endsWith("/api/releases/android/download")
    && getReleaseDownloadUrl({ downloadPath: "javascript:alert(1)" }) === "",
  "getReleaseDownloadUrl must only build personaUrl for safe paths",
)

for (const dirtyRelease of [null, undefined, "bad", 123, [], {}]) {
  const normalized = normalizeLatestReleasesResponse(dirtyRelease)
  assert(
    normalized.degraded && !normalized.android.available && !normalized.windows.available,
    "Malformed release payloads must degrade to unavailable with degraded=true",
  )
}

assert(
  formatReleaseVersion("1.0.9") === "v1.0.9"
    && formatReleaseVersion("v1.0.9") === "v1.0.9"
    && formatReleaseVersion("V1.0.9") === "v1.0.9"
    && formatReleaseVersion("vv1.0.9") === "v1.0.9"
    && formatReleaseVersion("") === "",
  "formatReleaseVersion must emit a single leading 'v' without duplicating 'vv'",
)
assert(
  formatReleaseSize(12345678) === "11.8 MB"
    && formatReleaseSize(512000) === "500.0 KB"
    && formatReleaseSize(512) === "512 B"
    && formatReleaseSize(0) === ""
    && formatReleaseSize(-5) === ""
    && formatReleaseSize(Number.NaN) === ""
    && formatReleaseSize(null) === "",
  "formatReleaseSize must format B/KB/MB and return empty string for invalid numbers",
)
assert(
  formatShortSha256(sampleShaAndroid) === "a1b2c3d4…89abcdef0".replace("89abcdef0", "9abcdef0")
    && formatShortSha256(sampleShaWindows) === "fedcba98…76543210"
    && formatShortSha256("") === "",
  "formatShortSha256 must format lowercase 8…8 fingerprints",
)
assert(
  /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(formatReleasePublishedAt("2026-12-19T00:00:00Z"))
    && formatReleasePublishedAt("not-a-date") === ""
    && formatReleasePublishedAt("") === "",
  "formatReleasePublishedAt must format valid timestamps and ignore invalid dates",
)

let observedReleaseUrl = ""
let observedReleaseCache: RequestCache | undefined
const fetchedReleasesOk = await fetchLatestReleases({
  fetchImpl: async (input, init) => {
    observedReleaseUrl = String(input)
    observedReleaseCache = init?.cache
    return new Response(
      JSON.stringify({
        android: {
          available: true,
          platform: "android",
          appName: "today",
          version: "1.0.9",
          fileName: "today-android-v1.0.9.apk",
          sizeBytes: 12345678,
          sha256: sampleShaAndroid,
          publishedAt: "2026-12-19T00:00:00Z",
          changelog: "更新内容",
          downloadPath: "/api/releases/android/download",
        },
        windows: { available: false, platform: "windows" },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    )
  },
})
assert(
  observedReleaseUrl.endsWith("/api/releases/latest")
    && observedReleaseCache === "no-store"
    && !fetchedReleasesOk.degraded
    && fetchedReleasesOk.android.available
    && !fetchedReleasesOk.windows.available,
  "fetchLatestReleases must call personaUrl('/api/releases/latest') with no-store and parse valid JSON",
)

const fetchedReleases404 = await fetchLatestReleases({
  fetchImpl: async () => new Response("Not Found", { status: 404 }),
})
assert(
  fetchedReleases404.degraded && !fetchedReleases404.android.available && !fetchedReleases404.windows.available,
  "fetchLatestReleases must degrade cleanly on HTTP 404",
)

const fetchedReleasesOffline = await fetchLatestReleases({
  fetchImpl: async () => {
    throw new TypeError("Failed to fetch")
  },
})
assert(
  fetchedReleasesOffline.degraded && !fetchedReleasesOffline.android.available && !fetchedReleasesOffline.windows.available,
  "fetchLatestReleases must degrade cleanly when network is offline",
)

const fetchedReleasesBadJson = await fetchLatestReleases({
  fetchImpl: async () => new Response("<html>502 Bad Gateway</html>", { status: 200, headers: { "Content-Type": "text/html" } }),
})
assert(
  fetchedReleasesBadJson.degraded && !fetchedReleasesBadJson.android.available && !fetchedReleasesBadJson.windows.available,
  "fetchLatestReleases must degrade cleanly on non-JSON payloads",
)

// ===== Mobile Device Pairing Local QR Code (/system?tab=settings) =====
const mobilePairingQrSource = readFileSync(join(workspaceRoot, "src", "features", "ai-console", "mobilePairingQr.ts"), "utf-8")
const qrEncoderSource = readFileSync(join(workspaceRoot, "src", "features", "ai-console", "qrCodeEncoder.ts"), "utf-8")

assert(
  devicePanel.includes("buildMobilePairingQrPayload")
    && devicePanel.includes("renderQrCodeSvg")
    && devicePanel.includes("getPairingCountdownState")
    && devicePanel.includes("id={MOBILE_PAIRING_ANCHOR}")
    && !devicePanel.includes("为 today 移动端生成扫码配对凭据")
    && !devicePanel.includes("5 分钟有效，配对成功后即失效。")
    && devicePanel.includes("二维码已过期")
    && devicePanel.includes("重新生成")
    && devicePanel.includes('fill="#ffffff"')
    && devicePanel.includes('fill="#000000"'),
  "MobileDevicesPanel must render 100% local SVG QR code with white quiet zone, anchor id, countdown, expired overlay, and no teaching prose",
)
for (const [label, src] of [
  ["MobileDevicesPanel.tsx", devicePanel],
  ["mobilePairingQr.ts", mobilePairingQrSource],
  ["qrCodeEncoder.ts", qrEncoderSource],
]) {
  assert(
    !/<img\b/i.test(src)
      && !/qrserver\.com|chart\.googleapis\.com|quickchart\.io|goqr\.me/i.test(src),
    `${label} must not reference external QR image APIs or <img> tags`,
  )
}
assert(
  aiStyles.includes(".mobile-pairing-qr-frame")
    && aiStyles.includes("background: #ffffff")
    && aiStyles.includes("width: 180px; height: 180px;")
    && aiStyles.includes(".mobile-pairing-qr-expired"),
  "ai-console.css must enforce pure white QR frame in light/dark themes, 180px QR sizing, and expired overlay",
)

// URI builder, trailing slash normalization & special-char round-trip
assert(
  normalizeMobilePairingApiBase("/persona-api/", "https://workbench.knotcloud.me") === "https://workbench.knotcloud.me/persona-api/"
    && normalizeMobilePairingApiBase("/persona-api", "https://workbench.knotcloud.me") === "https://workbench.knotcloud.me/persona-api/"
    && normalizeMobilePairingApiBase("/persona-api///", "https://workbench.knotcloud.me") === "https://workbench.knotcloud.me/persona-api/"
    && normalizeMobilePairingApiBase("https://workbench.knotcloud.me", "https://workbench.knotcloud.me") === "https://workbench.knotcloud.me/"
    && normalizeMobilePairingApiBase("http://127.0.0.1:3001", "http://127.0.0.1:5173") === "http://127.0.0.1:3001/",
  "normalizeMobilePairingApiBase must resolve relative paths against origin and enforce a single trailing slash",
)

const prodUri = buildMobilePairingQrPayload({
  pairingCode: "K7M9P2Q4W8X3",
  apiBaseUrl: "/persona-api/",
  origin: "https://workbench.knotcloud.me",
})
assert(
  prodUri === "today://pair?v=1&code=K7M9P2Q4W8X3&api=https%3A%2F%2Fworkbench.knotcloud.me%2Fpersona-api%2F",
  `Unexpected production pairing URI: ${prodUri}`,
)
const parsedProdUri = parseMobilePairingQrPayload(prodUri)
assert(
  parsedProdUri !== null
    && parsedProdUri.version === "1"
    && parsedProdUri.pairingCode === "K7M9P2Q4W8X3"
    && parsedProdUri.apiBaseUrl === "https://workbench.knotcloud.me/persona-api/",
  "parseMobilePairingQrPayload must round-trip standard production pairing URI",
)

const specialCode = "A+B/C=D&E?F%20G"
const specialUri = buildMobilePairingQrPayload({
  pairingCode: specialCode,
  apiBaseUrl: "/persona-api",
  origin: "https://workbench.knotcloud.me",
})
const parsedSpecialUri = parseMobilePairingQrPayload(specialUri)
const urlParamsSpecial = new URL(specialUri).searchParams
assert(
  parsedSpecialUri !== null
    && parsedSpecialUri.pairingCode === specialCode
    && parsedSpecialUri.apiBaseUrl === "https://workbench.knotcloud.me/persona-api/"
    && urlParamsSpecial.get("v") === "1"
    && urlParamsSpecial.get("code") === specialCode
    && urlParamsSpecial.get("api") === "https://workbench.knotcloud.me/persona-api/",
  "buildMobilePairingQrPayload must safely URI-encode special characters (+, /, =, &, ?, %) for lossless round-trip",
)
assert(
  parseMobilePairingQrPayload("https://workbench.knotcloud.me/pair?v=1&code=ABC&api=https%3A%2F%2Fa.b%2F") === null
    && parseMobilePairingQrPayload("today://pair?v=2&code=ABC&api=https%3A%2F%2Fa.b%2F") === null
    && parseMobilePairingQrPayload("today://pair?v=1&code=ABC&api=https%3A%2F%2Fa.b") === null,
  "parseMobilePairingQrPayload must reject invalid schemes, unsupported versions, or API URLs missing trailing slash",
)

// Countdown formatting & expiration boundary checks
const baseNow = Date.parse("2026-12-19T10:00:00.000Z")
const unexpiredFull = getPairingCountdownState("2026-12-19T10:05:00.000Z", baseNow)
const unexpiredSubSecond = getPairingCountdownState("2026-12-19T10:00:00.250Z", baseNow)
const exactBoundary = getPairingCountdownState("2026-12-19T10:00:00.000Z", baseNow)
const pastExpired = getPairingCountdownState("2026-12-19T09:59:55.000Z", baseNow)
const invalidEmpty = getPairingCountdownState("", baseNow)
const invalidGarbage = getPairingCountdownState("not-a-timestamp", baseNow)
const invalidNull = getPairingCountdownState(null, baseNow)

assert(
  !unexpiredFull.expired && !unexpiredFull.invalid && unexpiredFull.label === "05:00" && unexpiredFull.remainingSeconds === 300,
  "Unexpired 5-minute pairing code must format as 05:00 with expired=false",
)
assert(
  !unexpiredSubSecond.expired && unexpiredSubSecond.label === "00:01" && unexpiredSubSecond.remainingSeconds === 1,
  "Sub-second remaining pairing code must still show 00:01 and expired=false",
)
assert(
  exactBoundary.expired && !exactBoundary.invalid && exactBoundary.label === "00:00" && exactBoundary.remainingMs === 0,
  "Pairing code at exact expiresAt boundary must be treated as expired",
)
assert(
  pastExpired.expired && !pastExpired.invalid && pastExpired.label === "00:00" && isPairingCodeExpired("2026-12-19T09:59:55.000Z", baseNow),
  "Past expiresAt timestamp must report expired=true and 00:00",
)
assert(
  invalidEmpty.expired && invalidEmpty.invalid && invalidGarbage.expired && invalidGarbage.invalid && invalidNull.expired && invalidNull.invalid,
  "Invalid or missing expiresAt timestamps must safely report invalid=true and expired=true",
)
assert(
  formatPairingCountdown(3661_000) === "01:01:01"
    && formatPairingCountdown(65_000) === "01:05"
    && formatPairingCountdown(0) === "00:00"
    && formatPairingCountdown(-100) === "00:00"
    && formatPairingCountdown(Number.NaN) === "00:00",
  "formatPairingCountdown must format HH:MM:SS, MM:SS, and clamp invalid/non-positive values to 00:00",
)

// Independent ISO/IEC 18004 QR decoder & SVG round-trip verifier
assert(computeQrVersionBits(7) === 0x07c94, "ISO/IEC 18004 Version 7 BCH(18,6) bits must equal 0x07c94")
assert(computeQrFormatBits(0) === 0x5412, "ISO/IEC 18004 Format bits for EC=M (00), Mask=0 (000) must equal 0x5412")

const qrPayloadsToVerify = [
  "today://pair?v=1", // V2
  buildMobilePairingQrPayload({
    pairingCode: "ABCDEFGHJKLM",
    apiBaseUrl: "http://127.0.0.1:3001/",
    origin: "http://127.0.0.1:5173",
  }), // V4/V5
  prodUri, // V6
  specialUri, // V6/V7 with special chars
  buildMobilePairingQrPayload({
    pairingCode: "LONG-PAIR-CODE-WITH+SPECIAL/CHARS=1234567890",
    apiBaseUrl: "/subpath/gateway/v2/persona-api/",
    origin: "https://very-long-workbench-subdomain.knotcloud.example.me:8443",
  }), // V7/V8 (exercises Version Info BCH)
  buildMobilePairingQrPayload({
    pairingCode: "EXTRA-LONG-CODE-" + "X".repeat(80),
    apiBaseUrl: "/enterprise/internal/mobile-gateway/persona-api/",
    origin: "https://workbench-production-cluster.knotcloud.example.me",
  }), // V10+ (exercises 16-bit byte length indicator)
]

for (const payload of qrPayloadsToVerify) {
  const matrix = encodeQrCodeMatrix(payload)
  const svg = renderQrCodeSvg(matrix, { quietZone: 4, pixelSize: 180 })
  assert(svg.quietZone >= 4 && svg.viewBoxSize === matrix.size + svg.quietZone * 2, "QR SVG must include >= 4-module quiet zone")
  assert(
    svg.svgMarkup.includes(`<rect width="${svg.viewBoxSize}" height="${svg.viewBoxSize}" fill="#ffffff"/>`)
      && svg.svgMarkup.includes('fill="#000000"/>')
      && !svg.svgMarkup.includes("<img")
      && !/https?:\/\//i.test(svg.svgMarkup.replace("http://www.w3.org/2000/svg", "")),
    "QR SVG must be 100% local white-background/black-module vector markup with zero external URLs",
  )
  // Reconstruct module matrix directly from SVG path & verify quiet zone is completely white
  const reconstructed = reconstructQrGridFromSvg(svg.pathData, svg.viewBoxSize, svg.quietZone, matrix.size)
  const decoded = decodeAndVerifyIsoQrMatrix(reconstructed, matrix.version)
  assert(
    decoded === payload,
    `Decoded QR SVG payload mismatch (V${matrix.version}): expected ${payload}, got ${decoded}`,
  )
}

// ============================================================================
// Plan B R3: Multi-conversation management, per-conversation watermark isolation,
// history search/archive/restore modal, protected personal:main & 409 archived
// ============================================================================
const historyModalSource = readFileSync(
  join(workspaceRoot, "src", "features", "chat", "ConversationHistoryModal.tsx"),
  "utf-8",
)
assert(
  applicationFrame.includes("<ConversationHistoryModal />")
    && !workspaceSidebar.includes("sidebar-conversations-section")
    && !workspaceSidebar.includes("sidebar-conv-row")
    && !/window\.(prompt|confirm|alert)\(/.test(workspaceSidebar),
  "Sidebar Plan A must remove left-rail conversation list while keeping global ConversationHistoryModal mounted and zero native dialogs",
)
assert(
  historyModalSource.includes("SEARCH_DEBOUNCE_MS")
    && historyModalSource.includes("显示已归档")
    && historyModalSource.includes("isProtectedDefaultConversation")
    && historyModalSource.includes("restoreConversation")
    && historyModalSource.includes("archiveConversation")
    && historyModalSource.includes("renameConversation")
    && !/window\.(prompt|confirm)\(/.test(historyModalSource),
  "Plan B R3: ConversationHistoryModal must support debounced search, show-archived toggle, inline rename, archive (protecting personal:main), and restore",
)
assert(
  todayAgentCanvas.includes("agent-conv-title-btn")
    && todayAgentCanvas.includes("openHistoryModal")
    && todayAgentCanvas.includes("agent-new-conv-btn")
    && todayAgentCanvas.includes("chat-archived-bar")
    && todayAgentCanvas.includes("恢复对话")
    && todayAgentCanvas.includes("disabled={isActiveArchived}")
    && aiChat.includes("agent-conv-title-btn")
    && aiChat.includes("openHistoryModal")
    && aiChat.includes("agent-new-conv-btn")
    && aiChat.includes("chat-archived-bar")
    && aiChat.includes("恢复对话")
    && chatDock.includes("agent-conv-title-btn")
    && chatDock.includes("openHistoryModal")
    && chatDock.includes("createConversation")
    && chatDock.includes("renameConversation")
    && chatDock.includes("chat-archived-bar")
    && chatDock.includes("恢复对话"),
  "Sidebar Plan A 0-loss guarantee: TodayAgentCanvas, AiChatPage, and ChatDock must all expose inline rename, history modal trigger, +new conversation, and archived read-only restore bar",
)
assert(
  workspaceChatProvider.includes("syncStateMapRef")
    && workspaceChatProvider.includes("ACTIVE_CONVERSATION_STORAGE_KEY")
    && workspaceChatProvider.includes("isConversationArchivedError")
    && workspaceChatProvider.includes("conversation_created")
    && workspaceChatProvider.includes("conversation_archived")
    && workspaceChatProvider.includes("conversation_restored"),
  "Plan B R3: WorkspaceChatProvider must isolate syncStateMap per conversationId, handle 409 conversation_archived, and broadcast multi-conversation cross-tab events",
)

// 1. Path building & search/filter query parameters
assert(
  buildChatConversationsPath() === "/api/chat/conversations?includeArchived=0&limit=50",
  "buildChatConversationsPath must default to includeArchived=0&limit=50",
)
assert(
  buildChatConversationsPath({ includeArchived: true, limit: 25, q: "  发布节奏  " })
    === "/api/chat/conversations?includeArchived=1&limit=25&q=%E5%8F%91%E5%B8%83%E8%8A%82%E5%A5%8F",
  "buildChatConversationsPath must trim and URL-encode search query with includeArchived=1",
)

// 2. Fetch, create, rename, archive, restore & personal:main archive protection
const mockConvUuid = "personal:11111111-2222-4333-8444-555555555555"
const fetchedConvs = await fetchChatConversations({
  includeArchived: true,
  q: "测试",
  fetcher: async <T>(path: string): Promise<T> => {
    assert(
      path === "/api/chat/conversations?includeArchived=1&limit=50&q=%E6%B5%8B%E8%AF%95",
      `Unexpected fetchChatConversations path: ${path}`,
    )
    return {
      defaultConversationId: "personal:main",
      items: [
        {
          conversationId: "personal:main",
          title: "默认对话",
          titleSource: "default",
          isDefault: true,
          turnCount: 2,
          lastMessagePreview: "主会话预览",
          lastOrigin: { channel: "web", label: "Workspace" },
          createdAt: "2026-12-19T01:00:00Z",
          updatedAt: "2026-12-19T02:00:00Z",
          archivedAt: null,
          latestSyncSeq: 999,
        },
        {
          conversationId: mockConvUuid,
          title: "测试会话",
          titleSource: "auto",
          isDefault: false,
          turnCount: 1,
          lastMessagePreview: "匹配内容",
          lastOrigin: { channel: "mobile", label: "Android" },
          createdAt: "2026-12-19T01:30:00Z",
          updatedAt: "2026-12-19T03:00:00Z",
          archivedAt: "2026-12-19T04:00:00Z",
          latestSyncSeq: 777,
        },
      ],
    } as T
  },
})
assert(
  fetchedConvs.defaultConversationId === "personal:main"
    && fetchedConvs.items.length === 2
    && fetchedConvs.items[0]?.isDefault === true
    && fetchedConvs.items[1]?.titleSource === "auto"
    && fetchedConvs.items[1]?.archivedAt === "2026-12-19T04:00:00Z",
  "fetchChatConversations must normalize defaultConversationId and ConversationSummary fields",
)

const createdConv = await createChatConversation({
  mutator: async <T>(path: string, body: unknown): Promise<T> => {
    assert(path === "/api/chat/conversations", `Unexpected create path: ${path}`)
    assert(JSON.stringify(body) === "{}", "Default createChatConversation must send empty object")
    return {
      conversation: {
        conversationId: mockConvUuid,
        title: "新对话",
        titleSource: "default",
        isDefault: false,
        turnCount: 0,
        lastMessagePreview: null,
        lastOrigin: null,
        createdAt: "2026-12-19T05:00:00Z",
        updatedAt: "2026-12-19T05:00:00Z",
        archivedAt: null,
        latestSyncSeq: 420, // Server reserves sqlite_sequence gap! Must NEVER pollute /sync watermark.
      },
    } as T
  },
})
assert(createdConv.conversationId === mockConvUuid && createdConv.title === "新对话", "createChatConversation must return normalized summary")

const renamedConv = await updateChatConversation(
  mockConvUuid,
  { title: "  产品路线图  " },
  {
    mutator: async <T>(path: string, body: unknown): Promise<T> => {
      assert(path === `/api/chat/conversations/${encodeURIComponent(mockConvUuid)}`, `Unexpected PATCH path: ${path}`)
      assert((body as { title?: string }).title === "产品路线图", "updateChatConversation must trim title")
      return {
        conversation: { ...createdConv, title: "产品路线图", titleSource: "manual" },
      } as T
    },
  },
)
assert(renamedConv.title === "产品路线图" && renamedConv.titleSource === "manual", "updateChatConversation must apply manual title")

const restoredConv = await updateChatConversation(
  mockConvUuid,
  { archived: false },
  {
    mutator: async <T>(_path: string, body: unknown): Promise<T> => {
      assert((body as { archived?: boolean }).archived === false, "Restore must send { archived: false }")
      return {
        conversation: { ...renamedConv, archivedAt: null },
      } as T
    },
  },
)
assert(restoredConv.archivedAt === null, "Restore must clear archivedAt")

const archivedRes = await archiveChatConversation(mockConvUuid, {
  deleter: async <T>(path: string): Promise<T> => {
    assert(path === `/api/chat/conversations/${encodeURIComponent(mockConvUuid)}`, `Unexpected DELETE path: ${path}`)
    return { ok: true, conversationId: mockConvUuid, archivedAt: "2026-12-19T06:00:00Z" } as T
  },
})
assert(archivedRes.ok && archivedRes.archivedAt === "2026-12-19T06:00:00Z", "archiveChatConversation must soft-archive non-default conversation")

// Protect personal:main against archive via both DELETE and PATCH
let mainDeleteBlocked = false
try {
  await archiveChatConversation("personal:main")
} catch (err) {
  mainDeleteBlocked = err instanceof PersonaApiError && err.status === 400 && err.message === "default_conversation_protected"
}
assert(mainDeleteBlocked, "archiveChatConversation must refuse archiving personal:main with 400 default_conversation_protected")

let mainPatchArchiveBlocked = false
try {
  await updateChatConversation("personal:main", { archived: true })
} catch (err) {
  mainPatchArchiveBlocked = err instanceof PersonaApiError && err.status === 400 && err.message === "default_conversation_protected"
}
assert(mainPatchArchiveBlocked, "updateChatConversation must refuse archiving personal:main with 400 default_conversation_protected")
assert(
  isProtectedDefaultConversation("personal:main")
    && !isProtectedDefaultConversation(mockConvUuid, { isDefault: false }),
  "isProtectedDefaultConversation must guard personal:main",
)
assert(
  !validateConversationTitle("   ").valid
    && !validateConversationTitle("字".repeat(61)).valid
    && validateConversationTitle("合法标题").valid,
  "validateConversationTitle must enforce non-empty <= 60 codepoints",
)

// 3. Strict per-conversation watermark isolation (list latestSyncSeq / before / POST /api/chat NEVER advance watermark)
const convA = "personal:main"
const convB = mockConvUuid
let stateA = createEmptyConversationSyncState(convA)
let stateB = createEmptyConversationSyncState(convB)

// Even though conversation list reports latestSyncSeq=999 for A and 420 for B, sync state starts at 0.
const listSummaries: ChatConversationSummary[] = fetchedConvs.items
assert(listSummaries[0]!.latestSyncSeq === 999 && stateA.latestSyncSeq === 0, "Conversation list latestSyncSeq must NEVER initialize or overwrite /sync watermark")
assert(createdConv.latestSyncSeq === 420 && stateB.latestSyncSeq === 0, "Newly created conversation metadata latestSyncSeq must NEVER seed /sync watermark")

// Initial sync sets each conversation's watermark independently.
const turnA1: SyncedChatTurn = {
  jobId: "job-a1",
  sourceEventId: "evt-a1",
  replyEventId: "rep-a1",
  clientRequestId: "req-a1",
  syncSeq: 12,
  createdAt: "2026-12-19T02:00:00Z",
  updatedAt: "2026-12-19T02:00:01Z",
  conversationId: convA,
  status: "succeeded",
  origin: { channel: "web", label: "Workspace" },
  userText: "A1",
  replyText: "R-A1",
  errorMessage: null,
  actions: [],
}
const turnB1: SyncedChatTurn = {
  jobId: "job-b1",
  sourceEventId: "evt-b1",
  replyEventId: "rep-b1",
  clientRequestId: "req-b1",
  syncSeq: 30,
  createdAt: "2026-12-19T03:00:00Z",
  updatedAt: "2026-12-19T03:00:01Z",
  conversationId: convB,
  status: "succeeded",
  origin: { channel: "web", label: "Workspace" },
  userText: "B1",
  replyText: "R-B1",
  errorMessage: null,
  actions: [],
}
stateA = applyInitialSyncPage(stateA, { turns: [turnA1], latestSyncSeq: 12, hasMoreBefore: true, nextBeforeCursor: "cur-a" })
stateB = applyInitialSyncPage(stateB, { turns: [turnB1], latestSyncSeq: 30, hasMoreBefore: false, nextBeforeCursor: null })
assert(stateA.latestSyncSeq === 12 && stateB.latestSyncSeq === 30, "Per-conversation initial sync must isolate watermarks")

// Older (`before`) pagination on A with higher server latestSyncSeq=88 MUST NOT advance A's watermark.
stateA = applyOlderSyncPage(stateA, {
  turns: [{ ...turnA1, jobId: "job-a0", sourceEventId: "evt-a0", syncSeq: 5, createdAt: "2026-12-19T01:00:00Z" }],
  latestSyncSeq: 88,
  hasMoreBefore: false,
  nextBeforeCursor: null,
})
assert(stateA.latestSyncSeq === 12 && stateA.turns.length === 2, "applyOlderSyncPage must NEVER advance latestSyncSeq")

// Local POST /api/chat receipt on B with syncSeq=55 MUST NOT advance B's watermark.
stateB = applyLocalSendReceipt(stateB, {
  ...turnB1,
  jobId: "job-b2",
  sourceEventId: "evt-b2",
  clientRequestId: "req-b2",
  syncSeq: 55,
  createdAt: "2026-12-19T03:10:00Z",
  userText: "B2",
  replyText: "R-B2",
})
assert(stateB.latestSyncSeq === 30 && stateB.turns.length === 2, "applyLocalSendReceipt must NEVER advance latestSyncSeq")

// Delta sync on B drains multi-page `hasMoreAfter=true` -> `false` and ONLY advances B, leaving A at 12.
const deltaPaths: string[] = []
const drainedB = await fetchAllChatSyncDeltas({
  conversationId: convB,
  afterSeq: stateB.latestSyncSeq,
  fetcher: async <T>(path: string): Promise<T> => {
    deltaPaths.push(path)
    if (path.includes("afterSeq=30")) {
      return {
        turns: [{ ...turnB1, jobId: "job-b2", sourceEventId: "evt-b2", syncSeq: 55 }],
        latestSyncSeq: 60,
        hasMoreAfter: true,
        nextAfterSeq: 55,
      } as T
    }
    return {
      turns: [{ ...turnB1, jobId: "job-b3", sourceEventId: "evt-b3", syncSeq: 60, createdAt: "2026-12-19T03:11:00Z", userText: "B3", replyText: "R-B3" }],
      latestSyncSeq: 60,
      hasMoreAfter: false,
      nextAfterSeq: 60,
    } as T
  },
})
stateB = applyDeltaSyncResult(stateB, drainedB)
assert(
  deltaPaths.length === 2
    && deltaPaths[0]?.includes(`conversationId=${encodeURIComponent(convB)}`)
    && deltaPaths[1]?.includes("afterSeq=55")
    && stateB.latestSyncSeq === 60
    && stateA.latestSyncSeq === 12,
  "Delta sync must drain all pages for the target conversationId without affecting other conversations' watermarks",
)

// 4. 409 conversation_archived, 404 fallback & optimistic rollback
assert(
  isConversationArchivedError(new PersonaApiError("conversation_archived", 409))
    && !isConversationArchivedError(new PersonaApiError("idempotency key conflict", 409))
    && isConversationNotFoundError(new PersonaApiError("conversation_not_found", 404)),
  "Error classifiers must accurately distinguish 409 conversation_archived and 404 conversation_not_found",
)
const withOptimistic = applyLocalSendReceipt(stateB, {
  ...turnB1,
  jobId: "optimistic:req-opt",
  sourceEventId: "optimistic:req-opt",
  clientRequestId: "req-opt",
  syncSeq: 0,
  optimistic: true,
})
const afterRollback = removeOptimisticTurn(withOptimistic, "req-opt")
assert(
  !afterRollback.turns.some((t) => t.clientRequestId === "req-opt"),
  "removeOptimisticTurn must clean up optimistic placeholder on 409 conversation_archived",
)
assert(
  resolveActiveConversationId("personal:00000000-0000-4000-8000-000000000000", fetchedConvs.items, "personal:main")
    === "personal:main",
  "resolveActiveConversationId must fall back to personal:main when stored preference does not exist",
)
assert(
  resolveActiveConversationId(mockConvUuid, fetchedConvs.items, "personal:main") === mockConvUuid,
  "resolveActiveConversationId must retain valid existing conversationId",
)

// ============================================================================
// Desktop Shell Window Controls (Tauri v2) & Bottom-Left Personal Avatar Contracts
// ============================================================================

// 1. Static & CSS contract checks for Tauri titlebar controls and avatar migration
const desktopWindowControlsSource = readFileSync(
  join(workspaceRoot, "src", "features", "workspace", "desktopWindowControls.ts"),
  "utf-8",
)
assert(
  !applicationFrame.includes("data-tauri-drag-region")
    && !applicationFrame.includes("onDoubleClick")
    && !applicationFrame.includes("dblclick")
    && applicationFrame.includes("resolveTopbarMouseDownAction")
    && applicationFrame.includes("data-desktop-shell")
    && applicationFrame.includes('aria-label="最小化窗口"')
    && applicationFrame.includes('"最大化窗口"')
    && applicationFrame.includes('"还原窗口"')
    && applicationFrame.includes('aria-label="关闭窗口"')
    && !applicationFrame.includes("mini-avatar"),
  "ApplicationFrame must handle topbar drag & double-click maximize via mousedown(detail=1/2) without data-tauri-drag-region/dblclick, render 3 accessible controls, and remove top-right mini-avatar",
)
assert(
  !desktopWindowControlsSource.includes("onResized")
    && desktopWindowControlsSource.includes("isMaximized")
    && desktopWindowControlsSource.includes("minimize")
    && desktopWindowControlsSource.includes("toggleMaximize")
    && desktopWindowControlsSource.includes("close")
    && desktopWindowControlsSource.includes("startDragging"),
  "desktopWindowControls must rely strictly on the 5 authorized zero-arg Tauri window methods + native window resize",
)
assert(
  compactStyles.includes(".desktop-window-btn")
    && compactStyles.includes("width: 38px")
    && compactStyles.includes("height: 42px")
    && compactStyles.includes("#C42B1C")
    && compactStyles.includes(".sidebar-avatar-trigger")
    && compactStyles.includes(".sidebar-avatar-status-dot")
    && compactStyles.includes("width: 7px")
    && compactStyles.includes("height: 7px")
    && compactStyles.includes(".sidebar-avatar-popover"),
  "demo-workspace.css must define 38x42px window controls with #C42B1C close hover and 24px/7px sidebar avatar + popover",
)
assert(
  workspaceSidebar.includes("sidebar-avatar-trigger")
    && workspaceSidebar.includes("sidebar-avatar-status-dot")
    && workspaceSidebar.includes("sidebar-avatar-popover")
    && workspaceSidebar.includes("更换头像")
    && workspaceSidebar.includes("恢复默认")
    && workspaceSidebar.includes('accept="image/png,image/jpeg,image/webp"')
    && workspaceSidebar.includes('"/system"')
    && workspaceSidebar.includes("sidebar-bottom-system-link"),
  "WorkspaceSidebar must render bottom-left avatar button with 7px status dot, upward popover, and System link",
)

// 2. SSR & normal browser safety for desktopWindowControls
assert(!isTauriDesktop(), "SSR / Node environment without window must report isTauriDesktop() === false")
assert(!isTauriDesktop({}), "Normal browser window without __TAURI__ must report isTauriDesktop() === false")
assert((await minimizeWindow({})) === false, "minimizeWindow must no-op safely in normal browser")
assert((await toggleMaximizeWindow({})) === false, "toggleMaximizeWindow must no-op safely in normal browser")
assert((await closeWindow({})) === false, "closeWindow must no-op safely in normal browser")
assert((await startWindowDragging({})) === false, "startWindowDragging must no-op safely in normal browser")
assert((await getWindowMaximized({})) === false, "getWindowMaximized must return false in normal browser")
const noopUnsub = subscribeWindowMaximized(() => {
  throw new Error("listener must not fire in normal browser")
}, {})
noopUnsub()

// 3. Mock Tauri v2 desktop window controls behavior (strictly 5 authorized methods) & error resilience
let mockMaximized = false
const tauriCalls: string[] = []
const resizeListeners = new Set<() => void>()

const mockTauriHost: TauriWindowHostLike = {
  __TAURI__: {
    window: {
      getCurrentWindow: () => ({
        minimize: async () => {
          tauriCalls.push("minimize")
        },
        toggleMaximize: async () => {
          tauriCalls.push("toggleMaximize")
          mockMaximized = !mockMaximized
        },
        close: async () => {
          tauriCalls.push("close")
        },
        startDragging: async () => {
          tauriCalls.push("startDragging")
        },
        isMaximized: async () => mockMaximized,
      }),
    },
  },
  addEventListener: (type, fn) => {
    if (type === "resize" && typeof fn === "function") resizeListeners.add(fn as () => void)
  },
  removeEventListener: (type, fn) => {
    if (type === "resize" && typeof fn === "function") resizeListeners.delete(fn as () => void)
  },
}

assert(isTauriDesktop(mockTauriHost) === true, "Mock __TAURI__.window.getCurrentWindow must report isTauriDesktop() === true")
assert((await minimizeWindow(mockTauriHost)) === true, "minimizeWindow must call Tauri minimize()")
assert((await startWindowDragging(mockTauriHost)) === true, "startWindowDragging must call Tauri startDragging()")
assert((await getWindowMaximized(mockTauriHost)) === false, "Initial mocked window must not be maximized")
assert((await toggleMaximizeWindow(mockTauriHost)) === true, "toggleMaximizeWindow must call Tauri toggleMaximize()")
assert((await getWindowMaximized(mockTauriHost)) === true, "Mocked window must reflect maximized=true after toggle")
assert((await closeWindow(mockTauriHost)) === true, "closeWindow must call Tauri close()")
assert(
  tauriCalls.join(",") === "minimize,startDragging,toggleMaximize,close",
  `Unexpected Tauri call sequence: ${tauriCalls.join(",")}`,
)

const observedMaxStates: boolean[] = []
const unsubMax = subscribeWindowMaximized((val) => observedMaxStates.push(val), mockTauriHost)
await Promise.resolve()
await Promise.resolve()
assert(observedMaxStates[observedMaxStates.length - 1] === true, "subscribeWindowMaximized must sync initial maximized state")
mockMaximized = false
for (const fn of resizeListeners) fn()
await Promise.resolve()
await Promise.resolve()
assert(observedMaxStates[observedMaxStates.length - 1] === false, "subscribeWindowMaximized must react to native window resize events")
unsubMax()
assert(resizeListeners.size === 0, "subscribeWindowMaximized cleanup must remove DOM resize listener")

const throwingTauriHost: TauriWindowHostLike = {
  __TAURI__: {
    window: {
      getCurrentWindow: () => ({
        minimize: async () => {
          throw new Error("denied")
        },
        toggleMaximize: async () => {
          throw new Error("denied")
        },
        close: async () => {
          throw new Error("denied")
        },
        startDragging: async () => {
          throw new Error("denied")
        },
        isMaximized: async () => {
          throw new Error("denied")
        },
      }),
    },
  },
}
assert((await minimizeWindow(throwingTauriHost)) === false, "minimizeWindow must swallow Tauri permission errors safely")
assert((await toggleMaximizeWindow(throwingTauriHost)) === false, "toggleMaximizeWindow must swallow Tauri errors safely")
assert((await closeWindow(throwingTauriHost)) === false, "closeWindow must swallow Tauri errors safely")
assert((await startWindowDragging(throwingTauriHost)) === false, "startWindowDragging must swallow Tauri errors safely")
assert((await getWindowMaximized(throwingTauriHost)) === false, "getWindowMaximized must return false on errors")
const throwingUnsub = subscribeWindowMaximized(() => {}, throwingTauriHost)
throwingUnsub()

// 4. isInteractiveTopbarTarget discrimination
const emptyTopbar = { tagName: "HEADER", getAttribute: () => null, parentElement: null }
const dragSpacer = { tagName: "DIV", getAttribute: () => null, parentElement: emptyTopbar }
const searchInput = { tagName: "INPUT", getAttribute: () => null, parentElement: emptyTopbar }
const svgInsideBtn = {
  tagName: "SVG",
  getAttribute: () => null,
  parentElement: { tagName: "BUTTON", getAttribute: () => null, parentElement: emptyTopbar },
}
const textInsideLink = {
  nodeType: 3,
  parentElement: { tagName: "A", getAttribute: () => null, parentElement: emptyTopbar },
}
const roleButtonChild = {
  tagName: "SPAN",
  getAttribute: () => null,
  parentElement: {
    tagName: "DIV",
    getAttribute: (name: string) => (name === "role" ? "button" : null),
    parentElement: emptyTopbar,
  },
}
const noDragRegionChild = {
  tagName: "SPAN",
  getAttribute: () => null,
  parentElement: {
    tagName: "DIV",
    getAttribute: (name: string) => (name === "data-no-drag" ? "true" : null),
    parentElement: emptyTopbar,
  },
}
assert(!isInteractiveTopbarTarget(emptyTopbar), "Empty topbar header must be draggable")
assert(!isInteractiveTopbarTarget(dragSpacer), "Empty drag spacer must be draggable")
assert(isInteractiveTopbarTarget(searchInput), "Search input must NOT trigger window drag")
assert(isInteractiveTopbarTarget(svgInsideBtn), "Nested SVG inside button must NOT trigger window drag")
assert(isInteractiveTopbarTarget(textInsideLink), "Text node inside link must NOT trigger window drag")
assert(isInteractiveTopbarTarget(roleButtonChild), "Element inside role=button must NOT trigger window drag")
assert(isInteractiveTopbarTarget(noDragRegionChild), "Element inside data-no-drag=true must NOT trigger window drag")
assert(
  resolveTopbarMouseDownAction({ button: 0, detail: 1, target: dragSpacer }) === "drag"
    && resolveTopbarMouseDownAction({ button: 0, detail: 2, target: dragSpacer }) === "toggleMaximize"
    && resolveTopbarMouseDownAction({ button: 0, detail: 3, target: dragSpacer }) === "none"
    && resolveTopbarMouseDownAction({ button: 2, detail: 1, target: dragSpacer }) === "none"
    && resolveTopbarMouseDownAction({ button: 0, detail: 1, target: searchInput }) === "none"
    && resolveTopbarMouseDownAction({ button: 0, detail: 2, target: svgInsideBtn }) === "none",
  "resolveTopbarMouseDownAction must route left-click detail=1 to drag, detail=2 to toggleMaximize, and block non-left/interactive targets",
)

// 5. Profile avatar validation, center-crop, compression, PUT/DELETE & 404 fallback
const tinyPngDataUrl =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
const tinyWebpDataUrl = "data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA="
const svgDataUrl = "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciPjwvc3ZnPg=="
const oversizedDataUrl = `data:image/png;base64,${"A".repeat(200_000)}`

assert(validateAvatarFile({ type: "image/png", name: "me.png", size: 2048 }).valid, "PNG avatar file must pass validation")
assert(validateAvatarFile({ type: "image/jpeg", name: "me.jpg", size: 2048 }).valid, "JPEG avatar file must pass validation")
assert(validateAvatarFile({ type: "image/webp", name: "me.webp", size: 2048 }).valid, "WebP avatar file must pass validation")
assert(!validateAvatarFile({ type: "image/svg+xml", name: "evil.svg", size: 512 }).valid, "SVG MIME must be rejected")
assert(!validateAvatarFile({ type: "", name: "evil.svg", size: 512 }).valid, "SVG extension must be rejected")
assert(!validateAvatarFile({ type: "image/gif", name: "anim.gif", size: 1024 }).valid, "GIF must be rejected")
assert(!validateAvatarFile({ type: "image/png", name: "huge.png", size: 12 * 1024 * 1024 }).valid, "Files > 10MB must be rejected")

assert(validateAvatarDataUrl(tinyPngDataUrl, PROFILE_AVATAR_MAX_CLIENT_BYTES - 1).valid, "Valid PNG dataUrl < 128 KiB must pass")
assert(!validateAvatarDataUrl(svgDataUrl).valid, "SVG dataUrl must be rejected")
assert(!validateAvatarDataUrl(oversizedDataUrl, PROFILE_AVATAR_MAX_CLIENT_BYTES - 1).valid, "Oversized dataUrl > 128 KiB must be rejected")
assert(estimateDataUrlByteLength(tinyPngDataUrl) > 0 && estimateDataUrlByteLength("not-a-data-url") === -1, "estimateDataUrlByteLength must compute decoded bytes accurately")

const landscapeCrop = computeCenterSquareCrop(320, 160)
assert(landscapeCrop.sx === 80 && landscapeCrop.sy === 0 && landscapeCrop.size === 160, "Center crop must slice landscape images evenly")
const portraitCrop = computeCenterSquareCrop(120, 240)
assert(portraitCrop.sx === 0 && portraitCrop.sy === 60 && portraitCrop.size === 120, "Center crop must slice portrait images evenly")

const qualityCalls: Array<[string | undefined, number | undefined]> = []
const compressedAvatar = compressAvatarCanvasToDataUrl(
  {
    toDataURL: (mime, quality) => {
      qualityCalls.push([mime, quality])
      if (mime === "image/webp" && (quality ?? 1) > 0.75) {
        return oversizedDataUrl
      }
      return tinyWebpDataUrl
    },
  },
  PROFILE_AVATAR_MAX_CLIENT_BYTES,
)
assert(
  compressedAvatar.dataUrl === tinyWebpDataUrl
    && compressedAvatar.contentType === "image/webp"
    && compressedAvatar.byteLength < PROFILE_AVATAR_MAX_CLIENT_BYTES
    && qualityCalls.length === 3,
  "compressAvatarCanvasToDataUrl must lower quality dynamically until output is strictly < 128 KiB",
)

let compressionOverflowThrew = false
try {
  compressAvatarCanvasToDataUrl({ toDataURL: () => oversizedDataUrl }, PROFILE_AVATAR_MAX_CLIENT_BYTES)
} catch {
  compressionOverflowThrew = true
}
assert(compressionOverflowThrew, "compressAvatarCanvasToDataUrl must throw if no format fits under 128 KiB")

const memoryStore = new Map<string, string>()
const mockAvatarStorage: ProfileAvatarStorageLike = {
  getItem: (key) => memoryStore.get(key) ?? null,
  setItem: (key, val) => {
    memoryStore.set(key, val)
  },
  removeItem: (key) => {
    memoryStore.delete(key)
  },
}

// PUT 404 fallback writes localStorage["persona.workspace.avatar"] and returns degraded=true
const putFallback = await uploadProfileAvatar(tinyPngDataUrl, {
  putter: async () => {
    throw new PersonaApiError("not found", 404)
  },
  storage: mockAvatarStorage,
  skipBroadcast: true,
})
assert(
  putFallback.hasAvatar
    && putFallback.degraded
    && putFallback.source === "local"
    && memoryStore.get(PROFILE_AVATAR_STORAGE_KEY) === tinyPngDataUrl,
  "PUT /api/profile/avatar 404 must gracefully persist to localStorage fallback",
)

// GET 404 fallback reads cached localStorage avatar without throwing
const getFallback = await fetchProfileAvatar({
  fetcher: async () => {
    throw new PersonaApiError("not found", 404)
  },
  storage: mockAvatarStorage,
})
assert(
  getFallback.hasAvatar
    && getFallback.degraded
    && getFallback.source === "local"
    && getFallback.dataUrl === tinyPngDataUrl,
  "GET /api/profile/avatar 404 must gracefully read localStorage fallback",
)

// PUT 200 succeeds and syncs server response
let lastPutPath = ""
let lastPutBody: unknown = null
const putSuccess = await uploadProfileAvatar(tinyWebpDataUrl, {
  putter: async <T>(path: string, body: unknown): Promise<T> => {
    lastPutPath = path
    lastPutBody = body
    return {
      hasAvatar: true,
      contentType: "image/webp",
      updatedAt: "2026-12-19T12:00:00Z",
      dataUrl: tinyWebpDataUrl,
    } as T
  },
  storage: mockAvatarStorage,
  skipBroadcast: true,
})
assert(
  lastPutPath === "/api/profile/avatar"
    && (lastPutBody as { dataUrl?: string }).dataUrl === tinyWebpDataUrl
    && putSuccess.source === "server"
    && !putSuccess.degraded
    && readLocalAvatarCache(mockAvatarStorage) === tinyWebpDataUrl,
  "PUT /api/profile/avatar 200 must persist server avatar and update local cache",
)

// SVG upload must be rejected before hitting network
let svgUploadRejected = false
try {
  await uploadProfileAvatar(svgDataUrl, {
    putter: async () => {
      throw new Error("should not call putter for SVG")
    },
    storage: mockAvatarStorage,
    skipBroadcast: true,
  })
} catch {
  svgUploadRejected = true
}
assert(svgUploadRejected, "uploadProfileAvatar must reject SVG dataUrl locally")

// DELETE 404 still clears local cache cleanly
const deleteFallback = await resetProfileAvatar({
  deleter: async () => {
    throw new PersonaApiError("not found", 404)
  },
  storage: mockAvatarStorage,
  skipBroadcast: true,
})
assert(
  !deleteFallback.hasAvatar
    && deleteFallback.dataUrl === null
    && deleteFallback.degraded
    && memoryStore.get(PROFILE_AVATAR_STORAGE_KEY) === undefined,
  "DELETE /api/profile/avatar 404 must clear local avatar cache and restore default",
)

const normalizedInvalid = normalizeProfileAvatarResponse({ hasAvatar: true, dataUrl: svgDataUrl })
assert(!normalizedInvalid.hasAvatar && normalizedInvalid.dataUrl === null, "normalizeProfileAvatarResponse must reject invalid/SVG dataUrl")

// ============================================================================
// Desktop Local Bundle: Conditional Static Export, Tauri IPC Bridge,
// Mobile API Mapping, Pairing Gate & Desktop Self-Update UI Contracts
// ============================================================================

// 1. Conditional static export & trailingSlash pathname normalization
const manifestSource = readFileSync(join(workspaceRoot, "app", "manifest.ts"), "utf-8")
const workspacePkgSource = readFileSync(join(workspaceRoot, "package.json"), "utf-8")
const exportScriptSource = readFileSync(join(workspaceRoot, "scripts", "export-desktop-static.mjs"), "utf-8")
const pwaRegisterSource = readFileSync(join(workspaceRoot, "src", "features", "pwa", "PwaRegister.tsx"), "utf-8")
const blogPageSource = readFileSync(join(workspaceRoot, "src", "features", "blog", "BlogPublishingPage.tsx"), "utf-8")
const pairingGateSource = readFileSync(join(workspaceRoot, "src", "features", "workspace", "DesktopPairingGate.tsx"), "utf-8")
const desktopUpdateSource = readFileSync(join(workspaceRoot, "src", "features", "releases", "DesktopUpdateSection.tsx"), "utf-8")
const desktopBridgeSource = readFileSync(join(workspaceRoot, "src", "shared", "desktop", "desktopBridge.ts"), "utf-8")

assert(
  manifestSource.includes('export const dynamic = "force-static"'),
  "app/manifest.ts must declare dynamic = 'force-static' for conditional static export",
)
assert(
  nextConfig.includes('process.env.NEXT_EXPORT === "1"')
    && nextConfig.includes('output: "export"')
    && nextConfig.includes("trailingSlash: true")
    && nextConfig.includes("unoptimized: true")
    && nextConfig.includes("async rewrites()")
    && nextConfig.includes("async headers()"),
  "next.config.mjs must conditionally enable static export when NEXT_EXPORT=1 while keeping Web SSR rewrites/headers intact",
)
assert(
  workspacePkgSource.includes('"export:desktop": "node ./scripts/export-desktop-static.mjs"')
    && exportScriptSource.includes("NEXT_EXPORT")
    && exportScriptSource.includes("NEXT_PUBLIC_DESKTOP_BUNDLE")
    && exportScriptSource.includes("NEXT_PUBLIC_PERSONA_RUNTIME_MODE")
    && exportScriptSource.includes("junction"),
  "apps/workspace/package.json and export-desktop-static.mjs must expose Windows-safe desktop static export",
)
assert(
  pwaRegisterSource.includes("isDesktopBundle()"),
  "PwaRegister must skip service worker registration in desktop bundle / Tauri mode",
)
assert(
  orcaApiSource.includes("getPersonaJson") && !orcaApiSource.includes("await fetch("),
  "orcaSnapshotApi must route requests through personaApi.ts without direct fetch()",
)
assert(
  blogPageSource.includes("isDesktopBundle") && blogPageSource.includes("仅 Web 端可用"),
  "BlogPublishingPage must show Web-only placeholder without calling /api/blog in desktop mode",
)

assert(
  normalizeWorkspacePathname("/") === "/"
    && normalizeWorkspacePathname("///") === "/"
    && normalizeWorkspacePathname("") === "/"
    && normalizeWorkspacePathname(null) === "/"
    && normalizeWorkspacePathname("/plan/") === "/plan"
    && normalizeWorkspacePathname("/plan///") === "/plan"
    && normalizeWorkspacePathname("/system/") === "/system"
    && normalizeWorkspacePathname("/ai/review/") === "/ai/review"
    && normalizeWorkspacePathname("calendar/") === "/calendar",
  "normalizeWorkspacePathname must normalize trailingSlash static export routes while preserving root /",
)

// 2. personaApi.ts desktop Mobile API v1 1:1 path mapping & Web-only route guards
const mappedRegular = mapWorkspacePathToDesktopMobilePath("GET", "/api/todos?status=open&limit=50")
assert(
  mappedRegular.method === "GET"
    && mappedRegular.path === "/api/mobile/v1/todos"
    && mappedRegular.query?.status === "open"
    && mappedRegular.query?.limit === "50",
  "Regular /api/... routes must map 1:1 to /api/mobile/v1/... with parsed query parameters",
)
const mappedAlreadyMobile = mapWorkspacePathToDesktopMobilePath("GET", "/api/mobile/v1/chat/sync?limit=30")
assert(
  mappedAlreadyMobile.path === "/api/mobile/v1/chat/sync" && mappedAlreadyMobile.query?.limit === "30",
  "Already prefixed /api/mobile/v1/... routes must not double-prefix",
)
const mappedHealth = mapWorkspacePathToDesktopMobilePath("GET", "/health")
const mappedReady = mapWorkspacePathToDesktopMobilePath("GET", "/ready")
assert(
  mappedHealth.method === "GET"
    && mappedHealth.path === "/api/mobile/v1/health"
    && mappedReady.method === "GET"
    && mappedReady.path === "/api/mobile/v1/health",
  "/health and /ready must map to /api/mobile/v1/health in desktop mode",
)

// All core backend feat/windows-device-workspace (d0268cab) routes map 1:1 with method & body preserved verbatim
const oneToOneCases: Array<{ method: string; path: string; expectedPath: string; body?: unknown }> = [
  { method: "POST", path: "/api/todos/todo-42/state", expectedPath: "/api/mobile/v1/todos/todo-42/state", body: { status: "done", reason: "已完成" } },
  { method: "POST", path: "/api/todos/todo-42/project", expectedPath: "/api/mobile/v1/todos/todo-42/project", body: { projectId: "proj-9", reason: "归属项目" } },
  { method: "PATCH", path: "/api/todos/todo-42/project", expectedPath: "/api/mobile/v1/todos/todo-42/project", body: { projectId: null, reason: "移出项目" } },
  { method: "POST", path: "/api/projects/proj-9/details", expectedPath: "/api/mobile/v1/projects/proj-9/details", body: { name: "桌面端", summary: "", topics: [], reason: "更新" } },
  { method: "POST", path: "/api/projects/proj-9/state", expectedPath: "/api/mobile/v1/projects/proj-9/state", body: { status: "paused", reason: "暂停" } },
  { method: "POST", path: "/api/memory/proposals/prop-1/review", expectedPath: "/api/mobile/v1/memory/proposals/prop-1/review", body: { decision: "accept", reason: "确认" } },
  { method: "GET", path: "/api/daily-summaries", expectedPath: "/api/mobile/v1/daily-summaries" },
  { method: "POST", path: "/api/daily-summaries/2026-12-19/archive", expectedPath: "/api/mobile/v1/daily-summaries/2026-12-19/archive", body: {} },
  { method: "GET", path: "/api/reviews/daily?date=2026-12-19", expectedPath: "/api/mobile/v1/reviews/daily" },
  { method: "POST", path: "/api/working-state", expectedPath: "/api/mobile/v1/working-state", body: { currentProjectId: "proj-9", activeTopics: [], currentQuestions: [], reason: "切换", mode: "S1" } },
  { method: "POST", path: "/api/calendar/tags", expectedPath: "/api/mobile/v1/calendar/tags", body: { label: "专注", tone: "green" } },
  { method: "POST", path: "/api/calendar/events/bulk", expectedPath: "/api/mobile/v1/calendar/events/bulk", body: { events: [] } },
  { method: "PUT", path: "/api/profile/avatar", expectedPath: "/api/mobile/v1/profile/avatar", body: { dataUrl: "data:image/png;base64,AA==" } },
  { method: "GET", path: "/api/orca/snapshot", expectedPath: "/api/mobile/v1/orca/snapshot" },
  { method: "GET", path: "/api/status", expectedPath: "/api/mobile/v1/status" },
  { method: "POST", path: "/api/ai/test", expectedPath: "/api/mobile/v1/ai/test", body: {} },
  { method: "GET", path: "/api/events/ev-1", expectedPath: "/api/mobile/v1/events/ev-1" },
]
for (const tc of oneToOneCases) {
  const mapped = mapWorkspacePathToDesktopMobilePath(tc.method, tc.path, tc.body)
  assert(
    mapped.method === tc.method
      && mapped.path === tc.expectedPath
      && JSON.stringify(mapped.body) === JSON.stringify(tc.body),
    `Desktop Mobile API 1:1 mapping mismatch for ${tc.method} ${tc.path}: got ${mapped.method} ${mapped.path}`,
  )
}

// Mobile v1 /health payload ({ ok: true, timeZone, serverVersion }) compatibility in System status
const mobileHealthOnlySys = normalizeSystemStatus({
  apiBaseUrl: DEFAULT_DESKTOP_API_BASE_URL,
  workspaceUrl: "tauri://localhost",
  statusPayload: null,
  readyPayload: null,
  healthPayload: { ok: true, timeZone: "Asia/Shanghai", serverVersion: "1.1.0" },
  failedJobs: [],
})
assert(
  mobileHealthOnlySys.apiOnline
    && mobileHealthOnlySys.overallTone === "ok"
    && mobileHealthOnlySys.timeZone === "Asia/Shanghai",
  "normalizeSystemStatus must recognize /api/mobile/v1/health { ok: true, timeZone, serverVersion }",
)

// Web-only admin/local endpoints recognition & desktop graceful degradation in SystemWorkspacePage & ToolsPage
assert(
  isWebOnlyDesktopApiPath("/api/background-jobs?status=failed&limit=10")
    && isWebOnlyDesktopApiPath("/api/background-jobs/job-1/retry")
    && isWebOnlyDesktopApiPath("/api/analysis-jobs")
    && isWebOnlyDesktopApiPath("/api/conversation-jobs")
    && isWebOnlyDesktopApiPath("/api/mobile/devices")
    && isWebOnlyDesktopApiPath("/api/mobile/pairing-code")
    && isWebOnlyDesktopApiPath("/api/blog")
    && isWebOnlyDesktopApiPath("/api/persona/runtime")
    && !isWebOnlyDesktopApiPath("/api/status")
    && !isWebOnlyDesktopApiPath("/api/todos/1/state"),
  "isWebOnlyDesktopApiPath must identify all Web-only jobs/admin/blog/runtime routes without false positives",
)
assert(
  /desktop\s+\?\s+Promise\.resolve<PersonaReadyPayload \| null>\(null\)/.test(systemPage)
    && /desktop\s+\?\s+Promise\.resolve<\{ items\?: FailedBackgroundJob\[\] \}>\(\{ items: \[\] \}\)/.test(systemPage)
    && systemPage.includes("!isDesktop && (snapshot.failedJobs.length > 0 || retryError)"),
  "SystemWorkspacePage must skip /ready and /api/background-jobs in desktop mode and hide failed-jobs retry controls",
)
assert(
  toolsPage.includes("isDesktopBundle")
    && /if \(desktop\) \{\s+setFailedJobs\(\[\]\)/.test(toolsPage)
    && toolsPage.includes("!isDesktop && failedJobs.length > 0"),
  "ToolsPage must skip /api/background-jobs in desktop mode and gracefully degrade on 404 without red error",
)

// 3. desktopBridge.ts: SSR/Browser safe degradation & all 7 Tauri IPC commands + update progress event
assert(!isDesktopBundle(), "SSR / Node environment without __TAURI__ must report isDesktopBundle() === false")
assert(!isDesktopBundle({}), "Normal browser window without __TAURI__ must report isDesktopBundle() === false")
assert((await desktopGetAppInfo({})) === null, "desktopGetAppInfo must safely return null in normal browser")
assert((await desktopSessionStatus({})) === null, "desktopSessionStatus must safely return null in normal browser")
assert((await desktopUnpair({})) === null, "desktopUnpair must safely return null in normal browser")
assert(
  (await desktopApiRequest({ method: "GET", path: "/api/mobile/v1/health" }, {})) === null,
  "desktopApiRequest must safely return null in normal browser",
)
assert((await desktopCheckUpdate({})) === null, "desktopCheckUpdate must safely return null in normal browser")
assert((await desktopDownloadAndInstallUpdate({})) === false, "desktopDownloadAndInstallUpdate must safely return false in normal browser")
const noopProgressUnlisten = await listenDesktopUpdateProgress(() => {
  throw new Error("listener must not fire in normal browser")
}, {})
noopProgressUnlisten()

const invokedCommands: Array<{ command: string; args?: Record<string, unknown> }> = []
let mockProgressCallback: ((event: { payload: unknown }) => void) | null = null
let mockProgressUnlistened = false

const mockDesktopHost: TauriDesktopHostLike = {
  location: {
    protocol: "http:",
    hostname: "tauri.localhost",
  },
  __TAURI__: {
    window: {
      getCurrentWindow: () => ({
        isMaximized: async () => false,
      }),
    },
    core: {
      invoke: async <T,>(command: string, args?: Record<string, unknown>): Promise<T> => {
        invokedCommands.push({ command, args })
        switch (command) {
          case "desktop_get_app_info":
            return { version: "1.1.0", versionCode: 10100, platform: "windows" } as T
          case "desktop_session_status":
            return {
              paired: true,
              apiBaseUrl: DEFAULT_DESKTOP_API_BASE_URL,
              deviceId: "dev-win-1",
              deviceName: "Workstation",
            } as T
          case "desktop_pair":
            return {
              paired: true,
              apiBaseUrl: args?.apiBaseUrl ?? DEFAULT_DESKTOP_API_BASE_URL,
              deviceId: "dev-win-1",
              deviceName: args?.deviceName ?? "Windows Desktop",
              accessToken: "must-never-leak-to-js",
              refreshToken: "must-never-leak-to-js",
            } as T
          case "desktop_unpair":
            return { paired: false } as T
          case "desktop_api_request":
            if (args?.path === "/api/mobile/v1/expired") {
              return { status: 401, contentType: "application/json", bodyText: '{"error":"unauthorized"}', headers: {} } as T
            }
            return { status: 200, contentType: "application/json", bodyText: '{"ok":true}', headers: { "x-req": "1" } } as T
          case "desktop_check_update":
            return {
              available: true,
              version: "1.2.0",
              versionCode: 10200,
              sizeBytes: 24_680_000,
              sha256: sampleShaWindows,
              changelog: "支持本地打包与增量自更新",
              fileName: "today-windows-v1.2.0-setup.exe",
              publishedAt: "2026-12-19T12:00:00Z",
            } as T
          case "desktop_download_and_install_update":
            return { started: true } as T
          default:
            throw new Error(`Unexpected IPC command: ${command}`)
        }
      },
    },
    event: {
      listen: async (eventName, handler) => {
        assert(eventName === DESKTOP_UPDATE_PROGRESS_EVENT, `Unexpected Tauri event name: ${eventName}`)
        mockProgressCallback = handler as (event: { payload: unknown }) => void
        return () => {
          mockProgressUnlistened = true
          mockProgressCallback = null
        }
      },
    },
  },
}

assert(isDesktopBundle(mockDesktopHost) === true, "Mock local tauri.localhost desktop host must report isDesktopBundle() === true")

// Legacy remote desktop shell vs true local desktop bundle detection matrix
const mockRemoteProdTauriHost: TauriDesktopHostLike = {
  location: { protocol: "https:", hostname: "workbench.knotcloud.me" },
  __TAURI__: mockDesktopHost.__TAURI__,
}
const mockRemoteLocalDevTauriHost: TauriDesktopHostLike = {
  location: { protocol: "http:", hostname: "127.0.0.1" },
  __TAURI__: mockDesktopHost.__TAURI__,
}
const mockNoLocationTauriHost: TauriDesktopHostLike = {
  __TAURI__: mockDesktopHost.__TAURI__,
}
const mockSubdomainLocalTauriHost: TauriDesktopHostLike = {
  location: { protocol: "https:", hostname: "app.tauri.localhost" },
  __TAURI__: mockDesktopHost.__TAURI__,
}
const mockSchemeLocalTauriHost: TauriDesktopHostLike = {
  location: { protocol: "tauri:", hostname: "localhost" },
  __TAURI__: mockDesktopHost.__TAURI__,
}
const mockFakeLocalOriginBrowserHost: TauriDesktopHostLike = {
  location: { protocol: "http:", hostname: "tauri.localhost" },
}
assert(
  isLocalDesktopOrigin({ protocol: "http:", hostname: "tauri.localhost" })
    && isLocalDesktopOrigin({ protocol: "https:", hostname: "app.tauri.localhost" })
    && isLocalDesktopOrigin({ protocol: "tauri:", hostname: "localhost" })
    && !isLocalDesktopOrigin({ protocol: "https:", hostname: "workbench.knotcloud.me" })
    && !isLocalDesktopOrigin({ protocol: "http:", hostname: "127.0.0.1" })
    && !isLocalDesktopOrigin({ protocol: "https:", hostname: "evil-tauri.localhost" })
    && !isLocalDesktopOrigin(null),
  "isLocalDesktopOrigin must strictly accept only tauri.localhost, *.tauri.localhost, or tauri: protocol",
)
assert(
  isDesktopBundle(mockRemoteProdTauriHost) === false
    && isDesktopBundle(mockRemoteLocalDevTauriHost) === false
    && isDesktopBundle(mockNoLocationTauriHost) === false
    && isDesktopBundle(mockFakeLocalOriginBrowserHost) === false
    && isDesktopBundle(mockDesktopHost) === true
    && isDesktopBundle(mockSubdomainLocalTauriHost) === true
    && isDesktopBundle(mockSchemeLocalTauriHost) === true
    && isDesktopBundle(mockRemoteProdTauriHost, { buildFlag: true }) === true
    && isDesktopBundle({}, { buildFlag: true }) === true,
  "isDesktopBundle() must return false for remote Web SSR origins even with window.__TAURI__, and true only for local Tauri bundle origins or NEXT_PUBLIC_DESKTOP_BUNDLE=1",
)
assert(
  isLegacyRemoteDesktopShell() === false
    && isLegacyRemoteDesktopShell({}) === false
    && isLegacyRemoteDesktopShell({ location: { protocol: "https:", hostname: "workbench.knotcloud.me" } }) === false
    && isLegacyRemoteDesktopShell(mockRemoteProdTauriHost) === true
    && isLegacyRemoteDesktopShell(mockRemoteLocalDevTauriHost) === true
    && isLegacyRemoteDesktopShell(mockNoLocationTauriHost) === true
    && isLegacyRemoteDesktopShell(mockDesktopHost) === false
    && isLegacyRemoteDesktopShell(mockSubdomainLocalTauriHost) === false
    && isLegacyRemoteDesktopShell(mockSchemeLocalTauriHost) === false
    && isLegacyRemoteDesktopShell(mockRemoteProdTauriHost, { buildFlag: true }) === false,
  "isLegacyRemoteDesktopShell() must return true ONLY for remote Tauri shells outside local bundle origin / build flag",
)
const appInfoRes = await desktopGetAppInfo(mockDesktopHost)
assert(appInfoRes?.version === "1.1.0" && appInfoRes.versionCode === 10100 && appInfoRes.platform === "windows", "desktop_get_app_info must return normalized app info")
const sessionStatusRes = await desktopSessionStatus(mockDesktopHost)
assert(sessionStatusRes?.paired === true && sessionStatusRes.deviceId === "dev-win-1", "desktop_session_status must return normalized status")
const pairRes = await desktopPair(
  { apiBaseUrl: "https://workbench.knotcloud.me/persona-api", pairingCode: "K7M9P2Q4W8X3" },
  mockDesktopHost,
)
const lastPairInvoke = invokedCommands[invokedCommands.length - 1]
assert(
  lastPairInvoke?.command === "desktop_pair"
    && lastPairInvoke.args?.apiBaseUrl === DEFAULT_DESKTOP_API_BASE_URL
    && lastPairInvoke.args?.pairingCode === "K7M9P2Q4W8X3"
    && typeof lastPairInvoke.args?.deviceName === "string"
    && !("payload" in (lastPairInvoke.args ?? {}))
    && !("input" in (lastPairInvoke.args ?? {}))
    && !("request" in (lastPairInvoke.args ?? {})),
  "desktop_pair IPC must pass top-level camelCase args { apiBaseUrl, pairingCode, deviceName } without payload/input wrapper",
)
assert(
  pairRes.paired === true
    && pairRes.apiBaseUrl === DEFAULT_DESKTOP_API_BASE_URL
    && !("accessToken" in (pairRes as unknown as Record<string, unknown>))
    && !("refreshToken" in (pairRes as unknown as Record<string, unknown>)),
  "desktop_pair must normalize apiBaseUrl and NEVER expose plaintext tokens to JS",
)
const okApiRes = await desktopApiRequest(
  {
    method: "POST",
    path: "/api/mobile/v1/todos",
    query: { status: "open" },
    headers: { Accept: "application/json", Authorization: "Bearer forbidden-in-js" },
    body: { title: "top-level camelCase seam check" },
  },
  mockDesktopHost,
)
const lastApiInvoke = invokedCommands[invokedCommands.length - 1]
assert(
  okApiRes?.status === 200
    && okApiRes.bodyText === '{"ok":true}'
    && lastApiInvoke?.command === "desktop_api_request"
    && lastApiInvoke.args?.method === "POST"
    && lastApiInvoke.args?.path === "/api/mobile/v1/todos"
    && (lastApiInvoke.args?.query as Record<string, string>)?.status === "open"
    && (lastApiInvoke.args?.body as Record<string, unknown>)?.title === "top-level camelCase seam check"
    && !("payload" in (lastApiInvoke.args ?? {}))
    && !("input" in (lastApiInvoke.args ?? {}))
    && !("request" in (lastApiInvoke.args ?? {}))
    && !(lastApiInvoke?.args?.headers && "Authorization" in (lastApiInvoke.args.headers as Record<string, unknown>)),
  "desktop_api_request must pass top-level camelCase args without payload/input wrapper, strip JS Authorization headers, and return response payload",
)
let invalidPathRejected = false
try {
  await desktopApiRequest({ method: "GET", path: "/api/todos" }, mockDesktopHost)
} catch {
  invalidPathRejected = true
}
assert(invalidPathRejected, "desktopApiRequest must reject non-/api/mobile/v1/ paths")

let authInvalidatedCount = 0
const unsubAuth = subscribeDesktopAuthInvalidated(() => {
  authInvalidatedCount += 1
})
const expiredApiRes = await desktopApiRequest({ method: "GET", path: "/api/mobile/v1/expired" }, mockDesktopHost)
unsubAuth()
assert(
  expiredApiRes?.status === 401 && authInvalidatedCount === 1,
  "401 from desktop_api_request must notify desktop auth invalidation listeners",
)

const updateCheckRes = await desktopCheckUpdate(mockDesktopHost)
assert(
  updateCheckRes?.available === true
    && updateCheckRes.version === "1.2.0"
    && updateCheckRes.versionCode === 10200
    && updateCheckRes.sha256 === sampleShaWindows.toLowerCase(),
  "desktop_check_update must normalize update release metadata",
)
assert((await desktopDownloadAndInstallUpdate(mockDesktopHost)) === true, "desktop_download_and_install_update must invoke install IPC")
const unpairRes = await desktopUnpair(mockDesktopHost)
assert(unpairRes?.paired === false, "desktop_unpair must return paired=false")

const receivedProgress: DesktopUpdateProgress[] = []
const unlistenProgress = await listenDesktopUpdateProgress((p) => receivedProgress.push(p), mockDesktopHost)
mockProgressCallback?.({ payload: { phase: "downloading", receivedBytes: 12_340_000, totalBytes: 24_680_000 } })
mockProgressCallback?.({ payload: { phase: "verifying", receivedBytes: 24_680_000, totalBytes: 24_680_000 } })
mockProgressCallback?.({ payload: { phase: "installing", receivedBytes: 24_680_000, totalBytes: 24_680_000 } })
mockProgressCallback?.({ payload: { phase: "cancelled", receivedBytes: 24_680_000, totalBytes: 24_680_000 } })
mockProgressCallback?.({ payload: { phase: "error", receivedBytes: 0, totalBytes: 24_680_000, message: "校验失败" } })
unlistenProgress()
assert(
  DESKTOP_UPDATE_PROGRESS_EVENT === "desktop-update-progress"
    && receivedProgress.length === 5
    && receivedProgress.map((p) => p.phase).join(",") === "downloading,verifying,installing,cancelled,error"
    && computeUpdateProgressPercent(receivedProgress[0]!.receivedBytes, receivedProgress[0]!.totalBytes) === 50
    && formatDesktopUpdateProgressLabel(receivedProgress[1]!).includes("SHA-256")
    && formatDesktopUpdateProgressLabel(receivedProgress[2]!).includes("正在安装并重启")
    && formatDesktopUpdateProgressLabel(receivedProgress[3]!).includes("取消")
    && formatDesktopUpdateProgressLabel(receivedProgress[4]!).includes("校验失败")
    && mockProgressUnlistened === true,
  "listenDesktopUpdateProgress must strictly listen on desktop-update-progress, cover all 5 phases (downloading/verifying/installing/cancelled/error), and clean up listener",
)
assert(
  normalizeDesktopApiBaseInput("") === DEFAULT_DESKTOP_API_BASE_URL
    && normalizeDesktopApiBaseInput("https://workbench.knotcloud.me/persona-api") === DEFAULT_DESKTOP_API_BASE_URL,
  "normalizeDesktopApiBaseInput must default to https://workbench.knotcloud.me/persona-api/ and enforce trailing slash",
)

// 4. DesktopPairingGate URI paste auto-fill, frameless titlebar guard & differentiated desktop/web UI
const pastedUriResult = applyPairingInputValue(
  "today://pair?v=1&code=K7M9P2Q4W8X3&api=https%3A%2F%2Fcustom.example.me%2Fpersona-api%2F",
  DEFAULT_DESKTOP_API_BASE_URL,
)
const manualCodeResult = applyPairingInputValue("ABCD1234EFGH", DEFAULT_DESKTOP_API_BASE_URL)
assert(
  pastedUriResult.parsedFromUri
    && pastedUriResult.pairingCode === "K7M9P2Q4W8X3"
    && pastedUriResult.apiBaseUrl === "https://custom.example.me/persona-api/"
    && !manualCodeResult.parsedFromUri
    && manualCodeResult.pairingCode === "ABCD1234EFGH"
    && manualCodeResult.apiBaseUrl === DEFAULT_DESKTOP_API_BASE_URL
    && formatDesktopPairError(new Error("pairing code is invalid or expired")).includes("无效或已过期")
    && formatDesktopPairError(new Error("429 too many requests")).includes("尝试次数过多")
    && formatDesktopPairError(new Error("Failed to fetch")).includes("无法连接服务端")
    && formatDesktopPairError(new Error("Command desktop_pair not found")).includes("版本过旧")
    && formatDesktopPairError(new Error("unknown command: desktop_pair")).includes("版本过旧")
    && formatDesktopPairError(new Error("desktop_pair not allowed by ACL")).includes("版本过旧")
    && formatDesktopPairError(new Error("permission denied for command desktop_pair")).includes("版本过旧")
    && formatDesktopPairError(new Error("Denied by ACL")).includes("版本过旧")
    && formatDesktopPairError(new Error("请输入 12 位配对码")) === "请输入 12 位配对码"
    && formatDesktopPairError(new Error("unexpected server glitch")).includes("请检查配对码与服务端地址"),
  "DesktopPairingGate helper must parse today://pair?... URIs into code + apiBaseUrl, map legacy missing-command/ACL errors to Chinese upgrade hints, and keep standard error mappings intact",
)

assert(
  !pairingGateSource.includes("data-tauri-drag-region")
    && !pairingGateSource.includes("onDoubleClick")
    && !pairingGateSource.includes("dblclick")
    && pairingGateSource.includes("resolveTopbarMouseDownAction")
    && pairingGateSource.includes('aria-label="最小化窗口"')
    && pairingGateSource.includes('aria-label="关闭窗口"')
    && pairingGateSource.includes("连接工作台")
    && pairingGateSource.includes("applyPairingInputValue"),
  "DesktopPairingGate must preserve 42px frameless topbar with mousedown(detail=1/2) & 3 window controls without data-tauri-drag-region/dblclick",
)
assert(
  applicationFrame.includes("<DesktopPairingGate>")
    && applicationFrame.includes("{!isDesktop ? (")
    && applicationFrame.includes("isLegacyRemoteDesktopShell()")
    && applicationFrame.includes("LEGACY_DESKTOP_BANNER_DISMISSED_KEY")
    && applicationFrame.includes("window.sessionStorage")
    && applicationFrame.includes("legacy-desktop-upgrade-banner")
    && applicationFrame.includes("legacy-desktop-upgrade-link")
    && applicationFrame.includes("legacy-desktop-upgrade-close")
    && compactStyles.includes(".workspace-content.has-legacy-desktop-banner")
    && compactStyles.includes(".legacy-desktop-upgrade-banner")
    && aiShell.indexOf("<ApplicationFrame") < aiShell.indexOf("<AiConsoleProvider>"),
  "DesktopPairingGate must guard ApplicationFrame & block AiConsoleProvider pre-pairing health probes; ApplicationFrame must mount sessionStorage-dismissible legacy remote desktop upgrade banner pointing to /system#client-downloads",
)
assert(
  workspaceSidebar.includes("DESKTOP_UPDATE_HREF")
    && workspaceSidebar.includes("DESKTOP_UPDATE_FOCUS_EVENT")
    && workspaceSidebar.includes("系统 · 有新版本")
    && workspaceSidebar.includes("sidebar-system-update-dot")
    && !workspaceSidebar.includes("sidebar-devices-section"),
  "WorkspaceSidebar Plan A must indicate desktop updates via subtle dot on bottom System link (linking to /system#desktop-update) with zero Devices section",
)
assert(
  DESKTOP_UPDATE_ANCHOR === "desktop-update"
    && DESKTOP_UPDATE_HREF === "/system#desktop-update"
    && desktopUpdateSource.includes("id={DESKTOP_UPDATE_ANCHOR}")
    && desktopUpdateSource.includes("检查更新")
    && desktopUpdateSource.includes("已是最新版本")
    && desktopUpdateSource.includes("发现新版本")
    && systemPage.includes("<DesktopUpdateSection")
    && systemPage.includes("<ClientDownloadsSection"),
  "SystemWorkspacePage must swap ClientDownloadsSection for DesktopUpdateSection (#desktop-update) in desktop mode while keeping Web mode intact",
)
assert(
  aiSettings.includes("解除本机配对")
    && aiSettings.includes("unpairDesktop")
    && aiSettings.includes("<MobileDevicesPanel")
    && !/window\.(prompt|confirm|alert)\(/.test(aiSettings),
  "AiSettingsPage must show desktop connection & inline two-step unpair in desktop mode while keeping MobileDevicesPanel in Web mode without native dialogs",
)
for (const [label, src] of [
  ["DesktopPairingGate.tsx", pairingGateSource],
  ["DesktopUpdateSection.tsx", desktopUpdateSource],
  ["AiSettingsPage.tsx", aiSettings],
  ["SystemWorkspacePage.tsx", systemPage],
  ["WorkspaceSidebar.tsx", workspaceSidebar],
  ["ApplicationFrame.tsx", applicationFrame],
  ["CalendarWorkspace.tsx", calendarWorkspace],
  ["ToolsPage.tsx", toolsPage],
]) {
  assert(
    !/window\.(confirm|alert|prompt)\(/.test(src),
    `${label} must NEVER call window.confirm/alert/prompt (blocked by WebView2 in desktop shell)`,
  )
}
assert(
  desktopBridgeSource.includes('"desktop_get_app_info"')
    && desktopBridgeSource.includes('"desktop_session_status"')
    && desktopBridgeSource.includes('"desktop_pair"')
    && desktopBridgeSource.includes('"desktop_unpair"')
    && desktopBridgeSource.includes('"desktop_api_request"')
    && desktopBridgeSource.includes('"desktop_check_update"')
    && desktopBridgeSource.includes('"desktop_download_and_install_update"'),
  "desktopBridge.ts must align strictly with all 7 locked Tauri IPC commands",
)

console.log("workspace entry contract ok")

function reconstructQrGridFromSvg(pathData: string, viewBoxSize: number, quietZone: number, size: number): boolean[][] {
  const fullGrid = Array.from({ length: viewBoxSize }, () => Array<boolean>(viewBoxSize).fill(false))
  const cmdRegex = /M(\d+)\s+(\d+)h(\d+)v1h-\3z/g
  let match: RegExpExecArray | null
  let matchedCount = 0
  while ((match = cmdRegex.exec(pathData)) !== null) {
    matchedCount += 1
    const x = Number(match[1])
    const y = Number(match[2])
    const run = Number(match[3])
    for (let dx = 0; dx < run; dx += 1) {
      fullGrid[y][x + dx] = true
    }
  }
  assert(matchedCount > 0, "QR SVG path must contain dark module commands")
  for (let r = 0; r < viewBoxSize; r += 1) {
    for (let c = 0; c < viewBoxSize; c += 1) {
      const inQuietZone = r < quietZone || c < quietZone || r >= quietZone + size || c >= quietZone + size
      if (inQuietZone) {
        assert(!fullGrid[r][c], `Quiet zone module (${r}, ${c}) must stay pure white`)
      }
    }
  }
  return Array.from({ length: size }, (_, r) => fullGrid[r + quietZone].slice(quietZone, quietZone + size))
}

function decodeAndVerifyIsoQrMatrix(modules: boolean[][], expectedVersion: number): string {
  const size = modules.length
  const version = (size - 17) / 4
  assert(Number.isInteger(version) && version === expectedVersion, `Invalid QR matrix dimension ${size}`)

  // 1. Verify all 3 Finder Patterns (7x7) + 1-module white separators
  const finderOrigins: Array<[number, number]> = [[0, 0], [0, size - 7], [size - 7, 0]]
  for (const [tr, lc] of finderOrigins) {
    for (let dr = -1; dr <= 7; dr += 1) {
      const r = tr + dr
      if (r < 0 || r >= size) continue
      for (let dc = -1; dc <= 7; dc += 1) {
        const c = lc + dc
        if (c < 0 || c >= size) continue
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6
        const expectedDark = inOuter && (
          dr === 0 || dr === 6 || dc === 0 || dc === 6
          || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4)
        )
        assert(modules[r][c] === expectedDark, `Finder/separator mismatch at (${r}, ${c})`)
      }
    }
  }

  // 2. Verify Timing Patterns & fixed Dark Module
  for (let i = 8; i <= size - 9; i += 1) {
    assert(modules[6][i] === (i % 2 === 0), `Horizontal timing mismatch at (6, ${i})`)
    assert(modules[i][6] === (i % 2 === 0), `Vertical timing mismatch at (${i}, 6)`)
  }
  assert(modules[size - 8][8] === true, "Fixed dark module at (4*V+9, 8) must be dark")

  // 3. Verify Format Info (both copies identical, BCH remainder 0, EC=M)
  let format1 = 0
  const f1Coords: Array<[number, number]> = [
    [0, 8], [1, 8], [2, 8], [3, 8], [4, 8], [5, 8], [7, 8], [8, 8],
    [8, 7], [8, 5], [8, 4], [8, 3], [8, 2], [8, 1], [8, 0],
  ]
  for (let i = 0; i < 15; i += 1) {
    if (modules[f1Coords[i][0]][f1Coords[i][1]]) format1 |= 1 << i
  }
  let format2 = 0
  for (let i = 0; i < 8; i += 1) {
    if (modules[8][size - 1 - i]) format2 |= 1 << i
  }
  for (let i = 8; i < 15; i += 1) {
    if (modules[size - 15 + i][8]) format2 |= 1 << i
  }
  assert(format1 === format2, `Format info copies disagree: ${format1.toString(2)} vs ${format2.toString(2)}`)
  const unmaskedFormat = format1 ^ 0x5412
  let formatCheck = unmaskedFormat
  for (let bit = 14; bit >= 10; bit -= 1) {
    if ((formatCheck >>> bit) & 1) formatCheck ^= 0x537 << (bit - 10)
  }
  assert(formatCheck === 0, "Format info BCH(15,5) syndrome must be 0")
  const ecIndicator = (unmaskedFormat >>> 13) & 0b11
  const maskPattern = (unmaskedFormat >>> 10) & 0b111
  assert(ecIndicator === 0b00, `Expected EC level M (00), got ${ecIndicator.toString(2)}`)

  // 4. Verify Version Info (for V >= 7)
  if (version >= 7) {
    let ver1 = 0
    let ver2 = 0
    for (let i = 0; i < 18; i += 1) {
      const a = Math.floor(i / 3)
      const b = size - 11 + (i % 3)
      if (modules[b][a]) ver1 |= 1 << i
      if (modules[a][b]) ver2 |= 1 << i
    }
    assert(ver1 === ver2, "Version info copies must match")
    let verCheck = ver1
    for (let bit = 17; bit >= 12; bit -= 1) {
      if ((verCheck >>> bit) & 1) verCheck ^= 0x1f25 << (bit - 12)
    }
    assert(verCheck === 0 && (ver1 >>> 12) === version, `Version info BCH(18,6) invalid for V${version}`)
  }

  // 5. Verify Alignment Patterns & build function mask
  const alignTable: Record<number, number[]> = {
    1: [], 2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30], 6: [6, 34],
    7: [6, 22, 38], 8: [6, 24, 42], 9: [6, 26, 46], 10: [6, 28, 50], 11: [6, 30, 54], 12: [6, 32, 58],
  }
  const isFunc = Array.from({ length: size }, () => Array<boolean>(size).fill(false))
  for (let i = 0; i < size; i += 1) {
    isFunc[6][i] = true
    isFunc[i][6] = true
  }
  for (let r = 0; r <= 8; r += 1) for (let c = 0; c <= 8; c += 1) isFunc[r][c] = true
  for (let r = 0; r <= 8; r += 1) for (let c = size - 8; c < size; c += 1) isFunc[r][c] = true
  for (let r = size - 8; r < size; r += 1) for (let c = 0; c <= 8; c += 1) isFunc[r][c] = true
  if (version >= 7) {
    for (let a = 0; a < 6; a += 1) {
      for (let b = size - 11; b < size - 8; b += 1) {
        isFunc[a][b] = true
        isFunc[b][a] = true
      }
    }
  }
  for (const ar of alignTable[version]) {
    for (const ac of alignTable[version]) {
      if ((ar <= 8 && ac <= 8) || (ar <= 8 && ac >= size - 8) || (ar >= size - 8 && ac <= 8)) continue
      for (let dr = -2; dr <= 2; dr += 1) {
        for (let dc = -2; dc <= 2; dc += 1) {
          const expectedDark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1
          assert(modules[ar + dr][ac + dc] === expectedDark, `Alignment pattern mismatch at (${ar + dr}, ${ac + dc})`)
          isFunc[ar + dr][ac + dc] = true
        }
      }
    }
  }

  // 6. Zigzag read & unmask data+EC bits
  const flip = (r: number, c: number) => {
    switch (maskPattern) {
      case 0: return (r + c) % 2 === 0
      case 1: return r % 2 === 0
      case 2: return c % 3 === 0
      case 3: return (r + c) % 3 === 0
      case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0
      case 5: return ((r * c) % 2) + ((r * c) % 3) === 0
      case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0
      case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0
      default: return false
    }
  }
  const bits: number[] = []
  let upward = true
  for (let rightCol = size - 1; rightCol >= 1; rightCol -= 2) {
    if (rightCol === 6) rightCol = 5
    for (let step = 0; step < size; step += 1) {
      const r = upward ? size - 1 - step : step
      for (let off = 0; off < 2; off += 1) {
        const c = rightCol - off
        if (!isFunc[r][c]) {
          const bit = modules[r][c] !== flip(r, c)
          bits.push(bit ? 1 : 0)
        }
      }
    }
    upward = !upward
  }

  const codewords: number[] = []
  for (let i = 0; i + 7 < bits.length; i += 8) {
    let b = 0
    for (let k = 0; k < 8; k += 1) b = (b << 1) | bits[i + k]
    codewords.push(b)
  }

  // 7. De-interleave & verify Reed-Solomon syndromes over GF(2^8) (0x11d)
  const blockTableM: Record<number, { ec: number; g1: [number, number]; g2: [number, number] }> = {
    1: { ec: 10, g1: [1, 16], g2: [0, 0] },
    2: { ec: 16, g1: [1, 28], g2: [0, 0] },
    3: { ec: 26, g1: [1, 44], g2: [0, 0] },
    4: { ec: 18, g1: [2, 32], g2: [0, 0] },
    5: { ec: 24, g1: [2, 43], g2: [0, 0] },
    6: { ec: 16, g1: [4, 27], g2: [0, 0] },
    7: { ec: 18, g1: [4, 31], g2: [0, 0] },
    8: { ec: 22, g1: [2, 38], g2: [2, 39] },
    9: { ec: 22, g1: [3, 36], g2: [2, 37] },
    10: { ec: 26, g1: [4, 43], g2: [1, 44] },
    11: { ec: 30, g1: [1, 50], g2: [4, 51] },
    12: { ec: 22, g1: [6, 36], g2: [2, 37] },
  }
  const spec = blockTableM[version]
  const totalBlocks = spec.g1[0] + spec.g2[0]
  const dataBlocks: number[][] = []
  for (let i = 0; i < spec.g1[0]; i += 1) dataBlocks.push(new Array<number>(spec.g1[1]))
  for (let i = 0; i < spec.g2[0]; i += 1) dataBlocks.push(new Array<number>(spec.g2[1]))
  const ecBlocks: number[][] = Array.from({ length: totalBlocks }, () => new Array<number>(spec.ec))

  let cwIdx = 0
  const maxData = Math.max(spec.g1[1], spec.g2[1])
  for (let pos = 0; pos < maxData; pos += 1) {
    for (let blk = 0; blk < totalBlocks; blk += 1) {
      if (pos < dataBlocks[blk].length) dataBlocks[blk][pos] = codewords[cwIdx++]
    }
  }
  for (let pos = 0; pos < spec.ec; pos += 1) {
    for (let blk = 0; blk < totalBlocks; blk += 1) {
      ecBlocks[blk][pos] = codewords[cwIdx++]
    }
  }

  // GF(2^8) syndrome evaluation for every block
  const exp = new Uint8Array(512)
  const log = new Uint8Array(256)
  let val = 1
  for (let i = 0; i < 255; i += 1) {
    exp[i] = val
    log[val] = i
    val <<= 1
    if (val & 0x100) val ^= 0x11d
  }
  for (let i = 255; i < 512; i += 1) exp[i] = exp[i - 255]
  const mul = (a: number, b: number) => (a === 0 || b === 0 ? 0 : exp[log[a] + log[b]])

  for (let blk = 0; blk < totalBlocks; blk += 1) {
    const fullBlock = [...dataBlocks[blk], ...ecBlocks[blk]]
    for (let root = 0; root < spec.ec; root += 1) {
      const alpha = exp[root]
      let evalRes = 0
      for (const coeff of fullBlock) {
        evalRes = mul(evalRes, alpha) ^ coeff
      }
      assert(evalRes === 0, `Reed-Solomon syndrome non-zero for V${version} block ${blk} root ${root}`)
    }
  }

  // 8. Decode Byte Mode payload
  const dataBits: number[] = []
  for (const blk of dataBlocks) {
    for (const byte of blk) {
      for (let b = 7; b >= 0; b -= 1) dataBits.push((byte >>> b) & 1)
    }
  }
  let bitPos = 0
  const readBits = (n: number) => {
    let out = 0
    for (let i = 0; i < n; i += 1) out = (out << 1) | dataBits[bitPos++]
    return out
  }
  const mode = readBits(4)
  assert(mode === 0b0100, `Expected Byte Mode (0100), got ${mode.toString(2)}`)
  const byteLen = readBits(version <= 9 ? 8 : 16)
  const outBytes = new Uint8Array(byteLen)
  for (let i = 0; i < byteLen; i += 1) {
    outBytes[i] = readBits(8)
  }
  return new TextDecoder().decode(outBytes)
}

// ===== Memory v2 Governance, Review Fix, directApply, injectedMemories & analysis_jobs =====

// 1. Dead code MemoryPanel.tsx deleted and unreferenced
assert(!existsSync(join(workspaceRoot, "src", "features", "memory", "MemoryPanel.tsx")), "MemoryPanel.tsx must be deleted")
assert(
  !aiMemory.includes("MemoryPanel")
    && !overview.includes("MemoryPanel")
    && !workspaceShell.includes("MemoryPanel"),
  "MemoryPanel must have zero remaining references in Workspace",
)

// 2. AiMemoryPage 6-tab structure, server-side search, state filter, +新增, pagination, zero native dialogs
assert(
  aiMemory.includes('["profile", "画像"]')
    && aiMemory.includes('["topics", "主题"]')
    && aiMemory.includes('["timeline", "时间线"]')
    && aiMemory.includes('["proposals", "待审核"]')
    && aiMemory.includes('["history", "已审历史"]')
    && aiMemory.includes('["focus", "短期专注"]')
    && aiMemory.includes("<WorkingStatePage embedded />")
    && aiMemory.includes("searchMemory(")
    && !/window\.(confirm|alert|prompt)\(/.test(aiMemory),
  "AiMemoryPage must expose 6 governance tabs (including embedded focus), server-side search, and zero native dialogs",
)
assert(
  QUICK_PROPOSAL_REASONS.join(",") === "符合事实,临时情绪,不准确",
  "Quick proposal reason pills must match 符合事实 / 临时情绪 / 不准确",
)

// 3. memoryApi JSON value formatting, parsing, pinned 0|1, paging total, server search, create/edit/pin/state
assert(isMemoryPinned(1) && isMemoryPinned(true) && !isMemoryPinned(0) && !isMemoryPinned(false), "isMemoryPinned must handle 0|1 and boolean")
assert(formatMemoryJsonValue(JSON.stringify("结论先行")) === "结论先行", "formatMemoryJsonValue must decode JSON string")
assert(formatMemoryJsonValue(JSON.stringify(["结论先行", "少废话"])) === "结论先行 · 少废话", "formatMemoryJsonValue must format JSON string arrays cleanly")
assert(formatMemoryValueForEdit(JSON.stringify("结论先行")) === "结论先行", "formatMemoryValueForEdit must unwrap plain JSON string for inline editing")
assert(parseMemoryValueInput("结论先行") === "结论先行", "parseMemoryValueInput must keep plain text as string")
assert(
  Array.isArray(parseMemoryValueInput('["结论先行","短句"]'))
    && (parseMemoryValueInput('["结论先行","短句"]') as string[]).length === 2,
  "parseMemoryValueInput must parse valid JSON arrays",
)

const memProfilePage = await listMemoryProfile({
  state: "all",
  limit: 20,
  offset: 20,
  fetcher: async <T,>(path: string): Promise<T> => {
    assert(path === "/api/memory/profile?state=all&limit=20&offset=20", `Unexpected profile path: ${path}`)
    return {
      items: [
        {
          id: "f1",
          key: "work_style",
          value: JSON.stringify(["结论先行"]),
          confidence: 0.92,
          pinned: 1,
          manual: 1,
          memory_tier: "profile",
          source_event_id: "e1",
          updated_at: "2026-12-19 08:00:00",
          state: "active",
          state_event_id: null,
          state_reason: null,
          reference_count: 4,
          last_referenced_at: "2026-12-19 09:00:00",
        },
      ],
      total: 42,
      limit: 20,
      offset: 20,
    } as T
  },
})
assert(
  memProfilePage.total === 42
    && memProfilePage.offset === 20
    && memProfilePage.items[0]?.pinned === 1
    && memProfilePage.items[0]?.value === '["结论先行"]'
    && memProfilePage.items[0]?.reference_count === 4,
  "listMemoryProfile must preserve real total, pagination, pinned 0|1, and JSON string value",
)

const memTopicsPage = await listMemoryTopics({
  state: "active",
  limit: 10,
  offset: 0,
  fetcher: async <T,>(path: string): Promise<T> => {
    assert(path === "/api/memory/topics?state=active&limit=10&offset=0", `Unexpected topics path: ${path}`)
    return {
      items: [
        { id: "t1", name: "论文", summary: "先列提纲", message_count: 5, visibility: "user", pinned: 1, source_event_id: "e2", last_active_at: "2026-12-19 08:00:00", state: "active", state_event_id: null, state_reason: null, reference_count: 2, last_referenced_at: null },
      ],
      total: 15,
      limit: 10,
      offset: 0,
    } as T
  },
})
assert(memTopicsPage.total === 15 && memTopicsPage.items[0]?.pinned === 1, "listMemoryTopics must preserve real total and pinned 0|1")

const memTimelinePage = await listMemoryTimeline({
  state: "archived",
  limit: 10,
  offset: 0,
  fetcher: async <T,>(path: string): Promise<T> => {
    assert(path === "/api/memory/timeline?state=archived&limit=10&offset=0", `Unexpected timeline path: ${path}`)
    return {
      items: [
        { id: "tl1", date: "2026-12-19", type: "milestone", summary: "完成初稿", source_event_id: "e3", pinned: 0, created_at: "2026-12-19 08:00:00", state: "archived", state_event_id: "e4", state_reason: "阶段结束", reference_count: 0, last_referenced_at: null },
      ],
      total: 3,
      limit: 10,
      offset: 0,
    } as T
  },
})
assert(memTimelinePage.total === 3 && memTimelinePage.items[0]?.state === "archived", "listMemoryTimeline must preserve state and real total")

const memSearchPage = await searchMemory({
  q: "论文",
  state: "all",
  limit: 20,
  offset: 0,
  fetcher: async <T,>(path: string): Promise<T> => {
    assert(path === "/api/memory/search?q=%E8%AE%BA%E6%96%87&state=all&limit=20&offset=0", `Unexpected search path: ${path}`)
    return {
      items: [
        { entityType: "topic", entityId: "t1", title: "论文", text: "先列提纲", sourceEventId: "e1", date: "2026-12-19 08:00:00", state: "active" },
      ],
      total: 7,
      limit: 20,
      offset: 0,
    } as T
  },
})
assert(memSearchPage.total === 7 && memSearchPage.items[0]?.entityType === "topic", "searchMemory must return server-side cross-tier hits and real total")

const memProposalsPage = await listMemoryProposals({
  status: "accepted",
  limit: 20,
  offset: 0,
  fetcher: async <T,>(path: string): Promise<T> => {
    assert(path === "/api/memory/proposals?status=accepted&limit=20&offset=0", `Unexpected proposals path: ${path}`)
    return {
      items: [
        { id: "p1", proposal_type: "profile", proposal_key: "work_style", proposed_value: '"结论先行"', confidence: 0.88, status: "accepted", source_event_id: "e1", source_text: "记住偏好：结论先行", conflict_reason: null, previous_value: null, previous_source_event_id: null, review_event_id: "r1", review_reason: "符合事实", created_at: "2026-12-19 08:00:00", reviewed_at: "2026-12-19 08:10:00" },
      ],
      total: 9,
      limit: 20,
      offset: 0,
    } as T
  },
})
assert(memProposalsPage.total === 9 && memProposalsPage.items[0]?.status === "accepted" && memProposalsPage.items[0]?.review_reason === "符合事实", "listMemoryProposals must support reviewed history pagination with real total")

const mutationLog: Array<{ path: string; body: Record<string, unknown> }> = []
const recordMutator = async <T,>(path: string, body: unknown): Promise<T> => {
  mutationLog.push({ path, body: body as Record<string, unknown> })
  return { eventId: "ev-ok", profile: null, topic: null, timeline: null, proposal: null } as T
}
await createMemoryProfile({ key: "work_style", value: ["结论先行"], pinned: true, reason: "   " }, { mutator: recordMutator })
await correctMemoryProfile({ key: "work_style", value: "简明", pinned: false, reason: "纠错" }, { mutator: recordMutator })
await pinMemoryProfile({ key: "work_style", pinned: true }, { mutator: recordMutator })
await saveMemoryTopic({ name: "论文", summary: "先列提纲", pinned: true }, { mutator: recordMutator })
await pinMemoryTopic({ id: "t1", pinned: false }, { mutator: recordMutator })
await createMemoryTimeline({ date: "2026-12-19", type: "milestone", summary: "完成初稿" }, { mutator: recordMutator })
await changeMemoryState("profile", { id: "f1", state: "archived", reason: "已过时" }, { mutator: recordMutator })
await changeMemoryState("topics", { id: "t1", state: "suppressed", reason: "不准确" }, { mutator: recordMutator })
await changeMemoryState("timeline", { id: "tl1", state: "active", reason: "重新启用" }, { mutator: recordMutator })
await reviewMemoryProposal("p1", { decision: "accept", key: "work_style_v2", proposedValue: ["先写结论"] }, { mutator: recordMutator })
await reviewMemoryProposal("p2", { decision: "reject", key: "ignored", proposedValue: "ignored" }, { mutator: recordMutator })

assert(
  mutationLog[0]?.path === "/api/memory/profile"
    && mutationLog[0]?.body.pinned === true
    && !("reason" in mutationLog[0]!.body),
  "createMemoryProfile must send boolean pinned and omit blank reason",
)
assert(
  mutationLog[1]?.path === "/api/memory/profile/corrections"
    && mutationLog[1]?.body.reason === "纠错",
  "correctMemoryProfile must post to /api/memory/profile/corrections",
)
assert(mutationLog[2]?.path === "/api/memory/profile/pin" && mutationLog[2]?.body.pinned === true, "pinMemoryProfile must send { key, pinned }")
assert(mutationLog[3]?.path === "/api/memory/topics" && mutationLog[4]?.path === "/api/memory/topics/pin" && !("name" in mutationLog[4]!.body), "Topic save/pin must obey strictObject id-xor-name contract")
assert(mutationLog[5]?.path === "/api/memory/timeline" && mutationLog[5]?.body.type === "milestone", "createMemoryTimeline must post to /api/memory/timeline")
assert(
  mutationLog[6]?.path === "/api/memory/profile/state"
    && mutationLog[7]?.path === "/api/memory/topics/state"
    && mutationLog[8]?.path === "/api/memory/timeline/state",
  "changeMemoryState must support profile, topics, and timeline state governance endpoints",
)
assert(
  mutationLog[9]?.path === "/api/memory/proposals/p1/review"
    && mutationLog[9]?.body.decision === "accept"
    && mutationLog[9]?.body.key === "work_style_v2"
    && Array.isArray(mutationLog[9]?.body.proposedValue)
    && !("reason" in mutationLog[9]!.body),
  "reviewMemoryProposal accept must forward inline revised key/proposedValue and allow omitted reason",
)
assert(
  mutationLog[10]?.path === "/api/memory/proposals/p2/review"
    && mutationLog[10]?.body.decision === "reject"
    && !("key" in mutationLog[10]!.body)
    && !("proposedValue" in mutationLog[10]!.body)
    && !("reason" in mutationLog[10]!.body),
  "reviewMemoryProposal reject must omit revised fields and blank reason",
)

// 4. ChatActionCards directApply (memoryProposal only)
const memActionItem = normalizedActions[3]!
const todoActionItem = normalizedActions[0]!
assert(
  JSON.stringify(buildConfirmChatActionPayload(memActionItem, "req-1", true)) === JSON.stringify({ requestId: "req-1", directApply: true })
    && JSON.stringify(buildConfirmChatActionPayload(memActionItem, "req-2", false)) === JSON.stringify({ requestId: "req-2", directApply: false })
    && JSON.stringify(buildConfirmChatActionPayload(todoActionItem, "req-3", true)) === JSON.stringify({ requestId: "req-3" }),
  "buildConfirmChatActionPayload must attach directApply only for memoryProposal and never for todo/calendar",
)
let capturedConfirmBody: Record<string, unknown> | null = null
const directConfirmRes = await confirmChatAction(memActionItem, "req-direct", {
  directApply: true,
  mutator: async <T,>(_path: string, body: unknown): Promise<T> => {
    capturedConfirmBody = body as Record<string, unknown>
    return { eventId: "c2", kind: "memoryProposal", targetId: "f1", duplicate: false, directApply: true } as T
  },
})
assert(
  capturedConfirmBody?.requestId === "req-direct"
    && capturedConfirmBody?.directApply === true
    && directConfirmRes.directApply === true,
  "confirmChatAction must support directApply: true for memoryProposal",
)
assert(
  chatActionCardsSource.includes("直接记住")
    && chatActionCardsSource.includes("加入待审")
    && chatActionCardsSource.includes("已记住")
    && chatActionCardsSource.includes("已加入待审"),
  "ChatActionCards must render 直接记住 / 加入待审 buttons and 已记住 / 已加入待审 receipts for memoryProposal",
)

// 5. chatSyncApi injectedMemories normalization & InjectedMemoriesBadge integration
const normalizedRefs = normalizeInjectedMemories([
  { tier: "profile", id: "f1", label: "work_style" },
  { tier: "profile", id: "f1", label: "duplicate" },
  { tier: "topic", id: "t1", label: "论文" },
  { tier: "timeline", id: "tl1", label: "完成初稿" },
  { tier: "unknown", id: "x1", label: "drop" },
  { tier: "topic", id: "", label: "drop" },
])
assert(
  normalizedRefs.length === 3
    && normalizedRefs[0]?.tier === "profile"
    && normalizedRefs[1]?.tier === "topic"
    && normalizedRefs[2]?.tier === "timeline",
  "normalizeInjectedMemories must keep valid deduplicated profile/topic/timeline references",
)
const turnWithRefs = normalizeSyncedTurn({
  jobId: "j-mem-1",
  sourceEventId: "u-mem-1",
  replyEventId: "r-mem-1",
  syncSeq: 99,
  createdAt: "2026-12-19T08:00:00.000Z",
  updatedAt: "2026-12-19T08:00:01.000Z",
  conversationId: "personal:main",
  status: "succeeded",
  origin: { channel: "web", label: "Workspace" },
  userText: "帮我整理周报",
  replyText: "好的，按结论先行整理。",
  actions: [
    { actionId: "a-mem-done", kind: "memoryProposal", status: "confirmed", draft: { key: "work_style", proposedValue: "结论先行" }, canConfirm: false, canDismiss: false, result: { kind: "memoryProposal", targetId: "f1", directApply: true } },
  ],
  injectedMemories: [
    { tier: "profile", id: "f1", label: "work_style" },
    { tier: "topic", id: "t1", label: "论文" },
  ],
})
assert(
  turnWithRefs !== null
    && turnWithRefs.injectedMemories?.length === 2
    && turnWithRefs.actions[0]?.result?.directApply === true,
  "normalizeSyncedTurn must preserve injectedMemories and action.result.directApply",
)
const msgsWithRefs = turnsToChatMessages([turnWithRefs!])
assert(
  msgsWithRefs[1]?.injectedMemories?.length === 2,
  "turnsToChatMessages must pass injectedMemories to assistant messages",
)
const injectedBadgeSource = readFileSync(join(workspaceRoot, "src", "features", "chat", "InjectedMemoriesBadge.tsx"), "utf-8")
assert(
  injectedBadgeSource.includes("if (!memories || memories.length === 0) return null")
    && injectedBadgeSource.includes("本次引用 {memories.length}")
    && todayAgentCanvas.includes("<InjectedMemoriesBadge")
    && aiChat.includes("<InjectedMemoriesBadge")
    && chatDock.includes("<InjectedMemoriesBadge"),
  "InjectedMemoriesBadge must take zero space when empty and be mounted in TodayAgentCanvas, AiChatPage, and ChatDock",
)

// 6. /ai/review real confidence & sourceText + optional reason
const reviewWithRealConf = normalizeDailyReviewResponse({
  date: "2026-12-19",
  timeZone: "Asia/Shanghai",
  captures: { items: [], total: 0, limit: 20, offset: 0 },
  dailySummary: null,
  pendingProposals: {
    items: [
      { id: "p1", sourceEventId: "e1", key: "work_style", proposedValue: "先写结论", confidence: 0.72, sourceText: "记住偏好：先写结论", createdAt: "2026-12-19 08:00:00" },
    ],
    total: 1,
    limit: 20,
    offset: 0,
  },
}, "2026-12-19")
assert(
  reviewWithRealConf.pendingProposals.items[0]?.confidence === 0.72
    && reviewWithRealConf.pendingProposals.items[0]?.source_text === "记住偏好：先写结论"
    && reviewWithRealConf.pendingProposals.items[0]?.proposed_value === "先写结论",
  "normalizeDailyReviewResponse must preserve real confidence, sourceText, and decoded proposedValue",
)

// 7. /system Web-only analysis_jobs failed list & retry + desktop skip
const normalizedAnalysisJobs = normalizeFailedAnalysisJobs({
  items: [
    { id: "aj-1", sourceEventId: "ev-cap-1", status: "failed", attemptCount: 3, errorCode: "analysis_error", retryEventId: null, createdAt: "2026-12-19T08:00:00.000Z", startedAt: null, finishedAt: null, updatedAt: "2026-12-19T08:01:00.000Z" },
    { id: "aj-2", sourceEventId: "ev-cap-2", status: "failed", attemptCount: 1, errorCode: "interrupted", retryEventId: null, createdAt: "2026-12-19T08:02:00.000Z", startedAt: null, finishedAt: null, updatedAt: "2026-12-19T08:03:00.000Z" },
  ],
})
assert(
  normalizedAnalysisJobs.length === 2
    && formatAnalysisJobErrorCode("analysis_error") === "分析模型调用失败"
    && formatAnalysisJobErrorCode("memory_error") === "记忆投影写入失败"
    && formatAnalysisJobErrorCode("interrupted") === "任务执行中断",
  "normalizeFailedAnalysisJobs and formatAnalysisJobErrorCode must normalize failed analysis jobs cleanly",
)
const sysWithAnalysis = normalizeSystemStatus({
  apiBaseUrl: "http://127.0.0.1:3001",
  workspaceUrl: "http://127.0.0.1:5173",
  statusPayload: null,
  readyPayload: null,
  healthPayload: { status: "ok" },
  failedJobs: [],
  failedAnalysisJobs: normalizedAnalysisJobs,
})
assert(sysWithAnalysis.failedAnalysisJobs.length === 2, "normalizeSystemStatus must preserve failedAnalysisJobs")
assert(
  systemPage.includes("/api/analysis-jobs?status=failed&limit=20&offset=0")
    && systemPage.includes("/api/analysis-jobs/${encodeURIComponent(id)}/retry")
    && /desktop\s+\?\s+Promise\.resolve<\{ items\?: FailedAnalysisJob\[\] \}>\(\{ items: \[\] \}\)/.test(systemPage)
    && systemPage.includes("!isDesktop && (snapshot.failedAnalysisJobs.length > 0 || analysisRetryError)"),
  "SystemWorkspacePage must fetch & retry /api/analysis-jobs in Web mode and skip/hide in desktop mode",
)

// ===== Item 79: Auto-Applied Chat Todos, One-Click Undo & Desktop Origin Badge =====

// 1. Normalization of autoApplied / canUndo / undone / result.autoApplied
const normalizedAutoTodoActions = normalizeChatActions([
  {
    actionId: "act-auto-1",
    sourceEventId: "ev-auto-1",
    kind: "todo",
    draft: { title: "明天提交周报", dueDate: "2026-12-21" },
    status: "confirmed",
    autoApplied: true,
    canUndo: true,
    canConfirm: false,
    canDismiss: false,
    confirmedAt: "2026-12-20T09:00:00.000Z",
    result: { kind: "todo", targetId: "todo-auto-1", autoApplied: true },
  },
  {
    actionId: "act-auto-other-device",
    sourceEventId: "ev-auto-2",
    kind: "todo",
    draft: { title: "手机端自动加的待办" },
    status: "confirmed",
    autoApplied: true,
    canUndo: false,
    canConfirm: false,
    canDismiss: false,
    confirmedAt: "2026-12-20T09:01:00.000Z",
    result: { kind: "todo", targetId: "todo-auto-2", autoApplied: true },
  },
  {
    actionId: "act-manual-confirmed",
    sourceEventId: "ev-manual-1",
    kind: "todo",
    draft: { title: "手动确认的待办" },
    status: "confirmed",
    canUndo: true,
    canConfirm: false,
    canDismiss: false,
    confirmedAt: "2026-12-20T09:02:00.000Z",
    result: { kind: "todo", targetId: "todo-manual-1" },
  },
  {
    actionId: "act-undone-1",
    sourceEventId: "ev-auto-3",
    kind: "todo",
    draft: { title: "已撤销的待办" },
    status: "dismissed",
    undone: true,
    autoApplied: true,
    canUndo: false,
    canConfirm: false,
    canDismiss: false,
    dismissedAt: "2026-12-20T09:03:00.000Z",
  },
  {
    actionId: "act-dismissed-normal",
    sourceEventId: "ev-dismiss-1",
    kind: "todo",
    draft: { title: "普通忽略的待办" },
    status: "dismissed",
    canConfirm: false,
    canDismiss: false,
    dismissedAt: "2026-12-20T09:04:00.000Z",
  },
  {
    actionId: "act-expired-1",
    sourceEventId: "ev-exp-1",
    kind: "todo",
    draft: { title: "已过期的待办" },
    status: "expired",
    canConfirm: false,
    canDismiss: false,
  },
  {
    actionId: "act-pending-owner",
    sourceEventId: "ev-pend-1",
    kind: "todo",
    draft: { title: "待确认待办" },
    status: "pending",
    canConfirm: true,
    canDismiss: true,
  },
  {
    actionId: "act-pending-readonly",
    sourceEventId: "ev-pend-2",
    kind: "todo",
    draft: { title: "他端待确认待办" },
    status: "pending",
    canConfirm: false,
    canDismiss: false,
  },
])
assert(
  normalizedAutoTodoActions.length === 8
    && normalizedAutoTodoActions[0]?.autoApplied === true
    && normalizedAutoTodoActions[0]?.canUndo === true
    && normalizedAutoTodoActions[0]?.result?.autoApplied === true
    && normalizedAutoTodoActions[1]?.canUndo === false
    && normalizedAutoTodoActions[2]?.autoApplied === undefined
    && normalizedAutoTodoActions[2]?.canUndo === true
    && normalizedAutoTodoActions[3]?.status === "dismissed"
    && normalizedAutoTodoActions[3]?.undone === true
    && normalizedAutoTodoActions[3]?.canUndo === false
    && normalizedAutoTodoActions[4]?.undone === undefined,
  "normalizeChatActions must preserve autoApplied, canUndo, undone, and result.autoApplied accurately",
)

// 2. Strict display state priority for todo vs unchanged calendar/memoryProposal
const displayAutoOwner = resolveChatActionDisplayState(normalizedAutoTodoActions[0]!)
const displayAutoOther = resolveChatActionDisplayState(normalizedAutoTodoActions[1]!)
const displayManualUndoable = resolveChatActionDisplayState(normalizedAutoTodoActions[2]!)
const displayUndone = resolveChatActionDisplayState(normalizedAutoTodoActions[3]!)
const displayLocalUndoneTransient = resolveChatActionDisplayState(normalizedAutoTodoActions[0]!, {
  status: "undone",
  operation: "undo",
})
const displayDismissedNormal = resolveChatActionDisplayState(normalizedAutoTodoActions[4]!)
const displayExpired = resolveChatActionDisplayState(normalizedAutoTodoActions[5]!)
const displayPendingOwner = resolveChatActionDisplayState(normalizedAutoTodoActions[6]!)
const displayPendingReadonly = resolveChatActionDisplayState(normalizedAutoTodoActions[7]!)

assert(
  displayUndone.mode === "undone"
    && displayUndone.statusLabel === "已撤销"
    && !displayUndone.showUndoButton
    && displayLocalUndoneTransient.mode === "undone"
    && displayLocalUndoneTransient.statusLabel === "已撤销"
    && !displayLocalUndoneTransient.showUndoButton,
  "Priority 1: undone === true or local undone transient must render 已撤销 with no undo button",
)
assert(
  displayAutoOwner.mode === "auto_applied"
    && displayAutoOwner.statusLabel === "已加入待办"
    && displayAutoOwner.showUndoButton === true
    && displayAutoOther.mode === "auto_applied"
    && displayAutoOther.statusLabel === "已加入待办"
    && displayAutoOther.showUndoButton === false,
  "Priority 2: autoApplied confirmed todo must render 已加入待办 and expose 撤销 only when canUndo === true",
)
assert(
  displayManualUndoable.mode === "confirmed"
    && displayManualUndoable.statusLabel === "已添加"
    && displayManualUndoable.showUndoButton === true,
  "Priority 3: manually confirmed todo must render 已添加 and expose 撤销 when canUndo === true",
)
assert(
  displayPendingOwner.mode === "pending"
    && displayPendingOwner.statusLabel === null
    && displayPendingReadonly.mode === "readonly_pending"
    && displayPendingReadonly.statusLabel === "待原设备确认",
  "Priority 4: pending todo must keep confirm/dismiss or readonly 待原设备确认",
)
assert(
  displayDismissedNormal.mode === "dismissed"
    && displayDismissedNormal.statusLabel === "已忽略"
    && displayExpired.mode === "expired"
    && displayExpired.statusLabel === "已过期",
  "Priority 5: normal dismissed todo (undone !== true) must render 已忽略 and expired must render 已过期",
)

const calendarConfirmedDisplay = resolveChatActionDisplayState({
  ...normalizedActions[1]!,
  status: "confirmed",
  canConfirm: false,
  canDismiss: false,
  canUndo: true,
  autoApplied: true,
  undone: true,
})
const memoryConfirmedDirectDisplay = resolveChatActionDisplayState({
  ...normalizedActions[3]!,
  status: "confirmed",
  canConfirm: false,
  canDismiss: false,
  canUndo: true,
  result: { kind: "memoryProposal", targetId: "m-1", directApply: true },
})
assert(
  calendarConfirmedDisplay.mode === "confirmed"
    && calendarConfirmedDisplay.statusLabel === "已添加"
    && !calendarConfirmedDisplay.showUndoButton
    && memoryConfirmedDirectDisplay.mode === "confirmed"
    && memoryConfirmedDirectDisplay.statusLabel === "已记住"
    && !memoryConfirmedDirectDisplay.showUndoButton,
  "calendar and memoryProposal cards must keep existing rendering without auto-todo/undo overrides",
)

// 3. undoChatAction path, strict { requestId } body, desktop 1:1 mapping, requestId retry reuse & 409 handling
let capturedUndoPath = ""
let capturedUndoBody: Record<string, unknown> | null = null
const undoRes = await undoChatAction("act-auto/1", "req-undo-1", {
  mutator: async <T,>(path: string, body: unknown): Promise<T> => {
    capturedUndoPath = path
    capturedUndoBody = body as Record<string, unknown>
    return {
      eventId: "ev-undo-1",
      kind: "todo",
      targetId: "todo-auto-1",
      duplicate: false,
      undone: true,
    } as T
  },
})
assert(
  capturedUndoPath === "/api/chat/actions/act-auto%2F1/undo"
    && JSON.stringify(capturedUndoBody) === JSON.stringify({ requestId: "req-undo-1" })
    && undoRes.eventId === "ev-undo-1"
    && undoRes.kind === "todo"
    && undoRes.targetId === "todo-auto-1"
    && undoRes.duplicate === false
    && undoRes.undone === true,
  "undoChatAction must POST strictly { requestId } to /api/chat/actions/:actionId/undo and parse response",
)

const mappedUndoDesktopReq = mapWorkspacePathToDesktopMobilePath(
  "POST",
  "/api/chat/actions/act-auto-1/undo",
  { requestId: "req-undo-desktop-1" },
)
assert(
  mappedUndoDesktopReq.method === "POST"
    && mappedUndoDesktopReq.path === "/api/mobile/v1/chat/actions/act-auto-1/undo"
    && JSON.stringify(mappedUndoDesktopReq.body) === JSON.stringify({ requestId: "req-undo-desktop-1" })
    && !isWebOnlyDesktopApiPath("/api/chat/actions/act-auto-1/undo"),
  "Desktop API proxy must map POST /api/chat/actions/:actionId/undo 1:1 to /api/mobile/v1/chat/actions/:actionId/undo",
)

const undoReqIdStore = new Map<string, string>()
const undoReqId1 = getOrCreateActionRequestId("act-auto-1", "undo", undoReqIdStore)
const undoReqIdRetry = getOrCreateActionRequestId("act-auto-1", "undo", undoReqIdStore)
const confirmReqIdSameAction = getOrCreateActionRequestId("act-auto-1", "confirm", undoReqIdStore)
assert(
  undoReqId1 === undoReqIdRetry && undoReqId1 !== confirmReqIdSameAction,
  "Undo retry must reuse the exact same requestId independently of confirm requestId",
)

const undoConflictErr = classifyChatActionError(new PersonaApiError("chat action conflict", 409), "undo")
const undoServerErr = classifyChatActionError(new PersonaApiError("unavailable", 503), "undo")
assert(
  undoConflictErr.status === "conflict"
    && undoConflictErr.message.includes("409")
    && undoConflictErr.message.includes("撤销")
    && undoServerErr.status === "error"
    && undoServerErr.message.includes("撤销"),
  "Undo 409 conflict and 5xx errors must return clear Chinese conflict/retry messages",
)

// sharedActionStateMap supports undoing & undone transient states across panels
setSharedChatActionState("act-shared-undo", { status: "undoing", operation: "undo", requestId: "req-u" })
assert(getSharedChatActionState("act-shared-undo")?.status === "undoing", "sharedActionStateMap must store undoing state")
setSharedChatActionState("act-shared-undo", { status: "undone", operation: "undo" })
assert(getSharedChatActionState("act-shared-undo")?.status === "undone", "sharedActionStateMap must store undone state")
setSharedChatActionState("act-shared-undo", null)

// Auto-applied todo unseen detector triggers once per new autoApplied todo and ignores undone/seen items
const seenAutoTodos = new Set<string>()
const firstAutoBatch = collectUnseenAutoAppliedTodoActionIds(normalizedAutoTodoActions, seenAutoTodos)
const repeatAutoBatch = collectUnseenAutoAppliedTodoActionIds(normalizedAutoTodoActions, seenAutoTodos)
assert(
  firstAutoBatch.length === 2
    && firstAutoBatch.includes("act-auto-1")
    && firstAutoBatch.includes("act-auto-other-device")
    && !firstAutoBatch.includes("act-undone-1")
    && repeatAutoBatch.length === 0,
  "collectUnseenAutoAppliedTodoActionIds must emit each unseen active auto-applied todo once and skip undone/repeated items",
)
const seenUndoneTodos = new Set<string>()
const firstUndoneBatch = collectUnseenUndoneTodoActionIds(normalizedAutoTodoActions, seenUndoneTodos)
const repeatUndoneBatch = collectUnseenUndoneTodoActionIds(normalizedAutoTodoActions, seenUndoneTodos)
assert(
  firstUndoneBatch.length === 1 && firstUndoneBatch[0] === "act-undone-1" && repeatUndoneBatch.length === 0,
  "collectUnseenUndoneTodoActionIds must detect newly undone todos once",
)

const patchedUndoneTurns = patchTurnActionStatus(
  [
    {
      ...initialPage.turns[0]!,
      actions: [normalizedAutoTodoActions[0]!],
    },
  ],
  "act-auto-1",
  "dismissed",
  undefined,
  { undone: true, canUndo: false },
)
assert(
  patchedUndoneTurns[0]?.actions[0]?.status === "dismissed"
    && patchedUndoneTurns[0]?.actions[0]?.undone === true
    && patchedUndoneTurns[0]?.actions[0]?.canUndo === false,
  "patchTurnActionStatus must support marking an action undone and disabling canUndo",
)

// 4. Origin badge fix: Windows desktop -> 桌面, Android -> 手机, Web -> null, Telegram -> Telegram
assert(
  formatOriginBadge({ channel: "mobile", label: "Windows" }) === "桌面"
    && formatOriginBadge({ channel: "mobile", label: "windows" }) === "桌面"
    && formatOriginBadge({ channel: "mobile", label: "Windows Desktop" }) === "桌面"
    && formatOriginBadge({ channel: "mobile", label: "desktop" }) === "桌面"
    && formatOriginBadge({ channel: "mobile", label: "Android" }) === "手机"
    && formatOriginBadge({ channel: "mobile", label: "android" }) === "手机"
    && formatOriginBadge({ channel: "web", label: "Workspace" }) === null
    && formatOriginBadge({ channel: "telegram", label: "Telegram" }) === "Telegram",
  "formatOriginBadge must distinguish Windows/desktop (桌面) from Android (手机) under channel=mobile while preserving Web/Telegram",
)
const desktopOriginTurn = normalizeSyncedTurn({
  jobId: "job-win-1",
  sourceEventId: "ev-win-1",
  replyEventId: "rep-win-1",
  syncSeq: 50,
  createdAt: "2026-12-20T09:00:00.000Z",
  updatedAt: "2026-12-20T09:00:01.000Z",
  conversationId: "personal:main",
  status: "succeeded",
  origin: { channel: "mobile", label: "Windows", deviceId: "dev-win-1" },
  userText: "帮我加个待办：提交周报",
  replyText: "已为你加入待办。",
  actions: [
    {
      actionId: "act-win-1",
      kind: "todo",
      draft: { title: "提交周报" },
      status: "confirmed",
      autoApplied: true,
      canUndo: true,
      canConfirm: false,
      canDismiss: false,
      result: { kind: "todo", targetId: "todo-win-1", autoApplied: true },
    },
  ],
})
const desktopOriginMsgs = turnsToChatMessages(desktopOriginTurn ? [desktopOriginTurn] : [])
assert(
  desktopOriginMsgs.length === 2
    && desktopOriginMsgs[0]?.originBadge === "桌面"
    && desktopOriginMsgs[1]?.originBadge === "桌面"
    && desktopOriginMsgs[1]?.actions?.[0]?.autoApplied === true
    && desktopOriginMsgs[1]?.actions?.[0]?.canUndo === true,
  "turnsToChatMessages must render 桌面 origin badge and preserve autoApplied/canUndo action fields for Windows turns",
)

// 5. Source wiring & zero native modal dialogs (window.confirm / alert / prompt)
assert(
  chatActionsApiSource.includes("/api/chat/actions/${encodeURIComponent(actionId)}/undo")
    && chatActionCardsSource.includes("undoChatAction")
    && chatActionCardsSource.includes("已加入待办")
    && chatActionCardsSource.includes("已撤销")
    && chatActionCardsSource.includes("撤销")
    && workspaceChatProvider.includes("collectUnseenAutoAppliedTodoActionIds")
    && workspaceChatProvider.includes("notifyRuntimeWorkChanged()"),
  "ChatActionCards, chatActionsApi, and WorkspaceChatProvider must wire auto-todo refresh and one-click undo",
)
assert(
  !/window\.(?:confirm|alert|prompt)\s*\(/.test(chatActionCardsSource)
    && !/window\.(?:confirm|alert|prompt)\s*\(/.test(chatActionsApiSource)
    && !/window\.(?:confirm|alert|prompt)\s*\(/.test(workspaceChatProvider),
  "Auto-todo and undo flows must never invoke window.confirm, window.alert, or window.prompt",
)

// ===== Item 87: 2028 Study Plan Time-Boxed View, Calendar/Home Overlay & Review Integration =====

// 1. Route, desktop static export & pathname normalization
assert(
  existsSync(join(workspaceRoot, "app", "(modules)", "study", "page.tsx")),
  "Workspace must expose /study route under app/(modules)/study/page.tsx",
)
const exportDesktopScript = readFileSync(join(workspaceRoot, "scripts", "export-desktop-static.mjs"), "utf-8")
assert(
  exportDesktopScript.includes('join("study", "index.html")'),
  "export-desktop-static.mjs must verify study/index.html in REQUIRED_OUTPUT_FILES",
)
assert(
  normalizeWorkspacePathname("/study/") === "/study" && normalizeWorkspacePathname("/study") === "/study",
  "normalizeWorkspacePathname must normalize /study/ to /study",
)

// Sidebar placement: 考研 right below 日历
const calendarNavIdx = workspaceSidebar.indexOf('href: "/calendar"')
const studyNavIdx = workspaceSidebar.indexOf('href: "/study"')
const reviewNavIdx = workspaceSidebar.indexOf('href: "/ai/review"')
assert(
  calendarNavIdx > 0
    && studyNavIdx > calendarNavIdx
    && reviewNavIdx > studyNavIdx
    && workspaceSidebar.includes('label: "考研"'),
  "WorkspaceSidebar must expose 考研 (/study) immediately below 日历 (/calendar)",
)

// 2. Hard constraint: zero timetable import/create/edit/delete course UI & zero native dialogs
const studyApiSource = readFileSync(join(workspaceRoot, "src", "features", "study", "studyApi.ts"), "utf-8")
const studyPageSource = readFileSync(join(workspaceRoot, "src", "features", "study", "StudyWorkspacePage.tsx"), "utf-8")
const aiReviewStudySource = readFileSync(join(workspaceRoot, "src", "features", "ai-console", "AiReviewPage.tsx"), "utf-8")

const forbiddenTimetableImportPatterns = [
  "导入课表",
  "上传课表",
  "粘贴课表",
  "新建课程",
  "添加课程",
  "编辑课程",
  "删除课程",
  "/api/study/timetable",
]
for (const pattern of forbiddenTimetableImportPatterns) {
  assert(!studyPageSource.includes(pattern), `StudyWorkspacePage must NOT include timetable import/edit UI: ${pattern}`)
  assert(!studyApiSource.includes(pattern), `studyApi must NOT call or expose timetable import API: ${pattern}`)
  assert(!calendarWorkspace.includes(pattern), `CalendarWorkspace must NOT include timetable import/edit UI: ${pattern}`)
  assert(!overview.includes(pattern), `WorkspaceOverview must NOT include timetable import/edit UI: ${pattern}`)
}
assert(
  studyPageSource.includes("课表待写入") && studyPageSource.includes("课程"),
  "StudyWorkspacePage must display read-only 课程 badge and 课表待写入 empty hint",
)
for (const [label, src] of [
  ["StudyWorkspacePage.tsx", studyPageSource],
  ["studyApi.ts", studyApiSource],
  ["CalendarWorkspace.tsx", calendarWorkspace],
  ["WorkspaceOverview.tsx", overview],
  ["AiReviewPage.tsx", aiReviewStudySource],
] as const) {
  assert(
    !/window\.(?:confirm|alert|prompt)\s*\(/.test(src),
    `${label} must never invoke window.confirm, window.alert, or window.prompt`,
  )
}

// 3. Desktop 1:1 mapping for all /api/study/* routes via personaApi.ts
const studyDesktopRoutes: Array<[string, string, string]> = [
  ["GET", "/api/study/overview?date=2027-03-01&weekStart=2027-03-01", "/api/mobile/v1/study/overview"],
  ["GET", "/api/study/maimemo", "/api/mobile/v1/study/maimemo"],
  ["GET", "/api/study/maimemo?refresh=1", "/api/mobile/v1/study/maimemo"],
  ["PATCH", "/api/study/plan", "/api/mobile/v1/study/plan"],
  ["PATCH", "/api/study/subjects/s1", "/api/mobile/v1/study/subjects/s1"],
  ["GET", "/api/study/blocks?startDate=2027-03-01&endDate=2027-03-07", "/api/mobile/v1/study/blocks"],
  ["POST", "/api/study/blocks", "/api/mobile/v1/study/blocks"],
  ["PATCH", "/api/study/blocks/b1", "/api/mobile/v1/study/blocks/b1"],
  ["DELETE", "/api/study/blocks/b1", "/api/mobile/v1/study/blocks/b1"],
  ["POST", "/api/study/schedule/generate", "/api/mobile/v1/study/schedule/generate"],
]
for (const [method, webPath, expectedMobilePath] of studyDesktopRoutes) {
  const mapped = mapWorkspacePathToDesktopMobilePath(method, webPath)
  assert(
    mapped.method === method && mapped.path === expectedMobilePath && !isWebOnlyDesktopApiPath(webPath),
    `Desktop proxy must map ${method} ${webPath} 1:1 to ${expectedMobilePath}`,
  )
}
const mappedMaimemoRefresh = mapWorkspacePathToDesktopMobilePath("GET", "/api/study/maimemo?refresh=1")
const mappedMaimemoDefault = mapWorkspacePathToDesktopMobilePath("GET", "/api/study/maimemo")
assert(
  mappedMaimemoDefault.path === "/api/mobile/v1/study/maimemo"
    && mappedMaimemoDefault.query === undefined
    && mappedMaimemoRefresh.path === "/api/mobile/v1/study/maimemo"
    && mappedMaimemoRefresh.query?.refresh === "1",
  "Desktop proxy must map /api/study/maimemo and preserve ?refresh=1 query param verbatim",
)

// 4. Overview, blocks, dryRun preview & 409 conflict parsing
const normalizedOverview = normalizeStudyOverview({
  plan: {
    id: "p",
    title: "2028 考研",
    examYear: 2028,
    examDate: "2027-12-18",
    targetSchool: null,
    targetMajor: null,
    stage: "foundation",
    dailyTargetMinutes: 360,
    createdAt: "2027-03-01T00:00:00.000Z",
    updatedAt: "2027-03-01T00:00:00.000Z",
  },
  daysUntilExam: 292,
  subjects: [
    { id: "s1", planId: "p", key: "math1", name: "数学一", color: "#4A6349", weeklyTargetMinutes: 900, preferredSlot: "morning", unitLabel: "讲", totalUnits: 36, completedUnits: 2, currentFocus: "", sortOrder: 0, archived: false, updatedAt: "", weekScheduledMinutes: 120, weekDoneMinutes: 60, totalDoneMinutes: 180 },
    { id: "s2", planId: "p", key: "english1", name: "英语一", color: "#3F6F8C", weeklyTargetMinutes: 420, preferredSlot: "afternoon", unitLabel: "单元", totalUnits: 30, completedUnits: 1, currentFocus: "", sortOrder: 1, archived: false, updatedAt: "", weekScheduledMinutes: 60, weekDoneMinutes: 60, totalDoneMinutes: 60 },
    { id: "s3", planId: "p", key: "politics", name: "政治", color: "#A25E44", weeklyTargetMinutes: 240, preferredSlot: "evening", unitLabel: "章", totalUnits: 20, completedUnits: 0, currentFocus: "", sortOrder: 2, archived: false, updatedAt: "", weekScheduledMinutes: 0, weekDoneMinutes: 0, totalDoneMinutes: 0 },
    { id: "s4", planId: "p", key: "control_eng", name: "控制工程", color: "#6F5B8E", weeklyTargetMinutes: 720, preferredSlot: "afternoon", unitLabel: "章", totalUnits: 12, completedUnits: 0, currentFocus: "", sortOrder: 3, archived: false, updatedAt: "", weekScheduledMinutes: 90, weekDoneMinutes: 0, totalDoneMinutes: 0 },
  ],
  activeSemester: null,
  todayBlocks: [],
  todayCourses: [],
  weekSummary: { weekStart: "2027-03-01", weekEnd: "2027-03-07", scheduledBlocks: 3, doneBlocks: 2, scheduledMinutes: 270, doneMinutes: 120 },
  streakDays: 4,
})
assert(
  normalizedOverview !== null
    && normalizedOverview.daysUntilExam === 292
    && normalizedOverview.subjects.length === 4
    && normalizedOverview.plan.targetSchool === null
    && normalizedOverview.streakDays === 4
    && normalizedOverview.weekSummary.doneMinutes === 120,
  "normalizeStudyOverview must parse 2028 study plan overview cleanly",
)

const normalizedBlocksRange = normalizeStudyBlocksResponse({
  blocks: [
    { id: "b1", planId: "p", subjectId: "s1", title: "数学一", date: "2027-03-01", startsAt: "2027-03-01T08:00:00+08:00", endsAt: "2027-03-01T09:00:00+08:00", durationMinutes: 60, status: "scheduled", notes: "", source: "manual", completedAt: null, createdAt: "", updatedAt: "" },
  ],
  courses: [
    { occurrenceId: "demo:2027-03-01", courseId: "demo", name: "自动控制原理", teacher: "", location: "一教203", date: "2027-03-01", startsAt: "2027-03-01T10:00:00+08:00", endsAt: "2027-03-01T11:40:00+08:00", weekNumber: 1, overridden: false, color: "#4A6349" },
  ],
  freeSlots: [
    { date: "2027-03-01", startsAt: "2027-03-01T09:15:00+08:00", endsAt: "2027-03-01T10:00:00+08:00", durationMinutes: 45 },
  ],
})
assert(
  normalizedBlocksRange.blocks.length === 1
    && normalizedBlocksRange.courses.length === 1
    && normalizedBlocksRange.freeSlots.length === 1
    && normalizedBlocksRange.courses[0]?.occurrenceId === "demo:2027-03-01",
  "normalizeStudyBlocksResponse must parse blocks, read-only courses, and freeSlots",
)

let capturedGenerateBody: unknown = null
const dryRunRes = await generateStudySchedule(
  { startDate: "2027-03-01", endDate: "2027-03-01", dryRun: true, replaceAuto: true },
  {
    mutator: async <T,>(_path: string, body: unknown): Promise<T> => {
      capturedGenerateBody = body
      return {
        dryRun: true,
        replaceAuto: true,
        startDate: "2027-03-01",
        endDate: "2027-03-01",
        dayStart: "08:00",
        dayEnd: "22:30",
        replacedIds: ["b-old-auto"],
        blocks: [
          { id: null, planId: "p", subjectId: "s1", title: "数学一", date: "2027-03-01", startsAt: "2027-03-01T08:00:00+08:00", endsAt: "2027-03-01T09:30:00+08:00", durationMinutes: 90, status: "scheduled", notes: "", source: "auto", completedAt: null, createdAt: null, updatedAt: null },
        ],
        generatedMinutes: 90,
        weeks: [{ weekStart: "2027-03-01", bySubject: [{ subjectId: "s1", remainingMinutes: 810 }] }],
      } as T
    },
  },
)
assert(
  (capturedGenerateBody as { dryRun?: boolean; replaceAuto?: boolean })?.dryRun === true
    && (capturedGenerateBody as { replaceAuto?: boolean })?.replaceAuto === true
    && dryRunRes.dryRun === true
    && dryRunRes.replacedIds.length === 1
    && dryRunRes.blocks.length === 1
    && dryRunRes.blocks[0]?.id === null
    && dryRunRes.generatedMinutes === 90
    && normalizeStudyScheduleGenerateResponse(null).blocks.length === 0,
  "generateStudySchedule must preserve dryRun preview fields, replacedIds, and weekly remaining gaps",
)

const conflictError409 = new PersonaApiError("study block overlaps existing time", 409, {
  error: "study block overlaps existing time",
  conflicts: [
    { type: "course", id: "demo:2027-03-01", startsAt: "2027-03-01T10:00:00+08:00", endsAt: "2027-03-01T11:40:00+08:00" },
    { type: "calendar", id: "cal-1", startsAt: "2027-03-01T14:00:00+08:00", endsAt: "2027-03-01T15:00:00+08:00" },
    { type: "block", id: "b1", startsAt: "2027-03-01T08:00:00+08:00", endsAt: "2027-03-01T09:00:00+08:00" },
  ],
})
const extractedConflicts = extractStudyBlockConflicts(conflictError409)
const describedCourseConflict = describeStudyConflict(extractedConflicts[0]!, {
  courses: normalizedBlocksRange.courses,
  blocks: normalizedBlocksRange.blocks,
})
const describedBlockConflict = describeStudyConflict(extractedConflicts[2]!, {
  courses: normalizedBlocksRange.courses,
  blocks: normalizedBlocksRange.blocks,
})
assert(
  extractedConflicts.length === 3
    && describedCourseConflict.typeLabel === "课程"
    && describedCourseConflict.name === "自动控制原理"
    && describedBlockConflict.typeLabel === "学习块"
    && describedBlockConflict.name === "数学一"
    && extractStudyBlockConflicts(new PersonaApiError("not conflict", 400)).length === 0,
  "409 study block conflict extraction and contextual resolution must handle course/calendar/block accurately",
)
assert(
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00[+-]\d{2}:\d{2}$/.test(buildLocalRfc3339("2027-03-01", "08:30"))
    && getWeekStartMonday("2027-03-03") === "2027-03-01"
    && getWeekEndSunday("2027-03-03") === "2027-03-07"
    && formatStudyMinutes(90) === "1h30m"
    && formatIsoTimeHm("2027-03-01T08:30:00+08:00").length === 5,
  "Study date/time helpers must produce valid offset RFC3339 timestamps and Monday-Sunday week bounds",
)
assert(
  studyPageSource.includes("dryRun: true")
    && studyPageSource.includes("dryRun: false")
    && studyPageSource.includes("allowOverlap: true")
    && studyPageSource.includes("仍强制重叠写入")
    && studyPageSource.includes("确认排入"),
  "StudyWorkspacePage must wire dryRun preview -> confirm and 409 allowOverlap override",
)

// 5. Calendar overlay & Home right rail study strip wiring
assert(
  calendarWorkspace.includes("fetchStudyBlocks")
    && calendarWorkspace.includes("STUDY_DATA_CHANGED_EVENT")
    && calendarWorkspace.includes("agenda-study-course")
    && calendarWorkspace.includes("agenda-study-block")
    && calendarWorkspace.includes("patchStudyBlock")
    && calendarWorkspace.includes("deleteStudyBlock")
    && !calendarWorkspace.includes("createServerCalendarEvent(block"),
  "CalendarWorkspace must overlay read-only courses and interactive study blocks without duplicating into calendar_events",
)
assert(
  overview.includes("OverviewStudyStrip")
    && overview.includes('href="/study"')
    && overview.includes("STUDY_DATA_CHANGED_EVENT")
    && overview.includes("todayBlocks")
    && STUDY_DATA_CHANGED_EVENT === "persona-study-data-changed",
  "WorkspaceOverview must render compact collapsible 28 考研 strip linked to /study",
)

// 6. dailyReviewApi studySummary normalization & graceful degradation
const reviewWithStudy = normalizeDailyReviewResponse(
  {
    date: "2027-03-01",
    timeZone: "Asia/Shanghai",
    captures: { items: [], total: 0, limit: 20, offset: 0 },
    dailySummary: null,
    pendingProposals: { items: [], total: 0, limit: 20, offset: 0 },
    studySummary: {
      daysUntilExam: 292,
      stage: "reinforcement",
      scheduledBlocks: 3,
      doneBlocks: 2,
      doneMinutes: 150,
      targetMinutes: 360,
      bySubject: [
        { subjectId: "s1", name: "数学一", scheduledBlocks: 2, doneBlocks: 2, scheduledMinutes: 150, doneMinutes: 150 },
        { subjectId: "s2", name: "英语一", scheduledBlocks: 1, doneBlocks: 0, scheduledMinutes: 60, doneMinutes: 0 },
      ],
    },
  },
  "2027-03-01",
)
const reviewWithoutStudy = normalizeDailyReviewResponse(
  {
    date: "2027-03-01",
    timeZone: "Asia/Shanghai",
    captures: { items: [], total: 0, limit: 20, offset: 0 },
    dailySummary: null,
    pendingProposals: { items: [], total: 0, limit: 20, offset: 0 },
  },
  "2027-03-01",
)
assert(
  reviewWithStudy.studySummary !== null
    && reviewWithStudy.studySummary.daysUntilExam === 292
    && reviewWithStudy.studySummary.stage === "reinforcement"
    && reviewWithStudy.studySummary.doneBlocks === 2
    && reviewWithStudy.studySummary.doneMinutes === 150
    && reviewWithStudy.studySummary.bySubject.length === 2
    && reviewWithoutStudy.studySummary === null
    && normalizeDailyReviewStudySummary(null) === null
    && normalizeDailyReviewStudySummary({}) === null,
  "dailyReviewApi must normalize studySummary when present and degrade cleanly to null when omitted or empty",
)
assert(
  aiReviewStudySource.includes("review-study-strip")
    && aiReviewStudySource.includes("showStudySummary")
    && aiReviewStudySource.includes("STUDY_DATA_CHANGED_EVENT"),
  "AiReviewPage must render compact studySummary strip when present and hide cleanly when absent",
)

// ===== App Display Name Unification: Today (item 95) =====
const pwaMetadataSource = readFileSync(join(workspaceRoot, "src", "features", "pwa", "pwaMetadata.ts"), "utf-8")
const workspaceGroupLayout = readFileSync(join(workspaceRoot, "app", "(workspace)", "layout.tsx"), "utf-8")
const modulesGroupLayout = readFileSync(join(workspaceRoot, "app", "(modules)", "layout.tsx"), "utf-8")
const aiGroupLayout = readFileSync(join(workspaceRoot, "app", "(ai)", "layout.tsx"), "utf-8")
const offlinePageSource = readFileSync(join(workspaceRoot, "app", "(workspace)", "offline", "page.tsx"), "utf-8")
const systemRoutePageSource = readFileSync(join(workspaceRoot, "app", "(modules)", "system", "page.tsx"), "utf-8")
const desktopPairingHelpersSource = readFileSync(
  join(workspaceRoot, "src", "features", "workspace", "desktopPairingHelpers.ts"),
  "utf-8",
)

assert(
  manifestSource.includes('name: "Today 工作台"')
    && manifestSource.includes('short_name: "Today"')
    && manifestSource.includes("Today")
    && !/\btoday\b/.test(manifestSource),
  "app/manifest.ts must use 'Today' as user-facing PWA name/short_name without lowercase 'today'",
)
assert(
  pwaMetadataSource.includes('applicationName: "Today"')
    && pwaMetadataSource.includes('title: "Today"')
    && !/\btoday\b/.test(pwaMetadataSource),
  "pwaMetadata.ts must expose applicationName and appleWebApp.title as 'Today'",
)
assert(
  workspaceGroupLayout.includes('title: "Today 工作台"')
    && workspaceGroupLayout.includes("...pwaMetadata")
    && modulesGroupLayout.includes('default: "Today 工作台"')
    && modulesGroupLayout.includes('template: "%s | Today"')
    && modulesGroupLayout.includes("...pwaMetadata")
    && aiGroupLayout.includes('default: "AI 中心 | Today"')
    && aiGroupLayout.includes('template: "%s | Today AI"')
    && aiGroupLayout.includes("...pwaMetadata")
    && systemRoutePageSource.includes("Today 工作台"),
  "All route group layouts and metadata must use 'Today' as the user-facing app display name",
)
assert(
  offlinePageSource.includes("<p>Today</p>")
    && mobileWorkspaceNav.includes("<strong>Today</strong>")
    && workspaceSidebar.includes(">Today<"),
  "Offline page, MobileWorkspaceNav, and WorkspaceSidebar must consistently display 'Today'",
)
assert(
  formatReleaseAppName("today") === "Today"
    && formatReleaseAppName("Today") === "Today"
    && formatReleaseAppName("TODAY") === "Today"
    && formatReleaseAppName("") === "Today"
    && formatReleaseAppName(null) === "Today"
    && formatReleaseAppName(undefined) === "Today"
    && formatReleaseAppName("CustomApp") === "CustomApp"
    && clientDownloadsSource.includes("formatReleaseAppName(")
    && !clientDownloadsSource.includes(': "today"')
    && bothAvailable.android.available
    && bothAvailable.android.appName === "today"
    && formatReleaseAppName(bothAvailable.android.appName) === "Today",
  "ClientDownloadsSection must format Android/Windows card app name as 'Today' while keeping raw protocol appName='today' compatible",
)
assert(
  MOBILE_PAIRING_QR_SCHEME === "today://pair"
    && mobilePairingQrSource.includes('MOBILE_PAIRING_QR_SCHEME = "today://pair"')
    && desktopPairingHelpersSource.includes('startsWith("today://pair?")')
    && pairingGateSource.includes("today://pair"),
  "Pairing URI scheme must remain strictly lowercase 'today://pair' for backwards compatibility with existing QR codes and deep links",
)

// ===== Item 91: Chat Isolation, Immediate POST injectedMemories & 6-Tier Reference Badge =====

// 1. 6-tier injectedMemories whitelist parsing, deduplication & exact Chinese labels
assert(
  INJECTED_MEMORY_TIERS.length === 6
    && isInjectedMemoryTier("profile")
    && isInjectedMemoryTier("topic")
    && isInjectedMemoryTier("timeline")
    && isInjectedMemoryTier("conversation")
    && isInjectedMemoryTier("study")
    && isInjectedMemoryTier("workspace")
    && !isInjectedMemoryTier("daily_note")
    && !isInjectedMemoryTier("unknown")
    && !isInjectedMemoryTier(""),
  "INJECTED_MEMORY_TIERS must whitelist strictly the 6 supported tiers and reject unknown tiers",
)

const expectedTierLabels: Record<InjectedMemoryTier, string> = {
  profile: "画像",
  topic: "主题",
  timeline: "时间线",
  conversation: "对话",
  study: "考研",
  workspace: "工作台",
}
for (const tier of INJECTED_MEMORY_TIERS) {
  assert(
    injectedMemoryTierLabel(tier) === expectedTierLabels[tier],
    `injectedMemoryTierLabel(${tier}) must map to ${expectedTierLabels[tier]}`,
  )
}

const sixTierRefs = normalizeInjectedMemories([
  { tier: "profile", id: "p-1", label: "work_style" },
  { tier: "topic", id: "t-1", label: "自动化" },
  { tier: "timeline", id: "tl-1", label: "2026-12-20 milestone" },
  { tier: "conversation", id: "personal:11111111-2222-4333-8444-555555555555", label: "周报讨论" },
  { tier: "study", id: "study-plan", label: "28 考研进度" },
  { tier: "workspace", id: "todos", label: "今日待办" },
  { tier: "workspace", id: "todos", label: "duplicate should drop" },
  { tier: "daily_note", id: "dn-1", label: "invalid tier should drop" },
  { tier: "system", id: "sys-1", label: "invalid tier should drop" },
  { tier: "study", id: "", label: "missing id should drop" },
  { tier: "conversation", id: "personal:11111111-2222-4333-8444-555555555555", label: "  " },
])
assert(
  sixTierRefs.length === 6
    && sixTierRefs[0]?.tier === "profile"
    && sixTierRefs[1]?.tier === "topic"
    && sixTierRefs[2]?.tier === "timeline"
    && sixTierRefs[3]?.tier === "conversation"
    && sixTierRefs[4]?.tier === "study"
    && sixTierRefs[5]?.tier === "workspace"
    && normalizeInjectedMemories([]).length === 0
    && normalizeInjectedMemories(undefined).length === 0,
  "normalizeInjectedMemories must parse and deduplicate all 6 valid tiers while filtering unknown/malformed entries",
)

// 2. Badge toggle label ("本次引用 N"), zero-placeholder empty guard & 3 new Plan B pill styles
assert(
  injectedBadgeSource.includes("if (!memories || memories.length === 0) return null")
    && injectedBadgeSource.includes("本次引用 {memories.length}")
    && !injectedBadgeSource.includes("引用记忆 {memories.length}")
    && compactStyles.includes(".chat-injected-tier.tier-conversation")
    && compactStyles.includes(":root[data-theme=dark] .demo-shell .chat-injected-tier.tier-conversation")
    && compactStyles.includes(".chat-injected-tier.tier-study")
    && compactStyles.includes(":root[data-theme=dark] .demo-shell .chat-injected-tier.tier-study")
    && compactStyles.includes(".chat-injected-tier.tier-workspace")
    && compactStyles.includes(":root[data-theme=dark] .demo-shell .chat-injected-tier.tier-workspace"),
  "InjectedMemoriesBadge must display 本次引用 N, render null when empty, and define Plan B light/dark styles for conversation, study, and workspace tiers",
)

// 3. Immediate POST /api/chat (and desktop /api/mobile/v1/chat) top-level injectedMemories mounting
const isoConvId = "personal:fcf21813-1d40-4e11-8a36-cc86b5136181"
const mappedDesktopChatPost = mapWorkspacePathToDesktopMobilePath("POST", "/api/chat", {
  conversationId: isoConvId,
  requestId: "req-iso-1",
  text: "我今天考研和待办进度如何？",
  page: "/",
})
assert(
  mappedDesktopChatPost.method === "POST"
    && mappedDesktopChatPost.path === "/api/mobile/v1/chat"
    && (mappedDesktopChatPost.body as { conversationId?: string })?.conversationId === isoConvId,
  "Desktop proxy must map POST /api/chat 1:1 to POST /api/mobile/v1/chat preserving explicit personal:* conversationId",
)

let isoState = applyInitialSyncPage(createEmptyConversationSyncState(isoConvId), {
  turns: [],
  latestSyncSeq: 10,
  hasMoreBefore: false,
  nextBeforeCursor: null,
})
const optimisticIsoTurn: SyncedChatTurn = {
  jobId: "optimistic:req-iso-1",
  sourceEventId: "optimistic:req-iso-1",
  replyEventId: null,
  clientRequestId: "req-iso-1",
  syncSeq: 0,
  createdAt: "2026-12-24T09:00:00.000Z",
  updatedAt: "2026-12-24T09:00:00.000Z",
  conversationId: isoConvId,
  status: "queued",
  origin: { channel: "web", label: "Workspace" },
  userText: "我今天考研和待办进度如何？",
  replyText: null,
  errorMessage: null,
  actions: [],
  optimistic: true,
}
isoState = { ...isoState, turns: mergeSyncedTurns(isoState.turns, [optimisticIsoTurn]) }

const postReceiptTurn = buildTurnFromPostChatResponse(
  {
    reply: "今天还有 2 项待办，28 考研已完成 1 个学习块。",
    eventId: "ev-iso-1",
    sourceEventId: "ev-iso-1",
    replyEventId: "rep-iso-1",
    jobId: "job-iso-1",
    conversationJobId: "job-iso-1",
    conversationId: isoConvId,
    syncSeq: 41,
    actions: [],
    injectedMemories: [
      { tier: "study", id: "study-plan", label: "28 考研进度" },
      { tier: "workspace", id: "todos", label: "今日待办" },
      { tier: "conversation", id: "personal:main", label: "默认对话" },
      { tier: "bogus", id: "bad", label: "should drop" },
    ],
  },
  {
    conversationId: isoConvId,
    clientRequestId: "req-iso-1",
    optimisticJobId: "optimistic:req-iso-1",
    userText: "我今天考研和待办进度如何？",
    origin: { channel: "web", label: "Workspace" },
    createdAt: "2026-12-24T09:00:00.000Z",
    updatedAt: "2026-12-24T09:00:01.000Z",
  },
)
assert(postReceiptTurn !== null, "buildTurnFromPostChatResponse must build a valid turn from POST /api/chat receipt")
isoState = applyLocalSendReceipt(isoState, postReceiptTurn!)
const immediateMsgs = turnsToChatMessages(isoState.turns)
assert(
  isoState.latestSyncSeq === 10
    && immediateMsgs.length === 2
    && immediateMsgs[1]?.role === "assistant"
    && immediateMsgs[1]?.injectedMemories?.length === 3
    && immediateMsgs[1]?.injectedMemories?.[0]?.tier === "study"
    && immediateMsgs[1]?.injectedMemories?.[1]?.tier === "workspace"
    && immediateMsgs[1]?.injectedMemories?.[2]?.tier === "conversation",
  "POST /api/chat top-level injectedMemories must immediately mount on the assistant bubble without waiting for GET /api/chat/sync and without advancing latestSyncSeq",
)

// Empty injectedMemories from POST /api/chat must omit injectedMemories (zero placeholder)
const postEmptyRefsTurn = buildTurnFromPostChatResponse(
  {
    reply: "你好！",
    jobId: "job-iso-2",
    sourceEventId: "ev-iso-2",
    replyEventId: "rep-iso-2",
    conversationId: isoConvId,
    syncSeq: 42,
    injectedMemories: [],
    actions: [],
  },
  {
    conversationId: isoConvId,
    clientRequestId: "req-iso-2",
    optimisticJobId: "optimistic:req-iso-2",
    userText: "你好",
    origin: { channel: "web", label: "Workspace" },
    createdAt: "2026-12-24T09:01:00.000Z",
  },
)
const emptyRefsMsgs = turnsToChatMessages(postEmptyRefsTurn ? [postEmptyRefsTurn] : [])
assert(
  postEmptyRefsTurn !== null
    && postEmptyRefsTurn.injectedMemories === undefined
    && emptyRefsMsgs[1]?.injectedMemories === undefined,
  "Empty injectedMemories [] from POST /api/chat must remain undefined on assistant message for zero placeholder",
)

// Delta sync merge afterward keeps injectedMemories isomorphic across TodayAgentCanvas / AiChatPage / ChatDock
const syncedIsoTurn = normalizeSyncedTurn({
  jobId: "job-iso-1",
  sourceEventId: "ev-iso-1",
  replyEventId: "rep-iso-1",
  clientRequestId: "req-iso-1",
  syncSeq: 41,
  createdAt: "2026-12-24T09:00:00.000Z",
  updatedAt: "2026-12-24T09:00:01.000Z",
  conversationId: isoConvId,
  status: "succeeded",
  origin: { channel: "web", label: "Workspace" },
  userText: "我今天考研和待办进度如何？",
  replyText: "今天还有 2 项待办，28 考研已完成 1 个学习块。",
  actions: [],
  injectedMemories: [
    { tier: "study", id: "study-plan", label: "28 考研进度" },
    { tier: "workspace", id: "todos", label: "今日待办" },
    { tier: "conversation", id: "personal:main", label: "默认对话" },
  ],
})
isoState = applyDeltaSyncResult(isoState, {
  turns: syncedIsoTurn ? [syncedIsoTurn] : [],
  latestSyncSeq: 41,
})
const mergedMsgs = turnsToChatMessages(isoState.turns)
assert(
  isoState.latestSyncSeq === 41
    && mergedMsgs.length === 2
    && mergedMsgs[1]?.injectedMemories?.length === 3
    && workspaceChatProvider.includes("buildTurnFromPostChatResponse"),
  "GET /api/chat/sync merge must stay isomorphic with immediate POST /api/chat injectedMemories",
)

// 4. Explicit personal:* conversationId validation (reject bare UUID / workspace:* / mobile:* / empty)
const invalidConversationIds = [
  "",
  "   ",
  "fcf21813-1d40-4e11-8a36-cc86b5136181",
  "workspace:fcf21813-1d40-4e11-8a36-cc86b5136181",
  "mobile:dev-1",
  "telegram:12345",
  "personal:not-a-uuid",
  "PERSONAL:main",
]
assert(
  isValidPersonalConversationId("personal:main")
    && isValidPersonalConversationId(isoConvId)
    && isValidPersonalConversationId("personal:FCF21813-1D40-4E11-8A36-CC86B5136181"),
  "isValidPersonalConversationId must accept personal:main and personal:<uuid>",
)
for (const badId of invalidConversationIds) {
  assert(
    !isValidPersonalConversationId(badId)
      && normalizePersonalConversationId(badId) === "personal:main"
      && createChatRequest("hi", "/", badId, null).conversationId === "personal:main"
      && buildChatSyncPath({ conversationId: badId, limit: 30 }).includes("conversationId=personal%3Amain")
      && normalizeConversationSummary({ conversationId: badId, title: "bad" }) === null
      && resolveActiveConversationId(badId, fetchedConvs.items, "personal:main") === "personal:main",
    `Invalid non-personal conversationId must be rejected and safely normalized to personal:main: ${JSON.stringify(badId)}`,
  )
}
const explicitUuidReq = createChatRequest("继续写周报", "/", isoConvId, null)
assert(
  explicitUuidReq.conversationId === isoConvId
    && buildChatSyncPath({ conversationId: isoConvId, limit: 30 }).includes(
      `conversationId=${encodeURIComponent(isoConvId)}`,
    ),
  "Valid personal:<uuid> conversationId must be preserved verbatim in POST /api/chat and GET /api/chat/sync",
)

let rejectedInvalidPatch = false
try {
  await updateChatConversation("workspace:fcf21813-1d40-4e11-8a36-cc86b5136181", { title: "x" })
} catch (err) {
  rejectedInvalidPatch = err instanceof PersonaApiError && err.status === 400
}
let rejectedInvalidArchive = false
try {
  await archiveChatConversation("fcf21813-1d40-4e11-8a36-cc86b5136181")
} catch (err) {
  rejectedInvalidArchive = err instanceof PersonaApiError && err.status === 400
}
assert(
  rejectedInvalidPatch && rejectedInvalidArchive,
  "updateChatConversation and archiveChatConversation must reject bare UUID and workspace:* IDs client-side",
)
assert(
  workspaceChatProvider.includes("isValidPersonalConversationId")
    && workspaceChatProvider.includes("normalizePersonalConversationId"),
  "WorkspaceChatProvider must guard stored preference, selectConversation, and send with explicit personal:* validation",
)

// 5. 409 conversation_archived on confirm / dismiss / undo -> Chinese hint + archived state refresh
const archived409Error = new PersonaApiError("conversation_archived", 409, {
  error: "conversation_archived",
})
const archived409PayloadOnly = new PersonaApiError("Persona API request failed", 409, {
  error: "conversation_archived",
})
const generic409Error = new PersonaApiError("action conflict", 409, { error: "action conflict" })
assert(
  isConversationArchivedError(archived409Error)
    && isConversationArchivedError(archived409PayloadOnly)
    && !isConversationArchivedError(generic409Error)
    && isChatActionConversationArchivedError(archived409Error)
    && isChatActionConversationArchivedError(archived409PayloadOnly)
    && !isChatActionConversationArchivedError(generic409Error),
  "409 conversation_archived classifiers must match both message and payload error and ignore generic 409",
)
for (const op of ["confirm", "dismiss", "undo"] as const) {
  const classified = classifyChatActionError(archived409Error, op)
  assert(
    classified.status === "conflict"
      && classified.conversationArchived === true
      && classified.message === CONVERSATION_ARCHIVED_ACTION_MESSAGE
      && classified.message.includes("当前对话已归档"),
    `classifyChatActionError(${op}) must surface clear Chinese archived hint on 409 conversation_archived`,
  )
}
assert(
  chatActionCardsSource.includes("classified.conversationArchived")
    && (chatActionCardsSource.match(/handleConversationArchived\(\)/g)?.length ?? 0) >= 3
    && workspaceChatProvider.includes("handleConversationArchived")
    && workspaceChatProvider.includes("includeArchived: true")
    && !/window\.(?:confirm|alert|prompt)\s*\(/.test(chatActionCardsSource)
    && !/window\.(?:confirm|alert|prompt)\s*\(/.test(chatActionsApiSource)
    && !/window\.(?:confirm|alert|prompt)\s*\(/.test(workspaceChatProvider),
  "ChatActionCards and WorkspaceChatProvider must handle 409 conversation_archived on confirm/dismiss/undo by refreshing archived read-only state with zero native dialogs",
)

// ===== Item 102: 2028 English 5-Slot Overnight Schedule & MaiMemo Progress =====
const maimemoStripSource = readFileSync(
  join(workspaceRoot, "src", "features", "study", "MaimemoProgressStrip.tsx"),
  "utf-8",
)

// 1. Strict frontend security & zero-timetable-import guards
for (const [label, src] of [
  ["MaimemoProgressStrip.tsx", maimemoStripSource],
  ["WorkspaceOverview.tsx", overview],
  ["StudyWorkspacePage.tsx", studyPageSource],
  ["CalendarWorkspace.tsx", calendarWorkspace],
] as const) {
  assert(
    !src.includes("open.maimemo.com")
      && !src.includes("MAIMEMO_API_TOKEN")
      && !src.includes("memo-api.json"),
    `${label} must never connect to open.maimemo.com or read/store MaiMemo tokens`,
  )
  assert(
    !/window\.(?:confirm|alert|prompt)\s*\(/.test(src),
    `${label} must not use native dialogs`,
  )
}
assert(
  !studyApiSource.includes("https://open.maimemo.com")
    && !studyApiSource.includes("http://open.maimemo.com"),
  "studyApi must never fetch open.maimemo.com directly",
)

// 2. Overnight dayOffset: 1 ordering preservation & 次日 00:30–00:40 display
const englishWeekdayRawBlocks = [
  {
    id: "english1-2028-2026-12-24-1000",
    planId: "p",
    subjectId: "s2",
    title: "高中基础词新学（45 词）",
    date: "2026-12-24",
    startsAt: "2026-12-24T10:00:00+08:00",
    endsAt: "2026-12-24T10:30:00+08:00",
    dayOffset: 0,
    durationMinutes: 30,
    status: "done",
    notes: "墨墨高中英语 3500 词乱序版",
    source: "manual",
    completedAt: "2026-12-24T10:31:00+08:00",
    createdAt: "",
    updatedAt: "",
  },
  {
    id: "english1-2028-2026-12-24-1430",
    planId: "p",
    subjectId: "s2",
    title: "考研核心词新学（60–80 词）",
    date: "2026-12-24",
    startsAt: "2026-12-24T14:30:00+08:00",
    endsAt: "2026-12-24T15:30:00+08:00",
    dayOffset: 0,
    durationMinutes: 60,
    status: "scheduled",
    notes: "考研词汇闪过高频/中频词 · 2×25min",
    source: "manual",
    completedAt: null,
    createdAt: "",
    updatedAt: "",
  },
  {
    id: "english1-2028-2026-12-24-1930",
    planId: "p",
    subjectId: "s2",
    title: "高中基础词抗遗忘复习（封顶 150 词）",
    date: "2026-12-24",
    startsAt: "2026-12-24T19:30:00+08:00",
    endsAt: "2026-12-24T20:00:00+08:00",
    dayOffset: 0,
    durationMinutes: 25,
    status: "scheduled",
    notes: "墨墨高中英语 3500 词乱序版",
    source: "manual",
    completedAt: null,
    createdAt: "",
    updatedAt: "",
  },
  {
    id: "english1-2028-2026-12-24-2130",
    planId: "p",
    subjectId: "s2",
    title: "考研核心词复习（封顶 250 词）+ 遮中文快刷",
    date: "2026-12-24",
    startsAt: "2026-12-24T21:30:00+08:00",
    endsAt: "2026-12-24T22:30:00+08:00",
    dayOffset: 0,
    durationMinutes: 60,
    status: "scheduled",
    notes: "考研词汇闪过高频/中频词 · 2×25min",
    source: "manual",
    completedAt: null,
    createdAt: "",
    updatedAt: "",
  },
  {
    id: "english1-2028-2026-12-24-0030",
    planId: "p",
    subjectId: "s2",
    title: "全天错词快刷（01:00 准时睡）",
    date: "2026-12-24",
    startsAt: "2026-12-25T00:30:00+08:00",
    endsAt: "2026-12-25T00:40:00+08:00",
    dayOffset: 1,
    durationMinutes: 10,
    status: "scheduled",
    notes: "次日收尾 · 09:30 起床",
    source: "manual",
    completedAt: null,
    createdAt: "",
    updatedAt: "",
  },
]

const englishOverview = normalizeStudyOverview({
  plan: {
    id: "p",
    title: "2028 考研",
    examYear: 2028,
    examDate: "2027-12-18",
    targetSchool: null,
    targetMajor: null,
    stage: "foundation",
    dailyTargetMinutes: 360,
    createdAt: "",
    updatedAt: "",
  },
  daysUntilExam: 359,
  subjects: [],
  activeSemester: null,
  todayBlocks: englishWeekdayRawBlocks,
  todayCourses: [],
  weekSummary: { weekStart: "2026-12-21", weekEnd: "2026-12-27", scheduledBlocks: 5, doneBlocks: 1, scheduledMinutes: 185, doneMinutes: 30 },
  streakDays: 1,
})
assert(englishOverview !== null, "normalizeStudyOverview must parse English 5-slot schedule")
assert(
  englishOverview.maimemo === null
    && englishOverview.todayBlocks.map((b) => b.id).join(",") === englishWeekdayRawBlocks.map((b) => b.id).join(",")
    && englishOverview.todayBlocks[4]?.dayOffset === 1
    && formatStudyBlockTimeRange(englishOverview.todayBlocks[0]!) === "10:00–10:30"
    && formatStudyBlockTimeRange(englishOverview.todayBlocks[4]!) === "次日 00:30–00:40"
    && formatStudyBlockStartLabel(englishOverview.todayBlocks[4]!) === "次日 00:30"
    && formatStudyClockHm("2026-12-25T00:30:00+08:00") === "00:30"
    && computeStudyBlockDayOffset("2026-12-24", "2026-12-25T00:30:00+08:00") === 1,
  "todayBlocks must preserve exact backend order with dayOffset=1 anchored last and rendered as 次日 00:30–00:40",
)

// Even if backend returns custom order or /study /calendar merges with courses, dayOffset=1 sorts after 21:30
const sortedEntryIds = [...englishOverview.todayBlocks]
  .reverse()
  .sort((a, b) =>
    getStudyEntrySortKey({ date: a.date, startsAt: a.startsAt, dayOffset: a.dayOffset }).localeCompare(
      getStudyEntrySortKey({ date: b.date, startsAt: b.startsAt, dayOffset: b.dayOffset }),
    ),
  )
  .map((b) => b.id)
assert(
  sortedEntryIds[0] === "english1-2028-2026-12-24-1000"
    && sortedEntryIds[4] === "english1-2028-2026-12-24-0030",
  "getStudyEntrySortKey must never move dayOffset=1 (00:30) before morning/evening slots",
)

// 3. durationMinutes aggregation (distinguished from endsAt - startsAt)
const weekdaySummary = summarizeStudyBlocksDuration(englishOverview.todayBlocks)
const sundaySummary = summarizeStudyBlocksDuration(englishOverview.todayBlocks.slice(2))
const withSkippedSummary = summarizeStudyBlocksDuration([
  ...englishOverview.todayBlocks.slice(0, 4),
  { ...englishOverview.todayBlocks[4]!, status: "skipped" },
])
assert(
  weekdaySummary.scheduledBlocks === 5
    && weekdaySummary.plannedMinutes === 185
    && weekdaySummary.doneBlocks === 1
    && weekdaySummary.doneMinutes === 30
    && sundaySummary.scheduledBlocks === 3
    && sundaySummary.plannedMinutes === 95
    && withSkippedSummary.scheduledBlocks === 4
    && withSkippedSummary.plannedMinutes === 175,
  "summarizeStudyBlocksDuration must sum durationMinutes (185m weekday / 95m Sunday) rather than endsAt-startsAt wall-clock spans",
)

// 4. MaiMemo 4 states (ok / stale / unconfigured / error+rate_limited+unauthorized), zero "0/0", and ?refresh=1 path
const maimemoOk = normalizeMaimemoResponse({
  configured: true,
  status: "ok",
  source: "env",
  progress: {
    finished: 41,
    total: 100,
    remaining: 59,
    completionPercent: 41,
    studyTimeMs: 386109,
    studyMinutes: 6,
  },
  fetchedAt: "2026-12-24T09:54:55.177Z",
  cached: false,
  stale: false,
  errorMessage: null,
})
const maimemoOkDisplay = resolveMaimemoDisplay(maimemoOk)
assert(
  maimemoOk !== null
    && maimemoOkDisplay.mode === "ok"
    && maimemoOkDisplay.headline === "墨墨 41/100 词（41%）· 6 分钟"
    && maimemoOkDisplay.percent === 41
    && maimemoOkDisplay.remainingWords === 59
    && !maimemoOkDisplay.showRetry,
  "MaiMemo ok state must render 墨墨 41/100 词（41%）· 6 分钟 with 41% progress",
)

const maimemoStale = normalizeMaimemoResponse({
  configured: true,
  status: "rate_limited",
  source: "env",
  progress: {
    finished: 41,
    total: 100,
    remaining: 59,
    completionPercent: 41,
    studyTimeMs: 386109,
    studyMinutes: 6,
  },
  fetchedAt: "2026-12-24T09:54:55.177Z",
  cached: true,
  stale: true,
  errorMessage: "墨墨请求过于频繁，请稍后重试",
})
const maimemoStaleDisplay = resolveMaimemoDisplay(maimemoStale)
assert(
  maimemoStaleDisplay.mode === "stale"
    && maimemoStaleDisplay.headline === "墨墨 41/100 词（41%）· 6 分钟"
    && maimemoStaleDisplay.badge === "缓存"
    && Boolean(maimemoStaleDisplay.fetchedTimeLabel)
    && maimemoStaleDisplay.detail === "墨墨请求过于频繁，请稍后重试"
    && maimemoStaleDisplay.percent === 41,
  "MaiMemo stale state must preserve progress numbers with 缓存 badge, timestamp, and sanitized error detail",
)

const maimemoUnconfigured = normalizeMaimemoResponse({
  configured: false,
  status: "unconfigured",
  source: "none",
  progress: null,
  fetchedAt: null,
  cached: false,
  stale: false,
  errorMessage: null,
})
const maimemoUnconfiguredDisplay = resolveMaimemoDisplay(maimemoUnconfigured)
assert(
  maimemoUnconfiguredDisplay.mode === "unconfigured"
    && maimemoUnconfiguredDisplay.headline === "墨墨未配置"
    && !maimemoUnconfiguredDisplay.headline.includes("0/0")
    && maimemoUnconfiguredDisplay.percent === null,
  "MaiMemo unconfigured state must display 墨墨未配置 and never render 0/0",
)

for (const errCase of [
  { status: "error", msg: "墨墨进度暂时不可用，请稍后重试", badge: "异常" },
  { status: "rate_limited", msg: "墨墨请求过于频繁，请稍后重试", badge: "限流" },
  { status: "unauthorized", msg: "墨墨授权失效，请检查服务端配置", badge: "授权失效" },
] as const) {
  const normalizedErr = normalizeMaimemoResponse({
    configured: true,
    status: errCase.status,
    source: "env",
    progress: null,
    fetchedAt: null,
    cached: false,
    stale: false,
    errorMessage: errCase.msg,
  })
  const errDisplay = resolveMaimemoDisplay(normalizedErr)
  assert(
    errDisplay.mode === "error"
      && errDisplay.headline === errCase.msg
      && errDisplay.badge === errCase.badge
      && errDisplay.showRetry === true
      && errDisplay.percent === null
      && !errDisplay.headline.includes("0/0"),
    `MaiMemo ${errCase.status} state without progress must display sanitized Chinese message + retry and never render 0/0`,
  )
}

const loadingDisplay = resolveMaimemoDisplay(null, { loading: true })
assert(
  loadingDisplay.mode === "loading"
    && loadingDisplay.headline !== "墨墨未配置"
    && !loadingDisplay.headline.includes("0/0"),
  "Cold-start loading (overview.maimemo missing/null) must not misclassify MaiMemo as unconfigured or 0/0",
)

// ?refresh=1 trigger path & desktop IPC forwarding
const requestedMaimemoPaths: string[] = []
await fetchMaimemoProgress({
  refresh: false,
  fetcher: async <T,>(path: string): Promise<T> => {
    requestedMaimemoPaths.push(path)
    return { configured: true, status: "ok", source: "env", progress: { finished: 41, total: 100, remaining: 59, completionPercent: 41, studyTimeMs: 386109, studyMinutes: 6 }, fetchedAt: "2026-12-24T09:54:55.177Z", cached: false, stale: false, errorMessage: null } as T
  },
})
await fetchMaimemoProgress({
  refresh: true,
  fetcher: async <T,>(path: string): Promise<T> => {
    requestedMaimemoPaths.push(path)
    return { configured: true, status: "ok", source: "env", progress: { finished: 45, total: 100, remaining: 55, completionPercent: 45, studyTimeMs: 420000, studyMinutes: 7 }, fetchedAt: "2026-12-24T09:56:00.000Z", cached: false, stale: false, errorMessage: null } as T
  },
})
assert(
  requestedMaimemoPaths[0] === "/api/study/maimemo"
    && requestedMaimemoPaths[1] === "/api/study/maimemo?refresh=1",
  "fetchMaimemoProgress must request /api/study/maimemo by default and /api/study/maimemo?refresh=1 on manual refresh",
)

let capturedDesktopMaimemoInvoke: Record<string, unknown> | null = null
const mockMaimemoDesktopHost: TauriDesktopHostLike = {
  location: { protocol: "http:", hostname: "tauri.localhost" },
  __TAURI__: {
    core: {
      invoke: async <T,>(_cmd: string, args?: Record<string, unknown>): Promise<T> => {
        capturedDesktopMaimemoInvoke = args ?? null
        return {
          status: 200,
          contentType: "application/json",
          bodyText: JSON.stringify({ configured: true, status: "ok", source: "env", progress: null, fetchedAt: null, cached: false, stale: false, errorMessage: null }),
          headers: {},
        } as T
      },
    },
  },
}
await desktopApiRequest(
  {
    method: mappedMaimemoRefresh.method,
    path: mappedMaimemoRefresh.path,
    query: mappedMaimemoRefresh.query,
  },
  mockMaimemoDesktopHost,
)
assert(
  capturedDesktopMaimemoInvoke !== null
    && (capturedDesktopMaimemoInvoke as { path?: string }).path === "/api/mobile/v1/study/maimemo"
    && (capturedDesktopMaimemoInvoke as { query?: Record<string, string> }).query?.refresh === "1",
  "desktopApiRequest must forward /api/mobile/v1/study/maimemo and query.refresh=1 to Rust IPC",
)

// 5. Verify Today, /study, and /calendar all wire overnight formatting, duration summary, and independent MaiMemo fetch
assert(
  overview.includes("useStudyVocabSync(false")
    && overview.includes("data-overview-vocab-summary")
    && !overview.includes("<MaimemoProgressStrip")
    && overview.includes("formatStudyBlockTimeRange")
    && overview.includes("summarizeStudyBlocksDuration")
    && studyPageSource.includes("useStudyVocabSync(true")
    && studyPageSource.includes("<SmartVocabPlanCard")
    && !studyPageSource.includes("<MaimemoProgressStrip")
    && studyPageSource.includes("formatStudyBlockTimeRange")
    && studyPageSource.includes("summarizeStudyBlocksDuration")
    && studyPageSource.includes("getStudyEntrySortKey")
    && calendarWorkspace.includes("formatStudyBlockTimeRange")
    && calendarWorkspace.includes("summarizeStudyBlocksDuration")
    && calendarWorkspace.includes("getStudyEntrySortKey")
    && calendarWorkspace.includes("calendar-overnight-row"),
  "Today, /study, and /calendar must all wire overnight dayOffset labels, durationMinutes summaries, and unified MaiMemo progress without duplicate strips",
)

// ===== Item 103: Plan 1 MaiMemo Rhythm + Flexible Study Carryover =====

// 1. Cold-start overview.maimemo containing only `{ carryover: {...} }` must never be misclassified as unconfigured or 0/0
const coldStartOverview = normalizeStudyOverview({
  plan: {
    id: "p",
    title: "2028 考研",
    examYear: 2028,
    examDate: "2027-12-18",
    targetSchool: null,
    targetMajor: null,
    stage: "foundation",
    dailyTargetMinutes: 360,
    createdAt: "",
    updatedAt: "",
  },
  daysUntilExam: 359,
  subjects: [],
  activeSemester: null,
  todayBlocks: [],
  todayCourses: [],
  weekSummary: { weekStart: "2026-12-21", weekEnd: "2026-12-27", scheduledBlocks: 0, doneBlocks: 0, scheduledMinutes: 0, doneMinutes: 0 },
  streakDays: 0,
  carryover: {
    windowDays: 7,
    unfinishedCount: 2,
    unfinishedMinutes: 70,
    blocks: [
      {
        id: "carry-1",
        date: "2026-12-23",
        subjectId: "s1",
        subjectName: "数学一",
        title: "高数极限强化",
        startsAt: "2026-12-23T14:00:00+08:00",
        endsAt: "2026-12-23T15:00:00+08:00",
        dayOffset: 0,
        durationMinutes: 60,
        status: "scheduled",
        notes: "复习",
      },
      {
        id: "carry-2",
        date: "2026-12-22",
        subjectId: "s2",
        subjectName: "英语一",
        title: "错词快刷",
        startsAt: "2026-12-23T00:30:00+08:00",
        endsAt: "2026-12-23T00:40:00+08:00",
        dayOffset: 1,
        durationMinutes: 10,
        status: "scheduled",
        notes: null,
      },
    ],
    bySubject: [
      { subjectId: "s1", subjectName: "数学一", unfinishedCount: 1, unfinishedMinutes: 60 },
      { subjectId: "s2", subjectName: "英语一", unfinishedCount: 1, unfinishedMinutes: 10 },
    ],
  },
  maimemo: {
    carryover: {
      yesterdayDate: "2026-12-23",
      yesterdayFinished: 41,
      yesterdayTotal: 100,
      yesterdayRemaining: 59,
      recentUnfinishedDays: 2,
      recentRemainingTotal: 64,
    },
  },
})
assert(
  coldStartOverview !== null
    && !hasMaimemoStatusPayload({ carryover: { yesterdayRemaining: 59 } })
    && normalizeMaimemoResponse({ carryover: { yesterdayRemaining: 59 } }) === null
    && coldStartOverview.maimemo === null
    && coldStartOverview.maimemoCarryover !== null
    && coldStartOverview.maimemoCarryover.yesterdayRemaining === 59
    && coldStartOverview.maimemoCarryover.recentUnfinishedDays === 2
    && coldStartOverview.maimemoCarryover.recentRemainingTotal === 64
    && coldStartOverview.carryover.unfinishedCount === 2
    && coldStartOverview.carryover.unfinishedMinutes === 70
    && coldStartOverview.carryover.blocks[1]?.dayOffset === 1,
  "Cold-start overview.maimemo with only { carryover } must keep overview.maimemo null (not unconfigured/0/0) while preserving maimemoCarryover and study carryover queue",
)
const coldStartPartialDisplay = resolveMaimemoDisplay(
  { carryover: { yesterdayRemaining: 59 } } as unknown as Parameters<typeof resolveMaimemoDisplay>[0],
  { loading: true },
)
assert(
  coldStartPartialDisplay.mode === "loading"
    && coldStartPartialDisplay.headline !== "墨墨未配置"
    && !coldStartPartialDisplay.headline.includes("0/0"),
  "resolveMaimemoDisplay must treat carryover-only partial payloads as loading rather than unconfigured or 0/0",
)

// 2. MaiMemo yesterday remaining hint formatting
const singleDayHint = formatMaimemoCarryoverHint(
  normalizeMaimemoCarryover({
    yesterdayDate: "2026-12-23",
    yesterdayFinished: 70,
    yesterdayTotal: 100,
    yesterdayRemaining: 30,
    recentUnfinishedDays: 1,
    recentRemainingTotal: 30,
  }),
)
const multiDayHint = formatMaimemoCarryoverHint(
  normalizeMaimemoCarryover({
    yesterdayDate: "2026-12-23",
    yesterdayFinished: 41,
    yesterdayTotal: 100,
    yesterdayRemaining: 59,
    recentUnfinishedDays: 2,
    recentRemainingTotal: 64,
  }),
)
const zeroHint = formatMaimemoCarryoverHint(
  normalizeMaimemoCarryover({
    yesterdayDate: "2026-12-23",
    yesterdayFinished: 100,
    yesterdayTotal: 100,
    yesterdayRemaining: 0,
    recentUnfinishedDays: 0,
    recentRemainingTotal: 0,
  }),
)
assert(
  singleDayHint !== null
    && singleDayHint.primary === "昨日余 30 词可弹性补学"
    && singleDayHint.recentNote === null
    && multiDayHint !== null
    && multiDayHint.primary === "昨日余 59 词可弹性补学"
    && multiDayHint.recentNote === "近7天余 64 词"
    && multiDayHint.title.includes("近7天余 64 词")
    && zeroHint === null
    && formatMaimemoCarryoverHint(null) === null,
  "formatMaimemoCarryoverHint must render yesterday remaining, append 近7天余 M 词 when recentUnfinishedDays > 1, and hide when yesterdayRemaining === 0",
)

// 3. Mon-Sat 5-segment vs Sunday 3-segment read-only reference rhythm
const monRhythm = getMaimemoReferenceRhythm("2026-12-21") // Monday
const satRhythm = getMaimemoReferenceRhythm("2026-12-26") // Saturday
const sunRhythm = getMaimemoReferenceRhythm("2026-12-27") // Sunday
assert(
  !monRhythm.isSunday
    && !satRhythm.isSunday
    && monRhythm.segments.length === 5
    && monRhythm.text === "10:00 基础新学 · 14:30 核心新学 · 19:30 基础复习 · 21:30 核心复习 · 次日 00:30 错词快刷"
    && satRhythm.text === monRhythm.text
    && sunRhythm.isSunday
    && sunRhythm.segments.length === 3
    && sunRhythm.text === "19:30 基础复习 · 21:30 核心复习 · 次日 00:30 错词快刷",
  "getMaimemoReferenceRhythm must return 5 segments for Mon-Sat and 3 review-only segments for Sunday",
)
assert(
  maimemoStripSource.includes("useState(false)")
    && maimemoStripSource.includes("参考节奏")
    && maimemoStripSource.includes("formatMaimemoCarryoverHint")
    && maimemoStripSource.includes("getMaimemoReferenceRhythm")
    && !maimemoStripSource.includes('type="checkbox"'),
  "MaimemoProgressStrip must default-collapse 参考节奏 with pure read-only text and zero checkboxes",
)

// 4. Single carryover actions (reschedule / complete / dismiss) + 409 Chinese error handling
const capturedCarryCalls: Array<{ path: string; body: unknown }> = []
const mockCarryMutator = async <T,>(path: string, body: unknown): Promise<T> => {
  capturedCarryCalls.push({ path, body })
  const action = (body as { action?: string })?.action
  const baseBlock = {
    id: "carry-1",
    planId: "p",
    subjectId: "s1",
    title: "高数极限强化",
    date: "2026-12-23",
    startsAt: "2026-12-23T14:00:00+08:00",
    endsAt: "2026-12-23T15:00:00+08:00",
    dayOffset: 0,
    durationMinutes: 60,
    status: action === "complete" ? "done" : "skipped",
    notes: "",
    source: "manual",
    completedAt: action === "complete" ? "2026-12-24T10:00:00Z" : null,
    createdAt: "",
    updatedAt: "",
  }
  return {
    block: baseBlock,
    ...(action === "reschedule"
      ? {
          replacement: {
            ...baseBlock,
            id: "carry-1-new",
            date: "2026-12-24",
            startsAt: "2026-12-24T15:00:00+08:00",
            endsAt: "2026-12-24T16:00:00+08:00",
            status: "scheduled",
          },
        }
      : {}),
  } as T
}
const resReschedule = await carryStudyBlock(
  "carry-1",
  { action: "reschedule", targetDate: "2026-12-24" },
  { mutator: mockCarryMutator },
)
const resComplete = await carryStudyBlock("carry-1", { action: "complete" }, { mutator: mockCarryMutator })
const resDismiss = await carryStudyBlock("carry-1", { action: "dismiss" }, { mutator: mockCarryMutator })
assert(
  capturedCarryCalls[0]?.path === "/api/study/blocks/carry-1/carryover"
    && (capturedCarryCalls[0]?.body as { action?: string; targetDate?: string })?.action === "reschedule"
    && (capturedCarryCalls[0]?.body as { targetDate?: string })?.targetDate === "2026-12-24"
    && resReschedule.replacement?.id === "carry-1-new"
    && resComplete.block.status === "done"
    && resComplete.replacement === null
    && resDismiss.block.status === "skipped",
  "carryStudyBlock must support reschedule/complete/dismiss against POST /api/study/blocks/:id/carryover",
)
const err409FromErrorField = new PersonaApiError("Persona API request failed: /api/study/blocks/carry-1/carryover", 409, {
  error: "目标日可用空档不足，请改选日期或手动调整时间",
})
const err409FromMessageField = new PersonaApiError("Persona API request failed", 409, {
  message: "只能处理已过期且未完成的学习块",
})
assert(
  extractStudyCarryoverErrorMessage(err409FromErrorField) === "目标日可用空档不足，请改选日期或手动调整时间"
    && extractStudyCarryoverErrorMessage(err409FromMessageField) === "只能处理已过期且未完成的学习块",
  "extractStudyCarryoverErrorMessage must parse Chinese 409 messages from payload.error and payload.message",
)

// 5. Batch one-click reschedule partial success formatting & normalization
let capturedBatchPath = ""
let capturedBatchBody: unknown = null
const batchRes = await rescheduleStudyCarryoverBatch(
  { targetDate: "2026-12-24", blockIds: ["carry-1", "carry-2"] },
  {
    mutator: async <T,>(path: string, body: unknown): Promise<T> => {
      capturedBatchPath = path
      capturedBatchBody = body
      return {
        targetDate: "2026-12-24",
        rescheduledCount: 1,
        unplacedCount: 1,
        rescheduled: [
          {
            block: {
              id: "carry-1",
              planId: "p",
              subjectId: "s1",
              title: "高数极限强化",
              date: "2026-12-23",
              startsAt: "2026-12-23T14:00:00+08:00",
              endsAt: "2026-12-23T15:00:00+08:00",
              dayOffset: 0,
              durationMinutes: 60,
              status: "skipped",
              notes: "",
              source: "manual",
              completedAt: null,
              createdAt: "",
              updatedAt: "",
            },
            replacement: {
              id: "carry-1-rep",
              planId: "p",
              subjectId: "s1",
              title: "高数极限强化",
              date: "2026-12-24",
              startsAt: "2026-12-24T15:00:00+08:00",
              endsAt: "2026-12-24T16:00:00+08:00",
              dayOffset: 0,
              durationMinutes: 60,
              status: "scheduled",
              notes: "",
              source: "manual",
              completedAt: null,
              createdAt: "",
              updatedAt: "",
            },
          },
        ],
        unplaced: [
          {
            id: "carry-2",
            reason: "目标日可用空档不足，请改选日期或手动调整时间",
          },
        ],
      } as T
    },
  },
)
const partialSummary = formatCarryoverBatchSummary(batchRes)
const allOkSummary = formatCarryoverBatchSummary(
  normalizeCarryoverBatchRescheduleResponse({
    targetDate: "2026-12-24",
    rescheduledCount: 2,
    unplacedCount: 0,
    rescheduled: [],
    unplaced: [],
  }),
)
assert(
  capturedBatchPath === "/api/study/carryover/reschedule"
    && (capturedBatchBody as { targetDate?: string })?.targetDate === "2026-12-24"
    && batchRes.rescheduledCount === 1
    && batchRes.unplacedCount === 1
    && batchRes.unplaced[0]?.id === "carry-2"
    && batchRes.unplaced[0]?.reason === "目标日可用空档不足，请改选日期或手动调整时间"
    && partialSummary.tone === "warn"
    && partialSummary.text === "已顺延 1 项，1 项空档不足保留待补"
    && allOkSummary.tone === "ok"
    && normalizeStudyCarryoverQueue(null).unfinishedCount === 0,
  "rescheduleStudyCarryoverBatch and formatCarryoverBatchSummary must handle partial success and surface unplaced[].reason",
)

// 6. Desktop static export 1:1 route mapping for carryover, maimemo (+?refresh=1), and daily reviews
const mappedCarrySingle = mapWorkspacePathToDesktopMobilePath(
  "POST",
  "/api/study/blocks/carry-1/carryover",
  { action: "reschedule", targetDate: "2026-12-24" },
)
const mappedCarryBatch = mapWorkspacePathToDesktopMobilePath(
  "POST",
  "/api/study/carryover/reschedule",
  { targetDate: "2026-12-24" },
)
const mappedMaimemoBase = mapWorkspacePathToDesktopMobilePath("GET", "/api/study/maimemo")
const mappedMaimemoRefresh103 = mapWorkspacePathToDesktopMobilePath("GET", "/api/study/maimemo?refresh=1")
const mappedDailyReview103 = mapWorkspacePathToDesktopMobilePath("GET", "/api/reviews/daily?date=2026-12-24")
assert(
  mappedCarrySingle.method === "POST"
    && mappedCarrySingle.path === "/api/mobile/v1/study/blocks/carry-1/carryover"
    && mappedCarryBatch.method === "POST"
    && mappedCarryBatch.path === "/api/mobile/v1/study/carryover/reschedule"
    && mappedMaimemoBase.path === "/api/mobile/v1/study/maimemo"
    && mappedMaimemoRefresh103.path === "/api/mobile/v1/study/maimemo"
    && mappedMaimemoRefresh103.query?.refresh === "1"
    && mappedDailyReview103.path === "/api/mobile/v1/reviews/daily"
    && mappedDailyReview103.query?.date === "2026-12-24"
    && !isWebOnlyDesktopApiPath("/api/study/blocks/carry-1/carryover")
    && !isWebOnlyDesktopApiPath("/api/study/carryover/reschedule")
    && !isWebOnlyDesktopApiPath("/api/study/maimemo")
    && !isWebOnlyDesktopApiPath("/api/reviews/daily"),
  "Desktop static export must map carryover, maimemo (?refresh=1), and daily review routes 1:1 to /api/mobile/v1/*",
)

// 7. /ai/review studySummary.carryover normalization & single-line formatting
const reviewWithCarryover = normalizeDailyReviewResponse(
  {
    date: "2026-12-24",
    timeZone: "Asia/Shanghai",
    captures: { items: [], total: 0, limit: 50, offset: 0 },
    dailySummary: null,
    pendingProposals: { items: [], total: 0, limit: 50, offset: 0 },
    studySummary: {
      daysUntilExam: 359,
      stage: "foundation",
      scheduledBlocks: 2,
      doneBlocks: 1,
      doneMinutes: 60,
      targetMinutes: 360,
      carryover: {
        unfinishedCount: 3,
        unfinishedMinutes: 100,
        yesterdayRemaining: 59,
      },
      bySubject: [],
    },
  },
  "2026-12-24",
)
assert(
  reviewWithCarryover.studySummary?.carryover?.unfinishedCount === 3
    && reviewWithCarryover.studySummary?.carryover?.unfinishedMinutes === 100
    && reviewWithCarryover.studySummary?.carryover?.yesterdayRemaining === 59
    && formatDailyReviewStudyCarryoverLine(reviewWithCarryover.studySummary?.carryover)
      === "待弹性补学 3 项（100分） · 墨墨昨日余 59 词"
    && formatDailyReviewStudyCarryoverLine(
      normalizeDailyReviewStudyCarryover({ unfinishedCount: 2, unfinishedMinutes: 90, yesterdayRemaining: 0 }),
    ) === "待弹性补学 2 项（90分）"
    && formatDailyReviewStudyCarryoverLine(
      normalizeDailyReviewStudyCarryover({ unfinishedCount: 0, unfinishedMinutes: 0, yesterdayRemaining: 24 }),
    ) === "墨墨昨日余 24 词"
    && formatDailyReviewStudyCarryoverLine(
      normalizeDailyReviewStudyCarryover({ unfinishedCount: 0, unfinishedMinutes: 0, yesterdayRemaining: 0 }),
    ) === null
    && formatDailyReviewStudyCarryoverLine(null) === null,
  "Daily review studySummary.carryover must normalize and format concisely, returning null when both counts are 0",
)

// 8. Verify UI wiring & absence of legacy static preset or timetable import UI
const aiReviewPageSource = readFileSync(
  join(workspaceRoot, "src", "features", "ai-console", "AiReviewPage.tsx"),
  "utf-8",
)
assert(
  overview.includes("carryStudyBlock")
    && overview.includes("待弹性补学")
    && overview.includes("顺延今日")
    && overview.includes("补完")
    && overview.includes("放下")
    && studyPageSource.includes("carryStudyBlock")
    && studyPageSource.includes("rescheduleStudyCarryoverBatch")
    && studyPageSource.includes("全部顺延今日")
    && studyPageSource.includes("unplacedReason")
    && aiReviewPageSource.includes("formatDailyReviewStudyCarryoverLine")
    && !studyApiSource.includes("english1-2028")
    && !studyPageSource.includes("english1-2028")
    && !overview.includes("english1-2028")
    && !aiReviewPageSource.includes("window.confirm")
    && !aiReviewPageSource.includes("window.alert")
    && !aiReviewPageSource.includes("window.prompt"),
  "Today, /study, and /ai/review must wire flexible carryover UI with zero english1-2028 preset calls and zero native dialogs",
)

// Item 106: Home Dual-Mode Layout Toggle (today-center default / agent-center) + /system Appearance Sync
{
  assert(
    defaultWorkspaceAppearance.homeLayout === "today-center",
    "Workspace appearance must default homeLayout to 'today-center'",
  )
  assert(
    normalizeWorkspaceHomeLayout(undefined) === "today-center"
      && normalizeWorkspaceHomeLayout(null) === "today-center"
      && normalizeWorkspaceHomeLayout("") === "today-center"
      && normalizeWorkspaceHomeLayout("invalid-mode") === "today-center"
      && normalizeWorkspaceHomeLayout("today-center") === "today-center"
      && normalizeWorkspaceHomeLayout("agent-center") === "agent-center",
    "normalizeWorkspaceHomeLayout must accept only 'today-center' | 'agent-center' and safely fallback to 'today-center'",
  )
  assert(
    toggleWorkspaceHomeLayoutValue("today-center") === "agent-center"
      && toggleWorkspaceHomeLayoutValue("agent-center") === "today-center",
    "toggleWorkspaceHomeLayoutValue must toggle cleanly between 'today-center' and 'agent-center'",
  )

  const legacyMissing = parseWorkspaceAppearance(JSON.stringify({ theme: "dark", accentHue: 262, motion: false }))
  assert(
    legacyMissing.theme === "dark"
      && legacyMissing.accentHue === 262
      && legacyMissing.motion === false
      && legacyMissing.homeLayout === "today-center",
    "parseWorkspaceAppearance must preserve legacy fields and fallback missing homeLayout to 'today-center'",
  )
  const invalidLayout = parseWorkspaceAppearance(JSON.stringify({ theme: "light", homeLayout: "sidebar-right" }))
  assert(
    invalidLayout.homeLayout === "today-center",
    "parseWorkspaceAppearance must fallback invalid homeLayout values to 'today-center'",
  )
  const corrupted = parseWorkspaceAppearance("{broken-json")
  assert(
    corrupted.homeLayout === "today-center" && corrupted.theme === "light",
    "parseWorkspaceAppearance must safely recover from malformed JSON",
  )

  const backingStore = new Map<string, string>()
  const dispatchedEvents: string[] = []
  const fakeStorage = {
    getItem: (key: string) => backingStore.get(key) ?? null,
    setItem: (key: string, value: string) => {
      backingStore.set(key, value)
    },
  }
  const fakeEventTarget = {
    dispatchEvent: (event: Event) => {
      dispatchedEvents.push(event.type)
      return true
    },
  }

  assert(
    readWorkspaceAppearance(fakeStorage).homeLayout === "today-center",
    "readWorkspaceAppearance must default to 'today-center' when storage is empty",
  )
  const switchedToAgent = updateWorkspaceHomeLayout("agent-center", fakeStorage, fakeEventTarget)
  assert(
    switchedToAgent.homeLayout === "agent-center"
      && readWorkspaceAppearance(fakeStorage).homeLayout === "agent-center"
      && parseWorkspaceAppearance(backingStore.get(WORKSPACE_APPEARANCE_KEY) ?? null).homeLayout === "agent-center"
      && dispatchedEvents.at(-1) === WORKSPACE_APPEARANCE_CHANGE_EVENT,
    "updateWorkspaceHomeLayout('agent-center') must persist to WORKSPACE_APPEARANCE_KEY and dispatch appearance change event",
  )
  const savedBackToToday = saveWorkspaceAppearance(
    { ...switchedToAgent, theme: "dark", homeLayout: "today-center" },
    fakeStorage,
    fakeEventTarget,
  )
  assert(
    savedBackToToday.theme === "dark"
      && savedBackToToday.homeLayout === "today-center"
      && readWorkspaceAppearance(fakeStorage).homeLayout === "today-center"
      && readWorkspaceAppearance(fakeStorage).theme === "dark"
      && dispatchedEvents.length === 2,
    "saveWorkspaceAppearance must persist combined theme + homeLayout updates and dispatch appearance change event",
  )

  assert(
    applicationFrame.includes("homeLayout")
      && applicationFrame.includes("setHomeLayout")
      && applicationFrame.includes("toggleHomeLayout")
      && applicationFrame.includes("WORKSPACE_APPEARANCE_CHANGE_EVENT")
      && applicationFrame.includes("Agent 栏")
      && applicationFrame.includes("今日栏")
      && applicationFrame.includes("today-agent-rail")
      && applicationFrame.includes("today-context-rail"),
    "ApplicationFrame must manage homeLayout state, sync appearance events, and adapt topbar right-rail toggle between Agent 栏 and 今日栏",
  )
  assert(
    overview.includes('data-home-layout={homeLayout}')
      && overview.includes("today-center-stage")
      && overview.includes("today-center-grid")
      && overview.includes('placement="rail"')
      && overview.includes('placement="center"')
      && overview.includes("HomeLayoutSwapIcon")
      && overview.includes("换位：Agent 居中")
      && overview.includes("换位：今日居中")
      && todayAgentCanvas.includes("HomeLayoutSwapIcon")
      && todayAgentCanvas.includes("today-agent-rail")
      && todayAgentCanvas.includes("compact={isRail}")
      && todayAgentCanvas.includes("换位：Agent 居中")
      && todayAgentCanvas.includes("换位：今日居中"),
    "WorkspaceOverview and TodayAgentCanvas must support true wide/rail dual-mode layout with minimal one-click swap controls",
  )
  assert(
    aiSettings.includes("首页布局")
      && aiSettings.includes("今日居中")
      && aiSettings.includes("Agent 居中")
      && aiSettings.includes("data-home-layout-option")
      && aiSettings.includes("saveWorkspaceAppearance")
      && aiSettings.includes("readWorkspaceAppearance")
      && aiSettings.includes("WORKSPACE_APPEARANCE_CHANGE_EVENT"),
    "AiSettingsPage must expose the two-option '首页布局' control synced bidirectionally via appearance.ts",
  )
  assert(
    compactStyles.includes(".demo-shell .today-center-stage")
      && compactStyles.includes(".demo-shell .today-center-grid")
      && compactStyles.includes(".demo-shell .today-agent-canvas.is-rail")
      && compactStyles.includes(".demo-shell .ai-layout-segments"),
    "demo-workspace.css must define adaptive center-stage, compact Agent rail, and /system layout segment styles",
  )
  for (const [label, src] of [
    ["appearance.ts", appearance],
    ["ApplicationFrame.tsx", applicationFrame],
    ["WorkspaceOverview.tsx", overview],
    ["TodayAgentCanvas.tsx", todayAgentCanvas],
    ["AiSettingsPage.tsx", aiSettings],
    ["WorkspaceSidebar.tsx", workspaceSidebar],
    ["ChatDock.tsx", chatDock],
  ]) {
    assert(
      !/window\.(confirm|alert|prompt)\(/.test(src),
      `${label} must not call native window.confirm/alert/prompt dialogs`,
    )
  }
}

// Item 106 (Sidebar Direction A): Ultra-Clean Rail + Collapsible Projects + 56px Icon Rail Toggle
{
  assert(
    defaultWorkspaceAppearance.sidebarCollapsed === false
      && defaultWorkspaceAppearance.sidebarProjectsCollapsed === false,
    "Workspace appearance must default sidebarCollapsed and sidebarProjectsCollapsed to false",
  )
  assert(
    normalizeWorkspaceBoolean(true) === true
      && normalizeWorkspaceBoolean(false) === false
      && normalizeWorkspaceBoolean(undefined) === false
      && normalizeWorkspaceBoolean(null) === false
      && normalizeWorkspaceBoolean("true") === false
      && normalizeWorkspaceBoolean(1) === false,
    "normalizeWorkspaceBoolean must strictly accept booleans and safely fallback",
  )

  const legacyWithoutSidebarFlags = parseWorkspaceAppearance(
    JSON.stringify({ theme: "dark", accentHue: 258, motion: true, homeLayout: "agent-center" }),
  )
  assert(
    legacyWithoutSidebarFlags.theme === "dark"
      && legacyWithoutSidebarFlags.homeLayout === "agent-center"
      && legacyWithoutSidebarFlags.sidebarCollapsed === false
      && legacyWithoutSidebarFlags.sidebarProjectsCollapsed === false,
    "parseWorkspaceAppearance must remain backward compatible when legacy storage omits sidebarCollapsed/sidebarProjectsCollapsed",
  )

  const invalidSidebarFlags = parseWorkspaceAppearance(
    JSON.stringify({ theme: "light", sidebarCollapsed: "yes", sidebarProjectsCollapsed: 1 }),
  )
  assert(
    invalidSidebarFlags.sidebarCollapsed === false
      && invalidSidebarFlags.sidebarProjectsCollapsed === false,
    "parseWorkspaceAppearance must fallback non-boolean sidebar flags to false",
  )

  const sidebarStore = new Map<string, string>()
  const sidebarEvents: string[] = []
  const mockStorage = {
    getItem: (key: string) => sidebarStore.get(key) ?? null,
    setItem: (key: string, value: string) => {
      sidebarStore.set(key, value)
    },
  }
  const mockEventTarget = {
    dispatchEvent: (event: Event) => {
      sidebarEvents.push(event.type)
      return true
    },
  }

  const collapsedState = updateWorkspaceSidebarCollapsed(true, mockStorage, mockEventTarget)
  assert(
    collapsedState.sidebarCollapsed === true
      && collapsedState.sidebarProjectsCollapsed === false
      && readWorkspaceAppearance(mockStorage).sidebarCollapsed === true
      && sidebarEvents.at(-1) === WORKSPACE_APPEARANCE_CHANGE_EVENT,
    "updateWorkspaceSidebarCollapsed(true) must persist and dispatch appearance change event",
  )
  const projectsCollapsedState = updateWorkspaceSidebarProjectsCollapsed(true, mockStorage, mockEventTarget)
  assert(
    projectsCollapsedState.sidebarCollapsed === true
      && projectsCollapsedState.sidebarProjectsCollapsed === true
      && readWorkspaceAppearance(mockStorage).sidebarProjectsCollapsed === true
      && sidebarEvents.length === 2,
    "updateWorkspaceSidebarProjectsCollapsed(true) must persist alongside sidebarCollapsed and dispatch event",
  )
  const restoredExpanded = updateWorkspaceSidebarCollapsed(false, mockStorage, mockEventTarget)
  assert(
    restoredExpanded.sidebarCollapsed === false
      && restoredExpanded.sidebarProjectsCollapsed === true,
    "Toggling sidebarCollapsed must not clobber sidebarProjectsCollapsed",
  )

  assert(
    workspaceSidebar.includes("sidebar-brand-row")
      && workspaceSidebar.includes("sidebar-collapse-btn")
      && workspaceSidebar.includes("收起侧栏")
      && workspaceSidebar.includes("sidebar-section-toggle")
      && workspaceSidebar.includes("展开项目")
      && workspaceSidebar.includes("收起项目")
      && workspaceSidebar.includes("sidebar-projects-collapsed-link")
      && workspaceSidebar.includes("nav-count-compact")
      && workspaceSidebar.includes("SidebarExpandedScope")
      && !workspaceSidebar.includes("sidebar-devices-section")
      && !workspaceSidebar.includes("sidebar-conversations-section")
      && !workspaceSidebar.includes("日常主对话"),
    "WorkspaceSidebar must implement Direction A (5 core nav, collapsible projects, 56px icon rail mode, no devices or conversations lists)",
  )
  assert(
    applicationFrame.includes("COLLAPSED_LEFT_WIDTH = 56")
      && applicationFrame.includes("sidebarCollapsed")
      && applicationFrame.includes("toggleSidebarCollapsed")
      && applicationFrame.includes("sidebarProjectsCollapsed")
      && applicationFrame.includes("toggleSidebarProjectsCollapsed")
      && applicationFrame.includes("sidebar-expand-topbar-btn")
      && applicationFrame.includes("展开侧栏")
      && applicationFrame.includes("sidebar-collapsed")
      && applicationFrame.includes("href={CLIENT_DOWNLOADS_HREF}"),
    "ApplicationFrame must control 56px collapsed rail width, topbar expand toggle, and preserve Web download icon",
  )
  assert(
    compactStyles.includes(".demo-shell[class].sidebar-collapsed")
      && compactStyles.includes("--left-width: 56px")
      && compactStyles.includes(".demo-shell .left-sidebar.is-collapsed")
      && compactStyles.includes(".nav-count-compact")
      && compactStyles.includes(".sidebar-system-update-dot")
      && compactStyles.includes(".demo-shell .left-sidebar.is-collapsed .sidebar-avatar-popover"),
    "demo-workspace.css must style 56px collapsed icon rail, compact badges, desktop update dot, and non-clipped avatar popover",
  )
  assert(
    systemPage.includes("CLIENT_DOWNLOADS_ANCHOR")
      && systemPage.includes("MOBILE_PAIRING_ANCHOR")
      && systemPage.includes("DESKTOP_UPDATE_ANCHOR")
      && devicePanel.includes("id={MOBILE_PAIRING_ANCHOR}"),
    "/system must keep #client-downloads, #mobile-pairing, and #desktop-update anchors fully reachable",
  )
}

// ===== Item 109: Service Topology (Maimemo + Orca + Manual Key), Queue Troubleshooting, 4-Tier Memory Panorama & Project Bot Progress =====
{
  // 1. Web-only admin routes vs Desktop 1:1 /api/mobile/v1/ route mapping (updated for Item 119 Windows parity)
  assert(
    !isWebOnlyDesktopApiPath("/api/integrations/maimemo/config")
      && !isWebOnlyDesktopApiPath("/api/integrations/maimemo/test")
      && !isWebOnlyDesktopApiPath("/api/integrations/orca/config")
      && !isWebOnlyDesktopApiPath("/api/integrations/telegram/config")
      && !isWebOnlyDesktopApiPath("/api/integrations/telegram/test")
      && !isWebOnlyDesktopApiPath("/api/integrations/llm/config")
      && !isWebOnlyDesktopApiPath("/api/integrations/llm/test")
      && !isWebOnlyDesktopApiPath("/api/system/schedulers")
      && !isWebOnlyDesktopApiPath("/api/system/schedulers/daily_summary")
      && !isWebOnlyDesktopApiPath("/api/system/schedulers/daily_summary/run")
      && !isWebOnlyDesktopApiPath("/api/system/queues/failures")
      && !isWebOnlyDesktopApiPath("/api/system/queues/background/retry")
      && !isWebOnlyDesktopApiPath("/api/system/queues/analysis/clear-failed")
      && !isWebOnlyDesktopApiPath("/api/memory/overview")
      && !isWebOnlyDesktopApiPath("/api/memory/timeline/e1")
      && !isWebOnlyDesktopApiPath("/api/memory/working-state")
      && !isWebOnlyDesktopApiPath("/api/projects/p1/progress")
      && !isWebOnlyDesktopApiPath("/api/projects/p1/progress/e1/revert"),
    "isWebOnlyDesktopApiPath must allow Windows-parity topology/integration/scheduler/queue/memory/project routes on desktop",
  )

  const mappedOverview = mapWorkspacePathToDesktopMobilePath("GET", "/api/memory/overview")
  const mappedTimelinePatch = mapWorkspacePathToDesktopMobilePath("PATCH", "/api/memory/timeline/t1", { summary: "updated" })
  const mappedWorkingDelete = mapWorkspacePathToDesktopMobilePath("DELETE", "/api/memory/working-state", { reason: "reset" })
  const mappedProjectPatch = mapWorkspacePathToDesktopMobilePath("PATCH", "/api/projects/proj1", { allowBotAutoProgress: false })
  const mappedProgressList = mapWorkspacePathToDesktopMobilePath("GET", "/api/projects/proj1/progress?status=active&limit=30&offset=0")
  const mappedProgressRevert = mapWorkspacePathToDesktopMobilePath("POST", "/api/projects/proj1/progress/e1/revert", {})
  assert(
    mappedOverview.path === "/api/mobile/v1/memory/overview"
      && mappedTimelinePatch.method === "PATCH"
      && mappedTimelinePatch.path === "/api/mobile/v1/memory/timeline/t1"
      && mappedWorkingDelete.method === "DELETE"
      && mappedWorkingDelete.path === "/api/mobile/v1/memory/working-state"
      && mappedProjectPatch.method === "PATCH"
      && mappedProjectPatch.path === "/api/mobile/v1/projects/proj1"
      && mappedProgressList.path === "/api/mobile/v1/projects/proj1/progress"
      && mappedProgressList.query?.status === "active"
      && mappedProgressRevert.path === "/api/mobile/v1/projects/proj1/progress/e1/revert",
    "Desktop 1:1 path mapping must preserve methods, query params, and payloads for memory & project progress routes",
  )

  // 2. topology.maimemo & topology.orca normalization and SystemSnapshot integration
  const normMaimemo = normalizeMaimemoTopology({
    configured: true,
    source: "db",
    maskedKey: "********",
    status: "ok",
    lastSyncAt: "2026-12-24T03:00:00.000Z",
    lastStatus: "ok",
    errorMessage: null,
    today: { finished: 41, total: 100, remaining: 59, fetchedAt: "2026-12-24T03:00:00.000Z" },
    book: "英语一核心",
    dailyGoal: 50,
    cacheSeconds: 90,
  })
  const normOrca = normalizeOrcaTopology({
    configured: true,
    status: "fresh",
    lastSyncAt: "2026-12-24T03:00:00.000Z",
    staleAfterSeconds: 900,
    needsYou: 1,
    inProgress: 2,
    activeWorkers: 3,
    errorMessage: null,
  })
  assert(
    normMaimemo?.source === "db"
      && normMaimemo.maskedKey === "********"
      && normMaimemo.today?.finished === 41
      && normMaimemo.today?.remaining === 59
      && normMaimemo.book === "英语一核心"
      && normMaimemo.dailyGoal === 50
      && normMaimemo.cacheSeconds === 90
      && formatMaimemoStatusLabel(normMaimemo.status) === "正常"
      && formatMaimemoSourceLabel(normMaimemo.source) === "DB 托管"
      && normOrca?.status === "fresh"
      && normOrca.needsYou === 1
      && normOrca.inProgress === 2
      && normOrca.activeWorkers === 3
      && formatOrcaTopologyStatusLabel(normOrca.status) === "已同步"
      && normalizeMaimemoTopology(null) === null
      && normalizeOrcaTopology(null) === null,
    "normalizeMaimemoTopology and normalizeOrcaTopology must accurately normalize management.md topology shapes",
  )

  const sysTopologySnap = normalizeSystemStatus({
    apiBaseUrl: "http://127.0.0.1:3001",
    workspaceUrl: "http://127.0.0.1:5173",
    statusPayload: {
      status: "ok",
      runtime: { apiListening: true, sqliteConnected: true, timeZone: "Asia/Shanghai" },
      topology: {
        maimemo: normMaimemo,
        orca: normOrca,
      },
      queues: {
        background: { pending: 0, failed: 1 },
        analysis: { pending: 0, failed: 0 },
        conversation: { pending: 0, failed: 1 },
      },
    },
    readyPayload: null,
    healthPayload: { status: "ok" },
    failedJobs: [],
    queueFailures: normalizeQueueFailuresResponse({
      items: [
        {
          id: "j1",
          queue: "background",
          kind: "memory_analysis",
          errorMessage: "analysis_error",
          attempts: 4,
          createdAt: "2026-12-24 00:00:00",
          updatedAt: "2026-12-24 00:01:00",
          retryable: true,
        },
        {
          id: "c1",
          queue: "conversation",
          kind: "conversation",
          errorMessage: "failed",
          attempts: 2,
          createdAt: "2026-12-24 00:02:00",
          updatedAt: "2026-12-24 00:03:00",
          retryable: false,
        },
      ],
      limit: 30,
    }).items,
  })
  assert(
    sysTopologySnap.nodes.some((n) => n.id === "maimemo" && n.badge === "正常" && n.detail.includes("********"))
      && sysTopologySnap.nodes.some((n) => n.id === "orca" && n.badge === "已同步" && n.detail.includes("待确认 1"))
      && sysTopologySnap.totalFailedQueues === 2
      && sysTopologySnap.queueFailures.length === 2
      && sysTopologySnap.queueFailures[1]?.retryable === false
      && formatQueueKindLabel("memory_analysis") === "记忆分析任务"
      && formatQueueFailureError("analysis_error") === "分析模型调用失败",
    "normalizeSystemStatus must surface Maimemo & Orca topology nodes and unified queue failures",
  )

  // 3. Maimemo config PUT / clearApiKey / POST test / sync & Queue retry / clear-failed API contracts
  const maimemoCalls: Array<{ path: string; body?: unknown }> = []
  const savedMaimemo = await updateMaimemoConfig(
    { apiKey: "secret-demo-token", book: "英语一", dailyGoal: 60, cacheSeconds: 120 },
    {
      mutator: async <T,>(path: string, body: unknown): Promise<T> => {
        maimemoCalls.push({ path, body })
        return {
          configured: true,
          source: "db",
          maskedKey: "********",
          status: "configured",
          lastSyncAt: null,
          lastStatus: null,
          errorMessage: null,
          today: null,
          book: "英语一",
          dailyGoal: 60,
          cacheSeconds: 120,
        } as T
      },
    },
  )
  const clearedMaimemo = await updateMaimemoConfig(
    { clearApiKey: true },
    {
      mutator: async <T,>(path: string, body: unknown): Promise<T> => {
        maimemoCalls.push({ path, body })
        return {
          configured: true,
          source: "env",
          maskedKey: "********",
          status: "ok",
          lastSyncAt: "2026-12-24T03:00:00.000Z",
          lastStatus: "ok",
          errorMessage: null,
          today: null,
          book: null,
          dailyGoal: null,
          cacheSeconds: null,
        } as T
      },
    },
  )
  const testedMaimemo = await testMaimemoConnection(
    {},
    {
      mutator: async <T,>(path: string, body: unknown): Promise<T> => {
        maimemoCalls.push({ path, body })
        return { ok: true, status: "ok", errorMessage: null } as T
      },
    },
  )
  let syncedPath = ""
  await syncMaimemoNow({
    fetcher: async <T,>(path: string): Promise<T> => {
      syncedPath = path
      return { configured: true } as T
    },
  })
  assert(
    maimemoCalls[0]?.path === "/api/integrations/maimemo/config"
      && (maimemoCalls[0]?.body as { apiKey?: string; book?: string })?.book === "英语一"
      && savedMaimemo?.source === "db"
      && (maimemoCalls[1]?.body as { clearApiKey?: boolean })?.clearApiKey === true
      && clearedMaimemo?.source === "env"
      && maimemoCalls[2]?.path === "/api/integrations/maimemo/test"
      && testedMaimemo.ok === true
      && syncedPath === "/api/study/maimemo?refresh=1"
      && describeMaimemoConfigError(new PersonaApiError("rate_limited", 429), "err").includes("5 秒"),
    "Maimemo config/clear/test/sync client helpers must match management.md endpoints and payloads",
  )

  const queueCalls: Array<{ path: string; body?: unknown }> = []
  const fetchedFailures = await fetchSystemQueueFailures({
    queue: "all",
    limit: 30,
    fetcher: async <T,>(path: string): Promise<T> => {
      queueCalls.push({ path })
      return { items: [], limit: 30 } as T
    },
  })
  const retryRes = await retrySystemQueueFailure("analysis", { jobId: "a1" }, {
    mutator: async <T,>(path: string, body: unknown): Promise<T> => {
      queueCalls.push({ path, body })
      return {
        queue: "analysis",
        succeeded: 1,
        skipped: 0,
        failed: 0,
        reasons: { not_failed: 0, restricted: 0, execution_failed: 0 },
      } as T
    },
  })
  const clearRes = await clearSystemQueueFailures("conversation", { all: true }, {
    mutator: async <T,>(path: string, body: unknown): Promise<T> => {
      queueCalls.push({ path, body })
      return {
        queue: "conversation",
        succeeded: 2,
        skipped: 1,
        failed: 0,
        reasons: { not_failed: 0, restricted: 1, execution_failed: 0 },
      } as T
    },
  })
  assert(
    fetchedFailures.limit === 30
      && queueCalls[0]?.path === "/api/system/queues/failures?queue=all&limit=30"
      && queueCalls[1]?.path === "/api/system/queues/analysis/retry"
      && (queueCalls[1]?.body as { jobId?: string })?.jobId === "a1"
      && retryRes.succeeded === 1
      && queueCalls[2]?.path === "/api/system/queues/conversation/clear-failed"
      && (queueCalls[2]?.body as { all?: boolean })?.all === true
      && clearRes.succeeded === 2
      && clearRes.reasons.restricted === 1
      && describeQueueActionResult("clear", clearRes).includes("已清理 2 项")
      && normalizeQueueActionResult(null, "background").queue === "background",
    "Queue failure list, single/batch retry, and clear-failed helpers must match management.md contract",
  )

  // 4. 4-Tier Memory Overview (native + 404 fallback), L3 PATCH + pin, L4 working-state PATCH + DELETE
  const overviewNative = await getMemoryOverview({
    fetcher: async <T,>(path: string): Promise<T> => {
      assert(path === "/api/memory/overview", `Expected /api/memory/overview, got ${path}`)
      return {
        counts: { profile: 5, topics: 3, timelineEvents: 4, pendingProposals: 2, workingState: 1 },
      } as T
    },
  })
  const overviewFallback = await getMemoryOverview({
    fetcher: async <T,>(path: string): Promise<T> => {
      if (path === "/api/memory/overview") throw new PersonaApiError("not_found", 404)
      if (path.startsWith("/api/memory/profile")) return { items: [], total: 2, limit: 1, offset: 0 } as T
      if (path.startsWith("/api/memory/topics")) return { items: [], total: 1, limit: 1, offset: 0 } as T
      if (path.startsWith("/api/memory/timeline")) return { items: [], total: 3, limit: 1, offset: 0 } as T
      if (path.startsWith("/api/memory/proposals")) return { items: [], total: 1, limit: 1, offset: 0 } as T
      if (path === "/api/working-state") {
        return {
          workingState: {
            id: "primary",
            current_project_id: "p1",
            active_topics: ["系统"],
            current_questions: [],
            mode: "S1",
            state: "active",
            pinned: 1,
            updated_at: "2026-12-24 03:00:00",
          },
        } as T
      }
      return {} as T
    },
  })
  assert(
    !overviewNative.degraded
      && overviewNative.counts.profile === 5
      && overviewNative.counts.timelineEvents === 4
      && overviewNative.counts.workingState === 1
      && overviewFallback.degraded
      && overviewFallback.counts.profile === 2
      && overviewFallback.counts.topics === 1
      && overviewFallback.counts.timelineEvents === 3
      && overviewFallback.counts.pendingProposals === 1
      && overviewFallback.counts.workingState === 1
      && normalizeMemoryOverview({ counts: { profile: 1 } }).profile === 1,
    "getMemoryOverview must support GET /api/memory/overview and gracefully degrade on 404",
  )

  const memCalls: Array<{ path: string; body?: unknown }> = []
  const patchedTl = await updateMemoryTimeline(
    "tl-1",
    { date: "2026-12-24", type: "milestone", summary: "联调通过", pinned: true, reason: "修正" },
    {
      mutator: async <T,>(path: string, body: unknown): Promise<T> => {
        memCalls.push({ path, body })
        return {
          eventId: "ev-tl-patch",
          timeline: {
            id: "tl-1",
            date: "2026-12-24",
            type: "milestone",
            summary: "联调通过",
            pinned: 1,
            state: "active",
            created_at: "2026-12-24 03:00:00",
            reference_count: 0,
          },
        } as T
      },
    },
  )
  const pinnedTl = await pinMemoryTimeline(
    { id: "tl-1", pinned: false },
    {
      mutator: async <T,>(path: string, body: unknown): Promise<T> => {
        memCalls.push({ path, body })
        return {
          eventId: "ev-tl-pin",
          timeline: {
            id: "tl-1",
            date: "2026-12-24",
            type: "milestone",
            summary: "联调通过",
            pinned: 0,
            state: "active",
            created_at: "2026-12-24 03:00:00",
            reference_count: 0,
          },
        } as T
      },
    },
  )
  const wsPage = await listMemoryWorkingState({
    state: "active",
    fetcher: async <T,>(path: string): Promise<T> => {
      memCalls.push({ path })
      return {
        items: [{
          id: "primary",
          current_project_id: "proj-1",
          active_topics: ["考研"],
          current_questions: ["复习节奏"],
          mode: "S1",
          state: "active",
          pinned: 1,
          state_event_id: "w1",
          state_reason: "切换重点",
          updated_at: "2026-12-24 03:00:00",
        }],
        total: 1,
        limit: 20,
        offset: 0,
      } as T
    },
  })
  const wsSingle = await getMemoryWorkingState({
    fetcher: async <T,>(path: string): Promise<T> => {
      memCalls.push({ path })
      return {
        workingState: {
          id: "primary",
          current_project_id: "proj-1",
          active_topics: ["考研"],
          current_questions: ["复习节奏"],
          mode: "S1",
          state: "active",
          pinned: 1,
          updated_at: "2026-12-24 03:00:00",
        },
      } as T
    },
  })
  const patchedWs = await patchMemoryWorkingState(
    { activeTopics: ["系统拓扑"], pinned: true, state: "active", reason: "更新重点" },
    {
      mutator: async <T,>(path: string, body: unknown): Promise<T> => {
        memCalls.push({ path, body })
        return {
          eventId: "ev-ws-patch",
          workingState: {
            id: "primary",
            current_project_id: null,
            active_topics: ["系统拓扑"],
            current_questions: [],
            mode: "S1",
            state: "active",
            pinned: 1,
            updated_at: "2026-12-24 03:05:00",
          },
        } as T
      },
    },
  )
  const resetWs = await resetMemoryWorkingState(
    { reason: "清空重置" },
    {
      deleter: async <T,>(path: string, body?: unknown): Promise<T> => {
        memCalls.push({ path, body })
        return {
          eventId: "ev-ws-del",
          workingState: {
            id: "primary",
            current_project_id: null,
            active_topics: [],
            current_questions: [],
            mode: "S1",
            state: "active",
            pinned: 0,
            updated_at: "2026-12-24 03:10:00",
          },
        } as T
      },
    },
  )
  assert(
    memCalls[0]?.path === "/api/memory/timeline/tl-1"
      && patchedTl.timeline?.pinned === 1
      && memCalls[1]?.path === "/api/memory/timeline/pin"
      && pinnedTl.timeline?.pinned === 0
      && wsPage.total === 1
      && wsSingle.pinned === 1
      && memCalls[4]?.path === "/api/memory/working-state"
      && patchedWs.workingState?.active_topics[0] === "系统拓扑"
      && memCalls[5]?.path === "/api/memory/working-state"
      && (memCalls[5]?.body as { reason?: string })?.reason === "清空重置"
      && resetWs.workingState?.pinned === 0
      && normalizeMemoryWorkingStateRow(null) === null,
    "L3 timeline PATCH/pin and L4 working-state GET/PATCH/DELETE must conform to management.md",
  )

  // 5. Project allowBotAutoProgress, stage/progressPercent/latestProgress & /api/projects/:id/progress* CRUD + Bot author badge
  const normProj = normalizeRuntimeProject({
    id: "proj-109",
    name: "服务拓扑与进展联动",
    status: "active",
    topics: ["工作台"],
    summary: "验证 Bot 进展写入",
    created_at: "2026-12-20 00:00:00",
    updated_at: "2026-12-24 03:00:00",
    completed_at: null,
    archived_at: null,
    allowBotAutoProgress: true,
    stage: "验证",
    progressPercent: 80,
    latestProgress: {
      id: "pg-1",
      summary: "完成联调",
      authorType: "bot",
      authorName: "架构师",
      createdAt: "2026-12-24T03:00:00.000Z",
    },
  })
  const normEntry = normalizeProjectProgressEntry({
    id: "pg-1",
    projectId: "proj-109",
    summary: "完成联调",
    stage: "验证",
    progressPercent: 80,
    nextStep: "回归验证",
    authorType: "bot",
    authorName: "架构师",
    sourceRef: "orca:item:106",
    status: "active",
    previousProjectSnapshot: { stage: null, progressPercent: 0 },
    createdAt: "2026-12-24T03:00:00.000Z",
    updatedAt: "2026-12-24T03:00:00.000Z",
  })
  assert(
    normProj.allowBotAutoProgress === true
      && normProj.stage === "验证"
      && normProj.progressPercent === 80
      && normProj.latestProgress?.authorName === "架构师"
      && normEntry?.sourceRef === "orca:item:106"
      && formatProgressAuthorBadge({ authorType: "bot", authorName: "架构师" }) === "Bot · 架构师"
      && formatProgressAuthorBadge({ authorType: "bot", authorName: "考研规划师" }) === "Bot · 考研规划师"
      && formatProgressAuthorBadge({ authorType: "bot", authorName: "Bot" }) === "Bot"
      && formatProgressAuthorBadge({ authorType: "user", authorName: "User" }) === "主人",
    "Project progress normalization and Bot/User author badge formatting must match management.md",
  )

  const progressCalls: Array<{ path: string; body?: unknown }> = []
  const patchedProj = await patchRuntimeProjectProgressSettings("proj-109", { allowBotAutoProgress: false }, {
    mutator: async <T,>(path: string, body: unknown): Promise<T> => {
      progressCalls.push({ path, body })
      return { eventId: "ev-p1", project: { ...normProj, allowBotAutoProgress: false } } as T
    },
  })
  const listedProg = await listProjectProgress("proj-109", {
    status: "active",
    limit: 30,
    offset: 0,
    fetcher: async <T,>(path: string): Promise<T> => {
      progressCalls.push({ path })
      return { items: [normEntry], total: 1, limit: 30, offset: 0 } as T
    },
  })
  const addedProg = await addProjectProgress("proj-109", { summary: "人工补充", stage: "收尾", progressPercent: 90 }, {
    mutator: async <T,>(path: string, body: unknown): Promise<T> => {
      progressCalls.push({ path, body })
      return {
        eventId: "ev-p2",
        entry: { ...normEntry, id: "pg-2", authorType: "user", authorName: "User", summary: "人工补充", progressPercent: 90 },
        project: { ...normProj, stage: "收尾", progressPercent: 90 },
      } as T
    },
  })
  const editedProg = await updateProjectProgressEntry("proj-109", "pg-2", { progressPercent: 100, nextStep: null }, {
    mutator: async <T,>(path: string, body: unknown): Promise<T> => {
      progressCalls.push({ path, body })
      return {
        eventId: "ev-p3",
        entry: { ...normEntry, id: "pg-2", progressPercent: 100, nextStep: null },
        project: { ...normProj, progressPercent: 100 },
      } as T
    },
  })
  const revertedProg = await revertProjectProgressEntry("proj-109", "pg-2", {
    mutator: async <T,>(path: string, body: unknown): Promise<T> => {
      progressCalls.push({ path, body })
      return {
        eventId: "ev-p4",
        entry: { ...normEntry, id: "pg-2", status: "reverted" },
        project: { ...normProj, stage: "验证", progressPercent: 80 },
      } as T
    },
  })
  assert(
    progressCalls[0]?.path === "/api/projects/proj-109"
      && (progressCalls[0]?.body as { allowBotAutoProgress?: boolean })?.allowBotAutoProgress === false
      && patchedProj.project.allowBotAutoProgress === false
      && progressCalls[1]?.path === "/api/projects/proj-109/progress?status=active&limit=30&offset=0"
      && listedProg.total === 1
      && progressCalls[2]?.path === "/api/projects/proj-109/progress"
      && !("authorName" in (progressCalls[2]?.body as Record<string, unknown>))
      && addedProg.project.progressPercent === 90
      && progressCalls[3]?.path === "/api/projects/proj-109/progress/pg-2"
      && editedProg.project.progressPercent === 100
      && progressCalls[4]?.path === "/api/projects/proj-109/progress/pg-2/revert"
      && revertedProg.entry?.status === "reverted"
      && revertedProg.project.progressPercent === 80,
    "Project progress switch, list, add (without authorName), edit, and revert must match management.md",
  )

  // 6. UI wiring & zero window.confirm / alert / prompt across all Item 109 touched components
  const systemManagementSource = readFileSync(
    join(workspaceRoot, "src", "features", "system", "systemManagementApi.ts"),
    "utf-8",
  )
  const memoryOverviewStripSource = readFileSync(
    join(workspaceRoot, "src", "features", "memory", "MemoryOverviewStrip.tsx"),
    "utf-8",
  )
  const workingStateSource = readFileSync(
    join(workspaceRoot, "src", "features", "focus", "WorkingStatePage.tsx"),
    "utf-8",
  )
  const projectProgressSource = readFileSync(
    join(workspaceRoot, "src", "features", "projects", "ProjectProgressSection.tsx"),
    "utf-8",
  )
  const runtimeProjectsSource = readFileSync(
    join(workspaceRoot, "src", "features", "projects", "RuntimeProjectsPanel.tsx"),
    "utf-8",
  )
  const topologyControlPanelSource = readFileSync(
    join(workspaceRoot, "src", "features", "system", "TopologyControlPanel.tsx"),
    "utf-8",
  )
  const combinedSystemSource = `${systemPage}\n${topologyControlPanelSource}`
  assert(
    combinedSystemSource.includes("data-maimemo-config-panel")
      && combinedSystemSource.includes("clearApiKey: true")
      && combinedSystemSource.includes("testMaimemoConnection")
      && combinedSystemSource.includes("syncMaimemoNow")
      && combinedSystemSource.includes("fetchSystemQueueFailures")
      && combinedSystemSource.includes("retrySystemQueueFailure")
      && combinedSystemSource.includes("clearSystemQueueFailures")
      && aiMemory.includes("MemoryOverviewStrip")
      && aiMemory.includes("updateMemoryTimeline")
      && aiMemory.includes("pinMemoryTimeline")
      && aiReviewSource.includes("MemoryOverviewStrip")
      && workingStateSource.includes("patchMemoryWorkingState")
      && workingStateSource.includes("resetMemoryWorkingState")
      && projectProgressSource.includes("允许 Bot 自动补全进展")
      && projectProgressSource.includes("revertProjectProgressEntry")
      && projectProgressSource.includes("formatProgressAuthorBadge")
      && runtimeProjectsSource.includes("ProjectProgressSection")
      && planPageSource.includes("ProjectProgressSection"),
    "All Item 109/119 UI surfaces must wire topology/queues, 4-tier memory panorama, and project bot progress timeline",
  )
  for (const [label, src] of [
    ["SystemWorkspacePage.tsx", systemPage],
    ["systemManagementApi.ts", systemManagementSource],
    ["MemoryOverviewStrip.tsx", memoryOverviewStripSource],
    ["WorkingStatePage.tsx", workingStateSource],
    ["AiMemoryPage.tsx", aiMemory],
    ["AiReviewPage.tsx", aiReviewSource],
    ["ProjectProgressSection.tsx", projectProgressSource],
    ["RuntimeProjectsPanel.tsx", runtimeProjectsSource],
    ["PlanWorkspacePage.tsx", planPageSource],
  ]) {
    assert(
      !/window\.(confirm|alert|prompt)\(/.test(src),
      `${label} must never call native window.confirm/alert/prompt dialogs`,
    )
  }
}

// ===== Item 111 & 114: Study 3-Step Outline Tree, Phased Focus & MaiMemo Deep Diagnosis =====
{
  // 1. Desktop 1:1 Mobile API v1 route mapping for outline & diagnosis
  const outlineAndDiagRoutes: Array<[string, string, string]> = [
    ["GET", "/api/study/outline?subjectId=s2", "/api/mobile/v1/study/outline"],
    ["POST", "/api/study/outline/nodes", "/api/mobile/v1/study/outline/nodes"],
    ["PATCH", "/api/study/outline/nodes/n1", "/api/mobile/v1/study/outline/nodes/n1"],
    ["DELETE", "/api/study/outline/nodes/n1", "/api/mobile/v1/study/outline/nodes/n1"],
    ["GET", "/api/study/maimemo/diagnosis", "/api/mobile/v1/study/maimemo/diagnosis"],
    ["GET", "/api/study/maimemo/diagnosis?refresh=1", "/api/mobile/v1/study/maimemo/diagnosis"],
  ]
  for (const [method, webPath, expectedMobilePath] of outlineAndDiagRoutes) {
    const mapped = mapWorkspacePathToDesktopMobilePath(method, webPath)
    assert(
      mapped.method === method && mapped.path === expectedMobilePath && !isWebOnlyDesktopApiPath(webPath),
      `Desktop proxy must map ${method} ${webPath} 1:1 to ${expectedMobilePath}`,
    )
  }
  const mappedOutlineQuery = mapWorkspacePathToDesktopMobilePath("GET", "/api/study/outline?subjectId=s2")
  const mappedDiagRefresh = mapWorkspacePathToDesktopMobilePath("GET", "/api/study/maimemo/diagnosis?refresh=1")
  assert(
    mappedOutlineQuery.query?.subjectId === "s2" && mappedDiagRefresh.query?.refresh === "1",
    "Desktop proxy must preserve subjectId and refresh=1 query params for outline & diagnosis",
  )

  // 2. Item 111: activationState partitioning & 3-step subject aggregation
  const phasedOverview = normalizeStudyOverview({
    plan: {
      id: "p",
      title: "2028 考研",
      examYear: 2028,
      examDate: "2027-12-18",
      targetSchool: null,
      targetMajor: null,
      stage: "foundation",
      dailyTargetMinutes: 360,
      createdAt: "2027-03-01T00:00:00.000Z",
      updatedAt: "2027-03-01T00:00:00.000Z",
    },
    daysUntilExam: 292,
    subjects: [
      { id: "s1", planId: "p", key: "math1", activationState: "planned", totalNodes: 3, lectureDoneCount: 0, practiceDoneCount: 0, reviewDoneCount: 0, needsReviewCount: 0, weightedProgressPercent: 0, name: "数学一", color: "#4A6349", weeklyTargetMinutes: 900, preferredSlot: "morning", unitLabel: "讲", totalUnits: 36, completedUnits: 0, currentFocus: "", sortOrder: 0, archived: false, updatedAt: "", weekScheduledMinutes: 0, weekDoneMinutes: 0, totalDoneMinutes: 0 },
      { id: "s2", planId: "p", key: "english1", activationState: "active", totalNodes: 4, lectureDoneCount: 3, practiceDoneCount: 2, reviewDoneCount: 1, needsReviewCount: 2, weightedProgressPercent: 50, name: "英语一", color: "#3F6F8C", weeklyTargetMinutes: 420, preferredSlot: "afternoon", unitLabel: "单元", totalUnits: 30, completedUnits: 0, currentFocus: "", sortOrder: 1, archived: false, updatedAt: "", weekScheduledMinutes: 120, weekDoneMinutes: 60, totalDoneMinutes: 60 },
      { id: "s3", planId: "p", key: "politics", activationState: "planned", totalNodes: 3, lectureDoneCount: 0, practiceDoneCount: 0, reviewDoneCount: 0, needsReviewCount: 0, weightedProgressPercent: 0, name: "政治", color: "#A25E44", weeklyTargetMinutes: 240, preferredSlot: "evening", unitLabel: "章", totalUnits: 20, completedUnits: 0, currentFocus: "", sortOrder: 2, archived: false, updatedAt: "", weekScheduledMinutes: 0, weekDoneMinutes: 0, totalDoneMinutes: 0 },
      { id: "s4", planId: "p", key: "control_eng", activationState: "completed", totalNodes: 3, lectureDoneCount: 3, practiceDoneCount: 3, reviewDoneCount: 3, needsReviewCount: 0, weightedProgressPercent: 100, name: "控制工程", color: "#6F5B8E", weeklyTargetMinutes: 720, preferredSlot: "afternoon", unitLabel: "章", totalUnits: 12, completedUnits: 0, currentFocus: "", sortOrder: 3, archived: false, updatedAt: "", weekScheduledMinutes: 0, weekDoneMinutes: 0, totalDoneMinutes: 0 },
    ],
    activeSemester: null,
    todayBlocks: [],
    todayCourses: [],
    weekSummary: { weekStart: "2027-03-01", weekEnd: "2027-03-07", scheduledBlocks: 0, doneBlocks: 0, scheduledMinutes: 0, doneMinutes: 0 },
    streakDays: 0,
  })
  assert(phasedOverview !== null, "phasedOverview must normalize cleanly")
  const partitioned = partitionSubjectsByActivation(phasedOverview.subjects)
  assert(
    partitioned.active.length === 1
      && partitioned.active[0]?.key === "english1"
      && partitioned.active[0]?.weightedProgressPercent === 50
      && partitioned.active[0]?.needsReviewCount === 2
      && partitioned.planned.length === 2
      && partitioned.completed.length === 1
      && partitioned.completed[0]?.key === "control_eng",
    "partitionSubjectsByActivation must split subjects into active / planned / completed and keep 3-step counts",
  )

  // 3. Item 111: 2-level outline tree, Bot badge, CRUD & 409 children conflict
  const sampleOutline = normalizeStudyOutlineResponse({
    subjectId: "s2",
    activationState: "active",
    nodes: [
      {
        id: "m1",
        subjectId: "s2",
        parentId: null,
        title: "语法与长难句",
        sortOrder: 0,
        lectureDone: true,
        practiceDone: false,
        reviewDone: false,
        needsReview: false,
        notes: "重点拆解定语从句与倒装",
        source: "bot",
        sourceAuthor: "考研规划师",
        createdAt: "2027-01-01T00:00:00.000Z",
        updatedAt: "2027-01-01T00:00:00.000Z",
        children: [
          {
            id: "n1",
            subjectId: "s2",
            parentId: "m1",
            title: "三大从句拆分",
            sortOrder: 1,
            lectureDone: true,
            practiceDone: true,
            reviewDone: false,
            needsReview: true,
            notes: null,
            source: "user",
            sourceAuthor: null,
            createdAt: "2027-01-01T00:00:00.000Z",
            updatedAt: "2027-01-01T00:00:00.000Z",
          },
        ],
      },
    ],
    progress: {
      totalNodes: 2,
      lectureDoneCount: 2,
      practiceDoneCount: 1,
      reviewDoneCount: 0,
      needsReviewCount: 1,
      weightedProgressPercent: 50,
    },
    needsReview: [
      {
        id: "n1",
        subjectId: "s2",
        parentId: "m1",
        title: "三大从句拆分",
        sortOrder: 1,
        lectureDone: true,
        practiceDone: true,
        reviewDone: false,
        needsReview: true,
        notes: null,
        source: "user",
        sourceAuthor: null,
        createdAt: "2027-01-01T00:00:00.000Z",
        updatedAt: "2027-01-01T00:00:00.000Z",
      },
    ],
  })
  assert(
    sampleOutline !== null
      && sampleOutline.nodes.length === 1
      && sampleOutline.nodes[0]?.children.length === 1
      && sampleOutline.progress.weightedProgressPercent === 50
      && sampleOutline.needsReview.length === 1
      && flattenStudyOutlineNodes(sampleOutline.nodes).length === 2
      && formatOutlineNodeSourceBadge(sampleOutline.nodes[0]!) === "规划师 · 考研规划师"
      && formatOutlineNodeSourceBadge(sampleOutline.nodes[0]!.children[0]!) === null,
    "normalizeStudyOutlineResponse must preserve 2-level tree, progress, needsReview, and bot author badge",
  )

  const outlineCalls: Array<{ path: string; body?: unknown }> = []
  const fetchedOutline = await fetchStudyOutline("s2", {
    fetcher: async <T,>(path: string): Promise<T> => {
      outlineCalls.push({ path })
      return sampleOutline as T
    },
  })
  const createdNode = await createStudyOutlineNode(
    { subjectId: "s2", parentId: "m1", title: "非谓语动词" },
    {
      mutator: async <T,>(path: string, body: unknown): Promise<T> => {
        outlineCalls.push({ path, body })
        return {
          node: {
            id: "n2",
            subjectId: "s2",
            parentId: "m1",
            title: "非谓语动词",
            sortOrder: 2,
            lectureDone: false,
            practiceDone: false,
            reviewDone: false,
            needsReview: false,
            notes: null,
            source: "user",
            sourceAuthor: null,
            createdAt: "2027-01-02T00:00:00.000Z",
            updatedAt: "2027-01-02T00:00:00.000Z",
          },
        } as T
      },
    },
  )
  const patchedNode = await patchStudyOutlineNode(
    "n2",
    { lectureDone: true, needsReview: true },
    {
      mutator: async <T,>(path: string, body: unknown): Promise<T> => {
        outlineCalls.push({ path, body })
        return { node: { ...createdNode, lectureDone: true, needsReview: true } } as T
      },
    },
  )
  const deletedNode = await deleteStudyOutlineNode("n2", {
    deleter: async <T,>(path: string): Promise<T> => {
      outlineCalls.push({ path })
      return { id: "n2", deleted: true } as T
    },
  })
  const childrenConflict409 = new PersonaApiError("node has children", 409, { error: "node has children" })
  assert(
    fetchedOutline.subjectId === "s2"
      && outlineCalls[0]?.path === "/api/study/outline?subjectId=s2"
      && outlineCalls[1]?.path === "/api/study/outline/nodes"
      && outlineCalls[2]?.path === "/api/study/outline/nodes/n2"
      && patchedNode.lectureDone === true
      && patchedNode.needsReview === true
      && outlineCalls[3]?.path === "/api/study/outline/nodes/n2"
      && deletedNode.deleted === true
      && isStudyOutlineChildrenConflictError(childrenConflict409)
      && extractStudyOutlineDeleteErrorMessage(childrenConflict409).includes("子章节"),
    "Outline CRUD endpoints and 409 children conflict error extraction must match study-plan.md",
  )

  // 4. Item 111: Study block outlineNodeId & outlineStep binding
  const boundBlock = normalizeStudyBlock({
    id: "b-bound",
    planId: "p",
    subjectId: "s2",
    title: "长难句听课",
    date: "2027-03-01",
    startsAt: "2027-03-01T14:00:00+08:00",
    endsAt: "2027-03-01T15:30:00+08:00",
    durationMinutes: 90,
    status: "scheduled",
    notes: "",
    source: "manual",
    outlineNodeId: "n1",
    outlineStep: "practice",
    dayOffset: 0,
    completedAt: null,
    createdAt: "",
    updatedAt: "",
  })
  const blockMutCalls: Array<{ path: string; body: unknown }> = []
  await createStudyBlock(
    {
      subjectId: "s2",
      date: "2027-03-01",
      startsAt: "2027-03-01T14:00:00+08:00",
      endsAt: "2027-03-01T15:30:00+08:00",
      outlineNodeId: "n1",
      outlineStep: "practice",
    },
    {
      mutator: async <T,>(path: string, body: unknown): Promise<T> => {
        blockMutCalls.push({ path, body })
        return { block: boundBlock } as T
      },
    },
  )
  await patchStudyBlock(
    "b-bound",
    { outlineNodeId: null, outlineStep: null },
    {
      mutator: async <T,>(path: string, body: unknown): Promise<T> => {
        blockMutCalls.push({ path, body })
        return { block: { ...boundBlock, outlineNodeId: null, outlineStep: null } } as T
      },
    },
  )
  assert(
    boundBlock?.outlineNodeId === "n1"
      && boundBlock?.outlineStep === "practice"
      && studyOutlineStepLabel("lecture") === "听课"
      && studyOutlineStepLabel("practice") === "刷题"
      && studyOutlineStepLabel("review") === "二刷"
      && (blockMutCalls[0]?.body as { outlineNodeId?: string; outlineStep?: string })?.outlineNodeId === "n1"
      && (blockMutCalls[1]?.body as { outlineNodeId?: null; outlineStep?: null })?.outlineNodeId === null,
    "Study block outline binding and unbinding must conform to study-plan.md",
  )

  // 5. Item 114: MaiMemo deep diagnosis normalization, degradation & 409 configuration_changed single retry
  const fullDiag = normalizeMaimemoDiagnosisResponse({
    configured: true,
    status: "ok",
    cached: false,
    stale: false,
    errorMessage: null,
    asOf: "2026-12-24T12:00:00.000Z",
    partial: false,
    summary: {
      finished: 96,
      total: 150,
      studyMinutes: 54,
      newCount: 110,
      reviewCount: 40,
      unstartedCount: 30,
      inProgressCount: 24,
      trueNewCount: 48,
      knownRate: 0.6,
      trueNewDensity: 0.4,
    },
    batches: [
      { addedAt: "2026-12-24T02:00:00.000Z", total: 90, finished: 84, wellFamiliar: 40, familiar: 26, vague: 12, forget: 6, unstarted: 6, knownRate: 0.7857, trueNewDensity: 0.2143, kind: "screening" },
      { addedAt: "2026-12-24T06:30:00.000Z", total: 60, finished: 12, wellFamiliar: 1, familiar: 5, vague: 20, forget: 10, unstarted: 24, knownRate: 0.1667, trueNewDensity: 0.8333, kind: "high_density" },
    ],
    forecast: {
      next3Days: [
        { date: "2026-12-25", due: 185 },
        { date: "2026-12-26", due: 140 },
        { date: "2026-12-27", due: 110 },
      ],
      next3dTotal: 435,
      next7dTotal: 780,
      stickingCount: 19,
      riskLevel: "watch",
    },
    cognateClusters: [
      ["generate", "generation"],
      ["history", "historian", "historical"],
    ],
    recommendations: [
      { code: "cap", level: "watch", title: "按真生词控量", detail: "两轨合计每天以模糊和忘记 80–100 词为上限，达到上限就停新。" },
    ],
  })
  const unconfiguredDiag = normalizeMaimemoDiagnosisResponse({
    configured: false,
    status: "unconfigured",
    cached: false,
    stale: false,
    errorMessage: "尚未配置墨墨凭据",
  })
  const staleDiag = normalizeMaimemoDiagnosisResponse({
    configured: true,
    status: "rate_limited",
    cached: true,
    stale: true,
    errorMessage: "墨墨请求过于频繁，请稍后重试",
    asOf: "2026-12-24T11:30:00.000Z",
    partial: false,
    summary: fullDiag?.summary,
    batches: fullDiag?.batches,
    forecast: fullDiag?.forecast,
    cognateClusters: fullDiag?.cognateClusters,
    recommendations: fullDiag?.recommendations,
  })
  const partialDiag = normalizeMaimemoDiagnosisResponse({
    configured: true,
    status: "partial",
    cached: false,
    stale: false,
    errorMessage: "墨墨数据不完整，仅供参考",
    asOf: "2026-12-24T12:00:00.000Z",
    partial: true,
    summary: fullDiag?.summary,
    batches: [],
    forecast: fullDiag?.forecast,
    cognateClusters: [],
    recommendations: [],
  })
  const leakedErrDiag = normalizeMaimemoDiagnosisResponse({
    configured: true,
    status: "error",
    cached: false,
    stale: false,
    errorMessage: "Bearer secret_token failed on open.maimemo.com",
  })
  assert(
    fullDiag !== null
      && fullDiag.summary?.trueNewCount === 48
      && fullDiag.batches.length === 2
      && fullDiag.forecast?.riskLevel === "watch"
      && fullDiag.cognateClusters.length === 2
      && formatMaimemoRatePercent(0.7857) === "79%"
      && formatMaimemoBatchKindLabel("screening") === "高熟词快筛批"
      && formatMaimemoBatchKindLabel("high_density") === "高密度生词批"
      && formatMaimemoBatchKindLabel("mixed") === "混合批"
      && formatMaimemoRiskBadge("safe").label === "安全"
      && formatMaimemoRiskBadge("watch").label === "控速警戒"
      && formatMaimemoRiskBadge("avalanche_risk").label === "雪崩红线"
      && unconfiguredDiag?.status === "unconfigured"
      && unconfiguredDiag.summary === null
      && unconfiguredDiag.forecast === null
      && unconfiguredDiag.batches.length === 0
      && staleDiag?.stale === true
      && staleDiag.asOf === "2026-12-24T11:30:00.000Z"
      && staleDiag.summary?.trueNewCount === 48
      && partialDiag?.partial === true
      && partialDiag.status === "partial"
      && leakedErrDiag?.errorMessage !== null
      && !leakedErrDiag.errorMessage.includes("Bearer")
      && !leakedErrDiag.errorMessage.includes("open.maimemo.com"),
    "MaiMemo diagnosis normalizer must preserve 5 sections, never fabricate 0 metrics when unconfigured, and sanitize errors",
  )

  // 409 configuration_changed auto-discards state and retries exactly ONCE
  let diagCalls = 0
  let clearedCount = 0
  const retriedDiag = await fetchMaimemoDiagnosis({
    refresh: true,
    onConfigurationChanged: () => {
      clearedCount += 1
    },
    fetcher: async <T,>(path: string): Promise<T> => {
      diagCalls += 1
      assert(path === "/api/study/maimemo/diagnosis?refresh=1", "Diagnosis refresh must pass ?refresh=1")
      if (diagCalls === 1) {
        throw new PersonaApiError("configuration_changed", 409, { error: "configuration_changed" })
      }
      return fullDiag as T
    },
  })
  assert(
    diagCalls === 2
      && clearedCount === 1
      && retriedDiag.status === "ok"
      && isMaimemoConfigurationChangedError(new PersonaApiError("configuration_changed", 409, { code: "configuration_changed" })),
    "fetchMaimemoDiagnosis must discard local state and retry exactly once on 409 configuration_changed",
  )

  // Repeated 409 must NOT loop infinitely (max 1 retry = 2 total attempts)
  let loopCalls = 0
  let threwSecond409 = false
  try {
    await fetchMaimemoDiagnosis({
      fetcher: async () => {
        loopCalls += 1
        throw new PersonaApiError("configuration_changed", 409, { error: "configuration_changed" })
      },
    })
  } catch (err) {
    threwSecond409 = isMaimemoConfigurationChangedError(err)
  }
  assert(
    loopCalls === 2 && threwSecond409,
    "fetchMaimemoDiagnosis must cap 409 configuration_changed retry to at most 1 attempt",
  )

  // 6. UI wiring assertions: zero +1 remnants, zero native dialogs, full outline & diagnosis components
  const studyOutlinePanelSource = readFileSync(
    join(workspaceRoot, "src", "features", "study", "StudyOutlinePanel.tsx"),
    "utf-8",
  )
  const maimemoDiagnosisPanelSource = readFileSync(
    join(workspaceRoot, "src", "features", "study", "MaimemoDiagnosisPanel.tsx"),
    "utf-8",
  )
  const maimemoStripSource = readFileSync(
    join(workspaceRoot, "src", "features", "study", "MaimemoProgressStrip.tsx"),
    "utf-8",
  )
  assert(
    !studyPageSource.includes("handleStepSubjectUnit")
      && !studyPageSource.includes("study-unit-step-btn")
      && !studyPageSource.includes("incrementUnits")
      && studyPageSource.includes("partitionSubjectsByActivation")
      && studyPageSource.includes("待开启科目")
      && studyPageSource.includes("已完成科目")
      && studyPageSource.includes("StudyOutlinePanel")
      && studyPageSource.includes("MaimemoDiagnosisPanel")
      && studyPageSource.includes("outlineNodeId")
      && studyPageSource.includes("outlineStep")
      && STUDY_OUTLINE_STEP_OPTIONS.map(({ label }) => label).join("/") === "听课/刷题/二刷"
      && studyOutlinePanelSource.includes("STUDY_OUTLINE_STEP_OPTIONS")
      && studyOutlinePanelSource.includes('aria-haspopup="menu"')
      && studyOutlinePanelSource.includes("需二刷")
      && studyOutlinePanelSource.includes("薄弱待二刷")
      && studyOutlinePanelSource.includes("确认删除")
      && studyOutlinePanelSource.includes("extractStudyOutlineDeleteErrorMessage")
      && studyOutlinePanelSource.includes("formatOutlineNodeSourceBadge")
      && maimemoDiagnosisPanelSource.includes('data-diagnosis-block="summary"')
      && maimemoDiagnosisPanelSource.includes('data-diagnosis-block="batches"')
      && maimemoDiagnosisPanelSource.includes('data-diagnosis-block="forecast"')
      && maimemoDiagnosisPanelSource.includes('data-diagnosis-block="clusters-recommendations"')
      && maimemoDiagnosisPanelSource.includes('href="/system"')
      && maimemoDiagnosisPanelSource.includes("data-expanded-cluster"),
    "Item 111 & 114 UI surfaces must remove +1 blind counters and wire phased focus, 3-step outline tree, block bindings, and 4-block MaiMemo diagnosis",
  )
  for (const [label, src] of [
    ["StudyWorkspacePage.tsx", studyPageSource],
    ["StudyOutlinePanel.tsx", studyOutlinePanelSource],
    ["MaimemoDiagnosisPanel.tsx", maimemoDiagnosisPanelSource],
    ["MaimemoProgressStrip.tsx", maimemoStripSource],
    ["studyApi.ts", studyApiSource],
  ] as const) {
    assert(
      !/window\.(?:confirm|alert|prompt)\s*\(/.test(src),
      `${label} must never call native window.confirm/alert/prompt dialogs`,
    )
  }
}

// Item 122: Resizable Multi-Pane Layout, Narrow-Viewport Clamping & Adaptive Empty-Todo Space Allocation
{
  // 1. appearance.ts defaults, clamping, legacy fallback, auto card-height omission, and reset
  assert(
    defaultWorkspaceAppearance.sidebarWidth === SIDEBAR_WIDTH_DEFAULT
      && SIDEBAR_WIDTH_DEFAULT === 180
      && SIDEBAR_WIDTH_MIN === 156
      && SIDEBAR_WIDTH_MAX === 280
      && SIDEBAR_WIDTH_COLLAPSED === 56
      && defaultWorkspaceAppearance.rightRailWidthToday === RIGHT_RAIL_WIDTH_TODAY_DEFAULT
      && RIGHT_RAIL_WIDTH_TODAY_DEFAULT === 364
      && defaultWorkspaceAppearance.rightRailWidthAgent === RIGHT_RAIL_WIDTH_AGENT_DEFAULT
      && RIGHT_RAIL_WIDTH_AGENT_DEFAULT === 324
      && RIGHT_RAIL_WIDTH_MIN === 260
      && RIGHT_RAIL_WIDTH_MAX === 560
      && defaultWorkspaceAppearance.todayCenterSplitPercent === TODAY_SPLIT_PERCENT_DEFAULT
      && TODAY_SPLIT_PERCENT_DEFAULT === 50
      && TODAY_SPLIT_PERCENT_MIN === 35
      && TODAY_SPLIT_PERCENT_MAX === 65
      && Object.keys(defaultWorkspaceAppearance.todayCardHeights).length === 0,
    "Item 122 appearance defaults and bounds must match exact Plan B resizable pane specification",
  )

  const legacyPaneFallback = parseWorkspaceAppearance(
    JSON.stringify({ theme: "dark", homeLayout: "today-center", sidebarCollapsed: false }),
  )
  assert(
    legacyPaneFallback.sidebarWidth === 180
      && legacyPaneFallback.rightRailWidthToday === 364
      && legacyPaneFallback.rightRailWidthAgent === 324
      && legacyPaneFallback.todayCenterSplitPercent === 50
      && Object.keys(legacyPaneFallback.todayCardHeights).length === 0,
    "Legacy appearance payload without pane dimensions must safely fall back to defaults",
  )

  const clampedOutOfBounds = parseWorkspaceAppearance(
    JSON.stringify({
      sidebarWidth: 999,
      rightRailWidthToday: 120,
      rightRailWidthAgent: 900,
      todayCenterSplitPercent: 12,
      todayCardHeights: { todos: 10, study: 999, calendar: -50, unknown: 200 },
    }),
  )
  assert(
    clampedOutOfBounds.sidebarWidth === 280
      && clampedOutOfBounds.rightRailWidthToday === 260
      && clampedOutOfBounds.rightRailWidthAgent === 560
      && clampedOutOfBounds.todayCenterSplitPercent === 35
      && clampedOutOfBounds.todayCardHeights.todos === TODAY_CARD_HEIGHT_LIMITS.todos.min
      && clampedOutOfBounds.todayCardHeights.study === TODAY_CARD_HEIGHT_LIMITS.study.max
      && clampedOutOfBounds.todayCardHeights.calendar === undefined
      && !("calendar" in clampedOutOfBounds.todayCardHeights)
      && !("unknown" in clampedOutOfBounds.todayCardHeights),
    "Out-of-range pane widths, split percent, and card heights must be strictly clamped and invalid keys dropped",
  )

  const malformedPanePayload = parseWorkspaceAppearance(
    JSON.stringify({
      sidebarWidth: "wide",
      rightRailWidthToday: null,
      rightRailWidthAgent: Number.NaN,
      todayCenterSplitPercent: "60%",
      todayCardHeights: ["not-an-object"],
    }),
  )
  assert(
    malformedPanePayload.sidebarWidth === 180
      && malformedPanePayload.rightRailWidthToday === 364
      && malformedPanePayload.rightRailWidthAgent === 324
      && malformedPanePayload.todayCenterSplitPercent === 50
      && Object.keys(normalizeWorkspaceTodayCardHeights(["bad"])).length === 0
      && Object.keys(malformedPanePayload.todayCardHeights).length === 0,
    "Malformed non-numeric pane fields must cleanly fall back to defaults",
  )

  const paneStore = new Map<string, string>()
  const paneEvents: string[] = []
  const paneStorage = {
    getItem: (key: string) => paneStore.get(key) ?? null,
    setItem: (key: string, value: string) => {
      paneStore.set(key, value)
    },
  }
  const paneEventTarget = {
    dispatchEvent: (event: Event) => {
      paneEvents.push(event.type)
      return true
    },
  }

  const resized = updateWorkspacePaneLayout(
    {
      sidebarWidth: 232,
      rightRailWidthToday: 448,
      rightRailWidthAgent: 390,
      todayCenterSplitPercent: 58,
    },
    paneStorage,
    paneEventTarget,
  )
  assert(
    resized.sidebarWidth === 232
      && resized.rightRailWidthToday === 448
      && resized.rightRailWidthAgent === 390
      && resized.todayCenterSplitPercent === 58
      && readWorkspaceAppearance(paneStorage).rightRailWidthToday === 448
      && paneEvents.at(-1) === WORKSPACE_APPEARANCE_CHANGE_EVENT,
    "updateWorkspacePaneLayout must persist clamped dimensions and emit WORKSPACE_APPEARANCE_CHANGE_EVENT",
  )

  const withTodosHeight = updateWorkspaceTodayCardHeight("todos", 184, paneStorage, paneEventTarget)
  const withStudyHeight = updateWorkspaceTodayCardHeight("study", 310, paneStorage, paneEventTarget)
  assert(
    withTodosHeight.todayCardHeights.todos === 184
      && withStudyHeight.todayCardHeights.todos === 184
      && withStudyHeight.todayCardHeights.study === 310,
    "updateWorkspaceTodayCardHeight must persist per-card heights without clobbering sibling cards",
  )
  const clearedTodosAuto = updateWorkspaceTodayCardHeight("todos", null, paneStorage, paneEventTarget)
  assert(
    clearedTodosAuto.todayCardHeights.todos === undefined
      && !("todos" in clearedTodosAuto.todayCardHeights)
      && clearedTodosAuto.todayCardHeights.study === 310,
    "Resetting a card height to null must omit the key so auto adaptive mode writes zero hardcoded pixels",
  )

  const resetPaneOnly = resetWorkspacePaneLayout(paneStorage, paneEventTarget)
  assert(
    resetPaneOnly.sidebarWidth === 180
      && resetPaneOnly.rightRailWidthToday === 364
      && resetPaneOnly.rightRailWidthAgent === 324
      && resetPaneOnly.todayCenterSplitPercent === 50
      && Object.keys(resetPaneOnly.todayCardHeights).length === 0,
    "resetWorkspacePaneLayout must reset all pane widths, split ratio, and card heights",
  )

  // /system?tab=settings reset button saves defaultWorkspaceAppearance and must clear customized dimensions
  updateWorkspacePaneLayout({ sidebarWidth: 260, rightRailWidthToday: 520, todayCenterSplitPercent: 62 }, paneStorage, paneEventTarget)
  updateWorkspaceTodayCardHeight("calendar", 360, paneStorage, paneEventTarget)
  const fullReset = saveWorkspaceAppearance(defaultWorkspaceAppearance, paneStorage, paneEventTarget)
  assert(
    fullReset.sidebarWidth === 180
      && fullReset.rightRailWidthToday === 364
      && fullReset.rightRailWidthAgent === 324
      && fullReset.todayCenterSplitPercent === 50
      && Object.keys(fullReset.todayCardHeights).length === 0
      && aiSettings.includes("updateAppearance(defaultWorkspaceAppearance)"),
    "Settings '恢复外观默认' must reset all persisted pane widths, split ratio, and custom card heights",
  )

  // 2. Deterministic multi-viewport clamping tests across 1024 / 1180 / 1280 / 1366 / 1440
  for (const vw of [1024, 1180, 1280, 1366, 1440]) {
    // Case A: Extreme wide preferences (left=280, right=560) with right pane open
    const extreme = computeEffectiveShellWidths({
      viewportWidth: vw,
      requestedLeftWidth: 280,
      requestedRightWidth: 560,
      sidebarCollapsed: false,
      hasRightPane: true,
    })
    assert(
      extreme.centerWidth >= SHELL_MIN_CENTER_WIDTH
        && extreme.leftWidth >= SIDEBAR_WIDTH_MIN
        && extreme.leftWidth <= SIDEBAR_WIDTH_MAX
        && extreme.rightWidth >= RIGHT_RAIL_WIDTH_MIN
        && extreme.rightWidth <= RIGHT_RAIL_WIDTH_MAX
        && extreme.leftWidth + extreme.rightWidth + extreme.centerWidth + extreme.chromeOverhead <= vw,
      `computeEffectiveShellWidths(${vw}px, max sides) must preserve center >= 420px and zero horizontal overflow`,
    )

    // Case B: Default widths (left=180, right=364)
    const defaults = computeEffectiveShellWidths({
      viewportWidth: vw,
      requestedLeftWidth: 180,
      requestedRightWidth: 364,
      sidebarCollapsed: false,
      hasRightPane: true,
    })
    assert(
      defaults.leftWidth === 180
        && defaults.rightWidth === 364
        && defaults.centerWidth >= SHELL_MIN_CENTER_WIDTH
        && !defaults.clamped
        && defaults.leftWidth + defaults.rightWidth + defaults.centerWidth + defaults.chromeOverhead <= vw,
      `computeEffectiveShellWidths(${vw}px, defaults) must fit without clamping and keep center >= 420px`,
    )

    // Case C: Collapsed sidebar (56px) + wide right rail (560px)
    const collapsedWideRight = computeEffectiveShellWidths({
      viewportWidth: vw,
      requestedLeftWidth: 280,
      requestedRightWidth: 560,
      sidebarCollapsed: true,
      hasRightPane: true,
    })
    assert(
      collapsedWideRight.leftWidth === SIDEBAR_WIDTH_COLLAPSED
        && collapsedWideRight.centerWidth >= SHELL_MIN_CENTER_WIDTH
        && collapsedWideRight.rightWidth >= RIGHT_RAIL_WIDTH_MIN
        && collapsedWideRight.leftWidth + collapsedWideRight.rightWidth + collapsedWideRight.centerWidth + collapsedWideRight.chromeOverhead <= vw,
      `computeEffectiveShellWidths(${vw}px, collapsed sidebar) must lock left to 56px and prevent overflow`,
    )

    // Case D: Right pane closed
    const noRight = computeEffectiveShellWidths({
      viewportWidth: vw,
      requestedLeftWidth: 280,
      requestedRightWidth: 560,
      sidebarCollapsed: false,
      hasRightPane: false,
    })
    assert(
      noRight.rightWidth === 0
        && noRight.leftWidth === 280
        && noRight.centerWidth >= SHELL_MIN_CENTER_WIDTH
        && noRight.leftWidth + noRight.centerWidth + noRight.chromeOverhead <= vw,
      `computeEffectiveShellWidths(${vw}px, no right pane) must zero rightWidth and avoid overflow`,
    )
  }

  // Verify 1024px & 1180px actually clamp maxed sides while 1366px & 1440px do not
  const clamp1024 = computeEffectiveShellWidths({
    viewportWidth: 1024,
    requestedLeftWidth: 280,
    requestedRightWidth: 560,
    sidebarCollapsed: false,
    hasRightPane: true,
  })
  const clamp1180 = computeEffectiveShellWidths({
    viewportWidth: 1180,
    requestedLeftWidth: 280,
    requestedRightWidth: 560,
    sidebarCollapsed: false,
    hasRightPane: true,
  })
  const wide1366 = computeEffectiveShellWidths({
    viewportWidth: 1366,
    requestedLeftWidth: 280,
    requestedRightWidth: 560,
    sidebarCollapsed: false,
    hasRightPane: true,
  })
  const ultraNarrow720 = computeEffectiveShellWidths({
    viewportWidth: 720,
    requestedLeftWidth: 280,
    requestedRightWidth: 560,
    sidebarCollapsed: false,
    hasRightPane: true,
  })
  assert(
    clamp1024.clamped
      && clamp1024.centerWidth >= 420
      && clamp1180.clamped
      && clamp1180.centerWidth >= 420
      && !wide1366.clamped
      && wide1366.leftWidth === 280
      && wide1366.rightWidth === 560
      && ultraNarrow720.clamped
      && ultraNarrow720.leftWidth + ultraNarrow720.rightWidth + ultraNarrow720.centerWidth + ultraNarrow720.chromeOverhead <= 720,
    "computeEffectiveShellWidths must smoothly clamp narrow windows while preserving exact user sizes on wide screens and never overflowing even at 720px",
  )

  // 3. Component & CSS contracts: PaneResizeHandle accessibility, sidebar-collapsed handle hiding,
  //    adaptive empty-todo layout, export:desktop safety, and zero native dialogs
  assert(
    paneResizeHandleSource.includes('role="separator"')
      && paneResizeHandleSource.includes("aria-orientation={orientation}")
      && paneResizeHandleSource.includes("aria-label={label}")
      && paneResizeHandleSource.includes("aria-valuemin={min}")
      && paneResizeHandleSource.includes("aria-valuemax={max}")
      && paneResizeHandleSource.includes("aria-valuenow={roundedValue}")
      && paneResizeHandleSource.includes("tabIndex={0}")
      && paneResizeHandleSource.includes("ArrowLeft")
      && paneResizeHandleSource.includes("ArrowRight")
      && paneResizeHandleSource.includes("ArrowUp")
      && paneResizeHandleSource.includes("ArrowDown")
      && paneResizeHandleSource.includes('"Home"')
      && paneResizeHandleSource.includes("onDoubleClick")
      && paneResizeHandleSource.includes("setPointerCapture")
      && paneResizeHandleSource.includes("requestAnimationFrame")
      && paneResizeHandleSource.includes("workspace-pane-resizing"),
    "PaneResizeHandle must implement full ARIA separator semantics, keyboard step/Home reset, double-click reset, pointer capture, and rAF throttling",
  )

  assert(
    applicationFrame.includes("computeEffectiveShellWidths")
      && applicationFrame.includes("ResizeObserver")
      && applicationFrame.includes("left-handle-spacer")
      && applicationFrame.includes('dataHandleId="shell-left"')
      && applicationFrame.includes('dataHandleId="shell-right-dock"')
      && applicationFrame.includes("--today-right-width")
      && !applicationFrame.includes("WIDTHS_STORAGE_KEY"),
    "ApplicationFrame must hide left resize handle when sidebar is collapsed, observe viewport width, and persist all widths through appearance.ts",
  )

  assert(
    overview.includes("<PaneResizeHandle")
      && overview.includes('dataHandleId="today-center-split"')
      && overview.includes('dataHandleId="today-card-todos"')
      && overview.includes('dataHandleId="today-card-study"')
      && overview.includes('dataHandleId="today-card-calendar"')
      && overview.includes("home-right-agent")
      && overview.includes("home-right-today")
      && overview.includes("data-todo-density={todoDensity}")
      && overview.includes("is-${todoDensity}")
      && overview.includes("--today-split-left")
      && overview.includes("--card-custom-height"),
    "WorkspaceOverview must mount center/rail, column-split, and adjacent-card resize handles plus empty/sparse todo density classes",
  )

  assert(
    compactStyles.includes("body.workspace-pane-resizing")
      && compactStyles.includes(".demo-shell .pane-resize-handle.is-vertical")
      && compactStyles.includes(".demo-shell .pane-resize-handle.is-horizontal")
      && compactStyles.includes(".demo-shell .today-stage-todos.is-empty")
      && compactStyles.includes(".demo-shell .today-stage-todos.is-sparse")
      && compactStyles.includes(".demo-shell .today-stage-todos.has-custom-height")
      && compactStyles.includes("var(--today-right-width")
      && compactStyles.includes("var(--today-split-left"),
    "demo-workspace.css must style resizable handles, adaptive empty/sparse todos, custom card heights, and narrow-window anti-clipping",
  )

  for (const [label, src] of [
    ["PaneResizeHandle.tsx", paneResizeHandleSource],
    ["appearance.ts", appearance],
    ["ApplicationFrame.tsx", applicationFrame],
    ["WorkspaceOverview.tsx", overview],
  ] as const) {
    assert(
      !/window\.(?:confirm|alert|prompt)\s*\(/.test(src),
      `${label} must never call native window.confirm/alert/prompt dialogs`,
    )
  }
}

// ===== v1.5.0 Frontend Overhaul: Item 119 (Interactive Topology + Desktop Parity + 03:00 Cutoff) + Item 124 (Obsidian Hotkeys) + Item 126 (Sidebar Sessions + Pin/Drag Reorder + Today Card Reorder) =====
{
  // ---- Item 119: Desktop 1:1 /api/mobile/v1 Mapping, Masked Secret Guard, 409 scheduler_busy, Full Topology & 03:00 Study Cutoff ----
  const parityRoutes: ReadonlyArray<[string, string, string]> = [
    ["GET", "/api/status", "/api/mobile/v1/status"],
    ["GET", "/api/integrations/maimemo/config", "/api/mobile/v1/integrations/maimemo/config"],
    ["PUT", "/api/integrations/maimemo/config", "/api/mobile/v1/integrations/maimemo/config"],
    ["POST", "/api/integrations/maimemo/test", "/api/mobile/v1/integrations/maimemo/test"],
    ["GET", "/api/integrations/orca/config", "/api/mobile/v1/integrations/orca/config"],
    ["PUT", "/api/integrations/orca/config", "/api/mobile/v1/integrations/orca/config"],
    ["GET", "/api/integrations/telegram/config", "/api/mobile/v1/integrations/telegram/config"],
    ["PUT", "/api/integrations/telegram/config", "/api/mobile/v1/integrations/telegram/config"],
    ["POST", "/api/integrations/telegram/test", "/api/mobile/v1/integrations/telegram/test"],
    ["GET", "/api/integrations/llm/config", "/api/mobile/v1/integrations/llm/config"],
    ["PUT", "/api/integrations/llm/config", "/api/mobile/v1/integrations/llm/config"],
    ["POST", "/api/integrations/llm/test", "/api/mobile/v1/integrations/llm/test"],
    ["GET", "/api/system/schedulers", "/api/mobile/v1/system/schedulers"],
    ["PUT", "/api/system/schedulers/daily_summary", "/api/mobile/v1/system/schedulers/daily_summary"],
    ["POST", "/api/system/schedulers/obsidian_snapshot/run", "/api/mobile/v1/system/schedulers/obsidian_snapshot/run"],
    ["GET", "/api/system/queues/failures?queue=all&limit=30", "/api/mobile/v1/system/queues/failures"],
    ["POST", "/api/system/queues/background/retry", "/api/mobile/v1/system/queues/background/retry"],
    ["POST", "/api/system/queues/analysis/clear-failed", "/api/mobile/v1/system/queues/analysis/clear-failed"],
  ]
  for (const [method, webPath, expectedMobilePath] of parityRoutes) {
    const mapped = mapWorkspacePathToDesktopMobilePath(method, webPath)
    assert(
      mapped.method === method
        && mapped.path === expectedMobilePath
        && !isWebOnlyDesktopApiPath(webPath),
      `Item 119 desktop parity must map ${method} ${webPath} 1:1 to ${expectedMobilePath}`,
    )
  }

  // Masked placeholder secret must NEVER be submitted to backend
  assert(
    isMaskedSecretPlaceholder("********")
      && isMaskedSecretPlaceholder("****")
      && !isMaskedSecretPlaceholder("real-token-1234567890"),
    "isMaskedSecretPlaceholder must reject asterisk masks and allow real credentials",
  )

  let leakedMaskCall = false
  const failMutator = async <T,>(): Promise<T> => {
    leakedMaskCall = true
    return {} as T
  }
  const maskedAttempts = [
    () => updateMaimemoConfig({ apiKey: "********" }, { mutator: failMutator }),
    () => testMaimemoConnection({ apiKey: "********" }, { mutator: failMutator }),
    () => updateOrcaConfig({ syncToken: "********" }, { mutator: failMutator }),
    () => updateTelegramConfig({ botToken: "********" }, { mutator: failMutator }),
    () => updateLlmConfig({ apiKey: "********" }, { mutator: failMutator }),
  ]
  for (const attempt of maskedAttempts) {
    let rejected = false
    try {
      await attempt()
    } catch (error) {
      rejected = error instanceof PersonaApiError && error.status === 400
    }
    assert(rejected && !leakedMaskCall, "Masked secret placeholder must be rejected client-side before sending HTTP request")
  }

  // Schedulers, Orca, Telegram, LLM API client contracts & 409 scheduler_busy handling
  const busyErrText = describeSchedulerError(new PersonaApiError("scheduler_busy", 409), "fallback")
  const vaultErrText = describeSchedulerError(new PersonaApiError("vault_required", 400), "fallback")
  const parsedChatIdsOk = parseTelegramAllowedChatIds("-100123456, 789012, -100123456")
  const parsedChatIdsBad = parseTelegramAllowedChatIds("0, abc")
  assert(
    busyErrText.includes("正在运行中")
      && vaultErrText.includes("Vault")
      && parsedChatIdsOk.valid
      && parsedChatIdsOk.ids.length === 2
      && parsedChatIdsOk.ids[0] === -100123456
      && !parsedChatIdsBad.valid
      && formatSchedulerLabel("daily_summary") === "每日总结定时任务"
      && formatSchedulerLabel("obsidian_snapshot") === "Obsidian 快照定时任务"
      && formatConfigSourceLabel("db") === "DB 覆盖"
      && describeOrcaConfigError(new PersonaApiError("invalid_config", 400), "err").includes("16 字节")
      && describeTelegramConfigError(new PersonaApiError("unconfigured", 400), "err").includes("Bot Token")
      && describeLlmConfigError(new PersonaApiError("invalid_config", 400), "err").includes("新密钥"),
    "Item 119 error formatters and Telegram chat ID parser must match management.md rules",
  )

  const mgmtCalls: Array<{ path: string; body: unknown }> = []
  const schedUpdated = await updateSystemScheduler("daily_summary", { enabled: true, scheduleTime: "03:15" }, {
    mutator: async <T,>(path: string, body: unknown): Promise<T> => {
      mgmtCalls.push({ path, body })
      return {
        id: "daily_summary",
        enabled: true,
        scheduleTime: "03:15",
        lastRunAt: "2026-12-24 16:05:00",
        lastStatus: "succeeded",
        lastError: null,
        nextRunAt: "2026-12-25T19:15:00.000Z",
        source: { enabled: "db", scheduleTime: "db" },
      } as T
    },
  })
  const schedRun = await runSystemScheduler("obsidian_snapshot", {
    mutator: async <T,>(path: string, body: unknown): Promise<T> => {
      mgmtCalls.push({ path, body })
      return {
        ok: true,
        id: "obsidian_snapshot",
        enabled: false,
        scheduleTime: "00:15",
        lastRunAt: "2026-12-25 00:00:00",
        lastStatus: "succeeded",
        lastError: null,
        nextRunAt: null,
        source: { enabled: "db", scheduleTime: "env" },
      } as T
    },
  })
  const tgTested = await testTelegramConnection({
    mutator: async <T,>(path: string, body: unknown): Promise<T> => {
      mgmtCalls.push({ path, body })
      return { ok: true, username: "today_helper_bot", errorMessage: null } as T
    },
  })
  const llmTested = await testLlmConnection({
    mutator: async <T,>(path: string, body: unknown): Promise<T> => {
      mgmtCalls.push({ path, body })
      return { ok: true, status: "ok", latencyMs: 82, model: "deepseek-chat", errorMessage: null } as T
    },
  })
  const orcaSaved = await updateOrcaConfig({ enabled: false, staleAfterSeconds: 600, syncToken: null }, {
    mutator: async <T,>(path: string, body: unknown): Promise<T> => {
      mgmtCalls.push({ path, body })
      return {
        enabled: false,
        configured: false,
        staleAfterSeconds: 600,
        maskedToken: null,
        source: { enabled: "db", staleAfterSeconds: "db", syncToken: "db" },
      } as T
    },
  })
  const tgSaved = await updateTelegramConfig({ enabled: true, allowedChatIds: [-100123] }, {
    mutator: async <T,>(path: string, body: unknown): Promise<T> => {
      mgmtCalls.push({ path, body })
      return {
        enabled: true,
        configured: true,
        status: "running",
        maskedToken: "********",
        maskedChatIds: ["********"],
        note: "running",
        requiresRestart: true,
        source: { enabled: "db", botToken: "env", allowedChatIds: "db" },
      } as T
    },
  })
  const llmSaved = await updateLlmConfig({ model: "deepseek-chat", apiKey: null }, {
    mutator: async <T,>(path: string, body: unknown): Promise<T> => {
      mgmtCalls.push({ path, body })
      return {
        provider: "deepseek",
        model: "deepseek-chat",
        baseUrl: "https://api.deepseek.com/v1/chat/completions",
        configured: false,
        maskedApiKey: null,
        source: { model: "db", baseUrl: "env", apiKey: "db" },
      } as T
    },
  })
  assert(
    mgmtCalls[0]?.path === "/api/system/schedulers/daily_summary"
      && schedUpdated?.scheduleTime === "03:15"
      && mgmtCalls[1]?.path === "/api/system/schedulers/obsidian_snapshot/run"
      && schedRun.ok === true
      && tgTested.ok === true && tgTested.username === "today_helper_bot"
      && llmTested.ok === true && llmTested.latencyMs === 82
      && orcaSaved?.staleAfterSeconds === 600 && (mgmtCalls[4]?.body as { syncToken?: unknown })?.syncToken === null
      && tgSaved?.requiresRestart === true
      && llmSaved?.provider === "deepseek" && llmSaved.configured === false
      && normalizeOrcaConfig(orcaSaved)?.enabled === false
      && normalizeTelegramConfig(tgSaved)?.requiresRestart === true
      && normalizeLlmConfig(llmSaved)?.model === "deepseek-chat"
      && normalizeSchedulerList({ schedulers: [schedUpdated] }).length === 1,
    "Item 119 management API helpers & normalizers must strictly align with management.md",
  )

  // Full 6-section desktop topology status normalization (zero "未上报")
  const fullDesktopTopo = normalizeSystemStatus({
    apiBaseUrl: "https://workbench.knotcloud.me/persona-api/",
    workspaceUrl: "http://tauri.localhost",
    statusPayload: {
      status: "ok",
      runtime: { apiListening: true, sqliteConnected: true, timeZone: "Asia/Shanghai" },
      topology: {
        maimemo: {
          configured: true,
          source: "db",
          maskedKey: "********",
          status: "ok",
          lastSyncAt: "2026-12-26T02:30:00.000Z",
          lastStatus: "ok",
          errorMessage: null,
          today: { finished: 45, total: 100, remaining: 55, fetchedAt: "2026-12-26T02:30:00.000Z" },
          book: "英语一核心",
          dailyGoal: 100,
          cacheSeconds: 90,
        },
        orca: {
          configured: true,
          enabled: true,
          status: "fresh",
          lastSyncAt: "2026-12-26T02:40:00.000Z",
          staleAfterSeconds: 900,
          needsYou: 1,
          inProgress: 2,
          activeWorkers: 2,
          errorMessage: null,
        },
        telegram: {
          enabled: true,
          configured: true,
          status: "running",
          maskedToken: "********",
          maskedChatIds: ["********"],
          note: "running",
          requiresRestart: false,
          source: { enabled: "db", botToken: "env", allowedChatIds: "db" },
        },
        llm: {
          provider: "deepseek",
          model: "deepseek-chat",
          baseUrl: "https://api.deepseek.com/v1/chat/completions",
          configured: true,
          maskedApiKey: "********",
          source: { model: "db", baseUrl: "env", apiKey: "db" },
        },
        schedulers: [
          {
            id: "daily_summary",
            enabled: true,
            scheduleTime: "00:05",
            lastRunAt: "2026-12-25 16:05:00",
            lastStatus: "succeeded",
            lastError: null,
            nextRunAt: "2026-12-26T16:05:00.000Z",
            source: { enabled: "env", scheduleTime: "env" },
          },
          {
            id: "obsidian_snapshot",
            enabled: false,
            scheduleTime: "23:30",
            lastRunAt: null,
            lastStatus: null,
            lastError: null,
            nextRunAt: null,
            source: { enabled: "db", scheduleTime: "db" },
          },
        ],
        queues: {
          background: { pending: 0, failed: 1 },
          analysis: { pending: 0, failed: 0 },
          conversation: { pending: 0, failed: 0 },
        },
      },
    },
    readyPayload: null,
    healthPayload: { ok: true },
    failedJobs: [],
  })
  assert(
    fullDesktopTopo.nodes.every((n) => n.badge !== "未上报")
      && fullDesktopTopo.schedulerItems.length === 2
      && fullDesktopTopo.llmConfig?.model === "deepseek-chat"
      && fullDesktopTopo.telegramConfig?.status === "running"
      && fullDesktopTopo.totalFailedQueues === 1,
    "Full topology payload from Windows /api/mobile/v1/status must hydrate every node without 未上报 placeholders",
  )

  // 03:00 Study Day Cutoff alignment
  const cutoffOverview = normalizeStudyOverview({
    plan: {
      id: "p1",
      title: "2028 考研",
      examYear: 2028,
      examDate: "2027-12-18",
      targetSchool: null,
      targetMajor: null,
      stage: "foundation",
      dailyTargetMinutes: 360,
      createdAt: "2026-12-25T00:00:00.000Z",
      updatedAt: "2026-12-25T00:00:00.000Z",
    },
    dayCutoffHour: 3,
    currentStudyDate: "2026-12-25",
    daysUntilExam: 358,
    subjects: [],
    activeSemester: null,
    todayBlocks: [],
    todayCourses: [],
    weekSummary: { weekStart: "2026-12-21", weekEnd: "2026-12-27", scheduledBlocks: 0, doneBlocks: 0, scheduledMinutes: 0, doneMinutes: 0 },
    streakDays: 3,
  })
  assert(
    cutoffOverview !== null
      && cutoffOverview.dayCutoffHour === 3
      && cutoffOverview.currentStudyDate === "2026-12-25"
      && resolveEffectiveStudyDate(cutoffOverview, "2026-12-26") === "2026-12-25"
      && resolveEffectiveStudyDate(null, "2026-12-26") === "2026-12-26"
      && formatStudyCutoffBadge(cutoffOverview.dayCutoffHour) === "03:00 切日",
    "Study overview must honor backend dayCutoffHour=3 and currentStudyDate over local calendar date after midnight",
  )

  // ---- Item 124: Obsidian Hotkeys, Platform Formatting, Conflict Detection/Resolution, IME & Input Anti-Misfire ----
  assert(
    formatHotkeyDisplay("Mod+K", "windows") === "Ctrl K"
      && formatHotkeyDisplay("Mod+K", "mac") === "⌘ K"
      && formatHotkeyDisplay("Mod+Shift+L", "windows") === "Ctrl Shift L"
      && formatHotkeyDisplay("Mod+Shift+L", "mac") === "⌘ ⇧ L"
      && formatHotkeyDisplay("Alt+N", "windows") === "Alt N"
      && formatHotkeyDisplay("Alt+N", "mac") === "⌥ N"
      && formatHotkeyDisplay(null, "windows") === "",
    "Platform hotkey formatting must render Windows Ctrl/Alt/Shift and macOS ⌘/⌥/⇧ accurately",
  )

  const hkStore = new Map<string, string>()
  const hkMockStorage: Pick<Storage, "getItem" | "setItem"> = {
    getItem: (k) => hkStore.get(k) ?? null,
    setItem: (k, v) => { hkStore.set(k, v) },
  }
  const custom1 = setCommandHotkey({}, "toggle-theme", "Mod+K") // intentional conflict with global-search
  saveHotkeyOverrides(custom1, hkMockStorage, null)
  const reloadedHk = readHotkeyOverrides(hkMockStorage)
  const conflictsAfter = findHotkeyConflicts(reloadedHk)
  const themeConflicts = getConflictsForCommand(reloadedHk, "toggle-theme")
  const resolvedHk = overrideCommandHotkeyResolvingConflicts(reloadedHk, "toggle-theme", "Mod+K")
  const clearedHk = clearCommandHotkey(resolvedHk, "quick-capture")
  const resetOneHk = resetCommandHotkey(clearedHk, "toggle-theme")
  const resetAllHk = resetAllHotkeys()
  assert(
    reloadedHk["toggle-theme"] === "Mod+K"
      && (conflictsAfter["Mod+K"]?.length ?? 0) === 2
      && themeConflicts.includes("global-search")
      && getEffectiveHotkeys(resolvedHk)["toggle-theme"] === "Mod+K"
      && getEffectiveHotkeys(resolvedHk)["global-search"] === null
      && Object.keys(findHotkeyConflicts(resolvedHk)).length === 0
      && getEffectiveHotkeys(clearedHk)["quick-capture"] === null
      && getEffectiveHotkeys(resetOneHk)["toggle-theme"] === "Mod+Shift+D"
      && getEffectiveHotkeys(resetAllHk)["global-search"] === "Mod+K"
      && filterHotkeyCommands("palette", {}, "windows").some((c) => c.id === "command-palette"),
    "Hotkey persistence, conflict detection, one-click conflict override, clear, and reset must work deterministically",
  )

  // IME composing, input anti-misfire, and recording pause
  assert(
    matchHotkeyCommand(
      { key: "k", code: "KeyK", ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, isComposing: true },
      {},
      "windows",
    ) === null
      && matchHotkeyCommand(
        { key: "Process", keyCode: 229, ctrlKey: true, metaKey: false, altKey: false, shiftKey: false },
        {},
        "windows",
      ) === null
      && matchHotkeyCommand(
        { key: "n", code: "KeyN", ctrlKey: false, metaKey: false, altKey: true, shiftKey: false, target: { tagName: "INPUT" } },
        {},
        "windows",
      ) === null
      && matchHotkeyCommand(
        { key: "p", code: "KeyP", ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, target: { tagName: "TEXTAREA" } },
        {},
        "windows",
      ) === "command-palette"
      && matchHotkeyCommand(
        { key: "k", code: "KeyK", ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, target: { tagName: "INPUT" } },
        {},
        "windows",
      ) === "global-search"
      && matchHotkeyCommand(
        { key: "k", code: "KeyK", ctrlKey: true, metaKey: false, altKey: false, shiftKey: false },
        {},
        "windows",
        { recording: true },
      ) === null,
    "Hotkey matcher must block IME composing, block non-global shortcuts in inputs, allow global Mod+K/Mod+P in inputs, and pause while recording",
  )
  setHotkeyRecordingActive(true)
  assert(
    matchHotkeyCommand(
      { key: "p", code: "KeyP", ctrlKey: true, metaKey: false, altKey: false, shiftKey: false },
      {},
      "windows",
    ) === null,
    "Global recording lock must pause hotkey execution",
  )
  setHotkeyRecordingActive(false)

  // ---- Item 126: Sidebar Sessions Restoration, Section Swap, Pin + Drag Reorder, Today Card Reorder & Collapse ----
  const pinItems = [
    { id: "a", title: "A" },
    { id: "b", title: "B" },
    { id: "c", title: "C" },
    { id: "d", title: "D" },
    { id: "e", title: "E (new)" },
  ]
  const sortedItems = sortWithPinAndOrder(pinItems, (x) => x.id, ["c", "b"], ["b", "c", "d", "a"])
  const reorderedSamePinned = reorderSidebarItemIds(["b", "c", "d", "a", "e"], ["c", "b"], "c", "b")
  const reorderedCrossZone = reorderSidebarItemIds(["b", "c", "d", "a", "e"], ["c", "b"], "d", "b")
  assert(
    sortedItems.map((x) => x.id).join(",") === "b,c,d,a,e"
      && reorderedSamePinned?.join(",") === "c,b,d,a,e"
      && reorderedCrossZone === null
      && swapSidebarSectionOrder(["sessions", "projects"]).join(",") === "projects,sessions"
      && normalizeSidebarSectionOrder(["projects"]).join(",") === "projects,sessions",
    "sortWithPinAndOrder and reorderSidebarItemIds must keep pinned zone on top, allow independent reordering, preserve new items, and swap sections cleanly",
  )

  // Today cards same-column reorder, cross-column move, collapse & persistence
  const colStore = new Map<string, string>()
  const colMockStorage: Pick<Storage, "getItem" | "setItem"> = {
    getItem: (k) => colStore.get(k) ?? null,
    setItem: (k, v) => { colStore.set(k, v) },
  }
  const sameColMoved = moveTodayCard(defaultWorkspaceAppearance.todayColumnCards, "followup", "left", 0)
  const crossColMoved = moveTodayCard(sameColMoved, "calendar", "left", 1)
  updateWorkspaceTodayColumnCards(crossColMoved, colMockStorage, null)
  toggleWorkspaceTodayCardCollapsed("summary", colMockStorage, null)
  updateWorkspaceSidebarSectionOrder(["projects", "sessions"], colMockStorage, null)
  updateWorkspaceSidebarSessionsCollapsed(true, colMockStorage, null)
  toggleWorkspaceSidebarPin("sessions", "personal:s2", colMockStorage, null)
  updateWorkspaceSidebarItemOrder("sessions", ["personal:s2", "personal:main"], colMockStorage, null)
  const persisted126 = readWorkspaceAppearance(colMockStorage)
  assert(
    sameColMoved.left[0] === "followup"
      && crossColMoved.left.includes("calendar")
      && !crossColMoved.right.includes("calendar")
      && (crossColMoved.left.length + crossColMoved.right.length) === 5
      && normalizeTodayColumnCards({ left: ["todos"], right: [] }).left.length
        + normalizeTodayColumnCards({ left: ["todos"], right: [] }).right.length === 5
      && normalizeCollapsedTodayCards(["summary", "summary", "invalid" as never]).join(",") === "summary"
      && persisted126.todayColumnCards.left.includes("calendar")
      && persisted126.collapsedTodayCards.includes("summary")
      && persisted126.sidebarSectionOrder.join(",") === "projects,sessions"
      && persisted126.sidebarSessionsCollapsed === true
      && persisted126.pinnedSessionIds.includes("personal:s2")
      && persisted126.sessionOrder[0] === "personal:s2",
    "Today card same/cross-column moves, collapse state, and sidebar section/pin/order preferences must persist cleanly",
  )

  // UI wiring & zero window.confirm / alert / prompt across all v1.5.0 files
  const hotkeysSource = readFileSync(join(workspaceRoot, "src", "features", "hotkeys", "hotkeys.ts"), "utf-8")
  const commandPaletteSource = readFileSync(join(workspaceRoot, "src", "features", "hotkeys", "CommandPaletteModal.tsx"), "utf-8")
  const hotkeysHelpSource = readFileSync(join(workspaceRoot, "src", "features", "hotkeys", "HotkeysHelpModal.tsx"), "utf-8")
  const hotkeysSettingsSource = readFileSync(join(workspaceRoot, "src", "features", "hotkeys", "HotkeysSettingsPanel.tsx"), "utf-8")
  const topologyPanelSource = readFileSync(join(workspaceRoot, "src", "features", "system", "TopologyControlPanel.tsx"), "utf-8")
  assert(
    systemPage.includes('id: "hotkeys"')
      && systemPage.includes("<HotkeysSettingsPanel")
      && systemPage.includes("<TopologyControlPanel")
      && systemPage.includes("data-topology-interactive")
      && applicationFrame.includes("<CommandPaletteModal")
      && applicationFrame.includes("<HotkeysHelpModal")
      && applicationFrame.includes('data-hotkey-badge="global-search"')
      && workspaceSidebar.includes("sidebar-sessions-section")
      && !workspaceSidebar.includes("sidebar-devices-section")
      && workspaceSidebar.includes("sortWithPinAndOrder")
      && workspaceSidebar.includes("data-pin-toggle")
      && overview.includes("moveTodayCard")
      && overview.includes("today-card-drag-grip")
      && overview.includes("data-move-card-col"),
    "All v1.5.0 UI surfaces (interactive topology, hotkeys tab, command palette, sidebar sessions+pin+reorder, today card reorder) must be wired cleanly",
  )
  for (const [label, src] of [
    ["hotkeys.ts", hotkeysSource],
    ["CommandPaletteModal.tsx", commandPaletteSource],
    ["HotkeysHelpModal.tsx", hotkeysHelpSource],
    ["HotkeysSettingsPanel.tsx", hotkeysSettingsSource],
    ["TopologyControlPanel.tsx", topologyPanelSource],
    ["SystemWorkspacePage.tsx", systemPage],
    ["WorkspaceSidebar.tsx", workspaceSidebar],
    ["WorkspaceOverview.tsx", overview],
  ] as const) {
    assert(
      !/window\.(?:confirm|alert|prompt)\s*\(/.test(src),
      `${label} must never call native window.confirm/alert/prompt dialogs`,
    )
  }
}

// ===== v1.5.0 Finale: Item 125 (Project Orca Group/Bot Binding, Interactive Needs you & Command Dispatch) =====
{
  // 1. Desktop local bundle 1:1 /api/mobile/v1 parity for project Orca endpoints
  const orcaParityRoutes: ReadonlyArray<[string, string, string, Record<string, string>?]> = [
    ["GET", "/api/projects", "/api/mobile/v1/projects"],
    ["GET", "/api/projects/proj-125", "/api/mobile/v1/projects/proj-125"],
    ["PATCH", "/api/projects/proj-125", "/api/mobile/v1/projects/proj-125"],
    ["GET", "/api/projects/proj-125/orca", "/api/mobile/v1/projects/proj-125/orca"],
    ["GET", "/api/projects/proj-125/orca/commands?limit=20", "/api/mobile/v1/projects/proj-125/orca/commands", { limit: "20" }],
    ["POST", "/api/projects/proj-125/orca/commands", "/api/mobile/v1/projects/proj-125/orca/commands"],
  ]
  for (const [method, webPath, expectedMobilePath, expectedQuery] of orcaParityRoutes) {
    const mapped = mapWorkspacePathToDesktopMobilePath(method, webPath, method === "POST" ? { action: "request_sync", payload: {} } : undefined)
    assert(
      mapped.method === method
        && mapped.path === expectedMobilePath
        && !isWebOnlyDesktopApiPath(webPath)
        && (!expectedQuery || mapped.query?.limit === expectedQuery.limit),
      `Item 125 desktop parity must map ${method} ${webPath} 1:1 to ${expectedMobilePath}`,
    )
  }

  // 2. orcaBinding normalization & badge formatting
  const groupProject = normalizeRuntimeProject({
    id: "proj-125",
    name: "Persona OS",
    status: "active",
    topics: ["orca"],
    summary: "项目协同",
    created_at: "2026-12-26 08:00:00",
    updated_at: "2026-12-26 08:30:00",
    completed_at: null,
    archived_at: null,
    orcaBinding: {
      targetType: "group",
      targetName: "person agent",
      botNames: ["架构师", "核心后端", "架构师"],
      autoWriteProgress: true,
    },
  })
  const botBinding = normalizeProjectOrcaBinding({
    targetType: "bot",
    targetName: "泽矩官网开发",
  })
  const unboundProject = normalizeRuntimeProject({
    id: "proj-unbound",
    name: "未绑定项目",
    status: "active",
    topics: [],
    summary: "",
    created_at: "2026-12-26 08:00:00",
    updated_at: "2026-12-26 08:00:00",
    completed_at: null,
    archived_at: null,
    orcaBinding: null,
  })
  assert(
    groupProject.orcaBinding?.targetType === "group"
      && groupProject.orcaBinding.targetName === "person agent"
      && groupProject.orcaBinding.botNames?.length === 2
      && groupProject.orcaBinding.autoWriteProgress === true
      && formatProjectOrcaBindingBadge(groupProject.orcaBinding) === "Orca 群组 · person agent"
      && formatProjectOrcaBindingBadge(botBinding) === "Orca Bot · 泽矩官网开发"
      && unboundProject.orcaBinding === null
      && formatProjectOrcaBindingBadge(null) === null,
    "orcaBinding normalization and badge formatting must strictly match orca-bridge.md",
  )

  // 3. Overview normalization (needs_you first), binding patch, 3 whitelisted commands & 404/offline graceful degradation
  const overview = normalizeProjectOrcaOverview({
    binding: { targetType: "group", targetName: "person agent", autoWriteProgress: true },
    orcaStatus: {
      configured: true,
      enabled: true,
      connected: true,
      status: "fresh",
      lastSyncAt: "2026-12-26T08:00:00Z",
      staleAfterSeconds: 900,
      activeWorkers: 1,
      needsYou: 1,
      inProgress: 1,
      errorMessage: null,
    },
    availableGroups: [{ name: "person agent", botNames: ["架构师", "核心后端", "前台与内容"], controller: "架构师" }],
    availableBots: [
      { name: "架构师", role: "codex" },
      { name: "核心后端", role: "codex" },
      { name: "泽矩官网开发", role: "codex" },
    ],
    matchedItems: [
      {
        number: 12,
        botName: "架构师",
        title: "整理发布说明",
        status: "in_progress",
        chatTitle: "person agent",
        updatedAt: "2026-12-26T08:10:00Z",
      },
      {
        number: 7,
        botName: "核心后端",
        title: "确认 v1.5.0 范围",
        status: "needs_you",
        needsDecision: true,
        chatTitle: "person agent",
        askQuestion: "是否包含桌面端同步测试？",
        askOptions: ["包含，按方案推进", "暂不包含"],
        waitsOn: "主人确认范围",
        updatedAt: "2026-12-26T07:59:00Z",
      },
    ],
    recentCommands: [
      {
        id: "cmd-1",
        projectId: "proj-125",
        action: "dispatch_task",
        targetType: "group",
        targetName: "person agent",
        payload: { subject: "核对范围", body: "请核对并回报", botName: "核心后端" },
        status: "succeeded",
        requestedBy: "web",
        createdAt: "2026-12-26T08:00:00.000Z",
        expiresAt: "2026-12-26T08:15:00.000Z",
        claimedAt: "2026-12-26T08:00:10.000Z",
        completedAt: "2026-12-26T08:00:14.000Z",
        resultSummary: "已投递",
        errorMessage: null,
      },
    ],
  })
  const groupCandidates = resolveGroupBotCandidates(overview.binding, overview.availableGroups)
  assert(
    overview.available
      && overview.orcaStatus.connected
      && formatProjectOrcaStatusBadge(overview.orcaStatus).label === "在线 · 新鲜"
      && overview.matchedItems[0]?.number === 7
      && overview.matchedItems[0]?.askOptions.length === 2
      && overview.matchedItems[1]?.number === 12
      && groupCandidates.controller === "架构师"
      && groupCandidates.botNames.length === 3,
    "Project Orca overview normalization must sort needs_you first and resolve group controller/roster",
  )

  // Silent degradation on 404 (older server) and offline error
  const degraded404 = await fetchProjectOrcaOverview("proj-125", {
    fetcher: async () => {
      throw new PersonaApiError("not_found", 404, { error: "not_found" })
    },
  })
  const degradedOffline = await fetchProjectOrcaOverview("proj-125", {
    fetcher: async () => {
      throw new TypeError("Failed to fetch")
    },
  })
  const degradedCmds = await fetchProjectOrcaCommands("proj-125", {
    fetcher: async () => {
      throw new PersonaApiError("not_found", 404)
    },
  })
  assert(
    !degraded404.available
      && degraded404.degradedReason === "unsupported"
      && !degradedOffline.available
      && degradedOffline.degradedReason === "offline"
      && degradedCmds.items.length === 0,
    "Project Orca API reads must gracefully degrade on 404 or offline without throwing",
  )

  // Whitelisted 3 command payloads + binding patch payloads
  const answerCmd = buildAnswerNeedsYouCommand({ itemNumber: 7, answerText: "包含，按方案推进" })
  const dispatchWithBotCmd = buildDispatchTaskCommand({
    subject: "核对范围",
    body: "请核对并回报",
    botName: "核心后端",
  })
  const dispatchDefaultCmd = buildDispatchTaskCommand({
    subject: "同步状态",
    body: "请回报当前进度",
    botName: "",
  })
  const syncCmd = buildRequestSyncCommand()
  const unbindPatch = buildProjectOrcaBindingPatch(null)
  const botPatch = buildProjectOrcaBindingPatch({ targetType: "bot", targetName: "泽矩官网开发", botNames: ["不应传"] })
  assert(
    answerCmd.action === "answer_needs_you"
      && answerCmd.payload.itemNumber === 7
      && answerCmd.payload.answerText === "包含，按方案推进"
      && dispatchWithBotCmd.action === "dispatch_task"
      && dispatchWithBotCmd.payload.botName === "核心后端"
      && !("botName" in dispatchDefaultCmd.payload)
      && syncCmd.action === "request_sync"
      && Object.keys(syncCmd.payload).length === 0
      && unbindPatch.orcaBinding === null
      && botPatch.orcaBinding?.targetType === "bot"
      && !("botNames" in (botPatch.orcaBinding ?? {})),
    "3 whitelisted Orca command builders and binding patches must match strict backend schema",
  )

  // Client validation rejects multiline / CLI flags / shell operators before HTTP
  let rejectedBadCmd = false
  try {
    buildDispatchTaskCommand({ subject: "ok", body: "bad && rm" })
  } catch (err) {
    rejectedBadCmd = err instanceof PersonaApiError && err.status === 400
  }
  assert(rejectedBadCmd, "Orca command builder must reject shell operators and invalid text")

  // Mutators invoke exact routes
  const orcaMutCalls: Array<{ path: string; body: unknown }> = []
  const bindRes = await updateProjectOrcaBinding(
    "proj-125",
    { targetType: "group", targetName: "person agent", botNames: ["架构师", "核心后端"], autoWriteProgress: true },
    {
      mutator: async <T,>(path: string, body: unknown): Promise<T> => {
        orcaMutCalls.push({ path, body })
        return { eventId: "ev-b1", project: groupProject } as T
      },
    },
  )
  const cmdRes = await sendProjectOrcaCommand("proj-125", answerCmd, {
    mutator: async <T,>(path: string, body: unknown): Promise<T> => {
      orcaMutCalls.push({ path, body })
      return {
        eventId: "ev-c1",
        command: {
          id: "cmd-2",
          projectId: "proj-125",
          action: "answer_needs_you",
          targetType: "group",
          targetName: "person agent",
          payload: answerCmd.payload,
          status: "pending",
          requestedBy: "web",
          createdAt: "2026-12-26T08:05:00.000Z",
          expiresAt: "2026-12-26T08:20:00.000Z",
          claimedAt: null,
          completedAt: null,
          resultSummary: null,
          errorMessage: null,
        },
      } as T
    },
  })
  assert(
    orcaMutCalls[0]?.path === "/api/projects/proj-125"
      && bindRes.project.orcaBinding?.targetName === "person agent"
      && orcaMutCalls[1]?.path === "/api/projects/proj-125/orca/commands"
      && cmdRes.command?.status === "pending",
    "updateProjectOrcaBinding and sendProjectOrcaCommand must hit exact PATCH /projects/:id and POST /projects/:id/orca/commands",
  )

  // 4. Copywriting iron law: succeeded MUST map to 「已投递」, NEVER 「已完成」
  const stPending = formatOrcaCommandStatus("pending")
  const stClaimed = formatOrcaCommandStatus("claimed")
  const stSucceeded = formatOrcaCommandStatus("succeeded")
  const stFailed = formatOrcaCommandStatus("failed")
  const stExpired = formatOrcaCommandStatus("expired")
  assert(
    stPending.label === "排队中"
      && stClaimed.label === "执行中"
      && stSucceeded.label === "已投递"
      && stSucceeded.label !== "已完成"
      && stFailed.label === "失败"
      && stExpired.label === "已过期"
      && formatOrcaCommandActionLabel("answer_needs_you") === "答复待确认"
      && formatOrcaCommandActionLabel("dispatch_task") === "派发任务"
      && formatOrcaCommandActionLabel("request_sync") === "请求同步"
      && formatOrcaRequestedByLabel("windows") === "桌面"
      && formatOrcaRequestedByLabel("android") === "手机"
      && describeProjectOrcaError(new PersonaApiError("windows_required", 403), "e").includes("Windows")
      && describeProjectOrcaError(new PersonaApiError("already_answered", 409), "e").includes("已提交")
      && describeProjectOrcaError(new PersonaApiError("orca_sync_disabled", 503), "e").includes("停用"),
    "Item 125 command status mapping (succeeded -> 已投递, never 已完成) and error descriptions must match orca-bridge.md",
  )

  // 5. UI integration, zero native dialogs & Plan B styling contract
  const projectOrcaApiSource = readFileSync(
    join(workspaceRoot, "src", "features", "projects", "projectOrcaApi.ts"),
    "utf-8",
  )
  const projectOrcaSectionSource = readFileSync(
    join(workspaceRoot, "src", "features", "projects", "ProjectOrcaBridgeSection.tsx"),
    "utf-8",
  )
  const projectProgressSource125 = readFileSync(
    join(workspaceRoot, "src", "features", "projects", "ProjectProgressSection.tsx"),
    "utf-8",
  )
  const runtimeProjectsSource125 = readFileSync(
    join(workspaceRoot, "src", "features", "projects", "RuntimeProjectsPanel.tsx"),
    "utf-8",
  )
  const planPageSource125 = readFileSync(
    join(workspaceRoot, "src", "features", "plan", "PlanWorkspacePage.tsx"),
    "utf-8",
  )
  assert(
    projectProgressSource125.includes("<ProjectOrcaBridgeSection")
      && projectProgressSource125.includes("formatProjectOrcaBindingBadge")
      && runtimeProjectsSource125.includes("formatProjectOrcaBindingBadge")
      && runtimeProjectsSource125.includes("data-open-project-orca")
      && planPageSource125.includes("formatProjectOrcaBindingBadge")
      && projectOrcaSectionSource.includes("data-orca-needs-you-card")
      && projectOrcaSectionSource.includes("data-orca-dispatch-form")
      && projectOrcaSectionSource.includes("data-orca-unbind-confirm")
      && projectOrcaSectionSource.includes("data-orca-request-sync")
      && projectOrcaSectionSource.includes("已投递")
      && projectOrcaApiSource.includes('label: "已投递"')
      && !projectOrcaApiSource.includes('label: "已完成"')
      && compactStyles.includes(".demo-shell .project-orca-section")
      && compactStyles.includes(".demo-shell .project-orca-needs-card")
      && compactStyles.includes(".demo-shell .project-orca-cmd-status.tone-succeeded"),
    "ProjectOrcaBridgeSection must be integrated into project cards/details with Plan B styles and copywriting iron law",
  )
  for (const [label, src] of [
    ["projectOrcaApi.ts", projectOrcaApiSource],
    ["ProjectOrcaBridgeSection.tsx", projectOrcaSectionSource],
    ["ProjectProgressSection.tsx", projectProgressSource125],
    ["RuntimeProjectsPanel.tsx", runtimeProjectsSource125],
    ["PlanWorkspacePage.tsx", planPageSource125],
  ] as const) {
    assert(
      !/window\.(?:confirm|alert|prompt)\s*\(/.test(src),
      `${label} must never call native window.confirm/alert/prompt dialogs`,
    )
  }
}

// ===== Item 121: Dual Build/Runtime Isolation & Web SSR Minimal Portal =====
{
  // 1. Pure runtime mode resolver strict isolation
  assert(
    normalizeEnvWorkspaceRuntime("desktop") === "desktop"
      && normalizeEnvWorkspaceRuntime("  DESKTOP ") === "desktop"
      && normalizeEnvWorkspaceRuntime("web-portal") === "web-portal"
      && normalizeEnvWorkspaceRuntime("unknown") === null
      && normalizeEnvWorkspaceRuntime("") === null,
    "normalizeEnvWorkspaceRuntime must strictly recognize desktop and web-portal values",
  )

  assert(
    resolveWorkspaceRuntimeMode({}) === "web-portal"
      && resolveWorkspaceRuntimeMode({ envRuntime: "web-portal", isDesktopBundleEnv: false, isLocalDesktopOrigin: false }) === "web-portal"
      && resolveWorkspaceRuntimeMode({ envRuntime: undefined, isDesktopBundleEnv: false, isLocalDesktopOrigin: false }) === "web-portal"
      && resolveWorkspaceRuntimeMode({ envRuntime: "invalid", isDesktopBundleEnv: false, isLocalDesktopOrigin: false }) === "web-portal",
    "Default Web SSR runtime must resolve to web-portal",
  )

  assert(
    resolveWorkspaceRuntimeMode({ envRuntime: "desktop", isDesktopBundleEnv: false, isLocalDesktopOrigin: false }) === "desktop"
      && resolveWorkspaceRuntimeMode({ envRuntime: "web-portal", isDesktopBundleEnv: true, isLocalDesktopOrigin: false }) === "desktop"
      && resolveWorkspaceRuntimeMode({ envRuntime: "web-portal", isDesktopBundleEnv: false, isLocalDesktopOrigin: true }) === "desktop"
      && resolveWorkspaceRuntimeMode({ isDesktopBundleEnv: true }) === "desktop"
      && resolveWorkspaceRuntimeMode({ isLocalDesktopOrigin: true }) === "desktop",
    "Desktop bundle flag, explicit desktop env, and local Tauri desktop origin must always resolve to desktop",
  )

  assert(
    detectClientWorkspaceRuntimeMode({ protocol: "http:", hostname: "tauri.localhost" }) === "desktop"
      && detectClientWorkspaceRuntimeMode({ protocol: "https:", hostname: "app.tauri.localhost" }) === "desktop"
      && detectClientWorkspaceRuntimeMode({ protocol: "tauri:", hostname: "localhost" }) === "desktop"
      && detectClientWorkspaceRuntimeMode({ protocol: "https:", hostname: "workbench.knotcloud.me" }) === getBuildWorkspaceRuntimeMode()
      && detectClientWorkspaceRuntimeMode({ protocol: "http:", hostname: "127.0.0.1" }) === getBuildWorkspaceRuntimeMode(),
    "detectClientWorkspaceRuntimeMode must lock local Tauri origins to desktop while respecting build mode on Web origins",
  )

  // 2. Build-time isolation in next.config.mjs & export-desktop-static.mjs
  assert(
    nextConfig.includes('NEXT_PUBLIC_WORKSPACE_RUNTIME: "desktop"')
      && nextConfig.includes('NEXT_PUBLIC_DESKTOP_BUNDLE: "1"')
      && nextConfig.includes('process.env.NEXT_PUBLIC_WORKSPACE_RUNTIME === "desktop"')
      && nextConfig.includes('"web-portal"')
      && exportScriptSource.includes('NEXT_PUBLIC_WORKSPACE_RUNTIME: "desktop"'),
    "next.config.mjs and export-desktop-static.mjs must lock NEXT_EXPORT=1 to desktop while defaulting Web SSR to web-portal",
  )

  // 3. ApplicationFrame dispatch & desktop full workbench zero-regression
  const workspaceRuntimeSource = readFileSync(
    join(workspaceRoot, "src", "shared", "runtime", "workspaceRuntime.ts"),
    "utf-8",
  )
  const webPortalSource = readFileSync(
    join(workspaceRoot, "src", "features", "workspace", "WebMinimalPortal.tsx"),
    "utf-8",
  )
  const workspaceRootLayoutSource = readFileSync(
    join(workspaceRoot, "app", "(workspace)", "layout.tsx"),
    "utf-8",
  )

  assert(
    applicationFrame.includes("getBuildWorkspaceRuntimeMode")
      && applicationFrame.includes("detectClientWorkspaceRuntimeMode")
      && applicationFrame.includes('if (runtimeMode === "web-portal")')
      && applicationFrame.includes("<WebMinimalPortal />")
      && applicationFrame.includes("<DesktopPairingGate>")
      && applicationFrame.includes("<WorkspaceFrame {...props} />"),
    "ApplicationFrame must route web-portal to WebMinimalPortal and keep full DesktopPairingGate + WorkspaceFrame for desktop",
  )

  assert(
    workspaceRootLayoutSource.includes('import "../ai-console.css"')
      && workspaceRootLayoutSource.includes('import "../modules.css"')
      && workspaceRootLayoutSource.includes('import "../demo-workspace.css"'),
    "app/(workspace)/layout.tsx must load shared portal/system/pairing stylesheets before Plan B demo-workspace.css",
  )

  // 4. WebMinimalPortal 3 core areas + legacy remote Tauri banner + zero daily workbench exposure
  assert(
    webPortalSource.includes("设备与急救门户")
      && webPortalSource.includes("isLegacyRemoteDesktopShell")
      && webPortalSource.includes("legacy-desktop-upgrade-banner")
      && webPortalSource.includes("fetchLatestReleases")
      && webPortalSource.includes("CLIENT_DOWNLOADS_ANCHOR")
      && webPortalSource.includes("Windows 桌面端")
      && webPortalSource.includes("Android 端")
      && webPortalSource.includes("手机 + 平板自适应")
      && webPortalSource.includes("Build #")
      && webPortalSource.includes("复制 SHA256")
      && webPortalSource.includes("下载安装包")
      && webPortalSource.includes("<MobileDevicesPanel")
      && webPortalSource.includes("服务健康与系统急救")
      && webPortalSource.includes("展开急救控制面")
      && webPortalSource.includes("收起急救控制面")
      && webPortalSource.includes("<TopologyControlPanel")
      && webPortalSource.includes("<SchedulersControlPanel")
      && webPortalSource.includes("fetchSystemQueueFailures")
      && webPortalSource.includes("retrySystemQueueFailure")
      && webPortalSource.includes("clearSystemQueueFailures")
      && webPortalSource.includes('data-workspace-runtime="web-portal"')
      && webPortalSource.includes("data-rescue-toggle")
      && webPortalSource.includes("data-rescue-expanded"),
    "WebMinimalPortal must provide topbar, legacy Tauri banner, client downloads, QR pairing/device center, and collapsible rescue control plane",
  )

  for (const forbiddenWorkbenchSymbol of [
    "WorkspaceSidebar",
    "TodayAgentCanvas",
    "CommandPaletteModal",
    "StudyOutlinePanel",
    "RuntimeTodosPanel",
    "GlobalQuickCapture",
  ]) {
    assert(
      !webPortalSource.includes(forbiddenWorkbenchSymbol),
      `WebMinimalPortal must not mount daily workbench component ${forbiddenWorkbenchSymbol}`,
    )
  }

  // 5. Device list platform badges (Windows / Android) + Plan B portal CSS + zero native dialogs
  assert(
    devicePanel.includes("mobile-device-platform-badge")
      && devicePanel.includes('"Windows"')
      && devicePanel.includes('"Android"')
      && compactStyles.includes(".demo-shell.web-portal-shell[class]")
      && compactStyles.includes(".demo-shell.web-portal-shell .web-portal-health-grid")
      && compactStyles.includes(".demo-shell .mobile-device-platform-badge"),
    "MobileDevicesPanel must display Windows/Android platform badges and demo-workspace.css must define Plan B web portal styles",
  )

  for (const [label, src] of [
    ["workspaceRuntime.ts", workspaceRuntimeSource],
    ["WebMinimalPortal.tsx", webPortalSource],
    ["ApplicationFrame.tsx", applicationFrame],
    ["MobileDevicesPanel.tsx", devicePanel],
  ] as const) {
    assert(
      !/window\.(?:confirm|alert|prompt)\s*\(/.test(src),
      `${label} must never call native window.confirm/alert/prompt dialogs`,
    )
  }
}

// ===== Item 133: Pure Pointer Events Reorder (Windows Tauri WebView2 Fix, Zero HTML5 DnD) =====
{
  const pointerReorderSource = readFileSync(
    join(workspaceRoot, "src", "features", "workspace", "usePointerReorder.ts"),
    "utf-8",
  )

  // 1. Source contract: WorkspaceSidebar & WorkspaceOverview MUST contain zero HTML5 DnD APIs
  const forbiddenHtml5DragPattern = /\b(?:draggable|onDragStart|onDragOver|onDrop|DragEvent)\b/
  assert(
    !forbiddenHtml5DragPattern.test(workspaceSidebar),
    "WorkspaceSidebar.tsx must not contain HTML5 draggable/onDragStart/onDragOver/onDrop/DragEvent",
  )
  assert(
    !forbiddenHtml5DragPattern.test(overview),
    "WorkspaceOverview.tsx must not contain HTML5 draggable/onDragStart/onDragOver/onDrop/DragEvent",
  )
  assert(
    pointerReorderSource.includes("POINTER_REORDER_THRESHOLD_PX = 4")
      && pointerReorderSource.includes("event.button !== 0")
      && pointerReorderSource.includes('"pointermove"')
      && pointerReorderSource.includes('"pointerup"')
      && pointerReorderSource.includes('"pointercancel"')
      && pointerReorderSource.includes('"Escape"')
      && pointerReorderSource.includes("POINTER_REORDER_BODY_CLASS")
      && workspaceSidebar.includes("usePointerReorder")
      && workspaceSidebar.includes("onPointerDown")
      && workspaceSidebar.includes('renderSectionDragGrip("sessions")')
      && workspaceSidebar.includes('renderSectionDragGrip("projects")')
      && workspaceSidebar.includes('data-sidebar-section-grip={sectionId}')
      && workspaceSidebar.includes('data-sidebar-item-grip={kind}')
      && overview.includes("usePointerReorder")
      && overview.includes("onPointerDown")
      && overview.includes("data-today-card-grip={cardId}")
      && compactStyles.includes("body.workspace-pointer-reordering")
      && compactStyles.includes(".pointer-drag-preview")
      && compactStyles.includes(".is-drop-before::before")
      && compactStyles.includes(".is-drop-after::after")
      && compactStyles.includes(".today-col-empty-dropzone.is-drop-empty"),
    "Item 133 must wire pure Pointer Events reorder with 4px threshold, Esc cancel, unified sidebar grips, and Plan B drop indicators",
  )
  assert(
    !/window\.(?:confirm|alert|prompt)\s*\(/.test(pointerReorderSource),
    "usePointerReorder.ts must never call native window.confirm/alert/prompt dialogs",
  )

  // 2. Threshold pure tests (< 4px is click, >= 4px enters drag)
  assert(
    POINTER_REORDER_THRESHOLD_PX === 4
      && POINTER_REORDER_BODY_CLASS === "workspace-pointer-reordering"
      && !hasExceededPointerThreshold(100, 100, 100, 100)
      && !hasExceededPointerThreshold(100, 100, 103, 100)
      && !hasExceededPointerThreshold(100, 100, 102, 102)
      && hasExceededPointerThreshold(100, 100, 104, 100)
      && hasExceededPointerThreshold(100, 100, 103, 103)
      && !hasExceededPointerThreshold(Number.NaN, 0, 10, 10),
    "hasExceededPointerThreshold must treat <4px as click and >=4px as drag",
  )

  // 3. Sidebar section swap hit-testing (Sessions ↔ Projects)
  const sectionRects = [
    { id: "sessions" as const, rect: { top: 200, bottom: 420, left: 0, right: 180, width: 180, height: 220 } },
    { id: "projects" as const, rect: { top: 430, bottom: 640, left: 0, right: 180, width: 180, height: 210 } },
  ]
  const dragProjectsUpToSessions = computeSectionSwapTarget({
    clientY: 230,
    sourceId: "projects",
    sections: sectionRects,
  })
  const dragProjectsStayOwn = computeSectionSwapTarget({
    clientY: 460,
    sourceId: "projects",
    sections: sectionRects,
  })
  const dragSessionsDownToProjectsHeader = computeSectionSwapTarget({
    clientY: 440,
    sourceId: "sessions",
    sections: sectionRects,
  })
  const dragSessionsStayOwn = computeSectionSwapTarget({
    clientY: 310,
    sourceId: "sessions",
    sections: sectionRects,
  })
  assert(
    dragProjectsUpToSessions?.targetId === "sessions"
      && dragProjectsUpToSessions.edge === "before"
      && dragProjectsStayOwn === null
      && dragSessionsDownToProjectsHeader?.targetId === "projects"
      && dragSessionsDownToProjectsHeader.edge === "after"
      && dragSessionsStayOwn === null,
    "computeSectionSwapTarget must resolve section swap immediately when crossing into the other section",
  )

  // 4. Sidebar item vertical hit-testing + strict pinned/normal zone isolation
  const sidebarItems = [
    { id: "p1", containerId: "sessions" as const, rect: { top: 100, bottom: 130, left: 8, right: 170, width: 162, height: 30 } },
    { id: "p2", containerId: "sessions" as const, rect: { top: 132, bottom: 162, left: 8, right: 170, width: 162, height: 30 } },
    { id: "n1", containerId: "sessions" as const, rect: { top: 164, bottom: 194, left: 8, right: 170, width: 162, height: 30 } },
    { id: "n2", containerId: "sessions" as const, rect: { top: 196, bottom: 226, left: 8, right: 170, width: 162, height: 30 } },
    { id: "n3", containerId: "sessions" as const, rect: { top: 228, bottom: 258, left: 8, right: 170, width: 162, height: 30 } },
  ]
  const pinnedList = ["p1", "p2"]
  const normalFilter = (id: string) => !pinnedList.includes(id)
  const normalDragDown = computeVerticalDropTarget({
    clientX: 80,
    clientY: 250,
    sourceId: "n1",
    items: sidebarItems,
    canDropOnItem: normalFilter,
  })
  const normalDragNoOp = computeVerticalDropTarget({
    clientX: 80,
    clientY: 180,
    sourceId: "n1",
    items: sidebarItems,
    canDropOnItem: normalFilter,
  })
  const hoveringPinnedFromNormal = isHoveringDisallowedItem(145, "n1", sidebarItems, normalFilter)
  const hoveringNormalFromNormal = isHoveringDisallowedItem(210, "n1", sidebarItems, normalFilter)
  const appliedNormalDown = normalDragDown && normalDragDown.targetId && normalDragDown.edge !== "empty"
    ? reorderIdsByDropEdge(["p1", "p2", "n1", "n2", "n3"], pinnedList, "n1", normalDragDown.targetId, normalDragDown.edge)
    : null
  const appliedPinnedSwap = reorderIdsByDropEdge(["p1", "p2", "n1", "n2", "n3"], pinnedList, "p2", "p1", "before")
  const blockedCrossZone = reorderIdsByDropEdge(["p1", "p2", "n1", "n2", "n3"], pinnedList, "n1", "p1", "before")
  assert(
    normalDragDown?.targetId === "n3"
      && normalDragDown.edge === "after"
      && normalDragDown.insertIndex === 2
      && normalDragNoOp === null
      && hoveringPinnedFromNormal === true
      && hoveringNormalFromNormal === false
      && appliedNormalDown?.join(",") === "p1,p2,n2,n3,n1"
      && appliedPinnedSwap?.join(",") === "p2,p1,n1,n2,n3"
      && blockedCrossZone === null,
    "Sidebar item hit-testing and reorderIdsByDropEdge must reorder accurately within pin zones and reject cross-zone drops",
  )

  // 5. Today center multi-column card hit-testing (same-column, cross-column, and empty-column drop)
  const todayContainers = [
    { containerId: "left" as const, rect: { top: 120, bottom: 860, left: 200, right: 620, width: 420, height: 740 } },
    { containerId: "right" as const, rect: { top: 120, bottom: 860, left: 632, right: 1052, width: 420, height: 740 } },
  ]
  const todayCards = [
    { id: "todos", containerId: "left" as const, rect: { top: 120, bottom: 260, left: 200, right: 620, width: 420, height: 140 } },
    { id: "study", containerId: "left" as const, rect: { top: 270, bottom: 560, left: 200, right: 620, width: 420, height: 290 } },
    { id: "followup", containerId: "left" as const, rect: { top: 570, bottom: 840, left: 200, right: 620, width: 420, height: 270 } },
    { id: "calendar", containerId: "right" as const, rect: { top: 120, bottom: 480, left: 632, right: 1052, width: 420, height: 360 } },
    { id: "summary", containerId: "right" as const, rect: { top: 490, bottom: 840, left: 632, right: 1052, width: 420, height: 350 } },
  ]
  const sameColCardTarget = computeVerticalDropTarget({
    clientX: 360,
    clientY: 790,
    sourceId: "todos",
    items: todayCards,
    containers: todayContainers,
    matchContainerAxis: true,
  })
  const crossColTopTarget = computeVerticalDropTarget({
    clientX: 820,
    clientY: 160,
    sourceId: "todos",
    items: todayCards,
    containers: todayContainers,
    matchContainerAxis: true,
  })
  const crossColMidTarget = computeVerticalDropTarget({
    clientX: 820,
    clientY: 520,
    sourceId: "study",
    items: todayCards,
    containers: todayContainers,
    matchContainerAxis: true,
  })
  const emptyColTarget = computeVerticalDropTarget({
    clientX: 820,
    clientY: 300,
    sourceId: "todos",
    items: todayCards.filter((c) => c.containerId === "left"),
    containers: todayContainers,
    matchContainerAxis: true,
  })
  const movedSameCol = sameColCardTarget
    ? moveTodayCard(defaultWorkspaceAppearance.todayColumnCards, "todos", sameColCardTarget.containerId, sameColCardTarget.insertIndex)
    : null
  const movedCrossColTop = crossColTopTarget
    ? moveTodayCard(defaultWorkspaceAppearance.todayColumnCards, "todos", crossColTopTarget.containerId, crossColTopTarget.insertIndex)
    : null
  const movedCrossColMid = crossColMidTarget
    ? moveTodayCard(defaultWorkspaceAppearance.todayColumnCards, "study", crossColMidTarget.containerId, crossColMidTarget.insertIndex)
    : null
  assert(
    resolvePointerContainer(625, 300, todayContainers) === "left"
      && resolvePointerContainer(628, 300, todayContainers) === "right"
      && sameColCardTarget?.containerId === "left"
      && sameColCardTarget.edge === "after"
      && sameColCardTarget.targetId === "followup"
      && movedSameCol?.left.join(",") === "study,followup,todos"
      && crossColTopTarget?.containerId === "right"
      && crossColTopTarget.edge === "before"
      && crossColTopTarget.targetId === "calendar"
      && crossColTopTarget.insertIndex === 0
      && movedCrossColTop?.right.join(",") === "todos,calendar,summary"
      && movedCrossColTop?.left.join(",") === "study,followup"
      && crossColMidTarget?.containerId === "right"
      && crossColMidTarget.insertIndex === 1
      && movedCrossColMid?.right.join(",") === "calendar,study,summary"
      && emptyColTarget?.containerId === "right"
      && emptyColTarget.edge === "empty"
      && emptyColTarget.targetId === null
      && emptyColTarget.insertIndex === 0,
    "Today multi-column hit-testing must accurately compute same-column, cross-column, and empty-column card drops",
  )
}

// ===== Item 133: MaiMemo OIDC Auto-Refresh Control Plane & Smart Vocab Plan UI =====
{
  const topologyControlSource = readFileSync(
    join(workspaceRoot, "src", "features", "system", "TopologyControlPanel.tsx"),
    "utf-8",
  )
  const webPortalSource = readFileSync(
    join(workspaceRoot, "src", "features", "workspace", "WebMinimalPortal.tsx"),
    "utf-8",
  )
  const smartVocabCardSource = readFileSync(
    join(workspaceRoot, "src", "features", "study", "SmartVocabPlanCard.tsx"),
    "utf-8",
  )
  const studyOutlineSource = readFileSync(
    join(workspaceRoot, "src", "features", "study", "StudyOutlinePanel.tsx"),
    "utf-8",
  )
  const studyPageSource = readFileSync(
    join(workspaceRoot, "src", "features", "study", "StudyWorkspacePage.tsx"),
    "utf-8",
  )

  // 1. MaiMemo OIDC config normalization (full OIDC payload + legacy payload fallback)
  const oidcCfg = normalizeMaimemoTopology({
    configured: true,
    source: "db",
    authMode: "oidc_refresh",
    encryptionConfigured: true,
    maskedKey: null,
    hasRefreshToken: true,
    maskedRefreshToken: "********",
    refreshTokenExpiresAt: "2027-03-26T02:00:00.000Z",
    accessTokenExpiresAt: "2026-12-26T03:00:00.000Z",
    lastRefreshAt: "2026-12-26T02:00:00.000Z",
    lastRefreshError: null,
    status: "ok",
    lastSyncAt: "2026-12-26T02:05:00.000Z",
    lastStatus: "ok",
    errorMessage: null,
    today: { finished: 20, total: 40, remaining: 20, fetchedAt: "2026-12-26T02:05:00.000Z" },
    book: "英语一核心",
    dailyGoal: 90,
    cacheSeconds: 90,
  })
  const legacyCfg = normalizeMaimemoTopology({
    configured: true,
    source: "env",
    maskedKey: "********",
    status: "ok",
    lastSyncAt: null,
    lastStatus: "ok",
    errorMessage: null,
    today: null,
    book: null,
    dailyGoal: null,
    cacheSeconds: null,
  })
  const emptyLegacyCfg = normalizeMaimemoTopology({ configured: false, source: "none", status: "unconfigured" })
  assert(
    oidcCfg !== null
      && oidcCfg.authMode === "oidc_refresh"
      && oidcCfg.authModeConfirmed
      && oidcCfg.encryptionConfigured === true
      && oidcCfg.hasRefreshToken === true
      && oidcCfg.maskedRefreshToken === "********"
      && oidcCfg.refreshTokenExpiresAt === "2027-03-26T02:00:00.000Z"
      && oidcCfg.accessTokenExpiresAt === "2026-12-26T03:00:00.000Z"
      && oidcCfg.lastRefreshAt === "2026-12-26T02:00:00.000Z"
      && oidcCfg.lastRefreshError === null
      && legacyCfg !== null
      && legacyCfg.authMode === "static_key"
      && !legacyCfg.authModeConfirmed
      && legacyCfg.encryptionConfigured === false
      && legacyCfg.hasRefreshToken === false
      && legacyCfg.maskedRefreshToken === null
      && emptyLegacyCfg !== null
      && emptyLegacyCfg.authMode === "none"
      && !emptyLegacyCfg.authModeConfirmed
      && formatMaimemoAuthModeLabel("oidc_refresh") === "OIDC 自动续期"
      && formatMaimemoAuthModeLabel("static_key") === "静态 API Key"
      && formatMaimemoAuthModeLabel("none") === "未配置",
    "normalizeMaimemoTopology must normalize OIDC fields accurately and stay backward-compatible with legacy servers",
  )

  const staticAuth = { configured: true, source: "db", authMode: "static_key", hasRefreshToken: false, encryptionConfigured: false }
  assert(
    normalizeMaimemoTopology(staticAuth)?.authModeConfirmed
      && normalizeMaimemoTopology({ ...staticAuth, source: "env", status: "error" })?.authModeConfirmed
      && normalizeMaimemoTopology({ configured: false, source: "none", authMode: "none", hasRefreshToken: false })?.authModeConfirmed
      && normalizeMaimemoTopology({ ...oidcCfg, encryptionConfigured: false, lastRefreshError: "decryption_failed" })?.authModeConfirmed
      && [{}, { ...staticAuth, authMode: "unknown" }, { ...staticAuth, source: "unknown" },
        { ...staticAuth, hasRefreshToken: true }, { ...staticAuth, maskedRefreshToken: "********" },
        { ...staticAuth, hasRefreshToken: undefined }, { ...staticAuth, configured: false }]
        .every(raw => !normalizeMaimemoTopology(raw)?.authModeConfirmed),
    "Only explicit, consistent MaiMemo credentials may enable the panel, independently of sync and decryption errors",
  )

  // 2. Reject masked refreshToken/apiKey/accessToken & mixed credentials; allow OIDC write & clearRefreshToken
  const failMutator = async <T,>(): Promise<T> => {
    throw new Error("mutator must not be called for masked or invalid payloads")
  }
  for (const invalidInput of [
    { refreshToken: "********" },
    { accessToken: "********", refreshToken: "real-rt" },
    { apiKey: "real-key", refreshToken: "real-rt" },
    { clearRefreshToken: true, refreshToken: "real-rt" },
  ]) {
    let rejected = false
    try {
      await updateMaimemoConfig(invalidInput, { mutator: failMutator })
    } catch (err) {
      rejected = err instanceof PersonaApiError && err.status === 400
    }
    assert(rejected, `updateMaimemoConfig must reject invalid/masked input: ${JSON.stringify(invalidInput)}`)
  }

  const maimemoWriteCalls: Array<{ path: string; body: unknown }> = []
  const savedOidc = await updateMaimemoConfig(
    { refreshToken: "rt-demo-token-123" },
    {
      mutator: async <T,>(path: string, body: unknown) => {
        maimemoWriteCalls.push({ path, body })
        return {
          configured: true,
          source: "db",
          authMode: "oidc_refresh",
          encryptionConfigured: true,
          hasRefreshToken: true,
          maskedRefreshToken: "********",
          status: "configured",
        } as T
      },
    },
  )
  const clearedOidc = await updateMaimemoConfig(
    { clearRefreshToken: true },
    {
      mutator: async <T,>(path: string, body: unknown) => {
        maimemoWriteCalls.push({ path, body })
        return {
          configured: false,
          source: "none",
          authMode: "none",
          encryptionConfigured: true,
          hasRefreshToken: false,
          maskedRefreshToken: null,
          status: "unconfigured",
        } as T
      },
    },
  )
  assert(
    maimemoWriteCalls.length === 2
      && maimemoWriteCalls[0]?.path === "/api/integrations/maimemo/config"
      && (maimemoWriteCalls[0]?.body as { refreshToken?: string }).refreshToken === "rt-demo-token-123"
      && (maimemoWriteCalls[1]?.body as { clearRefreshToken?: boolean }).clearRefreshToken === true
      && savedOidc?.authMode === "oidc_refresh"
      && clearedOidc?.authMode === "none",
    "updateMaimemoConfig must submit refreshToken and clearRefreshToken:true cleanly",
  )

  // 3. POST /api/integrations/maimemo/refresh desktop 1:1 mapping + response + 400/409 error descriptions
  const mappedMaimemoRefresh = mapWorkspacePathToDesktopMobilePath("POST", "/api/integrations/maimemo/refresh", {})
  assert(
    !isWebOnlyDesktopApiPath("/api/integrations/maimemo/refresh")
      && mappedMaimemoRefresh.method === "POST"
      && mappedMaimemoRefresh.path === "/api/mobile/v1/integrations/maimemo/refresh"
      && typeof mappedMaimemoRefresh.body === "object",
    "POST /api/integrations/maimemo/refresh must map 1:1 to /api/mobile/v1/integrations/maimemo/refresh on desktop",
  )
  let refreshCalledPath = ""
  let refreshCalledBody: unknown = null
  const refreshOk = await refreshMaimemoOidcToken({
    mutator: async <T,>(path: string, body: unknown) => {
      refreshCalledPath = path
      refreshCalledBody = body
      return {
        ok: true,
        status: "ok",
        accessTokenExpiresAt: "2026-12-26T04:00:00.000Z",
        lastRefreshAt: "2026-12-26T03:00:00.000Z",
        errorMessage: null,
      } as T
    },
  })
  const err400Unconf = describeMaimemoRefreshError(
    new PersonaApiError("unconfigured", 400, { error: "unconfigured" }, "unconfigured"),
    "fallback",
  )
  const err409Changed = describeMaimemoRefreshError(
    new PersonaApiError("configuration_changed", 409, { error: "configuration_changed" }, "configuration_changed"),
    "fallback",
  )
  const err503Enc = describeMaimemoConfigError(
    new PersonaApiError("oidc_encryption_key_required", 503, { error: "oidc_encryption_key_required" }, "oidc_encryption_key_required"),
    "fallback",
  )
  assert(
    refreshCalledPath === "/api/integrations/maimemo/refresh"
      && refreshCalledBody !== null
      && typeof refreshCalledBody === "object"
      && refreshOk.ok === true
      && refreshOk.accessTokenExpiresAt === "2026-12-26T04:00:00.000Z"
      && err400Unconf.includes("refresh_token")
      && err409Changed.includes("配置已变更")
      && describeMaimemoConfigError(new PersonaApiError("unavailable", 503), "fallback") === "fallback"
      && err503Enc.includes("MAIMEMO_TOKEN_ENCRYPTION_KEY"),
    "refreshMaimemoOidcToken and error descriptors must handle ok, 400 unconfigured, 409 configuration_changed, and 503 encryption missing",
  )

  // 4. Shared TopologyControlPanel & WebMinimalPortal OIDC UI + zero native confirm/alert/prompt
  const maimemoDirectTokenUrl = "https://open.maimemo.com/open/api/v1/tokens/openapi"
  const legacyMaimemoAppUrl = "https://open.maimemo.com/app"
  for (const [source, url, label] of [
    [topologyControlSource, maimemoDirectTokenUrl, "直达领取新 Token ↗"],
    [topologyControlSource, "https://open.maimemo.com/", "开放 API 文档 ↗"],
    [webPortalSource, maimemoDirectTokenUrl, "获取/更新 Key ↗"],
  ]) {
    const link = source.split(`href="${url}"`)[1]?.split("</a>")[0]
    assert(
      link?.includes('target="_blank"') && link.includes('rel="noopener noreferrer"') && link.includes(label),
      `Missing safe MaiMemo link: ${label}`,
    )
  }
  assert(
    !topologyControlSource.includes(legacyMaimemoAppUrl)
      && !webPortalSource.includes(legacyMaimemoAppUrl)
      && !topologyControlSource.includes("约 2 天有效")
      && !topologyControlSource.includes("2 天有效")
      && topologyControlSource.includes("有效期以官网显示为准")
      && topologyControlSource.includes("App 端路径：墨墨背单词 → 我的 → 更多设置 → 实验功能 → 开放 API。")
      && webPortalSource.includes("更新墨墨 Key")
      && webPortalSource.includes('handleServiceCardClick("maimemo")')
      && webPortalSource.includes("setFocusStaticKey(true)"),
    "MaiMemo static Key must point directly to tokens/openapi without legacy /app URLs or erroneous 2-day validity claims, state validity follows official site, and keep app guide + portal shortcut",
  )
  assert(
    !topologyControlSource.includes("90 天自动换新")
      && !topologyControlSource.includes("data-maimemo-tab")
      && !topologyControlSource.includes("setCredentialMode")
      && topologyControlSource.includes("authModeConfirmed")
      && topologyControlSource.includes("hasOidcAuth && !encryptionConfigured")
      && topologyControlSource.includes("allowStaticKey ? apiKeyInput.trim()")
      && topologyControlSource.includes("MAIMEMO_TOKEN_ENCRYPTION_KEY")
      && topologyControlSource.includes("已加密保护")
      && topologyControlSource.includes("立即刷新 Token")
      && topologyControlSource.includes("清除 OIDC 授权")
      && topologyControlSource.includes("clearRefreshToken: true")
      && topologyControlSource.includes("refreshMaimemoOidcToken")
      && webPortalSource.includes("TopologyControlPanel")
      && systemPage.includes("TopologyControlPanel"),
    "The shared panel must keep existing OIDC controls without enrollment tabs or implicit static overrides",
  )
  for (const [label, src] of [
    ["TopologyControlPanel.tsx", topologyControlSource],
    ["SmartVocabPlanCard.tsx", smartVocabCardSource],
    ["StudyOutlinePanel.tsx", studyOutlineSource],
    ["StudyWorkspacePage.tsx", studyPageSource],
    ["WorkspaceOverview.tsx", overview],
  ] as const) {
    assert(
      !/window\.(?:confirm|alert|prompt)\s*\(/.test(src),
      `${label} must never call native window.confirm/alert/prompt dialogs`,
    )
  }

  // 5. GET/PUT /api/study/vocab-plan desktop 1:1 mapping + 404 graceful degradation + 409 retry
  const mappedVocabGet = mapWorkspacePathToDesktopMobilePath("GET", "/api/study/vocab-plan?refresh=1")
  const mappedVocabPut = mapWorkspacePathToDesktopMobilePath("PUT", "/api/study/vocab-plan", {
    phase: "1B_maintain_and_boost",
  })
  assert(
    !isWebOnlyDesktopApiPath("/api/study/vocab-plan")
      && mappedVocabGet.method === "GET"
      && mappedVocabGet.path === "/api/mobile/v1/study/vocab-plan"
      && mappedVocabGet.query?.refresh === "1"
      && mappedVocabPut.method === "PUT"
      && mappedVocabPut.path === "/api/mobile/v1/study/vocab-plan",
    "GET/PUT /api/study/vocab-plan must map 1:1 to /api/mobile/v1/study/vocab-plan on desktop",
  )

  const legacy404Vocab = await fetchStudyVocabPlan({
    fetcher: async () => {
      throw new PersonaApiError("Not Found", 404, { error: "not_found" })
    },
  })
  assert(legacy404Vocab === null, "fetchStudyVocabPlan must gracefully return null on legacy 404 servers")

  let vocabRetryAttempts = 0
  const retriedVocab = await fetchStudyVocabPlan({
    refresh: true,
    fetcher: async <T,>(path: string) => {
      vocabRetryAttempts += 1
      assert(path === "/api/study/vocab-plan?refresh=1", "refresh=1 must be forwarded")
      if (vocabRetryAttempts === 1) {
        throw new PersonaApiError("configuration_changed", 409, { error: "configuration_changed" }, "configuration_changed")
      }
      return {
        config: {
          enabled: true,
          phase: "1A_screening_and_start",
          trueNewDailyCap: 90,
          foundationTrackMinutes: 50,
          examTrackNewTarget: 35,
          sundayReviewOnly: true,
          sleepCutoff: "01:00",
          targetMilestoneDate: "2027-03-01",
          targetTotalWords: 4800,
          updatedAt: "2026-12-26T02:00:00.000Z",
        },
        todayPlan: {
          currentStudyDate: "2026-12-26",
          dayOfWeek: 6,
          mode: "normal_dual_track",
          headline: "1A 双轨启动",
          dataStatus: "ok",
          degraded: false,
          cached: false,
          stale: false,
          partial: false,
          asOf: "2026-12-26T02:00:00.000Z",
          autoCompletion: {
            percent: 50,
            completed: false,
            finishedWords: 20,
            totalPlannedWords: 40,
            remainingWords: 20,
            trueNewCount: 12,
            trueNewCap: 90,
            studyMinutes: 20,
            estimatedRemainingMinutes: 20,
          },
          tracks: [
            { id: "foundation_3500", title: "高中 3500 快筛", recommendedWords: 55, recommendedMinutes: 50, status: "auto_done", detail: "完成" },
            { id: "exam_core", title: "考研核心词", recommendedWords: 35, recommendedMinutes: 53, status: "in_progress", detail: "推进中" },
            { id: "anti_forgetting_review", title: "抗遗忘复习", recommendedWords: 10, recommendedMinutes: 10, status: "pending", detail: "待开始" },
            { id: "cognate_wrapup", title: "同根词与薄弱词收尾", recommendedWords: 2, recommendedMinutes: 10, status: "paused_by_risk", detail: "暂停" },
          ],
          riskBanner: null,
          milestone: { targetDate: "2027-03-01", daysRemaining: 65, targetTotalWords: 4800 },
        },
      } as T
    },
  })
  assert(
    vocabRetryAttempts === 2
      && retriedVocab !== null
      && retriedVocab.todayPlan.mode === "normal_dual_track"
      && retriedVocab.todayPlan.tracks.length === 4,
    "fetchStudyVocabPlan must retry once on 409 configuration_changed and normalize 4 tracks",
  )

  // 6. Paused state (`enabled: false`), all 5 mode badges, all 4 track status badges, and degraded/stale never falsely completed
  const pausedVocab = normalizeVocabPlanResponse({
    config: { enabled: false, phase: "1A_screening_and_start", trueNewDailyCap: 90, foundationTrackMinutes: 50, examTrackNewTarget: 35, sundayReviewOnly: true, sleepCutoff: "01:00", targetMilestoneDate: "2027-03-01", targetTotalWords: 4800, updatedAt: null },
    todayPlan: {
      currentStudyDate: "2026-12-27",
      dayOfWeek: 7,
      mode: "unconfigured",
      headline: "英语一词汇自动规划已主动停用",
      dataStatus: "disabled",
      degraded: false,
      cached: false,
      stale: false,
      partial: false,
      asOf: null,
      autoCompletion: { percent: 0, completed: false, finishedWords: 0, totalPlannedWords: 0, remainingWords: 0, trueNewCount: 0, trueNewCap: 90, studyMinutes: 0, estimatedRemainingMinutes: 0 },
      tracks: [],
      riskBanner: null,
      milestone: { targetDate: "2027-03-01", daysRemaining: 64, targetTotalWords: 4800 },
    },
  })
  const degradedVocab = normalizeVocabPlanResponse({
    config: { enabled: true, phase: "1A_screening_and_start", trueNewDailyCap: 90, foundationTrackMinutes: 50, examTrackNewTarget: 35, sundayReviewOnly: true, sleepCutoff: "01:00", targetMilestoneDate: "2027-03-01", targetTotalWords: 4800, updatedAt: null },
    todayPlan: {
      currentStudyDate: "2026-12-26",
      dayOfWeek: 6,
      mode: "goal_completed",
      headline: "缓存滞后",
      dataStatus: "stale",
      degraded: true,
      cached: true,
      stale: true,
      partial: false,
      asOf: "2026-12-26T01:00:00.000Z",
      autoCompletion: { percent: 100, completed: true, finishedWords: 40, totalPlannedWords: 40, remainingWords: 0, trueNewCount: 30, trueNewCap: 90, studyMinutes: 40, estimatedRemainingMinutes: 0 },
      tracks: [],
      riskBanner: { level: "watch", title: "数据滞后", reasons: ["上游超时"], action: "稍后刷新" },
      milestone: { targetDate: "2027-03-01", daysRemaining: 65, targetTotalWords: 4800 },
    },
  })
  assert(
    pausedVocab !== null
      && pausedVocab.config.enabled === false
      && pausedVocab.todayPlan.dataStatus === "disabled"
      && pausedVocab.todayPlan.mode === "unconfigured"
      && formatVocabPlanModeBadge("unconfigured", { enabled: false, dataStatus: "disabled" }).label === "已暂停"
      && formatVocabPlanModeBadge("unconfigured", { enabled: true, dataStatus: "unconfigured" }).label === "待配置墨墨"
      && formatVocabPlanModeBadge("normal_dual_track").label === "双轨推进"
      && formatVocabPlanModeBadge("sunday_review_only").label === "周日纯复习"
      && formatVocabPlanModeBadge("avalanche_protect").label === "雪崩保复习"
      && formatVocabPlanModeBadge("goal_completed").label === "今日已达标"
      && formatVocabPlanPhaseLabel("1A_screening_and_start") === "1A 扫清+起步"
      && formatVocabPlanPhaseLabel("1B_maintain_and_boost") === "1B 维护+提速"
      && formatVocabPlanPhaseLabel("custom") === "自定义"
      && formatVocabTrackStatusBadge("auto_done").label === "已自动达标"
      && formatVocabTrackStatusBadge("in_progress").label === "推进中"
      && formatVocabTrackStatusBadge("pending").label === "待开始"
      && formatVocabTrackStatusBadge("paused_by_risk").label === "风险暂停"
      && degradedVocab !== null
      && degradedVocab.todayPlan.degraded === true
      && degradedVocab.todayPlan.autoCompletion.completed === false
      && degradedVocab.todayPlan.autoCompletion.percent === 99
      && degradedVocab.todayPlan.mode !== "goal_completed",
    "VocabPlan normalizer and badges must handle paused state, 5 modes, 4 track statuses, and never misreport completion when degraded/stale",
  )

  const { config, todayPlan } = retriedVocab
  const zeroProgress = normalizeMaimemoResponse({ ...maimemoOk, progress: { finished: 0, total: 100 } })
  const emptyProgress = normalizeMaimemoResponse({ ...maimemoOk, progress: { finished: 0, total: 0 } })
  assert(
    resolveStudyVocabPercent(retriedVocab, maimemoOk) === 50
      && resolveStudyVocabPercent(pausedVocab, maimemoOk) === null
      && resolveStudyVocabPercent(degradedVocab, maimemoOk) === null
      && resolveStudyVocabPercent({ config, todayPlan: { ...todayPlan, mode: "unconfigured", dataStatus: "unconfigured" } }, maimemoOk) === null
      && resolveStudyVocabPercent({ config, todayPlan: { ...todayPlan, autoCompletion: pausedVocab.todayPlan.autoCompletion } }, maimemoOk) === null
      && resolveStudyVocabPercent(null, maimemoOk) === 41
      && resolveStudyVocabPercent(null, zeroProgress) === 0
      && resolveStudyVocabPercent(null, emptyProgress) === null
      && resolveStudyVocabPercent(null, maimemoStale) === null
      && resolveStudyVocabPercent(null, maimemoUnconfigured) === null
      && resolveStudyVocabPercent(null, null) === null,
    "The study tab badge must prefer plan progress and only fall back to current MaiMemo progress when no plan exists",
  )

  let putVocabPath = ""
  let putVocabBody: unknown = null
  const updatedVocab = await updateStudyVocabPlan(
    { phase: "1B_maintain_and_boost", trueNewDailyCap: 100 },
    {
      mutator: async <T,>(path: string, body: unknown) => {
        putVocabPath = path
        putVocabBody = body
        return {
          config: { enabled: true, phase: "1B_maintain_and_boost", trueNewDailyCap: 100, foundationTrackMinutes: 50, examTrackNewTarget: 60, sundayReviewOnly: true, sleepCutoff: "01:00", targetMilestoneDate: "2027-03-01", targetTotalWords: 4800, updatedAt: "2026-12-26T02:10:00.000Z" },
          todayPlan: retriedVocab!.todayPlan,
        } as T
      },
    },
  )
  assert(
    putVocabPath === "/api/study/vocab-plan"
      && (putVocabBody as { phase?: string }).phase === "1B_maintain_and_boost"
      && updatedVocab.config.examTrackNewTarget === 60,
    "updateStudyVocabPlan must send strict partial payload to PUT /api/study/vocab-plan",
  )

  // 7. StudyOutlinePanel autoTrackedBy === "maimemo" normalization & manual-step hiding
  const outlineWithAuto = normalizeStudyOutlineResponse({
    subjectId: "s2",
    activationState: "active",
    nodes: [
      {
        id: "n-vocab",
        subjectId: "s2",
        parentId: null,
        title: "词汇双轨（墨墨联动）",
        sortOrder: 0,
        lectureDone: false,
        practiceDone: false,
        reviewDone: false,
        needsReview: false,
        notes: null,
        source: "default",
        sourceAuthor: null,
        autoTrackedBy: "maimemo",
        autoProgress: {
          percent: 38,
          checkedInDays: 14,
          todayCheckedIn: true,
          todayCompleted: false,
          todayStudyMinutes: 32,
          totalStudyMinutes: 540,
          targetDays: 138,
          targetTotalWords: 4800,
        },
        createdAt: "2026-12-20T00:00:00.000Z",
        updatedAt: "2026-12-26T02:00:00.000Z",
        children: [],
      },
      {
        id: "n-grammar",
        subjectId: "s2",
        parentId: null,
        title: "语法与长难句",
        sortOrder: 1,
        lectureDone: true,
        practiceDone: false,
        reviewDone: false,
        needsReview: false,
        notes: null,
        source: "default",
        sourceAuthor: null,
        createdAt: "2026-12-20T00:00:00.000Z",
        updatedAt: "2026-12-26T02:00:00.000Z",
        children: [],
      },
    ],
    progress: { totalNodes: 2, lectureDoneCount: 1, practiceDoneCount: 0, reviewDoneCount: 0, needsReviewCount: 0, weightedProgressPercent: 25 },
    needsReview: [],
  })
  assert(
    outlineWithAuto !== null
      && outlineWithAuto.nodes[0]?.autoTrackedBy === "maimemo"
      && outlineWithAuto.nodes[0]?.autoProgress?.percent === 38
      && outlineWithAuto.nodes[0]?.autoProgress?.checkedInDays === 14
      && outlineWithAuto.nodes[1]?.autoTrackedBy === null
      && outlineWithAuto.nodes[1]?.autoProgress === null
      && studyOutlineSource.includes('node.autoTrackedBy === "maimemo"')
      && studyOutlineSource.includes("墨墨自动追踪")
      && studyOutlineSource.includes('data-outline-auto-progress="true"')
      && smartVocabCardSource.includes("if (!config.enabled)")
      && smartVocabCardSource.includes("开启自动规划")
      && smartVocabCardSource.includes('data-vocab-plan-settings-drawer="true"')
      && studyPageSource.includes("<SmartVocabPlanCard"),
    "StudyOutlinePanel must hide manual 3-step buttons for autoTrackedBy=maimemo nodes and render auto-tracked progress bar; SmartVocabPlanCard must be wired into StudyWorkspacePage",
  )

  // 8. Overview vocabPlan + checkedInToday / checkedInDays linkage & legacy compatibility
  const overviewWithVocab = normalizeStudyOverview({
    plan: { id: "p", title: "2028 考研", examYear: 2028, examDate: "2027-12-18", targetSchool: null, targetMajor: null, stage: "foundation", dailyTargetMinutes: 360, createdAt: "", updatedAt: "" },
    daysUntilExam: 357,
    subjects: [],
    activeSemester: null,
    todayBlocks: [],
    todayCourses: [],
    weekSummary: { weekStart: "2026-12-21", weekEnd: "2026-12-27", scheduledBlocks: 0, doneBlocks: 0, scheduledMinutes: 0, doneMinutes: 0 },
    streakDays: 6,
    carryover: { windowDays: 7, unfinishedCount: 0, unfinishedMinutes: 0, blocks: [], bySubject: [] },
    vocabPlan: {
      enabled: true,
      phase: "1A_screening_and_start",
      currentStudyDate: "2026-12-26",
      mode: "normal_dual_track",
      headline: "1A 双轨启动",
      dataStatus: "ok",
      degraded: false,
      autoCompletion: { percent: 68, completed: false, finishedWords: 61, totalPlannedWords: 90, remainingWords: 29, trueNewCount: 42, trueNewCap: 90, studyMinutes: 38, estimatedRemainingMinutes: 25 },
      riskBanner: null,
      checkedInToday: true,
      checkedInDays: 14,
    },
  })
  const overviewLegacy = normalizeStudyOverview({
    plan: { id: "p", title: "2028 考研", examYear: 2028, examDate: "2027-12-18", targetSchool: null, targetMajor: null, stage: "foundation", dailyTargetMinutes: 360, createdAt: "", updatedAt: "" },
    daysUntilExam: 357,
    subjects: [],
    activeSemester: null,
    todayBlocks: [],
    todayCourses: [],
    weekSummary: { weekStart: "2026-12-21", weekEnd: "2026-12-27", scheduledBlocks: 0, doneBlocks: 0, scheduledMinutes: 0, doneMinutes: 0 },
    streakDays: 0,
  })
  assert(
    overviewWithVocab !== null
      && overviewWithVocab.vocabPlan !== null
      && overviewWithVocab.vocabPlan.checkedInToday === true
      && overviewWithVocab.vocabPlan.checkedInDays === 14
      && !overview.includes("checkin?.checkedInDays")
      && overview.includes("data-vocab-checked-in-days={streakDays}")
      && overviewWithVocab.vocabPlan.autoCompletion.percent === 68
      && overviewLegacy !== null
      && overviewLegacy.vocabPlan === null
      && normalizeVocabPlanOverview(null) === null
      && overview.includes("overview?.vocabPlan")
      && overview.includes("今日已自动打卡")
      && overview.includes("data-overview-vocab-plan"),
    "WorkspaceOverview and normalizeStudyOverview must display vocabPlan progress & auto check-in badges while degrading silently on legacy servers",
  )
}

// ============================================================================
// v1.6.0 UX Subtraction & Desktop Native Feel (Items 138 + 139 + 140)
// ============================================================================
{
  const {
    clampContextMenuPosition,
    findNextEnabledMenuIndex,
    normalizeContextMenuItems,
    shouldBypassWorkspaceContextMenu,
  } = await import("../src/features/workspace/WorkspaceContextMenu")
  const { buildSmartVocabSingleAlert } = await import("../src/features/study/SmartVocabPlanCard")
  const {
    normalizeVocabAutoCompletion,
    resolveStudyWeekTargetMinutes,
  } = await import("../src/features/study/studyApi")
  const {
    buildOrcaBridgePowerShellCommand,
    describeOrcaConfigError,
    generateOrcaSyncToken,
  } = await import("../src/features/system/systemManagementApi")
  const {
    formatOrcaSyncTokenSourceLabel,
    normalizeOrcaConfig,
    normalizeSystemStatus,
  } = await import("../src/features/system/systemStatus")

  const clipboardUtilsSource = readFileSync(
    join(workspaceRoot, "src", "features", "workspace", "clipboardUtils.ts"),
    "utf8",
  )
  const contextMenuSource = readFileSync(
    join(workspaceRoot, "src", "features", "workspace", "WorkspaceContextMenu.tsx"),
    "utf8",
  )
  const followUpCardSource = readFileSync(
    join(workspaceRoot, "src", "features", "workspace", "TodayFollowUpCard.tsx"),
    "utf8",
  )
  const convHistoryModalSource = readFileSync(
    join(workspaceRoot, "src", "features", "chat", "ConversationHistoryModal.tsx"),
    "utf8",
  )
  const runtimeProjectsSource = readFileSync(
    join(workspaceRoot, "src", "features", "projects", "RuntimeProjectsPanel.tsx"),
    "utf8",
  )
  const runtimeTodosSource = readFileSync(
    join(workspaceRoot, "src", "features", "todos", "RuntimeTodosPanel.tsx"),
    "utf8",
  )
  const studyOutlineSourceV160 = readFileSync(
    join(workspaceRoot, "src", "features", "study", "StudyOutlinePanel.tsx"),
    "utf8",
  )
  const smartVocabSourceV160 = readFileSync(
    join(workspaceRoot, "src", "features", "study", "SmartVocabPlanCard.tsx"),
    "utf8",
  )
  const topologyControlSourceV160 = readFileSync(
    join(workspaceRoot, "src", "features", "system", "TopologyControlPanel.tsx"),
    "utf8",
  )

  // 1. Item 140: Global single-portal context menu clamping, keyboard nav & clipboard utils
  const posNormal = clampContextMenuPosition({
    x: 120,
    y: 140,
    menuWidth: 200,
    menuHeight: 180,
    viewportWidth: 1440,
    viewportHeight: 900,
  })
  const posBottomRight = clampContextMenuPosition({
    x: 1420,
    y: 880,
    menuWidth: 220,
    menuHeight: 200,
    viewportWidth: 1440,
    viewportHeight: 900,
  })
  const posTopLeft = clampContextMenuPosition({
    x: -10,
    y: -5,
    menuWidth: 200,
    menuHeight: 160,
    viewportWidth: 1440,
    viewportHeight: 900,
  })
  assert(
    posNormal.left === 120
      && posNormal.top === 140
      && posBottomRight.left >= 8
      && posBottomRight.left + 220 <= 1440 - 8
      && posBottomRight.top >= 8
      && posBottomRight.top + 200 <= 900 - 8
      && posTopLeft.left === 8
      && posTopLeft.top === 8,
    "clampContextMenuPosition must clamp menu cleanly inside all 4 viewport edges",
  )

  const sampleMenuItems = normalizeContextMenuItems([
    { type: "separator", id: "s0" },
    { id: "a", label: "A", disabled: true, onSelect: () => {} },
    { id: "b", label: "B", onSelect: () => {} },
    { type: "separator", id: "s1" },
    { type: "separator", id: "s2" },
    { id: "c", label: "C", onSelect: () => {} },
    { type: "separator", id: "s3" },
  ])
  assert(
    sampleMenuItems.length === 4
      && sampleMenuItems[0]?.id === "a"
      && sampleMenuItems[2]?.type === "separator"
      && findNextEnabledMenuIndex(sampleMenuItems, -1, 1) === 1
      && findNextEnabledMenuIndex(sampleMenuItems, 1, 1) === 3
      && findNextEnabledMenuIndex(sampleMenuItems, 3, 1) === 1
      && findNextEnabledMenuIndex(sampleMenuItems, 1, -1) === 3
      && shouldBypassWorkspaceContextMenu({ shiftKey: true }) === true
      && shouldBypassWorkspaceContextMenu({ shiftKey: false }) === false,
    "Context menu helpers must strip duplicate/edge separators, skip disabled/separator items cyclically, and honor Shift+Right-Click escape hatch",
  )

  assert(
    clipboardUtilsSource.includes("navigator.clipboard?.writeText")
      && clipboardUtilsSource.includes("navigator.clipboard?.readText")
      && clipboardUtilsSource.includes('execCommand("copy")')
      && clipboardUtilsSource.includes("Object.getOwnPropertyDescriptor")
      && clipboardUtilsSource.includes("HTMLTextAreaElement.prototype")
      && clipboardUtilsSource.includes("HTMLInputElement.prototype")
      && clipboardUtilsSource.includes("setRangeText")
      && clipboardUtilsSource.includes('new Event("input", { bubbles: true })')
      && contextMenuSource.includes("createPortal")
      && contextMenuSource.includes("document.body")
      && applicationFrame.includes("<WorkspaceContextMenuProvider>")
      && workspaceSidebar.includes("useWorkspaceContextMenu")
      && convHistoryModalSource.includes("useWorkspaceContextMenu")
      && runtimeProjectsSource.includes("useWorkspaceContextMenu")
      && runtimeTodosSource.includes("useWorkspaceContextMenu")
      && overview.includes("useWorkspaceContextMenu")
      && studyOutlineSourceV160.includes("useWorkspaceContextMenu")
      && chatDock.includes("useWorkspaceContextMenu")
      && todayAgentCanvas.includes("useWorkspaceContextMenu")
      && !workspaceSidebar.includes("draggable=")
      && !overview.includes("draggable="),
    "Item 140 must mount single-portal WorkspaceContextMenuProvider, sync controlled inputs via prototype setter + setRangeText + bubbling input event, wire all business objects, and keep pointer reorder free of HTML5 DnD",
  )

  // 2. Item 139 (Home): independent two-column Flex layout, compact empty cards, and single unified Kaoyan bar
  assert(
    overview.includes('data-independent-cols="true"')
      && overview.includes('data-overview-vocab-summary="true"')
      && !overview.includes("<MaimemoProgressStrip")
      && overview.includes("PaneResizeHandle")
      && overview.includes("usePointerReorder")
      && followUpCardSource.includes("data-followup-empty")
      && followUpCardSource.includes("today-followup-compact-empty")
      && compactStyles.includes('.today-center-grid[data-independent-cols="true"]')
      && compactStyles.includes(".today-study-unified-vocab"),
    "Item 139 (Home) must use independent flex columns, compact empty cards, and a single unified Kaoyan summary bar",
  )

  // 3. Item 139 (/study): compact header, vocabulary and diagnosis together, five usable tabs
  const vocabTabStart = studyPageSource.indexOf('{activeTab === "diagnosis" ? (')
  const vocabCard = studyPageSource.indexOf("<SmartVocabPlanCard")
  const diagnosisPanel = studyPageSource.indexOf("<MaimemoDiagnosisPanel")
  assert(
    vocabTabStart >= 0 && vocabTabStart < vocabCard && vocabCard < diagnosisPanel
      && diagnosisPanel < studyPageSource.indexOf('{activeTab === "schedule" ? (')
      && studyPageSource.lastIndexOf("<SmartVocabPlanCard") === vocabCard
      && studyPageSource.lastIndexOf("<MaimemoDiagnosisPanel") === diagnosisPanel,
    "Only the MaiMemo tab should contain the vocabulary card and diagnosis panel, once each",
  )
  const overviewWithActiveTarget = normalizeStudyOverview({
    plan: { id: "p", title: "2028 考研", examYear: 2028, examDate: "2027-12-18", targetSchool: null, targetMajor: null, stage: "foundation", dailyTargetMinutes: 360, createdAt: "", updatedAt: "" },
    daysUntilExam: 356,
    subjects: [
      { id: "s1", planId: "p", key: "english", activationState: "active", name: "英语一", color: "#4A6349", weeklyTargetMinutes: 420, preferredSlot: "morning", unitLabel: "节", totalUnits: 0, completedUnits: 0, currentFocus: "", sortOrder: 0, archived: false, updatedAt: "", weekScheduledMinutes: 0, weekDoneMinutes: 90, totalDoneMinutes: 90 },
    ],
    activeSemester: null,
    todayBlocks: [],
    todayCourses: [],
    weekSummary: { weekStart: "2026-12-21", weekEnd: "2026-12-27", scheduledBlocks: 1, doneBlocks: 1, scheduledMinutes: 120, doneMinutes: 90, activeTargetMinutes: 480 },
    streakDays: 5,
  })
  const vocabWithMaimemoTotal = normalizeVocabAutoCompletion({
    percent: 45,
    completed: false,
    finishedWords: 50,
    totalPlannedWords: 110,
    maimemoTotalWords: 400,
    remainingWords: 60,
    trueNewCount: 24,
    trueNewCap: 90,
    studyMinutes: 65,
    estimatedRemainingMinutes: 35,
  })
  const mergedAlert = buildSmartVocabSingleAlert({
    riskBanner: { level: "avalanche_risk", title: "复习雪崩警戒", reasons: ["明日到期 290 词"], action: "暂停新词" },
    degraded: true,
    stale: false,
    partial: true,
    asOfLabel: "14:20",
  })
  const noAlert = buildSmartVocabSingleAlert({
    riskBanner: null,
    degraded: false,
    stale: false,
    partial: false,
    asOfLabel: "14:20",
  })
  assert(
    overviewWithActiveTarget !== null
      && overviewWithActiveTarget.weekSummary.activeTargetMinutes === 480
      && resolveStudyWeekTargetMinutes(overviewWithActiveTarget.weekSummary, overviewWithActiveTarget.subjects) === 480
      && resolveStudyWeekTargetMinutes({ weekStart: "", weekEnd: "", scheduledBlocks: 0, doneBlocks: 0, scheduledMinutes: 120, doneMinutes: 90 }, overviewWithActiveTarget.subjects) === 420
      && resolveStudyWeekTargetMinutes({ weekStart: "", weekEnd: "", scheduledBlocks: 0, doneBlocks: 0, scheduledMinutes: 120, doneMinutes: 90 }, []) === 120
      && vocabWithMaimemoTotal.maimemoTotalWords === 400
      && mergedAlert !== null
      && mergedAlert.tone === "alert"
      && mergedAlert.text.includes("复习雪崩警戒")
      && mergedAlert.text.includes("暂停新词")
      && mergedAlert.text.includes("部分不完整")
      && noAlert === null
      && studyPageSource.includes('data-study-single-header="true"')
      && studyPageSource.includes('data-study-subject-switcher="true"')
      && studyPageSource.includes('data-study-planned-popover-trigger="true"')
      && studyPageSource.includes('data-study-tabs="true"')
      && [...studyPageSource.matchAll(/id: "(\w+)", label: "([^"]+)", icon:/g)]
        .map(([, id, label]) => `${id}=${label}`).join("|")
        === "outline=知识大纲|diagnosis=墨墨背词|schedule=排程与课表|mistakes=错题与复习|stats=学习统计"
      && /role="tab"\s+disabled\s+aria-selected=\{false\}[^>]*>\s*<ClipboardList[^>]*>\s*<span>真题与模考<\/span>/.test(studyPageSource)
      && studyPageSource.includes("<StudyMistakeReviewPanel subject={selectedSubject} outline={selectedOutline} todayKey={todayKey}")
      && studyPageSource.includes("<StudyLearningStatsPanel overview={overview} loading={loading} unavailable={unavailable}")
      && studyPageSource.includes('data-study-tab-vocab-badge="true"')
      && !studyPageSource.includes("study-phased-subjects")
      && !studyPageSource.includes("<MaimemoProgressStrip")
      && smartVocabSourceV160.includes('data-vocab-single-alert="true"')
      && !smartVocabSourceV160.includes("study-vocab-degraded-bar")
      && !studyOutlineSourceV160.includes("study-outline-counts"),
    "Item 139 (/study) must enforce 1-line header, +N planned popover, activeTargetMinutes & maimemoTotalWords forward compatibility, max 1 merged alert bar, five available tabs and disabled exams",
  )

  // 4. Item 138: Orca unconfigured disambiguation, source.syncToken=none, sync_token_required, 64-hex keygen & bridge guide
  const orcaUnconfiguredCfg = normalizeOrcaConfig({
    enabled: false,
    configured: false,
    staleAfterSeconds: 900,
    maskedToken: null,
    source: { enabled: "env", staleAfterSeconds: "env", syncToken: "none" },
  })
  const sysWithUnconfiguredOrca = normalizeSystemStatus({
    apiBaseUrl: "http://127.0.0.1:4318",
    workspaceUrl: "http://127.0.0.1:5173",
    statusPayload: { status: "ok", ready: true },
    readyPayload: null,
    healthPayload: null,
    failedJobs: [],
    orcaConfigOverride: orcaUnconfiguredCfg,
  })
  const orcaTopologyNode = sysWithUnconfiguredOrca.nodes.find((node) => node.id === "orca")
  const generatedToken = generateOrcaSyncToken()
  const cmdWithToken = buildOrcaBridgePowerShellCommand({ syncToken: generatedToken, apiBaseUrl: "https://api.example.com" })
  const cmdWithMask = buildOrcaBridgePowerShellCommand({ syncToken: "********" })
  const syncTokenRequiredMsg = describeOrcaConfigError(
    new PersonaApiError("sync_token_required", 400, { error: "sync_token_required" }, "sync_token_required"),
    "fallback",
  )
  assert(
    orcaUnconfiguredCfg !== null
      && orcaUnconfiguredCfg.source.syncToken === "none"
      && formatOrcaSyncTokenSourceLabel("none", false) === "未配置凭据"
      && formatOrcaSyncTokenSourceLabel("env", false) === "未配置凭据"
      && formatOrcaSyncTokenSourceLabel("db", true) === "DB 覆盖"
      && formatOrcaSyncTokenSourceLabel("env", true) === "环境变量"
      && orcaTopologyNode?.detail === "未配置 syncToken"
      && /^[0-9a-f]{64}$/.test(generatedToken)
      && cmdWithToken.includes(generatedToken)
      && cmdWithToken.includes("ORCA_BRIDGE_ROOT")
      && cmdWithToken.includes("ORCA_BRIDGE_CONFIG")
      && cmdWithToken.includes("node apps/persona/scripts/orca-bridge.mjs --poll 30")
      && !cmdWithMask.includes("********")
      && cmdWithMask.includes("$env:ORCA_SYNC_TOKEN = '<你的 syncToken>'")
      && syncTokenRequiredMsg.includes("一键生成")
      && topologyControlSourceV160.includes("配置 syncToken 后自动生效")
      && topologyControlSourceV160.includes("请先点击「一键生成」或输入至少 16 字节的 syncToken")
      && topologyControlSourceV160.includes("一键随机生成")
      && topologyControlSourceV160.includes("本机桥接启动指引"),
    "Item 138 must disambiguate unconfigured Orca state, support source.syncToken=none and sync_token_required, generate 64-hex tokens, and provide safe PowerShell bridge launch command",
  )

  // 5. Global zero native browser dialog check across all v1.6.0 touched/created files
  for (const [label, src] of [
    ["clipboardUtils.ts", clipboardUtilsSource],
    ["WorkspaceContextMenu.tsx", contextMenuSource],
    ["TodayFollowUpCard.tsx", followUpCardSource],
    ["ConversationHistoryModal.tsx", convHistoryModalSource],
    ["RuntimeProjectsPanel.tsx", runtimeProjectsSource],
    ["RuntimeTodosPanel.tsx", runtimeTodosSource],
    ["StudyOutlinePanel.tsx", studyOutlineSourceV160],
    ["SmartVocabPlanCard.tsx", smartVocabSourceV160],
    ["StudyWorkspacePage.tsx", studyPageSource],
    ["TopologyControlPanel.tsx", topologyControlSourceV160],
  ]) {
    assert(
      !/window\.(confirm|alert|prompt)\(/.test(src),
      `${label} must never call window.confirm/alert/prompt`,
    )
  }

  // 6. Item 144: lexiconBreakdown & dual-track cumulative mastery normalization + UI helpers
  const { formatVocabTrackCumulativeBadge } = await import("../src/features/study/SmartVocabPlanCard")
  const { buildDiagnosisLexiconSegments } = await import("../src/features/study/MaimemoDiagnosisPanel")
  const { normalizeLexiconBreakdown } = await import("../src/features/study/studyApi")
  const diagnosisPanelSourceV160 = readFileSync(
    join(workspaceRoot, "src", "features", "study", "MaimemoDiagnosisPanel.tsx"),
    "utf8",
  )

  const sampleLexicon = {
    highschool3500: {
      lexiconTotal: 3674,
      todayTotal: 3,
      todayFinished: 1,
      todayKnown: 2,
      todayTrueNew: 1,
      cumulativeMastered: 2,
    },
    kaoyanCore: {
      lexiconTotal: 2470,
      todayTotal: 2,
      todayFinished: 1,
      todayKnown: 0,
      todayTrueNew: 1,
      cumulativeMastered: 1,
    },
    extended: {
      todayTotal: 2,
      todayFinished: 1,
    },
  }

  const normalizedLexicon = normalizeLexiconBreakdown(sampleLexicon)
  assert(
    normalizedLexicon !== undefined
      && normalizedLexicon.highschool3500.lexiconTotal === 3674
      && normalizedLexicon.highschool3500.cumulativeMastered === 2
      && normalizedLexicon.kaoyanCore.lexiconTotal === 2470
      && normalizedLexicon.kaoyanCore.todayTrueNew === 1
      && normalizedLexicon.extended.todayFinished === 1
      && normalizedLexicon.extended.todayTotal === 2
      && normalizeLexiconBreakdown(undefined) === undefined
      && normalizeLexiconBreakdown(null) === undefined
      && normalizeLexiconBreakdown({ highschool3500: { todayTotal: 1 }, kaoyanCore: {}, extended: {} }) === undefined,
    "normalizeLexiconBreakdown must normalize complete payloads and return undefined when absent or missing lexiconTotal",
  )

  const vocabPlanWithLexicon = normalizeVocabPlanResponse({
    config: {
      enabled: true,
      phase: "1A_screening_and_start",
      trueNewDailyCap: 90,
      foundationTrackMinutes: 50,
      examTrackNewTarget: 35,
      sundayReviewOnly: true,
      sleepCutoff: "01:00",
      targetMilestoneDate: "2027-03-01",
      targetTotalWords: 4800,
      updatedAt: "2026-12-27T01:00:00.000Z",
    },
    todayPlan: {
      currentStudyDate: "2026-12-27",
      dayOfWeek: 7,
      mode: "normal_dual_track",
      headline: "精准分轨",
      dataStatus: "ok",
      degraded: false,
      cached: false,
      stale: false,
      partial: false,
      asOf: "2026-12-27T01:00:00.000Z",
      autoCompletion: {
        percent: 43,
        completed: false,
        finishedWords: 3,
        totalPlannedWords: 7,
        remainingWords: 4,
        trueNewCount: 2,
        trueNewCap: 90,
        studyMinutes: 18,
        estimatedRemainingMinutes: 20,
      },
      tracks: [
        {
          id: "foundation_3500",
          title: "高中 3500 快筛",
          recommendedWords: 55,
          recommendedMinutes: 50,
          status: "in_progress",
          detail: "推进中",
          todayTotal: 3,
          completedWords: 1,
          knownCount: 2,
          trueNewCount: 1,
          cumulativeMastered: 2,
          lexiconTotal: 3674,
        },
        {
          id: "exam_core",
          title: "考研核心词",
          recommendedWords: 35,
          recommendedMinutes: 53,
          status: "in_progress",
          detail: "推进中",
          todayTotal: 2,
          completedWords: 1,
          knownCount: 0,
          trueNewCount: 1,
          cumulativeMastered: 1,
          lexiconTotal: 2470,
        },
        {
          id: "anti_forgetting_review",
          title: "抗遗忘复习",
          recommendedWords: 10,
          recommendedMinutes: 15,
          status: "pending",
          detail: "待开始",
        },
      ],
      lexiconBreakdown: sampleLexicon,
      riskBanner: null,
      milestone: { targetDate: "2027-03-01", daysRemaining: 64, targetTotalWords: 4800 },
    },
  })
  const overviewWithLexicon = normalizeStudyOverview({
    plan: { id: "p", title: "2028 考研", examYear: 2028, examDate: "2027-12-18", targetSchool: null, targetMajor: null, stage: "foundation", dailyTargetMinutes: 360, createdAt: "", updatedAt: "" },
    daysUntilExam: 356,
    subjects: [],
    activeSemester: null,
    todayBlocks: [],
    todayCourses: [],
    weekSummary: { weekStart: "2026-12-21", weekEnd: "2026-12-27", scheduledBlocks: 0, doneBlocks: 0, scheduledMinutes: 0, doneMinutes: 0 },
    streakDays: 3,
    vocabPlan: {
      enabled: true,
      phase: "1A_screening_and_start",
      currentStudyDate: "2026-12-27",
      mode: "normal_dual_track",
      headline: "双轨推进",
      dataStatus: "ok",
      degraded: false,
      autoCompletion: { percent: 43, completed: false, finishedWords: 3, totalPlannedWords: 7, remainingWords: 4, trueNewCount: 2, trueNewCap: 90, studyMinutes: 18, estimatedRemainingMinutes: 20 },
      lexiconBreakdown: sampleLexicon,
      riskBanner: null,
      checkedInToday: true,
      checkedInDays: 5,
    },
  })
  const diagnosisWithLexicon = normalizeMaimemoDiagnosisResponse({
    configured: true,
    status: "ok",
    cached: false,
    stale: false,
    errorMessage: null,
    asOf: "2026-12-27T01:00:00.000Z",
    partial: false,
    summary: { finished: 3, total: 7, studyMinutes: 18, newCount: 5, reviewCount: 2, unstartedCount: 2, inProgressCount: 2, trueNewCount: 2, knownRate: 0.4, trueNewDensity: 0.4 },
    batches: [],
    forecast: { next3Days: [{ date: "2026-12-28", due: 40 }], next3dTotal: 40, next7dTotal: 90, stickingCount: 1, riskLevel: "safe" },
    cognateClusters: [],
    recommendations: [],
    lexiconBreakdown: sampleLexicon,
  })
  const diagnosisLegacyWithoutLexicon = normalizeMaimemoDiagnosisResponse({
    configured: true,
    status: "ok",
    cached: false,
    stale: false,
    errorMessage: null,
    asOf: "2026-12-27T01:00:00.000Z",
    partial: false,
    summary: { finished: 3, total: 7, studyMinutes: 18, newCount: 5, reviewCount: 2, unstartedCount: 2, inProgressCount: 2, trueNewCount: 2, knownRate: 0.4, trueNewDensity: 0.4 },
    batches: [],
    forecast: null,
    cognateClusters: [],
    recommendations: [],
  })

  assert(
    vocabPlanWithLexicon !== null
      && vocabPlanWithLexicon.todayPlan.lexiconBreakdown?.highschool3500.lexiconTotal === 3674
      && vocabPlanWithLexicon.todayPlan.tracks[0]?.cumulativeMastered === 2
      && vocabPlanWithLexicon.todayPlan.tracks[0]?.lexiconTotal === 3674
      && vocabPlanWithLexicon.todayPlan.tracks[0]?.todayTotal === 3
      && vocabPlanWithLexicon.todayPlan.tracks[0]?.completedWords === 1
      && vocabPlanWithLexicon.todayPlan.tracks[0]?.knownCount === 2
      && vocabPlanWithLexicon.todayPlan.tracks[0]?.trueNewCount === 1
      && vocabPlanWithLexicon.todayPlan.tracks[1]?.cumulativeMastered === 1
      && vocabPlanWithLexicon.todayPlan.tracks[1]?.lexiconTotal === 2470
      && vocabPlanWithLexicon.todayPlan.tracks[2]?.cumulativeMastered === undefined
      && vocabPlanWithLexicon.todayPlan.tracks[2]?.lexiconTotal === undefined
      && overviewWithLexicon?.vocabPlan?.lexiconBreakdown?.kaoyanCore.lexiconTotal === 2470
      && diagnosisWithLexicon?.lexiconBreakdown?.highschool3500.cumulativeMastered === 2
      && diagnosisLegacyWithoutLexicon?.lexiconBreakdown === undefined,
    "All 3 study endpoints (vocab-plan, overview, diagnosis) and VocabTrack must normalize lexiconBreakdown & optional track counters while keeping legacy responses undefined",
  )

  const badgeHs = formatVocabTrackCumulativeBadge({ id: "foundation_3500", cumulativeMastered: 2, lexiconTotal: 3674 })
  const badgeKy = formatVocabTrackCumulativeBadge({ id: "exam_core", cumulativeMastered: 1, lexiconTotal: 2470 })
  const badgeDynamic = formatVocabTrackCumulativeBadge({ id: "foundation_3500", cumulativeMastered: 15, lexiconTotal: 4123 })
  const badgeDynamicKy = formatVocabTrackCumulativeBadge({ id: "exam_core", cumulativeMastered: 9, lexiconTotal: 1987 })
  assert(
    badgeHs?.label === "Today 累计已记录 2 / 3674"
      && badgeKy?.label === "Today 累计已记录 1 / 2470"
      && badgeDynamic?.label === "Today 累计已记录 15 / 4123"
      && badgeDynamicKy?.label === "Today 累计已记录 9 / 1987"
      && formatVocabTrackCumulativeBadge({ id: "foundation_3500" }) === null
      && formatVocabTrackCumulativeBadge({ id: "exam_core", cumulativeMastered: 1, lexiconTotal: 0 }) === null
      && formatVocabTrackCumulativeBadge({ id: "anti_forgetting_review", cumulativeMastered: 1, lexiconTotal: 100 }) === null
      && !/\b(?:3674|2470|2100)\b/.test(smartVocabSourceV160)
      && smartVocabSourceV160.includes("data-vocab-track-cumulative"),
    "SmartVocabPlanCard track cumulative badge must read lexiconTotal dynamically without hardcoded denominators and degrade silently when absent",
  )

  const cumulative = (count: number) => formatVocabTrackCumulativeBadge({
    id: "foundation_3500", cumulativeMastered: count, lexiconTotal: 3674,
  })?.percentLabel
  assert(
    cumulative(0) === "0%" && cumulative(1) === "<0.1%" && cumulative(4) === "0.1%"
      && cumulative(3673) === "<100%" && cumulative(3674) === "100%" && cumulative(3675) === undefined,
    "Only the exact endpoints can read 0% and 100%",
  )
  const { checkStudyVocabSync } = await import("./study-vocab-sync-contract")
  await checkStudyVocabSync(vocabPlanWithLexicon)
  const diagSegments = buildDiagnosisLexiconSegments(diagnosisWithLexicon?.lexiconBreakdown)
  const combinedSegments = buildDiagnosisLexiconSegments(sampleLexicon, vocabPlanWithLexicon.todayPlan.tracks)
  assert(
    combinedSegments?.length === 1 && combinedSegments[0].key === "extended",
    "The combined tab should show daily and cumulative counts once, retaining extended words",
  )
  const diagSegmentsDynamic = buildDiagnosisLexiconSegments({
    highschool3500: { lexiconTotal: 4123, todayTotal: 5, todayFinished: 3, todayKnown: 2, todayTrueNew: 1, cumulativeMastered: 88 },
    kaoyanCore: { lexiconTotal: 1987, todayTotal: 4, todayFinished: 2, todayKnown: 1, todayTrueNew: 2, cumulativeMastered: 42 },
    extended: { todayTotal: 3, todayFinished: 2 },
  }, vocabPlanWithLexicon.todayPlan.tracks)
  assert(
    diagSegments !== null
      && diagSegments.length === 3
      && diagSegments[0]?.label === "高中 3500"
      && diagSegments[0]?.todayText === "今日 1/3 · 熟 2 / 生 1"
      && diagSegments[0]?.cumulativeText === "Today 累计已记录 2/3674"
      && diagSegments[1]?.label === "纯考研核心"
      && diagSegments[1]?.todayText === "今日 1/2 · 熟 0 / 生 1"
      && diagSegments[1]?.cumulativeText === "Today 累计已记录 1/2470"
      && diagSegments[2]?.label === "拓展词"
      && diagSegments[2]?.todayText === "今日 1/2"
      && diagSegments[2]?.cumulativeText === null
      && diagSegmentsDynamic?.length === 1 && diagSegmentsDynamic[0].key === "extended"
      && buildDiagnosisLexiconSegments(undefined) === null
      && diagnosisPanelSourceV160.includes('data-diagnosis-lexicon-strip="true"')
      && diagnosisPanelSourceV160.includes("词表精准分轨")
      && !/\b(?:3674|2470|2100)\b/.test(diagnosisPanelSourceV160)
      && !/window\.(confirm|alert|prompt)\(/.test(diagnosisPanelSourceV160),
    "MaimemoDiagnosisPanel must render 3-segment single-line lexicon strip dynamically from lexiconTotal and hide cleanly when lexiconBreakdown is absent",
  )

  // Item 148: First-paint scripts, PWA metadata, ApplicationFrame & WebMinimalPortal dark theme-color alignment
  const wsLayout148 = readFileSync(join(workspaceRoot, "app", "(workspace)", "layout.tsx"), "utf-8")
  const modLayout148 = readFileSync(join(workspaceRoot, "app", "(modules)", "layout.tsx"), "utf-8")
  const aiLayout148 = readFileSync(join(workspaceRoot, "app", "(ai)", "layout.tsx"), "utf-8")
  const pwaMeta148 = readFileSync(join(workspaceRoot, "src", "features", "pwa", "pwaMetadata.ts"), "utf-8")
  const appFrame148 = readFileSync(join(workspaceRoot, "src", "features", "workspace", "ApplicationFrame.tsx"), "utf-8")
  const webPortal148 = readFileSync(join(workspaceRoot, "src", "features", "workspace", "WebMinimalPortal.tsx"), "utf-8")
  assert(
    !wsLayout148.includes("#191816")
      && !modLayout148.includes("#191816")
      && !aiLayout148.includes("#191816")
      && !appFrame148.includes("#191816")
      && !webPortal148.includes("#191816")
      && !pwaMeta148.includes("#0d1116")
      && wsLayout148.includes("#111214")
      && modLayout148.includes("#111214")
      && aiLayout148.includes("#111214")
      && appFrame148.includes("#111214")
      && webPortal148.includes("#111214")
      && pwaMeta148.includes("#111214")
      && wsLayout148.includes("#F2EDE4")
      && modLayout148.includes("#F2EDE4")
      && aiLayout148.includes("#F2EDE4"),
    "Item 148: all 3 route-group layouts, pwaMetadata, ApplicationFrame & WebMinimalPortal must align dark theme-color to #111214 while preserving light #F2EDE4",
  )

  // ===== v1.7.0: Item 152 (Desktop Tray, Global Summon Hotkey & Update Message) + Item 153 (Smart Reminder Bell Center, Calendar Reminder Picker & Preferences) =====
  // 1. remindersApi desktop parity mapping, encodeURIComponent(key), normalization & 404 silent degradation
  const rawSpecialReminderKey = "calendar:evt/2026?x=1#top"
  const encodedSpecialReminderKey = encodeURIComponent(rawSpecialReminderKey)
  assert(
    !isWebOnlyDesktopApiPath("/api/reminders")
      && !isWebOnlyDesktopApiPath("/api/reminders/preferences")
      && !isWebOnlyDesktopApiPath(buildReminderActionPath(rawSpecialReminderKey)),
    "Item 153: /api/reminders* routes must NEVER be treated as Web-only in desktop bundle",
  )
  const mappedRemindersList = mapWorkspacePathToDesktopMobilePath("GET", buildRemindersListPath(48))
  const mappedReminderAction = mapWorkspacePathToDesktopMobilePath(
    "POST",
    buildReminderActionPath(rawSpecialReminderKey),
    { action: "snooze", snoozeMinutes: 15 },
  )
  const nativeItem = normalizeRemindersFeed({ due: [{
    reminderKey: "todo:v:video:2", deliveryKey: "todo:v:video:2@2027-01-01T02:00:00Z", sourceKind: "todo",
    title: "待看视频", body: "打开今日查看", effectiveFireAt: "2027-01-01T02:00:00Z",
    scheduledAt: "2027-01-01T01:00:00Z", targetRoute: "/", severity: "normal",
  }] }).due[0]
  assert(nativeItem?.key === "todo:v:video:2" && nativeItem.triggerAt === "2027-01-01T02:00:00Z"
    && nativeItem.dueAt === "2027-01-01T01:00:00Z" && nativeItem.targetRoute === "/", "Mobile reminder DTO must reach the bell")
  const mappedReminderPrefs = mapWorkspacePathToDesktopMobilePath("PUT", "/api/reminders/preferences", {
    enabled: true,
    todoReminderTime: "08:30",
  })
  assert(
    mappedRemindersList.method === "GET"
      && mappedRemindersList.path === "/api/mobile/v1/reminders"
      && mappedRemindersList.query?.windowHours === "48"
      && mappedReminderAction.method === "POST"
      && mappedReminderAction.path === `/api/mobile/v1/reminders/${encodedSpecialReminderKey}/action`
      && (mappedReminderAction.body as { action?: string; snoozeMinutes?: number })?.action === "snooze"
      && (mappedReminderAction.body as { snoozeMinutes?: number })?.snoozeMinutes === 15
      && mappedReminderPrefs.method === "PUT"
      && mappedReminderPrefs.path === "/api/mobile/v1/reminders/preferences",
    "Item 153: remindersApi must map 1:1 to /api/mobile/v1/reminders* with encodeURIComponent(key)",
  )

  const sampleNowIso = "2026-12-27T10:00:00.000Z"
  const normalizedFeed = normalizeRemindersFeed({
    now: sampleNowIso,
    windowHours: 48,
    muted: false,
    mutedUntil: null,
    preferences: {
      enabled: true,
      calendarEnabled: true,
      todoEnabled: true,
      todoReminderTime: "09:15",
      studyBlockEnabled: true,
      studyBlockLeadMinutes: 10,
      timetableEnabled: true,
      timetableLeadMinutes: 15,
      vocabCheckinEnabled: true,
      vocabCheckinTime: "21:45",
      sleepCutoffEnabled: false,
      orcaNeedsYouEnabled: true,
    },
    unreadCount: 2,
    due: [
      {
        key: "orca:item/42",
        source: "orca_needs_you",
        title: "审批发布方案",
        summary: "Orca 正在等待确认",
        triggerAt: "2026-12-27T09:50:00.000Z",
        targetRoute: "/plan?tab=projects",
        status: "due",
        priority: "high",
      },
      {
        key: "cal:evt-1",
        source: "calendar",
        title: "周会同步",
        triggerAt: "2026-12-27T09:59:00.000Z",
        targetRoute: "javascript:alert(1)",
        status: "due",
      },
    ],
    upcoming: [
      {
        key: "study:blk-9",
        source: "study_block",
        title: "英语一真题精读",
        triggerAt: "2026-12-27T10:30:00.000Z",
        targetRoute: "//evil.example/phish",
        status: "upcoming",
      },
    ],
  })
  assert(
    !normalizedFeed.degraded
      && normalizedFeed.unreadCount === 2
      && normalizedFeed.due.length === 2
      && normalizedFeed.upcoming.length === 1
      && normalizedFeed.due[0]?.priority === "high"
      && normalizedFeed.due[0]?.targetRoute === "/plan?tab=projects"
      && normalizedFeed.due[1]?.targetRoute === "/calendar"
      && normalizedFeed.upcoming[0]?.targetRoute === "/study"
      && normalizedFeed.preferences.todoReminderTime === "09:15"
      && normalizedFeed.preferences.vocabCheckinTime === "21:45"
      && normalizedFeed.preferences.sleepCutoffEnabled === false,
    "Item 153: normalizeRemindersFeed must normalize due/upcoming items, sanitize unsafe targetRoute, and preserve preferences",
  )

  assert(
    formatReminderSourceBadge("calendar").label === "日程"
      && formatReminderSourceBadge("todo").label === "待办"
      && formatReminderSourceBadge("study_block").label === "考研"
      && formatReminderSourceBadge("timetable").label === "课表"
      && formatReminderSourceBadge("vocab_checkin").label === "墨墨"
      && formatReminderSourceBadge("sleep_cutoff").label === "停笔"
      && formatReminderSourceBadge("orca_needs_you").label === "Orca"
      && formatReminderRelativeTime("2026-12-27T09:50:00.000Z", sampleNowIso) === "10 分钟前"
      && formatReminderRelativeTime("2026-12-27T10:30:00.000Z", sampleNowIso) === "30 分钟后"
      && formatReminderRelativeTime("2026-12-27T12:00:00.000Z", sampleNowIso) === "2 小时后"
      && formatReminderClockTime(sampleNowIso).length >= 4
      && sanitizeReminderTargetRoute("https://evil.test", "todo") === "/plan?tab=actions"
      && sanitizeReminderTargetRoute("/calendar?day=1", "todo") === "/calendar?day=1"
      && normalizeReminderItem({ key: "", title: "missing key" }) === null
      && normalizeReminderPreferences(null).todoReminderTime === DEFAULT_REMINDER_PREFERENCES.todoReminderTime
      && isReminderMuted(false, "2026-12-27T11:00:00.000Z", Date.parse(sampleNowIso)) === true
      && isReminderMuted(false, "2026-12-27T09:00:00.000Z", Date.parse(sampleNowIso)) === false
      && createDegradedRemindersFeed(48).degraded === true
      && REMINDERS_CHANGED_EVENT === "persona-reminders-changed",
    "Item 153: reminder badge, relative time, mute check & route sanitization pure helpers must behave deterministically",
  )

  const mute1h = Date.parse(computeMuteUntilIso("1h", new Date(sampleNowIso)))
  const muteTonight = new Date(computeMuteUntilIso("tonight", new Date(2026, 11, 27, 20, 0, 0)))
  assert(
    mute1h - Date.parse(sampleNowIso) === 3_600_000
      && muteTonight.getHours() === 8
      && muteTonight.getMinutes() === 0
      && muteTonight.getDate() === 28,
    "Item 153: computeMuteUntilIso must compute +1h and next 08:00 local time for tonight",
  )

  // Verify 404 silent degradation for fetchReminders / performReminderAction / updateReminderPreferences
  const originalFetchForReminders = globalThis.fetch
  const recordedReminderFetchCalls: Array<{ url: string; method: string }> = []
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input.toString()
    recordedReminderFetchCalls.push({ url, method: init?.method ?? "GET" })
    return new Response(JSON.stringify({ error: "not_found" }), {
      status: 404,
      headers: { "Content-Type": "application/json" },
    })
  }) as typeof fetch
  try {
    const degraded404 = await fetchReminders(48)
    const action404 = await performReminderAction(rawSpecialReminderKey, { action: "dismiss" })
    const prefs404 = await updateReminderPreferences({ enabled: false })
    assert(
      degraded404.degraded === true
        && degraded404.due.length === 0
        && degraded404.upcoming.length === 0
        && action404 === null
        && prefs404 === null
        && recordedReminderFetchCalls.some((c) => c.url.includes(`/api/reminders/${encodedSpecialReminderKey}/action`))
        && recordedReminderFetchCalls.some((c) => c.url.includes("/api/reminders/preferences") && c.method === "PUT"),
      "Item 153: remindersApi must gracefully degrade on legacy server 404 while percent-encoding key",
    )
  } finally {
    globalThis.fetch = originalFetchForReminders
  }

  // 2. desktopBridge.ts preferences, event listeners & normalizeUpdateCheckResult message preservation (Item 152)
  const untrustedMessage = "当前配对地址不支持安装更新，请使用官方 HTTPS 网关"
  const normalizedUnavailableWithMsg = normalizeUpdateCheckResult({
    available: false,
    message: untrustedMessage,
  })
  const normalizedUnavailableNoMsg = normalizeUpdateCheckResult({ available: false })
  assert(
    normalizedUnavailableWithMsg?.available === false
      && normalizedUnavailableWithMsg.message === untrustedMessage
      && normalizedUnavailableNoMsg?.available === false
      && normalizedUnavailableNoMsg.message === undefined,
    "Item 152: normalizeUpdateCheckResult must preserve message when available === false",
  )

  // Browser / non-Tauri & legacy shell (throwing invoke) graceful null degradation
  assert(
    (await desktopGetPreferences({})) === null
      && (await desktopUpdatePreferences({ closeToTray: true }, {})) === null,
    "Item 152: desktopGetPreferences & desktopUpdatePreferences must return null outside Tauri",
  )
  const legacyShellHost: TauriDesktopHostLike = {
    __TAURI__: {
      core: {
        invoke: async () => {
          throw new Error("Command desktop_get_preferences not found")
        },
      },
    },
  }
  const legacyMissingUpdateHost: TauriDesktopHostLike = {
    __TAURI__: {
      core: {
        invoke: async () => {
          throw new Error("Command desktop_update_preferences not found")
        },
      },
    },
  }
  const legacyDisallowedUpdateHost: TauriDesktopHostLike = {
    __TAURI__: {
      core: {
        invoke: async () => {
          throw "desktop_update_preferences not allowed. Command not found"
        },
      },
    },
  }
  const legacyUnknownCmdUpdateHost: TauriDesktopHostLike = {
    __TAURI__: {
      core: {
        invoke: async () => {
          throw new Error("unknown command: desktop_update_preferences")
        },
      },
    },
  }
  assert(
    (await desktopGetPreferences(legacyShellHost)) === null
      && (await desktopUpdatePreferences({ closeToTray: false }, legacyShellHost)) === null
      && (await desktopUpdatePreferences({ globalSummonHotkey: "Ctrl+Alt+Space" }, legacyMissingUpdateHost)) === null
      && (await desktopUpdatePreferences({ closeToTray: true }, legacyDisallowedUpdateHost)) === null
      && (await desktopUpdatePreferences({ closeToTray: true }, legacyUnknownCmdUpdateHost)) === null
      && isLegacyMissingDesktopCommandError(new Error("Command desktop_update_preferences not found"), "desktop_update_preferences")
      && isLegacyMissingDesktopCommandError("desktop_update_preferences not allowed", "desktop_update_preferences")
      && isLegacyMissingDesktopCommandError(new Error("unknown command"), "desktop_update_preferences")
      && !isLegacyMissingDesktopCommandError("该全局快捷键已被其他程序占用，请更换组合键", "desktop_update_preferences")
      && extractDesktopInvokeErrorMessage("该全局快捷键已被其他程序占用，请更换组合键") === "该全局快捷键已被其他程序占用，请更换组合键",
    "Item 152: desktopGetPreferences & desktopUpdatePreferences must gracefully return null on legacy missing/disallowed commands",
  )

  // Real runtime validation / global hotkey conflict errors MUST surface instead of collapsing to null
  const conflictMessage = "该全局快捷键已被其他程序占用，请更换组合键"
  const validationMessage = "快捷键格式无效，请至少包含一个修饰键"
  const conflictHotkeyHost: TauriDesktopHostLike = {
    __TAURI__: {
      core: {
        invoke: async () => {
          throw conflictMessage
        },
      },
    },
  }
  const validationErrorHost: TauriDesktopHostLike = {
    __TAURI__: {
      core: {
        invoke: async () => {
          throw new Error(validationMessage)
        },
      },
    },
  }
  let surfacedConflictError: Error | null = null
  try {
    await desktopUpdatePreferences({ globalSummonHotkey: "Alt+Space" }, conflictHotkeyHost)
  } catch (err) {
    surfacedConflictError = err instanceof Error ? err : null
  }
  let surfacedValidationError: Error | null = null
  try {
    await desktopUpdatePreferences({ globalSummonHotkey: "A" }, validationErrorHost)
  } catch (err) {
    surfacedValidationError = err instanceof Error ? err : null
  }
  assert(
    surfacedConflictError instanceof Error
      && surfacedConflictError.message === conflictMessage
      && surfacedValidationError instanceof Error
      && surfacedValidationError.message === validationMessage,
    "Item 152: desktopUpdatePreferences must rethrow real runtime validation & hotkey conflict Chinese errors instead of returning null",
  )

  const invokedDesktopCalls: Array<{ cmd: string; args?: Record<string, unknown> }> = []
  const registeredEventHandlers = new Map<string, (ev: { payload?: unknown }) => void>()
  const mockV170DesktopHost: TauriDesktopHostLike = {
    __TAURI__: {
      core: {
        invoke: async <T,>(cmd: string, args?: Record<string, unknown>) => {
          invokedDesktopCalls.push({ cmd, args })
          if (cmd === "desktop_check_update") {
            return { available: false, message: untrustedMessage } as T
          }
          if (cmd === "desktop_get_preferences") {
            return {
              closeToTray: true,
              globalSummonHotkey: DEFAULT_DESKTOP_SUMMON_HOTKEY,
              hotkeyStatus: {
                state: "fallback",
                requestedHotkey: "Alt+Space",
                registeredHotkey: "Ctrl+Shift+Space",
                fallbackHotkey: "Ctrl+Shift+Space",
                message: "Alt+Space 已被占用，已自动回退至 Ctrl+Shift+Space",
              },
            } as T
          }
          if (cmd === "desktop_update_preferences") {
            return {
              closeToTray: args?.closeToTray ?? true,
              globalSummonHotkey: args?.globalSummonHotkey === undefined ? "Alt+Space" : args.globalSummonHotkey,
              hotkeyStatus:
                args?.globalSummonHotkey === null
                  ? { state: "disabled", requestedHotkey: null, registeredHotkey: null, fallbackHotkey: null }
                  : {
                      state: "active",
                      requestedHotkey: args?.globalSummonHotkey ?? "Alt+Space",
                      registeredHotkey: args?.globalSummonHotkey ?? "Alt+Space",
                      fallbackHotkey: null,
                    },
            } as T
          }
          return null as T
        },
      },
      event: {
        listen: async (eventName, handler) => {
          registeredEventHandlers.set(eventName, handler as (ev: { payload?: unknown }) => void)
          return () => {
            registeredEventHandlers.delete(eventName)
          }
        },
      },
    },
  }

  const checkWithUntrusted = await desktopCheckUpdate(mockV170DesktopHost)
  const initialDesktopPrefs = await desktopGetPreferences(mockV170DesktopHost)
  const updatedDesktopPrefs = await desktopUpdatePreferences(
    { closeToTray: false, globalSummonHotkey: "Ctrl+Alt+Space" },
    mockV170DesktopHost,
  )
  const disabledHotkeyPrefs = await desktopUpdatePreferences(
    { globalSummonHotkey: null },
    mockV170DesktopHost,
  )
  const lastUpdateCall = invokedDesktopCalls.filter((c) => c.cmd === "desktop_update_preferences")
  assert(
    checkWithUntrusted?.available === false
      && checkWithUntrusted.message === untrustedMessage
      && initialDesktopPrefs?.closeToTray === true
      && initialDesktopPrefs.hotkeyStatus.state === "fallback"
      && initialDesktopPrefs.hotkeyStatus.registeredHotkey === "Ctrl+Shift+Space"
      && updatedDesktopPrefs?.closeToTray === false
      && updatedDesktopPrefs.globalSummonHotkey === "Ctrl+Alt+Space"
      && updatedDesktopPrefs.hotkeyStatus.state === "active"
      && disabledHotkeyPrefs?.globalSummonHotkey === null
      && disabledHotkeyPrefs.hotkeyStatus.state === "disabled"
      && lastUpdateCall[0]?.args?.closeToTray === false
      && lastUpdateCall[0]?.args?.globalSummonHotkey === "Ctrl+Alt+Space"
      && Object.prototype.hasOwnProperty.call(lastUpdateCall[1]?.args ?? {}, "globalSummonHotkey")
      && lastUpdateCall[1]?.args?.globalSummonHotkey === null
      && normalizeDesktopHotkeyStatus({ state: "conflict", requestedHotkey: "Alt+Space" }).state === "conflict"
      && normalizeDesktopPreferences(null) === null,
    "Item 152: desktopBridge must pass top-level camelCase args, normalize preferences/hotkeyStatus & keep updateCheck.message",
  )

  let quickCaptureFired = 0
  let remindersUpdatedUnread = -1
  let reminderNotifyRoute = ""
  const unQuick = await listenDesktopQuickCapture(() => {
    quickCaptureFired += 1
  }, mockV170DesktopHost)
  const unUpdated = await listenDesktopRemindersUpdated((payload) => {
    remindersUpdatedUnread = payload.unreadCount ?? -1
  }, mockV170DesktopHost)
  const unNotify = await listenDesktopReminderNotify((payload) => {
    reminderNotifyRoute = payload.targetRoute ?? ""
  }, mockV170DesktopHost)

  registeredEventHandlers.get(DESKTOP_QUICK_CAPTURE_EVENT)?.({ payload: {} })
  registeredEventHandlers.get(DESKTOP_REMINDERS_UPDATED_EVENT)?.({ payload: { unreadCount: 4 } })
  registeredEventHandlers.get(DESKTOP_REMINDER_NOTIFY_EVENT)?.({
    payload: { title: "周会同步", targetRoute: "/calendar", clicked: true },
  })
  unQuick()
  unUpdated()
  unNotify()
  assert(
    quickCaptureFired === 1
      && remindersUpdatedUnread === 4
      && reminderNotifyRoute === "/calendar"
      && registeredEventHandlers.size === 0,
    "Item 152: desktop event listeners must subscribe, deliver payloads, and clean up via unlisten",
  )

  // 3. UI Component Source Contracts (Items 152 + 153) & Zero Native Dialogs
  const reminderBellSource = readFileSync(
    join(workspaceRoot, "src", "features", "reminders", "ReminderBellPopover.tsx"),
    "utf-8",
  )
  const remindersApiSource = readFileSync(
    join(workspaceRoot, "src", "features", "reminders", "remindersApi.ts"),
    "utf-8",
  )
  const appFrameV170 = readFileSync(
    join(workspaceRoot, "src", "features", "workspace", "ApplicationFrame.tsx"),
    "utf-8",
  )
  const calendarV170 = readFileSync(
    join(workspaceRoot, "src", "features", "calendar", "CalendarWorkspace.tsx"),
    "utf-8",
  )
  const hotkeysPanelV170 = readFileSync(
    join(workspaceRoot, "src", "features", "hotkeys", "HotkeysSettingsPanel.tsx"),
    "utf-8",
  )
  const aiSettingsV170 = readFileSync(
    join(workspaceRoot, "src", "features", "ai-console", "AiSettingsPage.tsx"),
    "utf-8",
  )
  const desktopUpdateV170 = readFileSync(
    join(workspaceRoot, "src", "features", "releases", "DesktopUpdateSection.tsx"),
    "utf-8",
  )

  assert(
    appFrameV170.includes("<ReminderBellPopover")
      && !appFrameV170.includes('className="icon-button notification-button" href="/plan?tab=actions"')
      && appFrameV170.includes("listenDesktopQuickCapture")
      && appFrameV170.includes("HOTKEY_QUICK_CAPTURE_EVENT"),
    "Item 152+153: ApplicationFrame must replace static Bell Link with ReminderBellPopover and wire desktop-quick-capture to HOTKEY_QUICK_CAPTURE_EVENT",
  )
  assert(
    reminderBellSource.includes('data-reminder-group="due"')
      && reminderBellSource.includes('data-reminder-group="upcoming"')
      && reminderBellSource.includes("免打扰 1 小时")
      && reminderBellSource.includes("今晚免打扰")
      && reminderBellSource.includes("取消免打扰")
      && reminderBellSource.includes("标已读")
      && reminderBellSource.includes("稍后 15m")
      && reminderBellSource.includes("直达")
      && reminderBellSource.includes("/system?tab=settings")
      && reminderBellSource.includes("/plan?tab=actions")
      && reminderBellSource.includes("listenDesktopRemindersUpdated")
      && reminderBellSource.includes("listenDesktopReminderNotify")
      && !reminderBellSource.includes("new Notification("),
    "Item 153: ReminderBellPopover must group due/upcoming, support mute/dismiss/snooze/navigate, sync desktop events and never spawn duplicate browser Notification",
  )
  assert(
    calendarV170.includes('data-calendar-reminder-field="true"')
      && calendarV170.includes("TIMED_REMINDER_OPTIONS")
      && calendarV170.includes("提前 5 分钟")
      && calendarV170.includes("提前 15 分钟")
      && calendarV170.includes("提前 30 分钟")
      && calendarV170.includes("提前 1 小时")
      && calendarV170.includes("提前 1 天")
      && calendarV170.includes("指定时刻")
      && calendarV170.includes("allDayAt")
      && calendarV170.includes("calendar-reminder-badge")
      && calendarV170.includes("notifyRemindersChanged"),
    "Item 153: CalendarWorkspace must support timed & all-day reminder picker, persist reminder field, show agenda badge and notify reminder center",
  )
  const saveDesktopGlobalHotkeyBlock = hotkeysPanelV170.slice(
    hotkeysPanelV170.indexOf("async function saveDesktopGlobalHotkey"),
    hotkeysPanelV170.indexOf("// Record system-level desktop summon hotkey."),
  )
  assert(
    hotkeysPanelV170.includes('data-desktop-global-hotkey="true"')
      && hotkeysPanelV170.includes("桌面端全局唤起快捷键（系统级）")
      && hotkeysPanelV170.includes("desktopGetPreferences")
      && hotkeysPanelV170.includes("desktopUpdatePreferences")
      && hotkeysPanelV170.includes("已生效")
      && hotkeysPanelV170.includes("已自动回退至")
      && hotkeysPanelV170.includes("已被其他程序占用")
      && hotkeysPanelV170.includes("已禁用")
      && saveDesktopGlobalHotkeyBlock.includes("catch (error)")
      && saveDesktopGlobalHotkeyBlock.includes("error.message.trim()")
      && saveDesktopGlobalHotkeyBlock.includes('setDesktopNotice({ tone: "error", text: message })')
      && saveDesktopGlobalHotkeyBlock.includes("当前桌面壳暂不支持保存全局快捷键")
      && saveDesktopGlobalHotkeyBlock.indexOf("setDesktopPrefs(updated)")
        > saveDesktopGlobalHotkeyBlock.indexOf("await desktopUpdatePreferences("),
    "Item 152: HotkeysSettingsPanel must expose desktop global summon hotkey states, catch surfaced conflict errors inline, and keep active hotkey display untouched on failure",
  )
  const handleToggleCloseToTrayBlock = aiSettingsV170.slice(
    aiSettingsV170.indexOf("async function handleToggleCloseToTray"),
    aiSettingsV170.indexOf("const syncAppearance = () =>"),
  )
  assert(
    aiSettingsV170.includes('data-desktop-tray-panel="true"')
      && aiSettingsV170.includes("关闭窗口时最小化到系统托盘")
      && aiSettingsV170.includes("desktopGetPreferences")
      && aiSettingsV170.includes("desktopUpdatePreferences")
      && handleToggleCloseToTrayBlock.includes("catch (error)")
      && handleToggleCloseToTrayBlock.indexOf("setDesktopPrefs(previous)", handleToggleCloseToTrayBlock.indexOf("catch (error)")) !== -1
      && handleToggleCloseToTrayBlock.indexOf('setTrayFeedback({ tone: "error", text: message })', handleToggleCloseToTrayBlock.indexOf("catch (error)")) !== -1
      && aiSettingsV170.includes('data-reminder-preferences-panel="true"')
      && aiSettingsV170.includes("智能提醒偏好")
      && aiSettingsV170.includes("calendarEnabled")
      && aiSettingsV170.includes("todoReminderTime")
      && aiSettingsV170.includes("studyBlockLeadMinutes")
      && aiSettingsV170.includes("timetableLeadMinutes")
      && aiSettingsV170.includes("vocabCheckinTime")
      && aiSettingsV170.includes("sleepCutoffEnabled")
      && aiSettingsV170.includes("orcaNeedsYouEnabled")
      && desktopUpdateV170.includes('data-desktop-update-message="true"'),
    "Item 152+153: AiSettingsPage must include close-to-tray switch with catch/rollback inline error handling & all 7 smart reminder preferences, and DesktopUpdateSection must render available=false message",
  )
  for (const [label, src] of [
    ["remindersApi.ts", remindersApiSource],
    ["ReminderBellPopover.tsx", reminderBellSource],
    ["HotkeysSettingsPanel.tsx", hotkeysPanelV170],
    ["AiSettingsPage.tsx", aiSettingsV170],
    ["CalendarWorkspace.tsx", calendarV170],
    ["DesktopUpdateSection.tsx", desktopUpdateV170],
    ["ApplicationFrame.tsx", appFrameV170],
  ]) {
    assert(
      !/window\.(confirm|alert|prompt)\(/.test(src),
      `v1.7.0 ${label} must NEVER use window.confirm/alert/prompt`,
    )
  }

  // ===== Item 192 / 194: Desktop Native MaiMemo Auth Update (User-Submitted Local Flow) =====
  assert(
    (await desktopMaimemoQuickRefresh({})) === null,
    "Item 194: desktopMaimemoQuickRefresh must return null outside Tauri desktop runtime",
  )

  const maimemoQuickRefreshCalls: Array<{ cmd: string; args: Record<string, unknown> | undefined }> = []
  const maimemoQuickOkHost: TauriDesktopHostLike = {
    __TAURI__: {
      core: {
        invoke: async <T,>(cmd: string, args?: Record<string, unknown>) => {
          maimemoQuickRefreshCalls.push({ cmd, args })
          return {
            ok: true,
            expiresAt: null,
            testOk: true,
            status: "ok",
            message: "墨墨授权已保存并测通，学习计划已刷新",
          } as T
        },
      },
    },
  }
  const quickOkRes: DesktopMaimemoQuickRefreshResult | null = await desktopMaimemoQuickRefresh(maimemoQuickOkHost)
  const quickOkOutcome = resolveDesktopMaimemoQuickRefreshOutcome(quickOkRes)
  assert(
    quickOkRes !== null
      && quickOkRes.ok === true
      && quickOkRes.expiresAt === null
      && quickOkRes.testOk === true
      && quickOkRes.status === "ok"
      && quickOkRes.message === "墨墨授权已保存并测通，学习计划已刷新"
      && maimemoQuickRefreshCalls.length === 1
      && maimemoQuickRefreshCalls[0]?.cmd === "desktop_maimemo_quick_refresh"
      && maimemoQuickRefreshCalls[0]?.args === undefined
      && quickOkOutcome.tone === "ok"
      && quickOkOutcome.text === "墨墨授权已保存并测通，学习计划已刷新"
      && quickOkOutcome.shouldClearInput === true
      && quickOkOutcome.shouldReloadAll === true,
    "Item 194: ok=true & testOk=true must invoke desktop_maimemo_quick_refresh with no args, keep expiresAt=null, display native sanitized message, clear input and reload",
  )

  // ok=true & testOk=true WITH plan refresh failure warning in native sanitized message
  const planRefreshWarnMsg = "墨墨授权已保存并测通，但智能背词计划刷新失败（504），请稍后在考研页手动刷新"
  const shortPlanRefreshWarnMsg = "智能背词计划刷新失败（504），请稍后手动刷新"
  const quickPlanWarnRes = await desktopMaimemoQuickRefresh({
    __TAURI__: {
      core: {
        invoke: async <T,>() => ({
          ok: true,
          expiresAt: null,
          testOk: true,
          status: "plan_refresh_failed",
          message: planRefreshWarnMsg,
        } as T),
      },
    },
  })
  const quickPlanWarnOutcome = resolveDesktopMaimemoQuickRefreshOutcome(quickPlanWarnRes)
  const quickShortPlanWarnOutcome = resolveDesktopMaimemoQuickRefreshOutcome({
    ok: true,
    expiresAt: null,
    testOk: true,
    status: "plan_refresh_failed",
    message: shortPlanRefreshWarnMsg,
  })
  assert(
    quickPlanWarnRes !== null
      && quickPlanWarnRes.expiresAt === null
      && quickPlanWarnOutcome.tone === "ok"
      && quickPlanWarnOutcome.text === planRefreshWarnMsg
      && quickPlanWarnOutcome.shouldClearInput === true
      && quickPlanWarnOutcome.shouldReloadAll === true
      && quickShortPlanWarnOutcome.tone === "ok"
      && quickShortPlanWarnOutcome.text.includes("已保存并测通")
      && quickShortPlanWarnOutcome.text.includes(shortPlanRefreshWarnMsg)
      && quickShortPlanWarnOutcome.shouldClearInput === true
      && quickShortPlanWarnOutcome.shouldReloadAll === true,
    "Item 194: ok=true & testOk=true must preserve native sanitized plan-refresh failure message instead of swallowing it with generic copy",
  )

  // ok=true & testOk=false (saved, but connection test failed)
  const quickSavedTestFailedRes = await desktopMaimemoQuickRefresh({
    __TAURI__: {
      core: {
        invoke: async <T,>() => ({
          ok: true,
          expiresAt: null,
          testOk: false,
          status: "saved_test_failed",
          message: "连通探测超时，请检查网络",
        } as T),
      },
    },
  })
  const quickSavedTestFailedOutcome = resolveDesktopMaimemoQuickRefreshOutcome(quickSavedTestFailedRes)
  const quickSavedTestFailedEmptyMsgOutcome = resolveDesktopMaimemoQuickRefreshOutcome({
    ok: true,
    expiresAt: null,
    testOk: false,
    status: "saved_test_failed",
    message: "",
  })
  assert(
    quickSavedTestFailedRes !== null
      && quickSavedTestFailedRes.ok === true
      && quickSavedTestFailedRes.testOk === false
      && quickSavedTestFailedRes.expiresAt === null
      && quickSavedTestFailedOutcome.tone === "warn"
      && quickSavedTestFailedOutcome.text.includes("已保存")
      && quickSavedTestFailedOutcome.text.includes("连接测试未通过")
      && quickSavedTestFailedOutcome.text.includes("连通探测超时，请检查网络")
      && !quickSavedTestFailedOutcome.text.includes("已测通")
      && quickSavedTestFailedOutcome.shouldClearInput === true
      && quickSavedTestFailedOutcome.shouldReloadAll === true
      && quickSavedTestFailedEmptyMsgOutcome.tone === "warn"
      && quickSavedTestFailedEmptyMsgOutcome.text.includes("已保存")
      && quickSavedTestFailedEmptyMsgOutcome.text.includes("连接测试未通过")
      && !quickSavedTestFailedEmptyMsgOutcome.text.includes("已测通")
      && quickSavedTestFailedEmptyMsgOutcome.shouldClearInput === true
      && quickSavedTestFailedEmptyMsgOutcome.shouldReloadAll === true,
    "Item 194: ok=true & testOk=false must clearly state saved but connection test failed (never 已测通), clear input, and reload",
  )

  // cancelled MUST take precedence over ok, without clearing input or reloading
  const quickCancelledRes = await desktopMaimemoQuickRefresh({
    __TAURI__: {
      core: {
        invoke: async <T,>() => ({
          ok: false,
          cancelled: true,
          expiresAt: null,
          testOk: false,
          message: "用户关闭了输入窗口",
        } as T),
      },
    },
  })
  const quickCancelledOutcome = resolveDesktopMaimemoQuickRefreshOutcome(quickCancelledRes)
  const quickCancelledOverOkOutcome = resolveDesktopMaimemoQuickRefreshOutcome({
    ok: true,
    cancelled: true,
    expiresAt: null,
    testOk: true,
    status: "cancelled",
    message: "用户已取消",
  })
  assert(
    quickCancelledRes !== null
      && quickCancelledRes.ok === false
      && quickCancelledRes.cancelled === true
      && quickCancelledOutcome.tone === "info"
      && quickCancelledOutcome.text.includes("已取消")
      && quickCancelledOutcome.text.includes("用户关闭了输入窗口")
      && quickCancelledOutcome.shouldClearInput === false
      && quickCancelledOutcome.shouldReloadAll === false
      && quickCancelledOverOkOutcome.tone === "info"
      && quickCancelledOverOkOutcome.text === "用户已取消"
      && quickCancelledOverOkOutcome.shouldClearInput === false
      && quickCancelledOverOkOutcome.shouldReloadAll === false,
    "Item 194: cancelled must take precedence over ok and must never clear input or trigger reload",
  )

  // Legacy desktop shell missing/disallowed command -> null -> actionable manual URL copy path
  const maimemoLegacyNotFoundHost: TauriDesktopHostLike = {
    __TAURI__: {
      core: {
        invoke: async () => {
          throw new Error("Command desktop_maimemo_quick_refresh not found")
        },
      },
    },
  }
  const maimemoLegacyNotAllowedHost: TauriDesktopHostLike = {
    __TAURI__: {
      core: {
        invoke: async () => {
          throw "desktop_maimemo_quick_refresh not allowed"
        },
      },
    },
  }
  const legacyNullResult1 = await desktopMaimemoQuickRefresh(maimemoLegacyNotFoundHost)
  const legacyNullResult2 = await desktopMaimemoQuickRefresh(maimemoLegacyNotAllowedHost)
  const legacyOutcome = resolveDesktopMaimemoQuickRefreshOutcome(legacyNullResult1)
  assert(
    legacyNullResult1 === null
      && legacyNullResult2 === null
      && legacyOutcome.tone === "info"
      && legacyOutcome.text.includes(MAIMEMO_DIRECT_TOKEN_URL)
      && legacyOutcome.text.includes("系统浏览器")
      && legacyOutcome.text.includes("粘贴保存")
      && !legacyOutcome.text.includes("直达领取新 Token")
      && legacyOutcome.shouldClearInput === false
      && legacyOutcome.shouldReloadAll === false,
    "Item 194: legacy shells must return null and guide an actionable manual copy-to-system-browser path without relying on target=_blank links",
  )

  // Save failed (ok=false) & real Chinese runtime error rethrow
  const saveFailedOutcome = resolveDesktopMaimemoQuickRefreshOutcome({
    ok: false,
    expiresAt: null,
    testOk: false,
    status: "save_failed",
    message: "服务端暂不可达，请检查网络",
  })
  const maimemoRuntimeErrMsg = "服务端返回 503，无法保存墨墨授权"
  let quickRuntimeErr: Error | null = null
  try {
    await desktopMaimemoQuickRefresh({
      __TAURI__: {
        core: {
          invoke: async () => {
            throw maimemoRuntimeErrMsg
          },
        },
      },
    })
  } catch (err) {
    quickRuntimeErr = err instanceof Error ? err : null
  }
  const thrownErrOutcome = resolveDesktopMaimemoQuickRefreshErrorOutcome(quickRuntimeErr)
  assert(
    saveFailedOutcome.tone === "error"
      && saveFailedOutcome.text.includes("服务端暂不可达，请检查网络")
      && saveFailedOutcome.text.includes(MAIMEMO_DIRECT_TOKEN_URL)
      && saveFailedOutcome.shouldClearInput === false
      && saveFailedOutcome.shouldReloadAll === false
      && quickRuntimeErr instanceof Error
      && quickRuntimeErr.message === maimemoRuntimeErrMsg
      && thrownErrOutcome.tone === "error"
      && thrownErrOutcome.text.includes(maimemoRuntimeErrMsg)
      && thrownErrOutcome.text.includes(MAIMEMO_DIRECT_TOKEN_URL)
      && thrownErrOutcome.shouldClearInput === false
      && thrownErrOutcome.shouldReloadAll === false,
    "Item 194: save failure and real Chinese runtime errors must surface actionable error notices without side effects",
  )

  // Simulated reload resilience: notice must survive reload failure and side effects must follow outcome strictly
  {
    let draftInput = "unsaved-local-draft"
    let reloadCount = 0
    let visibleNotice: { tone: string; text: string } | null = null
    const runSimulatedHandler = async (
      res: DesktopMaimemoQuickRefreshResult | null,
      reloadFn: () => Promise<void>,
    ) => {
      const outcome = resolveDesktopMaimemoQuickRefreshOutcome(res)
      if (outcome.shouldClearInput) draftInput = ""
      visibleNotice = { tone: outcome.tone, text: outcome.text }
      if (outcome.shouldReloadAll) {
        try {
          await reloadFn()
        } catch {
          // preserve notice
        }
      }
    }
    // 1. cancelled over ok -> keeps draftInput, no reload
    await runSimulatedHandler(
      { ok: true, cancelled: true, expiresAt: null, testOk: true, message: "用户已取消" },
      async () => { reloadCount += 1 },
    )
    assert(
      draftInput === "unsaved-local-draft" && reloadCount === 0 && visibleNotice?.text === "用户已取消",
      "Item 194 simulation: cancelled must not clear input or call onReloadAll",
    )
    // 2. ok=true, testOk=false + rejecting reload -> clears input, calls reload, preserves warn notice
    await runSimulatedHandler(
      { ok: true, expiresAt: null, testOk: false, message: "测试接口 502" },
      async () => {
        reloadCount += 1
        throw new Error("transient status reload failure")
      },
    )
    assert(
      draftInput === ""
        && reloadCount === 1
        && visibleNotice?.tone === "warn"
        && visibleNotice?.text.includes("已保存")
        && visibleNotice?.text.includes("连接测试未通过")
        && visibleNotice?.text.includes("测试接口 502"),
      "Item 194 simulation: ok=true/testOk=false must clear input, reload, and preserve warn notice even if reload rejects",
    )
    // 3. ok=true, testOk=true with plan refresh failure + reload -> preserves plan refresh failure message
    draftInput = "another-draft"
    await runSimulatedHandler(
      { ok: true, expiresAt: null, testOk: true, message: planRefreshWarnMsg },
      async () => { reloadCount += 1 },
    )
    assert(
      draftInput === "" && reloadCount === 2 && visibleNotice?.tone === "ok" && visibleNotice?.text === planRefreshWarnMsg,
      "Item 194 simulation: ok=true/testOk=true must preserve native plan-refresh failure message across reload",
    )
  }

  // Source contracts for TopologyControlPanel, desktopBridge, WebMinimalPortal, CSS & docs/01-workspace/design.md
  const topology194Source = readFileSync(
    join(workspaceRoot, "src", "features", "system", "TopologyControlPanel.tsx"),
    "utf-8",
  )
  const desktopBridge194Source = readFileSync(
    join(workspaceRoot, "src", "shared", "desktop", "desktopBridge.ts"),
    "utf-8",
  )
  const noticeHelper194Source = readFileSync(
    join(workspaceRoot, "src", "features", "system", "maimemoQuickRefreshNotice.ts"),
    "utf-8",
  )
  const webPortal194Source = readFileSync(
    join(workspaceRoot, "src", "features", "workspace", "WebMinimalPortal.tsx"),
    "utf-8",
  )
  const workspaceDesignDoc194 = readFileSync(
    join(process.cwd(), "docs", "01-workspace", "design.md"),
    "utf-8",
  )
  const quickRefreshHandlerStart = topology194Source.indexOf("async function handleDesktopQuickRefresh()")
  const quickRefreshHandlerEnd = topology194Source.indexOf("async function handleCopyTokenUrl()")
  const quickRefreshHandlerBlock =
    quickRefreshHandlerStart !== -1 && quickRefreshHandlerEnd > quickRefreshHandlerStart
      ? topology194Source.slice(quickRefreshHandlerStart, quickRefreshHandlerEnd)
      : ""
  const staticGuideStart = topology194Source.indexOf('<div className="system-maimemo-key-guide">')
  const staticGuideEnd = topology194Source.indexOf("</div>", staticGuideStart)
  const staticGuideBlock =
    staticGuideStart !== -1 && staticGuideEnd > staticGuideStart
      ? topology194Source.slice(staticGuideStart, staticGuideEnd)
      : ""
  const guideBranches = staticGuideBlock.split(/<\/>\s*\)\s*:\s*\(\s*<>/)
  const desktopGuideBranch = guideBranches[0] ?? ""
  const webGuideBranch = guideBranches[1] ?? ""

  assert(
    topology194Source.includes("desktopMaimemoQuickRefresh")
      && topology194Source.includes("resolveDesktopMaimemoQuickRefreshOutcome")
      && topology194Source.includes("resolveDesktopMaimemoQuickRefreshErrorOutcome")
      && topology194Source.includes("isDesktopBundle")
      && topology194Source.includes("isDesktopBundleBuild")
      && topology194Source.includes("setDesktopRuntime(isDesktopBundle())")
      && desktopGuideBranch.includes("{desktopRuntime ? (")
      && desktopGuideBranch.includes('data-maimemo-desktop-quick-refresh="true"')
      && desktopGuideBranch.includes("更新墨墨授权")
      && desktopGuideBranch.includes("等待本机提交…")
      && desktopGuideBranch.includes('disabled={busy !== ""}')
      && desktopGuideBranch.includes('data-maimemo-copy-token-url="true"')
      && desktopGuideBranch.includes("system-maimemo-manual-url")
      && desktopGuideBranch.includes("在墨墨官网领取 Token，在本机粘贴并确认后，自动保存、测试连接并刷新")
      && desktopGuideBranch.includes("有效期以官网显示为准")
      && !desktopGuideBranch.includes('target="_blank"')
      && !webGuideBranch.includes("更新墨墨授权")
      && webGuideBranch.includes('href="https://open.maimemo.com/open/api/v1/tokens/openapi"')
      && webGuideBranch.includes('target="_blank"')
      && webGuideBranch.includes("直达领取新 Token ↗")
      && webGuideBranch.includes("有效期以官网显示为准")
      && quickRefreshHandlerBlock.includes("await desktopMaimemoQuickRefresh()")
      && quickRefreshHandlerBlock.includes("!allowStaticKey")
      && quickRefreshHandlerBlock.includes("await confirmCurrentAuth()")
      && quickRefreshHandlerBlock.includes("resolveDesktopMaimemoQuickRefreshOutcome(res)")
      && quickRefreshHandlerBlock.includes("if (outcome.shouldClearInput)")
      && quickRefreshHandlerBlock.includes("if (outcome.shouldReloadAll)")
      && quickRefreshHandlerBlock.includes("await onReloadAll()")
      && !quickRefreshHandlerBlock.includes("updateMaimemoConfig")
      && !webPortal194Source.includes("desktopMaimemoQuickRefresh")
      && !webPortal194Source.includes("更新墨墨授权")
      && !/window\.(?:confirm|alert|prompt)\s*\(/.test(topology194Source)
      && !/window\.(?:confirm|alert|prompt)\s*\(/.test(desktopBridge194Source)
      && !/window\.(?:confirm|alert|prompt)\s*\(/.test(noticeHelper194Source)
      && compactStyles.includes(".demo-shell .system-maimemo-key-guide > span")
      && compactStyles.includes(".demo-shell .system-inline-feedback.is-warn")
      && compactStyles.includes(".demo-shell .system-maimemo-manual-url")
      && compactStyles.includes(':root[data-theme="dark"] .demo-shell .system-inline-feedback.is-warn'),
    "Item 194: TopologyControlPanel must use 更新墨墨授权 on desktop without target=_blank links, provide manual URL copy path, keep Web direct links, avoid duplicate PUT, isolate reload, and adapt both themes",
  )

  const staleClaimsPattern = /约\s*2\s*天有效|2\s*天有效期|两天有效|几秒自动获取|一键自动获取并回填/
  assert(
    !staleClaimsPattern.test(topology194Source)
      && !staleClaimsPattern.test(desktopBridge194Source)
      && !staleClaimsPattern.test(noticeHelper194Source)
      && !staleClaimsPattern.test(webPortal194Source)
      && !staleClaimsPattern.test(workspaceDesignDoc194)
      && workspaceDesignDoc194.includes("更新墨墨授权")
      && workspaceDesignDoc194.includes("有效期以官网显示为准"),
    "Item 194: MaiMemo frontend, helpers, and docs/01-workspace/design.md must not retain erroneous 2-day validity or auto-fetch claims",
  )
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message)
}
