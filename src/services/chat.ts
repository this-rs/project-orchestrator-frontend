import { ApiError, api, buildQuery } from './api'
import type { ModelDefinition } from '@/constants/models'
import type {
  AgentExecution,
  BackgroundTaskInfo,
  CancelTaskResult,
  CancelToolsResult,
  ChatConfig,
  ChatSession,
  CliInstallResult,
  CliVersionStatus,
  CreateSessionRequest,
  CreateSessionResponse,
  EffectiveCapabilities,
  PreviewEffectiveCapabilitiesRequest,
  DetachedSession,
  DetectPathResponse,
  InterruptOutcome,
  InterruptScope,
  LiveActivityResponse,
  PaginatedResponse,
  MessageHistoryResponse,
  MessageSearchResult,
  LastingPermissionRules,
  PermissionConfig,
  SessionInfo,
  SessionTreeNode,
  SessionWithLinks,
  SwitchProviderRequest,
  SwitchProviderResponse,
  SessionUsage,
} from '@/types'
import type { ProviderErrorInfo } from '@/types/provider'
import { EFFORT_LEVELS, type EffortChoice, type EffortLevel } from '@/types/effort'
import { toProviderError } from './providers'
import { normalizeEffectiveCapabilities } from '@/utils/effectiveCapabilities'

interface ListSessionsParams {
  limit?: number
  offset?: number
  project_slug?: string
  /** Filter sessions by workspace */
  workspace_slug?: string
  /** Filter sessions linked to a specific plan */
  plan_id?: string
  /** Filter sessions linked to a specific task */
  task_id?: string
}

interface GetMessagesParams {
  limit?: number
  offset?: number
}

interface SearchMessagesParams {
  q: string
  project_slug?: string
  limit?: number
}

