import { AttachSessionButton } from '@/components/discussions/AttachSessionButton'
import { AttachSessionDialog } from '@/components/discussions/AttachSessionDialog'
import { OverflowMenu } from '@/components/ui/OverflowMenu'
import { useRequestAttentionRefresh } from '@/hooks/useAttentionCount'
import { useAtom } from 'jotai'
import { useT } from '@/i18n'
import { useChatUrlSync } from '@/hooks/useChatUrlSync'
import { chatPanelModeAtom, chatPanelWidthAtom, chatScrollToTurnAtom, chatPermissionConfigAtom, chatSelectedProjectAtom, chatAllProjectsModeAtom, chatWorkspaceHasProjectsAtom, chatProjectsLoadedAtom, chatNeutralPlaceAtom, chatBackgroundTasksAtom, chatSessionOpenErrorAtom, chatSessionCapabilitiesAtom, chatSessionEngineFactsAtom, chatSessionDeclaredFactsAtom, chatSessionImageDiagnosticAtom, chatSessionProviderAtom, chatSessionModelAtom, chatDraftInputAtom, chatTimelineOpenAtom, chatDraftAutoAtom, chatDraftSelectionAtom, chatSelectedProviderAtom, chatForcedTargetAtom, providersAtom, chatOneOffProviderPickAtom, clearOneOffProviderPickAtom, dropStalePickAtom, chatPendingSwitchAtom, chatSwitchingSessionAtom, chatFollowRequestAtom } from '@/atoms'
import type { ProviderFallback, ProviderId } from '@/types/provider'
import { useChat, useDetachedRuns, useMediaQuery, useVisualViewportHeight, useWindowFullscreen, useWorkspaceSlug } from '@/hooks'
import { useProviders } from '@/hooks/useProviders'
import { useSessionLive } from '@/hooks/useSessionLive'
import { useSessionActivity } from '@/hooks/useSessionActivity'
import { useTimelineContext } from '@/hooks/useTimelineContext'
import { useModalFocus } from '@/hooks/useModalFocus'
import { describeSessionProvider, providerUnavailableReason } from '@/constants/providers'
import { instanceMissingComposerText, mirrorReadOnlyComposerText, noProviderComposerText, NO_PROVIDER_ERROR } from '@/constants/providerErrors'
import { resumeUnsupportedText } from '@/constants/capabilities'
import type { BackgroundTaskInfo } from '@/types'
import { chatApi, switchConversationProvider, switchProviderRefusal } from '@/services/chat'
import { Plus, X, Menu, Settings, Minimize2, Maximize2, FolderPlus, TreePine, ArrowLeft, ClipboardCopy, Check, Link2, TriangleAlert, Eye } from 'lucide-react'
import { textToResendAfterUnlock } from './resendAfterUnlock'
import { ChatMessages } from './ChatMessages'
import { RefsAnnouncer } from './RefsAnnouncer'
import { RefDropOverlay, useRefDropTarget } from '@/refs/source/useRefDropTarget'
import { chatComposerBlockedAtom } from '@/refs/source/addToChat'
import { askHereRequestAtom } from '@/atoms/anchors'
import { toastMessagesAtom } from '@/atoms/ui'
import type { AddAnchorInput } from '@/services/anchors'
import { SessionAnchorsBar } from '@/components/anchors/SessionAnchorsBar'
import { placeAnchors } from '@/components/anchors/placeAnchors'
import type { ChatReference } from '@/refs/types'
import { ChatCapabilitiesProvider, ChatSessionProvider } from './ChatSessionContext'
import { ProviderStateCard } from './ProviderStateCard'
import { ChatHeaderTitle } from './ChatHeaderTitle'
import { Button, StatusDot } from '@/components/ui'
import { focusRing, glassFlat, iconButton } from '@/components/ui/classes'
import { PolicyOnlyBanner } from './PolicyOnlyBanner'
import { ProviderOutageBanner } from './ProviderOutageBanner'
import { RemoteNoToolsBanner } from './RemoteNoToolsBanner'
import { EngineBanner } from './EngineBanner'
import { CapabilityGapsButton, CapabilityGapsPopover } from './CapabilityGapsButton'
import { useCapabilityBannerCollapse } from './capabilityBannerCollapse'
import { engineGaps } from '@/constants/engine'
import { ChatInput, type PrefillPayload } from './ChatInput'
import { currentQuestion, questionAwaitsPerson } from './sessionQuestion'
import { CHAT_PANEL_ATTR } from './useWindowFileDrop'
import { NeutralPlaceLabel } from './NeutralPlaceLabel'
import { SecretRequestTray } from './SecretRequestTray'
import { ExecPlaceConfirmTray } from './ExecPlaceConfirmTray'
import { SessionOpenError } from './SessionOpenError'
import { FollowNotice } from './FollowNotice'
import { ComposerDock } from './ComposerDock'
import { ChatTimelinePanel } from './ChatTimelinePanel'
import { useResetTimelineOnPhone } from './useResetTimelineOnPhone'
import { CHAT_COLUMN_WIDTH, CHAT_SIDEBAR_WIDTH, timelineRoom } from './timelineRoom'
import { collectRunning, subagentSettleSignal } from './runningActivity'
import type { RunActions } from './ActivityBar'
import { DetachedRunsPanel } from './DetachedRunsPanel'
import { SessionList } from './SessionList'
import { ProjectSelect } from './ProjectSelect'
import { PermissionSettingsPanel } from './PermissionSettingsPanel'
import { MODE_DOT_COLORS } from '@/constants/toolPolicy'
import { toToolPolicyMode } from '@/types/provider'
import { SessionBreadcrumb } from './SessionBreadcrumb'
import { DiscussionTreeView } from '@/components/discussions/DiscussionTreeView'
import { useState, useCallback, useRef, useEffect, useMemo } from 'react'
import { messagesToMarkdown } from '@/utils/chatExport'
import { useSetAtom, useAtomValue, useStore } from 'jotai'
import { Link, useNavigate } from 'react-router-dom'
import { isTauri } from '@/services/env'
import { workspacePath } from '@/utils/paths'

const MIN_WIDTH = 320
const MAX_WIDTH = 800
const MOBILE_BREAKPOINT = 768
const NOOP = () => {}
/** A provider without background tasks tracks none: nothing to list. */
const NO_BACKGROUND_TASKS: BackgroundTaskInfo[] = []

/** The live-connection state of the conversation: a `StatusDot` with its label (DESIGN.md § 4). */
function WsStatusDot({ status }: { status: string }) {
  const { t } = useT()
  if (status === 'connected') return <StatusDot tone="success" label={t('chatA-messages.panel.connected')} />
  if (status === 'reconnecting' || status === 'connecting') return <StatusDot tone="warning" pulse label={t('chatA-messages.panel.reconnecting')} />
  // disconnected or unknown — only shown when there is a session
  return <StatusDot tone="muted" label={t('chatA-messages.panel.disconnected')} />
}

/** Ghost glass icon button of the chat chrome (36 px on phones, 32 px on desktop), flat: a bar holds several. */
const chromeIcon = (active = false) => `${iconButton('ghost', 'size-9 md:size-8')} ${glassFlat} ${active ? 'text-indigo-300 bg-white/[0.08]' : 'text-gray-400'}`
const chromeIconDisabled = `${iconButton('ghost', 'size-9 md:size-8')} ${glassFlat} text-gray-600`

