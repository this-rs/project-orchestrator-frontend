import { createContext, useContext, useMemo, type ReactNode } from 'react'
import { CLAUDE_CODE_CAPABILITIES, type ProviderCapabilities } from '@/types/provider'
import type { SessionActivity } from '@/types'

/**
 * Lightweight context exposing the current chat `sessionId` to descendants
 * deep in the message tree without prop-drilling through multiple components.
 *
 * Mounted by `ChatPanel` once per active session.
 */
/**
 * A conversation this session opened, as the transcript needs it: enough to
 * name it, say whether it is still working, and open it. Built from the
 * children endpoint (`useDetachedRuns`), so `toolUseId` is the child's
 * `spawned_by.tool_use_id` — the only join between a native-harness `Agent`
 * tool call and the conversation it ran in. A `DetachedRun` satisfies it as
 * is, so the panels pass `useDetachedRuns().runs` without re-mapping it.
 */
export interface ChatChildSession {
  sessionId: string
  title: string
  isStreaming: boolean
  /** The parent tool call that opened it, when it was opened by one. */
  toolUseId?: string
}

interface ChatSessionContextValue {
  /** UUID of the currently-open chat session, or null on the "new conversation" screen. */
  sessionId: string | null
  /**
   * The conversations this session opened. Absent where no children list is
   * read (a transcript rendered on a runner page): the sub-agent card then
   * shows no link — and promises none, since it only says "not listed yet"
   * where the session's capabilities say PO hosts the child.
   */
  childSessions?: readonly ChatChildSession[]
  /** Show another conversation in this panel. Absent where the panel cannot navigate. */
  openSession?: (sessionId: string) => void
  /**
   * Why nothing can be answered in this transcript, when it is read-only (the
   * mirror of a Claude Code sub-agent, P18c): permission and question cards and
   * the max-turns Continue are shown inert with this reason. Absent = writable.
   */
  readOnlyReason?: string | null
  /**
   * What the live server says this conversation is doing RIGHT NOW (see
   * `SessionActivity`), as `chat::segment_state` classifies it. Absent or `null`
   * = UNKNOWN — a transcript rendered outside the chat panel (runner page,
   * read-only page) never reads it. Card components treat unknown as "cannot be
   * answered" (fail-closed): the state is a permission to answer, never an
   * assumption.
   */
  sessionActivity?: SessionActivity | null
  /** undefined: legacy standalone cards; null/id: the composer owns question answers. */
  composerQuestionId?: string | null
}

const ChatSessionContext = createContext<ChatSessionContextValue>({ sessionId: null })

export function ChatSessionProvider({
  sessionId,
  childSessions,
  openSession,
  readOnlyReason,
  sessionActivity,
  composerQuestionId,
  children,
}: {
  sessionId: string | null
  childSessions?: readonly ChatChildSession[]
  openSession?: (sessionId: string) => void
  readOnlyReason?: string | null
  sessionActivity?: SessionActivity | null
  composerQuestionId?: string | null
  children: ReactNode
}) {
  const value = useMemo(
    () => ({ sessionId, childSessions, openSession, readOnlyReason, sessionActivity, composerQuestionId }),
    [sessionId, childSessions, openSession, readOnlyReason, sessionActivity, composerQuestionId],
  )
  return (
    <ChatSessionContext.Provider value={value}>
      {children}
    </ChatSessionContext.Provider>
  )
}

/** Read the current chat sessionId. Returns null on the welcome screen. */
// eslint-disable-next-line react-refresh/only-export-components
export function useChatSessionId(): string | null {
  return useContext(ChatSessionContext).sessionId
}

/** Why this transcript cannot be answered (read-only mirror), or `null` when it can. */
// eslint-disable-next-line react-refresh/only-export-components
export function useChatReadOnlyReason(): string | null {
  return useContext(ChatSessionContext).readOnlyReason ?? null
}

/**
 * The server's live verdict on this conversation, or `null` when nobody read it
 * (a transcript outside the chat panel) or the read failed. `null` is UNKNOWN,
 * not "idle": a card that needs a permission to be actionable treats it as
 * "no permission" (see `questionAwaitsPerson`).
 */
// eslint-disable-next-line react-refresh/only-export-components
export function useChatSessionActivity(): SessionActivity | null {
  return useContext(ChatSessionContext).sessionActivity ?? null
}

/** The question moved to the composer; undefined preserves standalone card behavior. */
// eslint-disable-next-line react-refresh/only-export-components
export function useChatComposerQuestionId(): string | null | undefined {
  return useContext(ChatSessionContext).composerQuestionId
}

/**
 * The child conversation opened by the tool call `toolUseId`, and the way to
 * show it — `undefined` for either when the transcript knows no such child
 * (yet), or cannot navigate.
 */
// eslint-disable-next-line react-refresh/only-export-components
export function useChildSessionOf(toolUseId: string | undefined): {
  child?: ChatChildSession
  openSession?: (sessionId: string) => void
} {
  const { childSessions, openSession } = useContext(ChatSessionContext)
  const child = toolUseId ? childSessions?.find((c) => c.toolUseId === toolUseId) : undefined
  return { child, openSession }
}

// ----------------------------------------------------------------------------
// Capabilities of the conversation a transcript belongs to
// ----------------------------------------------------------------------------

/**
 * What the provider behind THIS transcript can do. The default is the full
 * Claude profile: a transcript rendered outside the chat panel (runner, linked
 * discussion, read-only page) belongs to another session than the one the
 * provider atoms describe, and must render exactly as it always has.
 *
 * `ChatPanel` provides the capabilities of the session it shows.
 */
const ChatCapabilitiesContext = createContext<Readonly<ProviderCapabilities>>(CLAUDE_CODE_CAPABILITIES)

export function ChatCapabilitiesProvider({
  capabilities,
  children,
}: {
  capabilities: Readonly<ProviderCapabilities>
  children: ReactNode
}) {
  return <ChatCapabilitiesContext.Provider value={capabilities}>{children}</ChatCapabilitiesContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useChatCapabilities(): Readonly<ProviderCapabilities> {
  return useContext(ChatCapabilitiesContext)
}