export const chatApi = {
  /** Cached facts only, one authenticated-human attempt; never refreshes a login or opens a session. */
  previewEffectiveCapabilities: async (data: PreviewEffectiveCapabilitiesRequest, beforeSend: (token: string | null) => boolean, signal: AbortSignal): Promise<EffectiveCapabilities | null> =>
    normalizeEffectiveCapabilities(await api.postOnceCurrentToken<unknown>('/chat/effective-capabilities/preview', data, beforeSend, signal)),

  createSession: (data: CreateSessionRequest) =>
    api.post<CreateSessionResponse>('/chat/sessions', data),

  listSessions: (params: ListSessionsParams = {}) =>
    api.get<PaginatedResponse<ChatSession>>(`/chat/sessions${buildQuery(params)}`),

  getSession: (sessionId: string) =>
    api.get<ChatSession>(`/chat/sessions/${sessionId}`),

  /**
   * What every known session is doing right now, read from the backend's
   * in-memory ChatManager (no database, no pagination).
   *
   * The conversation list polls this while it believes something is running,
   * so a working indicator can be *reconciled* rather than merely accumulated
   * from CRUD events: events alone go stale on mount and stay stale forever
   * if the "streaming stopped" one is dropped.
   */
  getLiveActivity: () =>
    api.get<LiveActivityResponse>('/chat/live-activity'),

  deleteSession: (sessionId: string) =>
    api.delete(`/chat/sessions/${sessionId}`),

  renameSession: (sessionId: string, title: string) =>
    api.patch<ChatSession>(`/chat/sessions/${sessionId}`, { title }),

  getMessages: (sessionId: string, params: GetMessagesParams = {}) =>
    api.get<MessageHistoryResponse>(`/chat/sessions/${sessionId}/messages${buildQuery(params)}`),

  searchMessages: (params: SearchMessagesParams) =>
    api.get<MessageSearchResult[]>(`/chat/search${buildQuery(params)}`),

  // Permission config (runtime GET/PUT)
  getPermissionConfig: () =>
    api.get<PermissionConfig>('/chat/config/permissions'),

  updatePermissionConfig: (config: PermissionConfig) =>
    api.put<PermissionConfig>('/chat/config/permissions', config),

  /** The caller's lasting approvals (`always`), optionally of one project. Human route. */
  listPermissionRules: (project?: string) =>
    api.get<LastingPermissionRules>(`/chat/permission-rules${buildQuery({ project })}`),

  /** Revokes one lasting approval: asked again from the next request, in every session. */
  revokePermissionRule: (id: string) =>
    api.delete<void>(`/chat/permission-rules/${encodeURIComponent(id)}`),

  // Full chat config (unified GET/PATCH — includes permissions + env config)
  getChatConfig: () =>
    api.get<ChatConfig>('/chat/config'),

  updateChatConfig: (patch: Partial<ChatConfig>) =>
    api.patch<ChatConfig>('/chat/config', patch),

  /**
   * Live Claude model catalog for the model selector — merges Anthropic's
   * Models API with local curation, cached server-side (stale-while-revalidate).
   * Falls back to a small static list when the backend has no Anthropic API
   * key configured, so this never errors.
   */
  getModelCatalog: () =>
    api.get<ModelDefinition[]>('/chat/models'),

  /**
   * Ask the backend to refresh the Claude catalog now. Answers 202 at once —
   * the fetch runs server-side in the background; re-read `getModelCatalog`
   * a few seconds later.
   */
  refreshModelCatalog: () =>
    api.post<{ started: boolean; refreshing: boolean }>('/chat/models/refresh', {}),

  /**
   * Token usage of a conversation, read by the backend from its stored `result`
   * events (`GET /api/chat/sessions/{id}/usage`): totals, the prompt-cache hit
   * ratio, and turn by turn. A count the provider never reported is absent, not 0.
   */
  getSessionUsage: (sessionId: string) =>
    api.get<SessionUsage>(`/chat/sessions/${sessionId}/usage`),

  /** Get child sessions (detached) of a parent session, with streaming status */
  getSessionChildren: (sessionId: string) =>
    api.get<DetachedSession[]>(`/chat/sessions/${sessionId}/children`),

  /**
   * End the current turn of a session over REST — the transport-independent
   * counterpart of the WebSocket `interrupt` frame.
   *
   * This is the path to use whenever the socket may be down, which is
   * exactly when a user reaches for Stop: `ChatWebSocket.send()` returns
   * `false` on a dead socket and the frame is lost. It is also the only
   * way to stop a session this client holds no socket for — a detached
   * run, a child session, an inline conversation.
   *
   * Read `delivered` on the result: `false` means nothing was stopped, and
   * the caller should clear its "stopping" state instead of waiting for a
   * `result` event that will never arrive.
   */
  interruptSession: (sessionId: string, scope: InterruptScope = 'turn_and_tools', options: { cascade?: boolean } = {}) =>
    api.post<InterruptOutcome>(
      `/chat/sessions/${sessionId}/interrupt`,
      // `cascade` only when asked: the body of a plain interrupt is unchanged.
      options.cascade ? { scope, cascade: true } : { scope },
    ),

  /**
   * Cancel the currently-running tool subprocess(es) of a session WITHOUT
   * ending the LLM turn (plan 28e9afe3). Sends SIGINT to descendants only;
   * the agent receives a tool_result with `is_error:true` and continues.
   *
   * Distinct from `interruptSession` which terminates the entire turn.
   *
   * Returns 200 with `CancelToolsResult { cli_pid, killed_pids, capped }`.
   * `capped:true` means the per-session rate limit (10/60s) was hit; the
   * caller should display a "slow down" toast and retry later.
   */
  cancelTools: (sessionId: string, beforeSend: (token: string | null) => boolean, signal?: AbortSignal) =>
    api.postOnceCurrentToken<CancelToolsResult>(`/chat/sessions/${sessionId}/cancel-tools`, {}, beforeSend, signal),

  /**
   * Snapshot the background subprocesses currently tracked for a session
   * (T6 of plan 754a1379 — backend). The frontend hits this on WS
   * connect/reconnect to re-hydrate the toolbar pill before the next
   * `ChatEvent::active_tasks_update` lands.
   *
   * Returns 200 with `{ tasks: BackgroundTaskInfo[] }`. Empty array is
   * legitimate (no background subprocesses tracked, or session is
   * unknown locally — the backend treats both the same).
   */
  getBackgroundTasks: (sessionId: string) =>
    api.get<{ tasks: BackgroundTaskInfo[] }>(
      `/chat/sessions/${sessionId}/background-tasks`,
    ),

  /**
   * Cancel a single tracked background task by `tool_use_id`
   * (T7+T8 of plan 754a1379 — backend). The granular companion to
   * `cancelTools` — targets one Monitor / Bash bg instead of nuking
   * every descendant.
   *
   * Returns 200 with `CancelTaskResult { task_id, killed_pids,
   * capped }`. **In V1 `killed_pids` is always empty** — the backend
   * cancel path is map-side only (entry marked for removal +
   * broadcast); the underlying subprocess keeps running until the
   * global Stop is hit or the session ends. Cf backend gotcha note
   * 33f7431e.
   *
   * `capped: true` means the per-session rate limit (30/5min) was
   * hit; the caller should display a "slow down" toast.
   */
  cancelTask: (sessionId: string, taskId: string, beforeSend: (token: string | null) => boolean) =>
    api.postOnceCurrentToken<CancelTaskResult>(
      `/chat/sessions/${sessionId}/cancel-task/${encodeURIComponent(taskId)}`,
      {},
      beforeSend,
    ),

  // PATH detection
  detectPath: () =>
    api.get<DetectPathResponse>('/chat/detect-path'),

  // CLI version management
  getCliStatus: () =>
    api.get<CliVersionStatus>('/chat/cli/status'),

  installCli: (version?: string) =>
    api.post<CliInstallResult>('/chat/cli/install', { version: version ?? null }),

  /** Get the hierarchical session tree starting from a root session */
  getSessionTree: (sessionId: string) =>
    api.get<SessionTreeNode[]>(`/chat/sessions/${sessionId}/tree`),

  /** Get all sessions associated with a plan run */
  getRunSessions: (runId: string) =>
    api.get<SessionInfo[]>(`/chat/runs/${runId}/sessions`),

  /** Get agent execution records for a plan run */
  getAgentExecutions: (runId: string) =>
    api.get<AgentExecution[]>(`/runs/${runId}/agent-executions`),

  // ── Chat ↔ Plan/Task/RFC Linking ──

  /** Get all chat sessions linked to a plan (runner + manual + transitive) */
  getPlanSessions: (planId: string) =>
    api.get<SessionWithLinks[]>(`/plans/${planId}/sessions`),

  /** Get all chat sessions linked to a task */
  getTaskSessions: (taskId: string) =>
    api.get<SessionWithLinks[]>(`/tasks/${taskId}/sessions`),

  /** Create an ASSOCIATED_WITH relation between a session and a Plan or Task */
  associateSession: (sessionId: string, entityType: 'Plan' | 'Task', entityId: string, source: string = 'manual') =>
    api.post(`/chat/sessions/${sessionId}/associate`, { entity_type: entityType, entity_id: entityId, source }),
}