export function ChatPanel() {
  const { t } = useT()
  const [mode, setMode] = useAtom(chatPanelModeAtom)
  const [panelWidth, setPanelWidth] = useAtom(chatPanelWidthAtom)
  const [showSessions, setShowSessions] = useState(false)
  const [showSettings, setShowSettings] = useState(false)
  const [timelineOpen, setTimelineOpen] = useAtom(chatTimelineOpenAtom)
  const closeTimeline = useCallback(() => setTimelineOpen(false), [setTimelineOpen])
  useResetTimelineOnPhone(setTimelineOpen, MOBILE_BREAKPOINT)
  const isLg = useMediaQuery('(min-width: 1024px)')
  const isXl = useMediaQuery('(min-width: 1280px)')
  // Height of the composer floating over the bottom of the transcript (see ComposerDock)
  const [dockHeight, setDockHeight] = useState(0)
  const [showMobileSidebar, setShowMobileSidebar] = useState(false)
  const selectedProject = useAtomValue(chatSelectedProjectAtom)
  const allProjectsMode = useAtomValue(chatAllProjectsModeAtom)
  const workspaceHasProjects = useAtomValue(chatWorkspaceHasProjectsAtom)
  const projectsLoaded = useAtomValue(chatProjectsLoadedAtom)
  const neutralChosen = useAtomValue(chatNeutralPlaceAtom)
  const activeWsSlug = useWorkspaceSlug()
  const [isDragging, setIsDragging] = useState(false)
  const [sessionTitle, setSessionTitle] = useState<string | null>(null)
  const [isMobile, setIsMobile] = useState(false)
  const [prefill, setPrefill] = useState<PrefillPayload | null>(null)
  const [showAgentTree, setShowAgentTree] = useState(false)
  const [showAttach, setShowAttach] = useState(false)
  const requestAttentionRefresh = useRequestAttentionRefresh()
  const [copiedChat, setCopiedChat] = useState(false)
  const chat = useChat()
  // Provider instances of this server, for the project the chat is about. The
  // composer reads them from the atoms; a backend without provider routes
  // leaves everything as it was (Claude Code only).
  const providers = useProviders()
  const store = useStore()
  // What the provider of the conversation on screen can do. Every absent
  // capability removes or disables its control here and in the transcript.
  const capabilities = useAtomValue(chatSessionCapabilitiesAtom)
  const sessionProvider = useAtomValue(chatSessionProviderAtom)
  const sessionModel = useAtomValue(chatSessionModelAtom)
  // The capability facts the banner AND its folded icon read (F-R4): `images` follows the routing
  // candidates when PO routes, not the snapshot of the opening model.
  const engine = useAtomValue(chatSessionEngineFactsAtom)
  const declaredCapabilities = useAtomValue(chatSessionDeclaredFactsAtom)
  const imageDiagnostic = useAtomValue(chatSessionImageDiagnosticAtom)
  // What this conversation cannot do (the capability banner). The reader can put the banner away as an
  // amber icon in the header (on a phone: an amber count on the ⋯ menu button, the header has no room
  // for one more button beside the title); a feature missing for the first time brings it back once.
  // The same `kind` the banner gets: the folded icon / popover must not call our own
  // image refusal a limit of the model either (nexus CODEX-WIRE until an adapter carries images).
  const gapItems = useMemo(
    () => engineGaps(engine.degraded, declaredCapabilities, sessionProvider?.kind ?? null, imageDiagnostic),
    [engine.degraded, declaredCapabilities, sessionProvider?.kind, imageDiagnostic],
  )
  const gapIds = useMemo(() => gapItems.map((g) => g.id), [gapItems])
  const bannerFold = useCapabilityBannerCollapse(gapIds)
  const gapsIconRef = useRef<HTMLButtonElement>(null)
  const overflowRef = useRef<HTMLButtonElement>(null)
  const [gapsMenuOpen, setGapsMenuOpen] = useState(false)
  const closeGapsMenu = useCallback((focusAnchor: boolean) => {
    setGapsMenuOpen(false)
    if (focusAnchor) overflowRef.current?.focus()
  }, [])
  const bannerCollapseRef = useRef<HTMLButtonElement>(null)
  // Focus follows the control that replaced the one just used (it unmounts).
  const { collapse: foldBanner, expand: unfoldBanner } = bannerFold
  const collapseBanner = useCallback(() => {
    foldBanner()
    requestAnimationFrame(() => (gapsIconRef.current ?? overflowRef.current)?.focus())
  }, [foldBanner])
  const expandBanner = useCallback(() => {
    unfoldBanner()
    requestAnimationFrame(() => bannerCollapseRef.current?.focus())
  }, [unfoldBanner])
  const gapsFolded = bannerFold.collapsed && gapItems.length > 0
  const gapsIcon = gapsFolded && !isMobile ? (
    <CapabilityGapsButton items={gapItems} onExpand={expandBanner} triggerRef={gapsIconRef} />
  ) : null
  const gapsInMenu = gapsFolded && isMobile
  const gapsCountLabel = t('session.degradation.count', { count: gapItems.length })
  const gapsMenuBadge = gapsInMenu ? { count: gapItems.length, label: gapsCountLabel } : undefined
  const gapsMenuAction = { label: gapsCountLabel, icon: TriangleAlert, tone: 'warning' as const, hidden: !gapsInMenu, onClick: () => setGapsMenuOpen(true) }
  const gapsMenuPopover = (
    <CapabilityGapsPopover open={gapsMenuOpen && gapsInMenu} onClose={closeGapsMenu} anchorRef={overflowRef} items={gapItems} onExpand={expandBanner} />
  )
  const [sessionOpenError, setSessionOpenError] = useAtom(chatSessionOpenErrorAtom)
  const dismissSessionOpenError = useCallback(() => {
    setSessionOpenError(null)
    // A candidate picked on that card was for that opening only.
    store.set(clearOneOffProviderPickAtom)
  }, [setSessionOpenError, store])
  // Session + panel mode live in the URL, so a reload reopens the chat as it was.
  useChatUrlSync({ sessionId: chat.sessionId, mode, setMode, loadSession: chat.loadSession })
  // Refetch the children when this session's stream says a sub-agent may have
  // ended (its `Agent` result arrived, or the turn ended): a native child sends
  // no CRUD update of its own when it finishes.
  const settleSignal = useMemo(
    () => subagentSettleSignal(chat.messages, chat.isStreaming),
    [chat.messages, chat.isStreaming],
  )
  const detachedRuns = useDetachedRuns(chat.sessionId, { settleSignal })
  // One derivation of "what is running here", rendered above the composer (ActivityBar).
  const trackedBackgroundTasks = useAtomValue(chatBackgroundTasksAtom)
  const backgroundTasks = capabilities.background_tasks ? trackedBackgroundTasks : NO_BACKGROUND_TASKS
  const activity = useMemo(
    () =>
      collectRunning({
        messages: chat.messages,
        backgroundTasks,
        isStreaming: chat.isStreaming,
        detachedRuns: detachedRuns.runs,
      }),
    [chat.messages, backgroundTasks, chat.isStreaming, detachedRuns.runs],
  )
  /**
   * The current segment's newest question, as one key — the trigger for
   * re-reading the server's verdict on this conversation (`useSessionActivity`).
   * `null` = none, i.e. nothing to ask, no traffic. Only a card that is neither
   * answered nor gone can be answered; older abandoned cards never take over.
   * `metadata.submitted` is set by the server for a question answered in a
   * previous life of the page, and such a card shows its answer, not a button.
   */
  const questionCandidate = useMemo(() => currentQuestion(chat.messages), [chat.messages])
  const unansweredQuestionKey = !chat.hasNewerMessages && questionCandidate
    ? JSON.stringify([questionCandidate.blockId, questionCandidate.requestId])
    : null
  // What the SERVER says this conversation is doing — the only thing that makes a
  // question card actionable (`questionAwaitsPerson`). Unknown stays unknown.
  const sessionActivity = useSessionActivity(chat.sessionId ?? null, unansweredQuestionKey)
  // A run that streams is in the activity bar; the panel above the transcript keeps the finished
  // ones. Showing a live run in both (and in a banner, and in a header pill) was three surfaces
  // for one fact.
  // The plans / tasks the conversation is linked to, for the work bar of the tray: re-read when a
  // turn starts or ends (a turn is where a task changes status), never on every token.
  const timelineContext = useTimelineContext(chat.sessionId, chat.isStreaming, { decisions: false })
  const finishedRuns = useMemo(() => detachedRuns.runs.filter((r) => !r.isStreaming), [detachedRuns.runs])
  const panelRef = useRef<HTMLDivElement>(null)
  const setScrollToTurn = useSetAtom(chatScrollToTurnAtom)
  const permissionConfig = useAtomValue(chatPermissionConfigAtom)
  // Note: permission config is fetched by ChatInput (which owns the write)

  // Mode-based color for gear icon badge
  const modeColor = permissionConfig
    ? MODE_DOT_COLORS[toToolPolicyMode(permissionConfig.mode) ?? 'plan_only']
    : null

  const isOpen = mode !== 'closed'
  const isFullscreen = mode === 'fullscreen'
  const isNewConversation = !chat.sessionId && !chat.isSending
  const isWindowFullscreen = useWindowFullscreen()

  // Show extra top padding on Tauri desktop (non-fullscreen) to clear native traffic lights
  const trafficLightPad = isTauri && !isWindowFullscreen

  // Mobile soft-keyboard compensation: the panel is `position: fixed` and
  // sized against the LAYOUT viewport, which iOS does not shrink when the
  // keyboard opens — the input bar then floats above dead space. The hook
  // returns a PASSIVE height covering [0, visualViewport bottom]: the
  // panel's bottom edge lands on the keyboard top wherever iOS pans the
  // visual viewport, with NO scroll manipulation and no moving `top`
  // (scroll-fighting variants stuttered — reverted). `undefined` (desktop,
  // keyboard closed, Android with interactive-widget=resizes-content)
  // keeps the pure-CSS layout.
  const keyboardBox = useVisualViewportHeight(isOpen)
  const keyboardStyle = keyboardBox !== undefined
    ? { height: keyboardBox.height, bottom: 'auto' as const }
    : undefined

  // Detect mobile viewport
  useEffect(() => {
    const mql = window.matchMedia(`(max-width: ${MOBILE_BREAKPOINT - 1}px)`)
    const handler = (e: MediaQueryListEvent) => {
      setIsMobile(e.matches)
      // Close mobile sidebar when switching to desktop
      if (!e.matches) setShowMobileSidebar(false)
    }
    // Sync initial value via the same callback path
    handler({ matches: mql.matches } as MediaQueryListEvent)
    mql.addEventListener('change', handler)
    return () => mql.removeEventListener('change', handler)
  }, [])

  // Reset session title when sessionId is cleared
  useEffect(() => {
    if (!chat.sessionId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- sync title reset on session clear
      setSessionTitle(null)
    }
  }, [chat.sessionId])

  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault()
    setIsDragging(true)
  }, [])

  useEffect(() => {
    if (!isDragging) return

    const handleMouseMove = (e: MouseEvent) => {
      const newWidth = window.innerWidth - e.clientX
      setPanelWidth(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, newWidth)))
    }

    const handleMouseUp = () => {
      setIsDragging(false)
    }

    document.addEventListener('mousemove', handleMouseMove)
    document.addEventListener('mouseup', handleMouseUp)
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'

    return () => {
      document.removeEventListener('mousemove', handleMouseMove)
      document.removeEventListener('mouseup', handleMouseUp)
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }
  }, [isDragging, setPanelWidth])

  // The project a new conversation opens in, when there is one: a project picked (or the
  // whole workspace) in a workspace that has projects.
  const projectContext = workspaceHasProjects && !neutralChosen && (!!selectedProject || (allProjectsMode && !!activeWsSlug))
  // Otherwise it opens in a neutral place (no `cwd`: the server makes an empty folder,
  // read-only by default) — once the project list has answered, or when the person chose it.
  // A conversation no longer needs a project: its context comes from its anchors.
  const neutralPlace = !projectContext && (neutralChosen || projectsLoaded)
  const hasContext = projectContext || neutralPlace

  // `attachmentIds` are document ids the server has already issued — ChatInput
  // holds the send until every upload has resolved (see `attachmentState.ts`).
  const handleSend = useCallback((text: string, attachmentIds?: string[], refs?: ChatReference[]) => {
    // A model of another provider was picked before this message: the move leaves with it
    // (no popup). A refusal is handed back to the routing menu, which says why and keeps the text.
    const pending = store.get(chatPendingSwitchAtom)
    if (pending && pending.sessionId === chat.sessionId && text.trim()) {
      const sid = pending.sessionId
      store.set(chatPendingSwitchAtom, null)
      store.set(chatSwitchingSessionAtom, sid)
      switchConversationProvider(sid, { provider: pending.pick.provider, model: pending.pick.model, message: text })
        .then((move) => store.set(chatFollowRequestAtom, { sessionId: move.session_id, fromSessionId: sid, notice: null }))
        .catch((err: unknown) => store.set(chatPendingSwitchAtom, { ...pending, message: text, refusal: switchProviderRefusal(err) }))
        .finally(() => store.set(chatSwitchingSessionAtom, null))
      return
    }
    if (isNewConversation && !hasContext) return
    // `sendMessage` reports a failed session creation itself (see
    // `chatSessionOpenErrorAtom`). Anything else it could reject with is
    // logged here: a send must never end as an unhandled rejection.
    // A failed opening retains the files already uploaded for that draft.
    // Sending from the composer is also a retry and must not omit them.
    const failedAttachments = store.get(chatSessionOpenErrorAtom)?.attachments ?? []
    const sendAttachments = [...new Set([...failedAttachments, ...(attachmentIds ?? [])])]
    const retainedIds = sendAttachments.length > 0 ? sendAttachments : undefined
    // `refs` is passed only when there are some: a message without them reaches sendMessage exactly as before.
    const send = (...args: Parameters<typeof chat.sendMessage>) => {
      const call = refs && refs.length > 0 ? args : args.slice(0, 3)
      Promise.resolve(chat.sendMessage(...(call as Parameters<typeof chat.sendMessage>))).catch((err: unknown) => console.error('Send failed', err))
    }
    if (!isNewConversation) {
      send(text, undefined, retainedIds, refs)
      return
    }
    if (projectContext && selectedProject) {
      // When allProjectsMode → send workspaceSlug (adds all project dirs)
      // When single project → send only projectSlug (no extra dirs)
      send(text, {
        cwd: selectedProject.root_path ?? '',
        workspaceSlug: allProjectsMode ? (activeWsSlug || undefined) : undefined,
        projectSlug: allProjectsMode ? undefined : selectedProject.slug,
      }, retainedIds, refs)
    } else if (neutralPlace) {
      // No project: no `cwd` — the server opens it in its neutral place. A workspace that
      // holds no project yet still SCOPES the conversation: it belongs to the workspace, so
      // the server does not treat it as a session that belongs to nothing (which is the one
      // that opens read-only). With projects, « No project » is kept exactly as asked and
      // nothing is added.
      const scope = !workspaceHasProjects && activeWsSlug ? { workspaceSlug: activeWsSlug } : {}
      send(text, { cwd: '', ...scope }, retainedIds, refs)
    }
  }, [isNewConversation, hasContext, projectContext, neutralPlace, selectedProject, allProjectsMode, activeWsSlug, workspaceHasProjects, chat.sendMessage, chat.sessionId, store])

  // Resend the last user message after vault unlock (T3 — credentials_locked)
  // A turn still running is WAITING for the unlock and resumes by itself: no resend then.
  const handleResend = useCallback(() => {
    const text = textToResendAfterUnlock(chat.messages, chat.isStreaming)
    if (text) handleSend(text)
  }, [chat.messages, chat.isStreaming, handleSend])

  // ── Provider state of the composer ────────────────────────────────────
  // Nothing below applies to a backend without provider routes
  // (`unsupported`): the list is never `ready` there, and a session names no
  // provider — the chat behaves as it always has.
  const providerList = providers.state === 'ready' ? providers.providers : null
  // A stored pick that can never open (Claude Code without its CLI) is dropped with its
  // model and ticks as soon as the list says so: the chip then says what will be sent.
  useEffect(() => {
    if (providerList) store.set(dropStalePickAtom)
  }, [providerList, store])
  // A new conversation with no instance that is both healthy and allowed.
  const noProvider =
    isNewConversation && providerList !== null && !providerList.some((p) => providerUnavailableReason(p) === null)
  // The provider this conversation runs on, as its `system_init` named it.
  const sessionProviderInfo = describeSessionProvider(sessionProvider, providerList)
  // Its instance was deleted since: the conversation cannot be resumed.
  const instanceMissing = !isNewConversation && sessionProviderInfo.unavailable
  // A provider that cannot resume can only be talked to while its process lives.
  const sessionLive = useSessionLive(chat.sessionId, !isNewConversation && !capabilities.resume, chat.isStreaming)
  const cannotResume = !isNewConversation && !capabilities.resume && sessionLive === false
  // A read-only mirror of a Claude Code sub-agent (P18c): the sub-agent runs in its
  // parent's CLI, nothing here can reach it — the server refuses with `mirror_read_only`.
  const isMirror = !isNewConversation && !!chat.sessionMeta?.mirrorOf
  /** Why the composer is off, when a provider state (not a missing project) is the reason. */
  const composerBlockedReason = isMirror
    ? mirrorReadOnlyComposerText()
    : noProvider
    ? noProviderComposerText()
    : instanceMissing
      ? instanceMissingComposerText()
      : cannotResume
        ? resumeUnsupportedText()
        : null
  const composerDisabled = (isNewConversation && !hasContext) || composerBlockedReason !== null
  const composerQuestion = !isMirror && !chat.hasNewerMessages && questionAwaitsPerson(sessionActivity)
    ? questionCandidate
    : null

  // The whole panel takes a reference dropped from anywhere in the app; the composer inside takes it first.
  const panelDrop = useRefDropTarget()
  const setComposerBlocked = useSetAtom(chatComposerBlockedAtom)
  const composerBlocked = composerDisabled ? (composerBlockedReason ?? "the project list is still loading") : null
  useEffect(() => {
    setComposerBlocked(composerBlocked)
    return () => setComposerBlocked(null)
  }, [composerBlocked, setComposerBlocked])

  /**
   * The failure this render shows is still the one on screen. A retry can be called
   * late — an unlock that resolves after the card was dismissed, after the message
   * went out on a fallback model, after another failure replaced it — and must then
   * do nothing: it would send the old message again, maybe into another conversation
   * (review of #335, finding 1).
   */
  const stillShown = useCallback(
    () => sessionOpenError !== null && store.get(chatSessionOpenErrorAtom) === sessionOpenError,
    [sessionOpenError, store],
  )

  /** Send again what could not open a conversation — the composer's text if it was edited since. */
  const retrySessionOpen = useCallback((): boolean => {
    if (!sessionOpenError || !stillShown()) return false
    const draft = store.get(chatDraftInputAtom).trim()
    handleSend(draft || sessionOpenError.text, sessionOpenError.attachments.length > 0 ? sessionOpenError.attachments : undefined)
    return true
  }, [sessionOpenError, stillShown, store, handleSend])

  // The card that offered the resend goes away with it (the send clears the failure):
  // the focus returns to the composer instead of falling to the page, and the unlock is
  // said in a region that stays (review of #335, finding 4).
  const [resentNotice, setResentNotice] = useState('')
  useEffect(() => {
    if (sessionOpenError) setResentNotice('')
  }, [sessionOpenError])
  const focusComposer = useCallback(() => {
    requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('textarea[data-chat-composer]')?.focus())
  }, [])

  /** The vault was unlocked in the card: the message goes out again. */
  const retryAfterUnlock = useCallback(() => {
    if (!retrySessionOpen()) return
    setResentNotice(t('session.lockedVault.resent'))
    focusComposer()
  }, [retrySessionOpen, t, focusComposer])

  /** Same, on a model that needs no vault: the draft becomes strict on it, as if ticked in the menu. */
  const retrySessionOpenWith = useCallback(
    (fallback: ProviderFallback) => {
      if (!stillShown()) return
      store.set(chatDraftAutoAtom, false)
      store.set(chatDraftSelectionAtom, [{ provider: fallback.provider_id, model: fallback.model }])
      store.set(chatSelectedProviderAtom, fallback.provider_id)
      store.set(chatOneOffProviderPickAtom, false)
      store.set(chatSessionModelAtom, fallback.model)
      store.set(chatForcedTargetAtom, true)
      if (retrySessionOpen()) focusComposer()
    },
    [stillShown, store, retrySessionOpen, focusComposer],
  )

  /**
   * `provider_not_chosen`: send it again on the candidate the person picked, named in the
   * request (strict on that instance, on its default model), as if picked in the menu.
   */
  const retrySessionOpenOn = useCallback(
    (providerId: ProviderId) => {
      if (!stillShown()) return
      const model = store.get(providersAtom)?.providers.find((p) => p.id === providerId)?.default_model ?? null
      store.set(chatDraftAutoAtom, false)
      store.set(chatDraftSelectionAtom, model ? [{ provider: providerId, model }] : [])
      store.set(chatSelectedProviderAtom, providerId)
      store.set(chatSessionModelAtom, model)
      store.set(chatForcedTargetAtom, true)
      // For this opening only: the next conversation is not parked on it.
      store.set(chatOneOffProviderPickAtom, true)
      if (retrySessionOpen()) focusComposer()
    },
    [stillShown, store, retrySessionOpen, focusComposer],
  )

  /**
   * A consent was given in the card: the message goes out again. The card unmounts
   * with the send, so it is said in the region that stays and the focus goes back to
   * the composer (as after an unlock).
   */
  const retryAfterConsent = useCallback(() => {
    if (!retrySessionOpen()) return
    setResentNotice(t('providerErrors.consent.allowedResent'))
    focusComposer()
  }, [retrySessionOpen, t, focusComposer])

  const handleContinue = useCallback(() => {
    chat.sendContinue()
  }, [chat.sendContinue])

  /** Quick action from welcome screen → prefill the textarea */
  const handleQuickAction = useCallback((prompt: string, cursorOffset?: number) => {
    // Create a new object reference each time to re-trigger the useEffect in ChatInput
    setPrefill({ text: prompt, cursorOffset })
  }, [])

  const handleViewRun = useCallback((childSessionId: string) => {
    chat.loadSession(childSessionId)
    setSessionTitle(null)
  }, [chat.loadSession])

  const handleStopRun = useCallback((childSessionId: string) => {
    // This used to swallow every failure, which hid the fact that the route
    // it calls did not exist at all: the button was a no-op for months and
    // said nothing. Failures are loud now.
    chatApi.interruptSession(childSessionId)
      .then((outcome) => {
        if (!outcome?.delivered) {
          console.warn('Stop run: nothing was interrupted', childSessionId, outcome)
        }
      })
      .catch((err) => console.error('Stop run failed', childSessionId, err))
  }, [])

  const navigate = useNavigate()
  const runActions = useMemo<RunActions>(
    () => ({
      view: handleViewRun,
      stop: handleStopRun,
      dashboard: (planId) => navigate(workspacePath(activeWsSlug, `/plans/${planId}/runner`)),
    }),
    [handleViewRun, handleStopRun, navigate, activeWsSlug],
  )

  const handleNewSession = useCallback(() => {
    chat.newSession()
    // Keep selectedProject — user expects the project to persist across new chats
    setSessionTitle(null)
    setShowSessions(false)
  }, [chat.newSession])

  // ── « Demander ici » ──────────────────────────────────────────────────
  // The palette hands over a question (and the anchors the person confirmed): it is
  // asked in a NEW conversation, then the anchors are placed on it once it exists.
  const [askRequest, setAskRequest] = useAtom(askHereRequestAtom)
  const pendingAnchorsRef = useRef<AddAnchorInput[] | null>(null)
  const addToast = useSetAtom(toastMessagesAtom)
  useEffect(() => {
    if (!askRequest) return
    // First leave the conversation on screen; this effect runs again once it is new.
    if (chat.sessionId || chat.isSending) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- consuming a one-shot request from the palette (an external event)
      if (chat.sessionId) handleNewSession()
      return
    }
    setAskRequest(null)
    if (!hasContext || composerBlockedReason !== null) {
      // The composer cannot send now: the question waits in it, nothing is lost.
      store.set(chatDraftInputAtom, askRequest.text)
      return
    }
    pendingAnchorsRef.current = askRequest.anchors.length > 0 ? askRequest.anchors : null
    handleSend(askRequest.text, undefined, askRequest.refs.length > 0 ? askRequest.refs : undefined)
  }, [askRequest, chat.sessionId, chat.isSending, hasContext, composerBlockedReason, handleSend, handleNewSession, setAskRequest, store])
  useEffect(() => {
    const sessionId = chat.sessionId
    const pending = pendingAnchorsRef.current
    if (!sessionId || !pending) return
    pendingAnchorsRef.current = null
    void placeAnchors(sessionId, pending).then((ok) => {
      if (ok) return
      const id = `anchors-${Date.now()}`
      addToast((prev) => [...prev, { id, type: 'warning', message: t('anchors.ask.anchorsFailed') }])
      setTimeout(() => addToast((prev) => prev.filter((m) => m.id !== id)), 5000)
    })
  }, [chat.sessionId, addToast, t])

  const handleCopyChat = useCallback(async () => {
    const markdown = messagesToMarkdown(chat.messages, {
      sessionId: chat.sessionId ?? undefined,
      provider: sessionProviderInfo.label,
      model: sessionModel ?? undefined,
      projectSlug: chat.sessionMeta?.projectSlug,
      workspaceSlug: chat.sessionMeta?.workspaceSlug,
      exportedAt: new Date(),
    })
    try {
      await navigator.clipboard.writeText(markdown)
      setCopiedChat(true)
      setTimeout(() => setCopiedChat(false), 2000)
    } catch {
      // Fallback: open in a new window as plain text (non-secure context)
      const win = window.open('', '_blank')
      if (win) {
        win.document.write(`<pre style="white-space:pre-wrap;font-family:monospace;padding:16px">${markdown.replace(/</g, '&lt;')}</pre>`)
        win.document.title = t('chatA-messages.panel.exportTitle')
      }
    }
  }, [chat.messages, chat.sessionId, chat.sessionMeta, sessionProviderInfo.label, sessionModel, t])

  const handleSelectSession = useCallback((sessionId: string, targetTurnIndex?: number, title?: string, searchHit?: { snippet: string; createdAt: number; role: 'user' | 'assistant' }) => {
    setScrollToTurn(targetTurnIndex != null ? { turnIndex: targetTurnIndex, snippet: searchHit?.snippet, createdAt: searchHit?.createdAt, role: searchHit?.role } : null)
    // Pass the created_at timestamp (not turn_index) to loadSession for binary search offset resolution
    chat.loadSession(sessionId, searchHit?.createdAt)
    setSessionTitle(title ?? null)
    if (!isFullscreen) {
      setShowSessions(false)
    }
    // Close the full-screen list on selection (a phone, or the sidebar set aside for the timeline)
    setShowMobileSidebar(false)
  }, [chat.loadSession, setScrollToTurn, isFullscreen])

  // Determine header title
  const headerTitle = isNewConversation
    ? t('chatA-messages.panel.newChatTitle')
    : sessionTitle || t('chatA-messages.panel.chatTitle')

  // Spawned-by navigation: derive parent session ID from session metadata
  const spawnedBy = chat.sessionMeta?.spawnedBy
  const parentSessionId = useMemo(() => {
    if (!spawnedBy) return null
    if (spawnedBy.type === 'conversation') return spawnedBy.parent_session_id
    // runner-spawned sessions don't have a direct parent to navigate back to
    return null
  }, [spawnedBy])

  // The root session ID for tree view — use parent if we're a child, otherwise current
  const rootSessionId = parentSessionId || chat.sessionId

  // Whether session has children (show Agent Tree button)
  const hasChildren = detachedRuns.runs.length > 0

  const handleBackToParent = useCallback(() => {
    if (!parentSessionId) return
    chat.loadSession(parentSessionId)
    setSessionTitle(null)
    setShowAgentTree(false)
  }, [parentSessionId, chat.loadSession])

  const handleTreeNavigate = useCallback((targetSessionId: string) => {
    chat.loadSession(targetSessionId)
    setSessionTitle(null)
    setShowAgentTree(false)
  }, [chat.loadSession])

  // Reset agent tree panel when session changes
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sync reset on session change
    setShowAgentTree(false)
  }, [chat.sessionId])

  // Said under the breadcrumb of a read-only mirror, in both layouts.
  const mirrorBanner = isMirror ? (
    <div
      role="note"
      data-testid="mirror-readonly-banner"
      title={t('providerErrors.explain.mirror_read_only')}
      className="flex items-center gap-1.5 px-4 py-1.5 bg-white/[0.02] border-b border-white/[0.06] text-xs text-violet-300"
    >
      <Eye className="w-3 h-3 shrink-0" aria-hidden="true" />
      <span>{t('chatA-messages.panel.mirrorBanner')}</span>
    </div>
  ) : null

  // A child conversation that PO can write to: what is typed goes to the sub-agent, not to the
  // parent. The breadcrumb alone does not say so (P18-suite, point 16). A mirror says it already.
  const subagentNotice = !isNewConversation && !isMirror && spawnedBy?.type === 'conversation' ? (
    <div
      role="note"
      data-testid="subagent-composer-notice"
      className="mx-3 mb-1 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-1.5 text-xs text-gray-300"
    >
      <Link2 className="w-3 h-3 shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1">{t('chatA-messages.panel.subagentNotice')}</span>
      <Button size="sm" variant="ghost" data-testid="subagent-open-parent" onClick={() => handleViewRun(spawnedBy.parent_session_id)}>
        <ArrowLeft className="w-3 h-3" aria-hidden="true" />
        {t('chatA-messages.panel.openParent')}
      </Button>
    </div>
  ) : null

  // Everything said above the composer about the provider, shared by both layouts.
  const composerNotices = (
    <>
      {subagentNotice}
      {/* An instance that is OUT right now sits first: it explains why the turn is not moving. */}
      <ProviderOutageBanner messages={chat.messages} />
      <FollowNotice sessionId={chat.sessionId} />
      <p role="status" aria-live="polite" className="sr-only" data-testid="session-open-resent">
        {resentNotice}
      </p>
      {sessionOpenError && (
        <SessionOpenError
          error={sessionOpenError}
          onDismiss={dismissSessionOpenError}
          onRetry={retrySessionOpen}
          onRetryWith={retrySessionOpenWith}
          onUnlocked={retryAfterUnlock}
          onPickProvider={retrySessionOpenOn}
          onConsented={retryAfterConsent}
          projectSlug={selectedProject?.slug}
        />
      )}
      {noProvider && !sessionOpenError && (
        <ProviderStateCard error={NO_PROVIDER_ERROR} projectSlug={selectedProject?.slug} floating className="mx-3 mb-1" />
      )}
      {/* Error tone even when other providers work: this conversation stays blocked (composer off),
          the only way out is a new one (review of #354, finding 2). */}
      {instanceMissing && (
        <ProviderStateCard
          error={{ code: 'instance_not_found', message: '', provider_id: sessionProvider?.id }}
          onNewConversation={handleNewSession}
          floating
          className="mx-3 mb-1"
        />
      )}
      {!capabilities.interactive_permissions && !noProvider && !instanceMissing && <PolicyOnlyBanner />}
      {!isNewConversation && sessionProviderInfo.isRemote && !capabilities.per_session_mcp && (
        <RemoteNoToolsBanner machine={sessionProviderInfo.label} />
      )}
      {!bannerFold.collapsed && (
        <EngineBanner
          degraded={engine.degraded}
          declared={declaredCapabilities}
          imageDiagnostic={imageDiagnostic}
          kind={sessionProvider?.kind ?? null}
          onCollapse={collapseBanner}
          collapseRef={bannerCollapseRef}
        />
      )}
    </>
  )

  // While the timeline column is open, what the full-screen chat sets aside for the conversation.
  const room = timelineRoom({ timelineOpen, treeOpen: showAgentTree && !!rootSessionId, lg: isLg, xl: isXl })
  // No sidebar column (a phone, or set aside for the timeline): the list opens full screen
  // from the header, and the header carries "New conversation".
  const compactSidebar = isMobile || room.hideSidebar
  const compactOnly = room.hideSidebar ? '' : 'md:hidden'
  // Back to a sidebar column (timeline closed, window widened): the full-screen list is put away,
  // so it does not come back unasked when the layout turns compact again.
  const [wasCompact, setWasCompact] = useState(compactSidebar)
  if (wasCompact !== compactSidebar) {
    setWasCompact(compactSidebar)
    if (!compactSidebar) setShowMobileSidebar(false)
  }
  // The full-screen list is modal: focus on its close control, Tab kept inside, the chat
  // behind inert, Escape closes it, focus back to the header's Sessions button.
  const mobileSidebarRef = useRef<HTMLDivElement>(null)
  const closeMobileSidebar = useCallback(() => setShowMobileSidebar(false), [])
  useModalFocus(mobileSidebarRef, { active: isFullscreen && compactSidebar && showMobileSidebar, onEscape: closeMobileSidebar })
  // The tree as the reader sees it: set aside for the timeline below lg, it is not "on".
  const treeShown = showAgentTree && !room.hideTree
  const toggleTree = () => {
    setShowSettings(false)
    if (treeShown) { setShowAgentTree(false); return }
    setShowAgentTree(true)
    // Below lg the tree and the timeline share one column: the last one asked for wins.
    if (timelineRoom({ timelineOpen, treeOpen: true, lg: isLg, xl: isXl }).hideTree) setTimelineOpen(false)
  }

  // --- FULLSCREEN LAYOUT: sidebar + conversation side by side ---
  // On mobile (<768px): sidebar is a full-screen overlay toggled via hamburger
  // On desktop: sidebar is a permanent 288px column
  if (isFullscreen) {
    return (
      <ChatSessionProvider sessionId={chat.sessionId ?? null} childSessions={detachedRuns.runs} openSession={handleViewRun} readOnlyReason={isMirror ? mirrorReadOnlyComposerText() : null} sessionActivity={sessionActivity} composerQuestionId={composerQuestion?.requestId ?? null}>
      <ChatCapabilitiesProvider capabilities={capabilities}>
      {/* `data-chat-panel` marks the chat area for `useWindowFileDrop`: a file
          dropped inside it is attached to the composer, and anywhere else it is
          only prevented from navigating the browser to the file. */}
      <div
        ref={panelRef}
        {...{ [CHAT_PANEL_ATTR]: '' }}
        className={`fixed inset-0 z-30 bg-surface-raised flex ${isDragging ? '' : 'transition-transform duration-(--duration-stage) ease-(--ease-standard)'} ${isOpen ? 'translate-x-0' : 'translate-x-full'}`}
        style={keyboardStyle}
        {...panelDrop.zoneProps}
      >
        {panelDrop.over && <RefDropOverlay />}
        {/* Left sidebar — hidden on mobile, permanent on desktop */}
        {/* Desktop: static sidebar */}
        <div className={`hidden ${CHAT_SIDEBAR_WIDTH.className} shrink-0 flex-col border-r border-white/[0.06] ${room.hideSidebar ? '' : 'md:flex'}`} data-testid="chat-sessions-sidebar">
          {/* Sidebar header — taller on Tauri (non-fullscreen) to clear traffic lights */}
          <div className={`flex items-center justify-between px-4 shrink-0 ${trafficLightPad ? 'h-[88px] pt-7' : 'h-14'}`}>
            <span className="text-sm font-medium text-gray-300">{t('chatA-messages.panel.conversations')}</span>
            <button
              type="button"
              onClick={handleNewSession}
              disabled={isNewConversation}
              className={isNewConversation ? chromeIconDisabled : chromeIcon()}
              title={t('chatA-messages.panel.newConversation')}
              aria-label={t('chatA-messages.panel.newConversation')}
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          <SessionList
            activeSessionId={chat.sessionId}
            onSelect={handleSelectSession}
            onClose={NOOP} // no-op in fullscreen desktop
            embedded
          />
        </div>

        {/* Compact: full-screen overlay sidebar (a phone, or the sidebar set aside for the timeline) */}
        {compactSidebar && showMobileSidebar && (
          <div
            ref={mobileSidebarRef}
            role="dialog"
            aria-modal="true"
            aria-label={t('chatA-messages.panel.conversations')}
            data-testid="chat-sessions-overlay"
            className="fixed inset-0 z-40 flex flex-col bg-surface-raised"
          >
            {/* Mobile sidebar header — taller on Tauri (non-fullscreen) to clear traffic lights */}
            <div className={`flex items-center justify-between px-4 shrink-0 ${trafficLightPad ? 'h-[88px] pt-7' : 'h-14'}`}>
              <span className="text-sm font-medium text-gray-300">{t('chatA-messages.panel.conversations')}</span>
              <div className="flex items-center gap-1">
                <button type="button" onClick={closeMobileSidebar} className={chromeIcon()} title={t('chatA-messages.panel.backToChat')} aria-label={t('chatA-messages.panel.backToChat')}>
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* New conversation button */}
            <div className="px-3 py-2 border-b border-white/[0.06]">
              <Button
                size="sm"
                variant="secondary"
                onClick={() => { handleNewSession(); setShowMobileSidebar(false) }}
                disabled={isNewConversation}
                className="w-full gap-2"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                {t('chatA-messages.panel.newConversation')}
              </Button>
            </div>

            <SessionList
              activeSessionId={chat.sessionId}
              onSelect={handleSelectSession}
              onClose={closeMobileSidebar}
              embedded
            />
          </div>
        )}

        {/* Right side — conversation (full width on mobile) */}
        <div className="flex-1 flex flex-col min-w-0">
          {/* Conversation header */}
          <div className="h-14 flex items-center justify-between px-3 md:px-4 border-b border-white/[0.06] shrink-0">
            <div className="min-w-0 flex flex-1 items-center gap-2">
              {/* Mobile: hamburger to toggle sidebar */}
              <button
                type="button"
                onClick={() => { if (compactSidebar) setShowMobileSidebar(true) }}
                className={`shrink-0 ${compactOnly} ${chromeIcon(showMobileSidebar)}`}
                title={t('chatA-messages.panel.sessions')}
                aria-label={t('chatA-messages.panel.sessions')}
                aria-expanded={showMobileSidebar}
              >
                <Menu className="w-4 h-4" aria-hidden="true" />
              </button>
              {!isNewConversation && <WsStatusDot status={chat.wsStatus} />}
              <ChatHeaderTitle
                title={headerTitle}
                scope={
                  isNewConversation
                    ? null
                    : chat.sessionMeta?.workspaceSlug
                      ? { kind: 'workspace', label: chat.sessionMeta.workspaceSlug, to: `/workspace/${chat.sessionMeta.workspaceSlug}` }
                      : chat.sessionMeta?.projectSlug
                        ? {
                            kind: 'project',
                            label: chat.sessionMeta.projectSlug,
                            to: activeWsSlug ? `/workspace/${activeWsSlug}/projects/${chat.sessionMeta.projectSlug}` : `/projects/${chat.sessionMeta.projectSlug}`,
                          }
                        : null
                }
              />
            </div>
            <div className="flex shrink-0 items-center gap-1">
              {gapsIcon}
              <button
                type="button"
                onClick={handleNewSession}
                disabled={isNewConversation}
                className={`${compactOnly} ${isNewConversation ? chromeIconDisabled : chromeIcon()}`}
                title={t('chatA-messages.panel.newChat')}
                aria-label={t('chatA-messages.panel.newChat')}
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
              </button>
              {/* Link this conversation to a plan or a task of its project */}
              {!isMobile && !isNewConversation && chat.sessionId && (
                <AttachSessionButton variant="icon" sessionId={chat.sessionId} projectSlug={chat.sessionMeta?.projectSlug} />
              )}
              {/* Agent Tree toggle — visible when session has children */}
              {!isMobile && hasChildren && chat.sessionId && (
                <button
                  type="button"
                  onClick={toggleTree}
                  className={chromeIcon(treeShown)}
                  title={t('chatA-messages.panel.assistantTree')}
                  aria-label={t('chatA-messages.panel.assistantTree')}
                  aria-pressed={treeShown}
                >
                  <TreePine className="w-4 h-4" aria-hidden="true" />
                </button>
              )}
              {/* Permission settings gear icon */}
              <button
                type="button"
                onClick={() => { setShowSettings(!showSettings); setShowAgentTree(false) }}
                className={`relative ${chromeIcon(showSettings)}`}
                title={t('chatA-messages.panel.permissionSettings')}
                aria-label={t('chatA-messages.panel.permissionSettings')}
                aria-pressed={showSettings}
              >
                <Settings className="w-4 h-4" aria-hidden="true" />
                {modeColor && (
                  <span className={`absolute top-0.5 right-0.5 w-2 h-2 rounded-full ${modeColor} ring-1 ring-[#1a1d27]`} aria-hidden="true" />
                )}
              </button>
              {/* Copy chat to clipboard */}
              {!isMobile && chat.messages.length > 0 && (
                <button
                  type="button"
                  onClick={handleCopyChat}
                  className={`${chromeIcon()} ${copiedChat ? 'text-emerald-400' : ''}`}
                  title={copiedChat ? t('chatA-messages.panel.copied') : t('chatA-messages.panel.copyChat')}
                  aria-label={copiedChat ? t('chatA-messages.panel.copied') : t('chatA-messages.panel.copyChat')}
                >
                  {copiedChat ? <Check className="w-4 h-4" aria-hidden="true" /> : <ClipboardCopy className="w-4 h-4" aria-hidden="true" />}
                </button>
              )}
              {isMobile ? (
                // A 360 px phone has no room for seven buttons beside the title: the less frequent ones
                // go under the ⋯ menu, as in the docked panel, and so does the list of missing features
                // (its amber count stays visible on the ⋯ button).
                <>
                  <OverflowMenu
                    size="sm"
                    label={t('chatA-messages.panel.actions')}
                    badge={gapsMenuBadge}
                    triggerRef={overflowRef}
                    actions={[
                      gapsMenuAction,
                      { label: t('chatA-messages.panel.attach'), icon: Link2, hidden: isNewConversation || !chat.sessionId, onClick: () => setShowAttach(true) },
                      { label: treeShown ? t('chatA-messages.panel.hideTree') : t('chatA-messages.panel.showTree'), icon: TreePine, hidden: !(hasChildren && chat.sessionId), onClick: toggleTree },
                      { label: copiedChat ? t('chatA-messages.panel.copied') : t('chatA-messages.panel.copyChat'), icon: copiedChat ? Check : ClipboardCopy, hidden: chat.messages.length === 0, onClick: handleCopyChat },
                      { label: t('chatA-messages.panel.exitFullscreen'), icon: Minimize2, onClick: () => setMode('open') },
                    ]}
                  />
                  {gapsMenuPopover}
                </>
              ) : (
                <button type="button" onClick={() => setMode('open')} className={chromeIcon()} title={t('chatA-messages.panel.exitFullscreen')} aria-label={t('chatA-messages.panel.exitFullscreen')}>
                  <Minimize2 className="w-4 h-4" aria-hidden="true" />
                </button>
              )}
              <button type="button" onClick={() => setMode('closed')} className={chromeIcon()} title={t('chatA-messages.panel.close')} aria-label={t('chatA-messages.panel.close')}>
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* "Attach to a plan or task…" from the phone's ⋯ menu (a header button on a wider screen) */}
          {chat.sessionId && isMobile && (
            <AttachSessionDialog
              open={showAttach}
              onClose={() => setShowAttach(false)}
              sessionId={chat.sessionId}
              projectSlug={chat.sessionMeta?.projectSlug}
              onAttached={requestAttentionRefresh}
            />
          )}

          {/* Back to parent button — shown when session is spawned */}
          {parentSessionId && (
            <button
              onClick={handleBackToParent}
              className="flex items-center gap-1.5 px-4 py-1.5 bg-white/[0.02] border-b border-white/[0.06] text-xs text-indigo-400 hover:text-indigo-300 hover:bg-white/[0.04] transition-colors w-full text-left"
            >
              <ArrowLeft className="w-3 h-3 shrink-0" />
              {t('chatA-messages.panel.backToParent')}
            </button>
          )}

          {/* Session breadcrumb — shown when session is spawned */}
          {parentSessionId && rootSessionId && chat.sessionId && (
            <SessionBreadcrumb
              sessionId={chat.sessionId}
              rootSessionId={rootSessionId}
              onNavigate={handleTreeNavigate}
              isStreaming={chat.isStreaming}
              spawnedBy={spawnedBy}
              mirrorOf={chat.sessionMeta?.mirrorOf}
            />
          )}
          {mirrorBanner}

          {/* Reconnecting / Disconnected banner */}
          {!isNewConversation && chat.wsStatus === 'reconnecting' && (
            <div className="px-4 py-1.5 bg-white/[0.02] border-b border-white/[0.06] text-xs flex items-center gap-1.5">
              <StatusDot tone="warning" pulse />
              <span className="text-amber-300">{t('chatA-messages.panel.reconnecting')}</span>
            </div>
          )}
          {!isNewConversation && chat.wsStatus === 'disconnected' && chat.sessionId && (
            <div className="px-4 py-1.5 bg-white/[0.02] border-b border-white/[0.06] text-xs flex items-center gap-1.5">
              <StatusDot tone="danger" />
              <span className="text-red-300">{t('chatA-messages.panel.connectionLost')}</span>
            </div>
          )}

          {/* ProjectSelect always mounted for new convos — manages chatWorkspaceHasProjectsAtom via effects */}
          {isNewConversation && <ProjectSelect />}
          {isNewConversation && neutralPlace && <NeutralPlaceNotice wsSlug={activeWsSlug} hasProjects={workspaceHasProjects} />}
          {!isNewConversation && <SessionAnchorsBar sessionId={chat.sessionId} />}

          {/* Settings panel overlay */}
          {showSettings ? (
            <PermissionSettingsPanel onClose={() => setShowSettings(false)} />
          ) : (
            <div className="flex flex-1 min-h-0">
              {/* Main conversation column */}
              <div className="flex flex-col flex-1 min-w-0">
                {/* Detached runs panel — fullscreen layout (collapsible historical view) */}
                {finishedRuns.length > 0 && (
                  <DetachedRunsPanel
                    runs={finishedRuns}
                    hasActiveRuns={false}
                    onViewRun={handleViewRun}
                    onStopRun={handleStopRun}
                  />
                )}
                {/* The composer floats over the transcript: the messages scroll under its glass. */}
                <div className="relative flex flex-1 min-h-0 flex-col">
                  <RefsAnnouncer />
                  <ChatMessages
                    messages={chat.messages}
                    isStreaming={chat.isStreaming}
                    isLoadingHistory={chat.isLoadingHistory}
                    isReplaying={chat.isReplaying}
                    hasOlderMessages={chat.hasOlderMessages}
                    isLoadingOlder={chat.isLoadingOlder}
                    onLoadOlder={chat.loadOlderMessages}
                    hasNewerMessages={chat.hasNewerMessages}
                    isLoadingNewer={chat.isLoadingNewer}
                    onLoadNewer={chat.loadNewerMessages}
                    hasLiveActivity={chat.hasLiveActivity}
                    onJumpToTail={chat.jumpToTail}
                    onRespondPermission={chat.respondPermission}
                    onRespondInput={chat.respondInput}
                    onContinue={handleContinue}
                    onResend={handleResend}
                    onQuickAction={handleQuickAction}
                    onSelectSession={handleSelectSession}
                    selectedProject={selectedProject}
                    bottomInset={dockHeight}
                    isCompacting={chat.isCompacting && capabilities.compaction_signal}
                  />
                  <ComposerDock onHeight={setDockHeight}>
                    <SecretRequestTray sessionId={chat.sessionId} />
                    <ExecPlaceConfirmTray humanSession={!!chat.sessionId && !chat.sessionMeta?.spawnedBy && !chat.sessionMeta?.mirrorOf} />
                    {composerNotices}
                    <ChatInput
                      onSend={handleSend}
                      onQueue={chat.queueMessage}
                      onQueueOp={chat.queueOp}
                      onInterrupt={chat.interrupt}
                      question={composerQuestion}
                      onRespondInput={chat.respondInput}
                      isStreaming={chat.isStreaming}
                      disabled={composerDisabled}
                disabledReason={composerBlockedReason}
                      sessionId={chat.sessionId}
                      onChangePermissionMode={chat.changePermissionMode}
                      onChangeModel={chat.changeModel}
                      onNewConversation={handleNewSession}
                      prefill={prefill}
                      activity={activity}
                      runActions={runActions}
                      work={timelineContext.work}
                      workspaceSlug={activeWsSlug}
                      onVaultUnlocked={handleResend}
                    />
                  </ComposerDock>
                </div>
              </div>

              {/* Timeline: a right-hand column on desktop, a full-screen view on a phone */}
              {timelineOpen && (
                <ChatTimelinePanel placement="column" onClose={closeTimeline} sessionId={chat.sessionId} messages={chat.messages} isStreaming={chat.isStreaming} title={sessionTitle} runs={detachedRuns.runs} workspaceSlug={activeWsSlug} />
              )}
              {/* Agent Tree right panel — fullscreen layout */}
              {treeShown && rootSessionId && (
                <div className={`${CHAT_COLUMN_WIDTH.className} shrink-0 border-l border-white/[0.06] flex flex-col overflow-y-auto p-3`} data-testid="chat-tree-column">
                  <DiscussionTreeView sessionId={rootSessionId} onNavigate={handleTreeNavigate} />
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      </ChatCapabilitiesProvider>
      </ChatSessionProvider>
    )
  }

  // --- PANEL LAYOUT (non-fullscreen): toggle-based session list ---
  return (
    <ChatSessionProvider sessionId={chat.sessionId ?? null} childSessions={detachedRuns.runs} openSession={handleViewRun} readOnlyReason={isMirror ? mirrorReadOnlyComposerText() : null} sessionActivity={sessionActivity} composerQuestionId={composerQuestion?.requestId ?? null}>
    <ChatCapabilitiesProvider capabilities={capabilities}>
    <div
      ref={panelRef}
      {...{ [CHAT_PANEL_ATTR]: '' }}
      className={`fixed z-30 bg-surface-raised border-l border-border-subtle flex flex-col ${isDragging ? '' : 'transition-transform duration-(--duration-stage) ease-(--ease-standard)'} ${isOpen ? 'translate-x-0' : 'translate-x-full'} top-0 right-0 bottom-0 w-full`}
      style={{ maxWidth: isMobile ? undefined : panelWidth, ...keyboardStyle }}
      {...panelDrop.zoneProps}
    >
      {panelDrop.over && <RefDropOverlay />}
      {/* Resize handle — hidden on mobile (panel takes full width) */}
      <div
        onMouseDown={handleMouseDown}
        className={`absolute left-0 top-0 bottom-0 w-1 cursor-col-resize z-10 hover:bg-indigo-500/40 transition-colors hidden md:block ${isDragging ? 'bg-indigo-500/50' : ''}`}
      />

      {/* Header */}
      <div className="h-14 flex items-center justify-between px-3 md:px-4 border-b border-white/[0.06] shrink-0">
        <div className="flex flex-1 items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => { setShowSessions(!showSessions); setShowSettings(false) }}
            className={`shrink-0 ${chromeIcon(showSessions)}`}
            title={t('chatA-messages.panel.sessions')}
            aria-label={t('chatA-messages.panel.sessions')}
            aria-pressed={showSessions}
          >
            <Menu className="w-4 h-4" aria-hidden="true" />
          </button>
          <div className="min-w-0 flex flex-1 items-center gap-1.5">
            {/* WS status dot — only show when connected to a session */}
            {!isNewConversation && <WsStatusDot status={chat.wsStatus} />}
            <ChatHeaderTitle
              title={headerTitle}
              scope={
                isNewConversation
                  ? null
                  : chat.sessionMeta?.workspaceSlug
                    ? { kind: 'workspace', label: chat.sessionMeta.workspaceSlug, to: workspacePath(chat.sessionMeta.workspaceSlug, '/overview') }
                    : chat.sessionMeta?.projectSlug && activeWsSlug
                      ? { kind: 'project', label: chat.sessionMeta.projectSlug, to: workspacePath(activeWsSlug, `/projects/${chat.sessionMeta.projectSlug}`) }
                      : null
              }
            />
          </div>
        </div>
        {/* Four controls, not seven: a docked panel is narrow (400 px by default) and seven 28 px
            buttons left the title about 70 px. The less frequent ones live under the ⋯ menu. */}
        <div className="flex shrink-0 items-center gap-1">
          {gapsIcon}
          <button
            type="button"
            onClick={handleNewSession}
            disabled={isNewConversation}
            className={isNewConversation ? chromeIconDisabled : chromeIcon()}
            title={t('chatA-messages.panel.newChat')}
            aria-label={t('chatA-messages.panel.newChat')}
          >
            <Plus className="w-4 h-4" aria-hidden="true" />
          </button>
          {/* Permission settings gear icon */}
          <button
            type="button"
            onClick={() => { setShowSettings(!showSettings); setShowSessions(false); setShowAgentTree(false) }}
            className={`relative ${chromeIcon(showSettings)}`}
            title={t('chatA-messages.panel.permissionSettings')}
            aria-label={t('chatA-messages.panel.permissionSettings')}
            aria-pressed={showSettings}
          >
            <Settings className="w-4 h-4" aria-hidden="true" />
            {modeColor && (
              <span className={`absolute top-0.5 right-0.5 w-2 h-2 rounded-full ${modeColor} ring-1 ring-[#1a1d27]`} aria-hidden="true" />
            )}
          </button>
          <OverflowMenu
            size="sm"
            label={t('chatA-messages.panel.actions')}
            badge={gapsMenuBadge}
            triggerRef={overflowRef}
            actions={[
              gapsMenuAction,
              // Link this conversation to a plan or a task of its project
              { label: t('chatA-messages.panel.attach'), icon: Link2, hidden: isNewConversation || !chat.sessionId, onClick: () => setShowAttach(true) },
              // Agent Tree toggle — visible when session has children
              {
                label: showAgentTree ? t('chatA-messages.panel.hideTree') : t('chatA-messages.panel.showTree'),
                icon: TreePine,
                hidden: !(hasChildren && chat.sessionId),
                onClick: () => { setShowAgentTree(!showAgentTree); setShowSettings(false); setShowSessions(false) },
              },
              // Copy chat to clipboard
              { label: copiedChat ? t('chatA-messages.panel.copied') : t('chatA-messages.panel.copyChat'), icon: copiedChat ? Check : ClipboardCopy, hidden: chat.messages.length === 0, onClick: handleCopyChat },
              { label: t('chatA-messages.panel.fullscreen'), icon: Maximize2, hidden: isMobile, onClick: () => setMode('fullscreen') },
            ]}
          />
          {gapsMenuPopover}
          <button type="button" onClick={() => setMode('closed')} className={chromeIcon()} title={t('chatA-messages.panel.close')} aria-label={t('chatA-messages.panel.close')}>
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* The dialog of "Attach to a plan or task…" (the ⋯ menu opens it) */}
      {chat.sessionId && (
        <AttachSessionDialog
          open={showAttach}
          onClose={() => setShowAttach(false)}
          sessionId={chat.sessionId}
          projectSlug={chat.sessionMeta?.projectSlug}
          onAttached={requestAttentionRefresh}
        />
      )}

      {/* Back to parent button — shown when session is spawned */}
      {parentSessionId && (
        <button
          onClick={handleBackToParent}
          className="flex items-center gap-1.5 px-4 py-1.5 bg-white/[0.02] border-b border-white/[0.06] text-xs text-indigo-400 hover:text-indigo-300 hover:bg-white/[0.04] transition-colors w-full text-left"
        >
          <ArrowLeft className="w-3 h-3 shrink-0" />
          {t('chatA-messages.panel.backToParent')}
        </button>
      )}

      {/* Session breadcrumb — shown when session is spawned */}
      {parentSessionId && rootSessionId && chat.sessionId && (
        <SessionBreadcrumb
          sessionId={chat.sessionId}
          rootSessionId={rootSessionId}
          onNavigate={handleTreeNavigate}
          isStreaming={chat.isStreaming}
          spawnedBy={spawnedBy}
          mirrorOf={chat.sessionMeta?.mirrorOf}
        />
      )}
      {mirrorBanner}

      {/* Reconnecting / Disconnected banner */}
      {!isNewConversation && chat.wsStatus === 'reconnecting' && (
        <div className="px-4 py-1.5 bg-white/[0.02] border-b border-white/[0.06] text-xs flex items-center gap-1.5">
          <StatusDot tone="warning" pulse />
          <span className="text-amber-300">{t('chatA-messages.panel.reconnecting')}</span>
        </div>
      )}
      {!isNewConversation && chat.wsStatus === 'disconnected' && chat.sessionId && (
        <div className="px-4 py-1.5 bg-white/[0.02] border-b border-white/[0.06] text-xs flex items-center gap-1.5">
          <StatusDot tone="danger" />
          <span className="text-red-300">{t('chatA-messages.panel.connectionLost')}</span>
        </div>
      )}

      {/* ProjectSelect always mounted for new convos — manages chatWorkspaceHasProjectsAtom via effects */}
      {isNewConversation && !showSettings && !showSessions && <ProjectSelect />}
      {isNewConversation && !showSettings && !showSessions && neutralPlace && <NeutralPlaceNotice wsSlug={activeWsSlug} hasProjects={workspaceHasProjects} />}
      {!isNewConversation && !showSettings && !showSessions && <SessionAnchorsBar sessionId={chat.sessionId} />}

      {/* Content */}
      {showSettings ? (
        <PermissionSettingsPanel onClose={() => setShowSettings(false)} />
      ) : showSessions ? (
        <SessionList
          activeSessionId={chat.sessionId}
          onSelect={handleSelectSession}
          onClose={() => setShowSessions(false)}
        />
      ) : showAgentTree && rootSessionId ? (
        <div className="flex-1 overflow-y-auto p-3">
          <DiscussionTreeView sessionId={rootSessionId} onNavigate={handleTreeNavigate} />
        </div>
      ) : (
        <>
          {/* Detached runs panel — panel/sidebar layout (collapsible historical view) */}
          {finishedRuns.length > 0 && (
            <DetachedRunsPanel
              runs={finishedRuns}
              hasActiveRuns={false}
              onViewRun={handleViewRun}
              onStopRun={handleStopRun}
            />
          )}
          {/* The composer floats over the transcript: the messages scroll under its glass. */}
          <div className="relative flex flex-1 min-h-0 flex-col">
            <RefsAnnouncer />
            <ChatMessages
              messages={chat.messages}
              isStreaming={chat.isStreaming}
              isLoadingHistory={chat.isLoadingHistory}
              isReplaying={chat.isReplaying}
              hasOlderMessages={chat.hasOlderMessages}
              isLoadingOlder={chat.isLoadingOlder}
              onLoadOlder={chat.loadOlderMessages}
              hasNewerMessages={chat.hasNewerMessages}
              isLoadingNewer={chat.isLoadingNewer}
              onLoadNewer={chat.loadNewerMessages}
              hasLiveActivity={chat.hasLiveActivity}
              onJumpToTail={chat.jumpToTail}
              onRespondPermission={chat.respondPermission}
              onRespondInput={chat.respondInput}
              onContinue={handleContinue}
              onResend={handleResend}
              onQuickAction={handleQuickAction}
              onSelectSession={handleSelectSession}
              selectedProject={selectedProject}
              bottomInset={dockHeight}
              isCompacting={chat.isCompacting && capabilities.compaction_signal}
            />
            <ComposerDock onHeight={setDockHeight}>
              <SecretRequestTray sessionId={chat.sessionId} />
              <ExecPlaceConfirmTray humanSession={!!chat.sessionId && !chat.sessionMeta?.spawnedBy && !chat.sessionMeta?.mirrorOf} />
              {composerNotices}
              <ChatInput
                onSend={handleSend}
                onQueue={chat.queueMessage}
                onQueueOp={chat.queueOp}
                onInterrupt={chat.interrupt}
                question={composerQuestion}
                onRespondInput={chat.respondInput}
                isStreaming={chat.isStreaming}
                disabled={composerDisabled}
                disabledReason={composerBlockedReason}
                sessionId={chat.sessionId}
                onChangePermissionMode={chat.changePermissionMode}
                onChangeModel={chat.changeModel}
                onNewConversation={handleNewSession}
                prefill={prefill}
                activity={activity}
                runActions={runActions}
                work={timelineContext.work}
                workspaceSlug={activeWsSlug}
                onVaultUnlocked={handleResend}
              />
            </ComposerDock>
          </div>
        </>
      )}
    </div>
    {/* Timeline: a side panel against the docked chat on desktop, a full-screen view on a phone */}
    {isOpen && timelineOpen && (
      <ChatTimelinePanel placement="docked" dockOffset={panelWidth} onClose={closeTimeline} sessionId={chat.sessionId} messages={chat.messages} isStreaming={chat.isStreaming} title={sessionTitle} runs={detachedRuns.runs} workspaceSlug={activeWsSlug} />
    )}
    </ChatCapabilitiesProvider>
    </ChatSessionProvider>
  )
}

/** Full-area placeholder shown when the workspace has no projects */
/**
 * A new conversation without a project (none in the workspace, or « No project » picked):
 * it opens in the server's neutral place, its context coming from its anchors. Only the
 * « No project » pick in a workspace that HAS projects is read-only (a session that belongs
 * to nothing); a workspace with no project yet is an ordinary, writable conversation, so
 * the sentence must not promise the opposite.
 */
function NeutralPlaceNotice({ wsSlug, hasProjects }: { wsSlug: string | null; hasProjects: boolean }) {
  const { t } = useT()
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-white/[0.06] px-4 py-2 text-xs text-gray-400" data-testid="neutral-place-notice">
      <NeutralPlaceLabel className="text-gray-300" />
      <span className="min-w-0 flex-1">{t(hasProjects ? 'anchors.neutral.notice' : 'session.place.neutralHint')}</span>
      {wsSlug && !hasProjects && (
        <Link
          to={workspacePath(wsSlug, '/projects')}
          className={`inline-flex min-h-11 md:min-h-7 items-center gap-1.5 rounded text-indigo-300 hover:text-indigo-200 ${focusRing}`}
        >
          <FolderPlus className="h-3.5 w-3.5" aria-hidden="true" />
          {t('anchors.neutral.addProject')}
        </Link>
      )}
    </div>
  )
}