/** One (provider, model) a conversation may be routed to. */
export interface RoutingPoolEntry {
  provider: string
  model: string
}

/**
 * A change of routing asked on an EXISTING conversation from the routing menu:
 * Auto ("hand it back to PO"), or the models ticked (one = strict, several = mixed,
 * all on the session's provider).
 */
export type ConversationRoutingChange = { auto: true } | { auto: false; routing_pool: RoutingPoolEntry[] }

/** Why the server refused a routing change (`PUT /chat/sessions/{id}/routing`). */
export type ConversationRoutingRefusal = 'invalid_routing_pool' | 'routing_pool_other_provider' | 'not_found' | 'forbidden' | 'failed'

/**
 * `PUT /api/chat/sessions/{id}/routing`: changes how THIS conversation is routed from
 * its next turn on, and answers the session as the server now holds it (routing_mode,
 * routing_pool, routed_by, model). Never touches the global or project settings.
 */
export function changeConversationRouting(sessionId: string, change: ConversationRoutingChange): Promise<ChatSession> {
  return api.put<ChatSession>(`/chat/sessions/${sessionId}/routing`, change)
}

/** The typed reason of a refused routing change, read from what the call threw. */
export function conversationRoutingRefusal(err: unknown): ConversationRoutingRefusal {
  if (!(err instanceof ApiError)) return 'failed'
  if (err.status === 404) return 'not_found'
  if (err.status === 401 || err.status === 403) return 'forbidden'
  try {
    const code = (JSON.parse(err.message) as { code?: unknown }).code
    if (code === 'invalid_routing_pool' || code === 'routing_pool_other_provider') return code
  } catch {
    // Not the typed body: the generic refusal.
  }
  return 'failed'
}

/**
 * `PUT /api/chat/sessions/{id}/effort`: how hard the model thinks in THIS conversation, from
 * its next turn on (never the running one). `null` = back to the model's default.
 */
export function changeConversationEffort(sessionId: string, effort: EffortChoice | null): Promise<ChatSession> {
  return api.put<ChatSession>(`/chat/sessions/${sessionId}/effort`, { effort })
}

/** Why an effort was refused. `supported`: the levels the server says the model has, when it says. */
export type EffortRefusal =
  | { kind: 'not_supported'; supported: EffortLevel[] | null }
  | { kind: 'not_found' | 'forbidden' | 'failed' }

/** The server's typed `effort_not_supported`, from this route or from the creation of a conversation. */
export function effortNotSupported(err: unknown): Extract<EffortRefusal, { kind: 'not_supported' }> | null {
  if (!(err instanceof ApiError)) return null
  try {
    const body = JSON.parse(err.message) as { code?: unknown; supported?: unknown }
    if (body.code !== 'effort_not_supported') return null
    const listed = body.supported
    return { kind: 'not_supported', supported: Array.isArray(listed) ? EFFORT_LEVELS.filter((l) => listed.includes(l)) : null }
  } catch {
    return null
  }
}

export function effortRefusal(err: unknown): EffortRefusal {
  const typed = effortNotSupported(err)
  if (typed) return typed
  if (!(err instanceof ApiError)) return { kind: 'failed' }
  if (err.status === 404) return { kind: 'not_found' }
  if (err.status === 401 || err.status === 403) return { kind: 'forbidden' }
  return { kind: 'failed' }
}

/**
 * `POST /api/chat/sessions/{id}/switch-provider`: continue THIS conversation on another
 * provider, in place: the SAME session is retargeted, its history relayed to the new
 * model as text (bounded to a fraction of its context window, the oldest turns possibly
 * left out), then `message` is sent on it. A refusal leaves the session untouched.
 */
export function switchConversationProvider(sessionId: string, body: SwitchProviderRequest): Promise<SwitchProviderResponse> {
  return api.post<SwitchProviderResponse>(`/chat/sessions/${sessionId}/switch-provider`, body)
}

/** Why a provider switch was refused: a typed provider failure (consent, endpoint guard…), or one of the route's own refusals. */
export type SwitchProviderRefusal =
  | { kind: 'provider'; info: ProviderErrorInfo }
  | { kind: 'forbidden' | 'not_found' | 'empty_message' | 'same_provider' | 'failed' }

/** The typed reason of a refused switch, read from what the call threw. Never invents a code. */
export function switchProviderRefusal(err: unknown): SwitchProviderRefusal {
  const info = toProviderError(err)
  if (info) return { kind: 'provider', info }
  if (!(err instanceof ApiError)) return { kind: 'failed' }
  if (err.status === 404) return { kind: 'not_found' }
  if (err.status === 401 || err.status === 403) return { kind: 'forbidden' }
  if (err.status === 400) {
    // The route's own refusals are plain sentences (`{"error": "..."}`): told apart by their wording.
    let text = err.message
    try {
      const body = JSON.parse(err.message) as { error?: unknown }
      if (typeof body.error === 'string') text = body.error
    } catch {
      // Not JSON: the raw text.
    }
    if (/message is needed/i.test(text)) return { kind: 'empty_message' }
    if (/already on/i.test(text)) return { kind: 'same_provider' }
  }
  return { kind: 'failed' }
}
