import { atom, type Getter } from 'jotai'
import { atomWithStorage, createJSONStorage } from 'jotai/utils'
import { ApiError } from '@/services/api'
import { providersApi } from '@/services/providers'
import {
  CLAUDE_CODE_PROVIDER_ID,
  capabilitiesFallback,
  capabilitiesFor,
  isClaudeCodeProvider,
  MINIMAL_CAPABILITIES,
  normalizeCapabilities,
  toToolPolicyMode,
  type ProviderCapabilities,
  type ProviderErrorInfo,
  type ProviderId,
  type ProviderInstance,
  type ProviderRef,
  type RoutedBy,
  type ProvidersResponse,
  type ToolPolicy,
} from '@/types/provider'
import { routingApi } from '@/services/routing'
import { conversationModeOfServer, type ConversationRoutingMode, type LearningStage, type RoutingSettingsResponse } from '@/types/routing'
import { pickModelResolver } from '@/constants/providers'
import { distinctModels, modeOf, type RoutingPick } from '@/utils/routingSelection'
import { chatDraftWorkspaceAtom, newConversationDraftKey, chatPermissionConfigAtom, chatSelectedProjectAtom, chatSessionIdAtom, chatSessionModelAtom } from './chat'
import type { EffectiveCapabilities, ImageDiagnostic, PreviewEffectiveCapabilitiesRequest } from '@/types/chat'
import { authModeAtom, authModeConfirmedAtom, authTokenAtom, currentUserAtom } from './auth'
import { isHumanPreviewToken } from '@/utils/effectiveCapabilities'
import { imagesLimitation, withEffectiveImages } from '@/constants/engine'

/**
 * - `idle` — never asked.
 * - `loading` — first fetch in flight.
 * - `ready` — the list is in `providersAtom`.
 * - `unsupported` — the backend has no provider routes (404): one provider, Claude Code.
 * - `error` — the fetch failed for another reason; the previous list (if any) stays.
 */
export type ProvidersLoadState = 'idle' | 'loading' | 'ready' | 'unsupported' | 'error'

/** Provider instances of this server. `null` until loaded, and forever on a pre-provider backend. */
export const providersAtom = atom<ProvidersResponse | null>(null)
export const providersLoadStateAtom = atom<ProvidersLoadState>('idle')

/** The request in flight, and which project it asked about. */
let inFlight: { key: string; generation: number; promise: Promise<void> } | null = null
let fetchGeneration = 0

/**
 * Load the instances. Safe to call repeatedly (overlapping calls for the same
 * project share one request); never throws. A 404/405 means the backend
 * predates providers.
 *
 * A call for ANOTHER project while one is in flight starts its own request and
 * the older answer is dropped: `allowed_for_project` is about one project, and
 * the list on screen must be the one of the project now selected.
 */
export function fetchProviders(
  set: (value: ProvidersResponse | null) => void,
  setState: (state: ProvidersLoadState) => void,
  params: { project_slug?: string } = {},
): Promise<void> {
  const key = params.project_slug ?? ''
  if (inFlight && inFlight.key === key) return inFlight.promise
  const generation = ++fetchGeneration
  const current = () => generation === fetchGeneration
  setState('loading')
  const promise = providersApi
    .list(params)
    .then((res) => {
      if (!current()) return
      if (res && Array.isArray(res.providers)) {
        set(res)
        setState('ready')
      } else {
        // A 200 with another shape is not a provider list.
        setState('unsupported')
      }
    })
    .catch((err: unknown) => {
      if (!current()) return
      if (err instanceof ApiError && (err.status === 404 || err.status === 405)) {
        set(null)
        setState('unsupported')
      } else {
        setState('error')
      }
    })
    .finally(() => {
      if (inFlight?.generation === generation) inFlight = null
    })
  inFlight = { key, generation, promise }
  return promise
}

/**
 * Why the last attempt to OPEN a conversation failed (`POST /chat/sessions`).
 * `info` is the typed provider error when the server sent one; `text` and
 * `attachments` are the message that did not leave, so nothing typed is lost.
 */
export interface ChatSessionOpenError {
  info: ProviderErrorInfo | null
  /** Human sentence, for when `info` is absent or carries no message. */
  message: string
  /** The message that was not sent. */
  text: string
  /** Document ids that were attached to it. */
  attachments: string[]
}

// The opening may fail after the user has moved to another workspace. Keep
// its error and unsent attachment ids with the draft that initiated it.
const chatSessionOpenErrorsAtom = atom<Record<string, ChatSessionOpenError>>({})

export const setChatSessionOpenErrorByKeyAtom = atom(
  null,
  (get, set, { key, error }: { key: string; error: ChatSessionOpenError | null }) => {
    const errors = { ...get(chatSessionOpenErrorsAtom) }
    if (error) errors[key] = error
    else delete errors[key]
    set(chatSessionOpenErrorsAtom, errors)
  },
)

export const clearChatSessionOpenErrorsAtom = atom(null, (_get, set) => set(chatSessionOpenErrorsAtom, {}))

export const chatSessionOpenErrorAtom = atom(
  (get) => get(chatSessionIdAtom) ? null : get(chatSessionOpenErrorsAtom)[newConversationDraftKey(get(chatDraftWorkspaceAtom))] ?? null,
  (get, set, error: ChatSessionOpenError | null) => {
    // A session has its own UI; it must not dismiss a new draft's failure.
    if (get(chatSessionIdAtom)) return
    set(setChatSessionOpenErrorByKeyAtom, { key: newConversationDraftKey(get(chatDraftWorkspaceAtom)), error })
  },
)

/**
 * Provider of the CURRENT session, as its last `system_init` (or its session
 * record) said. `null` = not said: a session created before providers existed,
 * i.e. Claude Code.
 */
export const chatSessionProviderAtom = atom<ProviderRef | null>(null)

/**
 * Capabilities carried by the LAST `system_init` of the current session
 * (a resume may change them after a provider update). `null` = none carried.
 */
export const chatSessionCapabilitiesSnapshotAtom = atom<Partial<ProviderCapabilities> | null>(null)

/** Image evidence belongs to the same snapshot as its gate, never to a lower catalogue layer. */
function snapshotImageEvidence(snapshot: Partial<ProviderCapabilities> | null): Partial<ProviderCapabilities> | null {
  return snapshot?.images === undefined ? snapshot : { ...snapshot, images_source: snapshot.images_source ?? 'unknown' }
}

/**
 * What the next turn of the current session can really carry, given its routing (F-R4,
 * `ChatSession.effective_capabilities`): the snapshot above is the OPENING model's, this follows
 * the candidates PO may route the turn to. Keyed by session so a previous conversation's fact
 * never leaks into this one.
 */
export const chatSessionEffectiveCapabilitiesStateAtom = atom<{ sessionId: string; capabilities: EffectiveCapabilities | null } | null>(null)

/** The effective capabilities of the CURRENT session; `null` = nothing said (the snapshot alone decides). */
export const chatSessionEffectiveCapabilitiesAtom = atom<EffectiveCapabilities | null>((get) => {
  const state = get(chatSessionEffectiveCapabilitiesStateAtom)
  return state && state.sessionId === get(chatSessionIdAtom) ? state.capabilities : null
})

/**
 * Engine of the current session and what it cannot do (`system_init.engine`,
 * `degraded_features`, as the backend emits them).
 * Empty = nothing said: no banner.
 */
export interface ChatSessionEngine {
  engine: string | null
  degraded: string[]
}
export const chatSessionEngineAtom = atom<ChatSessionEngine>({ engine: null, degraded: [] })

/**
 * The engine's list of what the session cannot do, as the capability banner must read it (F-R4):
 * when PO routes, `images` follows the routing candidates, not the opening model —
 * `withEffectiveImages`. Same shape as `chatSessionEngineAtom`.
 */
const chatSessionBannerImageFactsAtom = atom((get) => {
  const diagnostic = get(chatSessionImageDiagnosticAtom)
  return withEffectiveImages(
    get(chatSessionEngineAtom).degraded,
    { ...snapshotImageEvidence(get(chatSessionCapabilitiesSnapshotAtom)), ...diagnostic.evidence },
    diagnostic.effective ? { images: diagnostic.effective } : null,
    get(chatSessionProviderAtom)?.kind,
  )
})

export const chatSessionEngineFactsAtom = atom<ChatSessionEngine>((get) => {
  const engine = get(chatSessionEngineAtom)
  const facts = get(chatSessionBannerImageFactsAtom)
  return facts.degraded === engine.degraded ? engine : { ...engine, degraded: [...facts.degraded] }
})

/** The declared capabilities the capability banner reads, `images` adjusted as above. */
export const chatSessionDeclaredFactsAtom = atom<Partial<ProviderCapabilities> | null>(
  (get) => get(chatSessionBannerImageFactsAtom).declared as Partial<ProviderCapabilities> | null,
)

/** Neutral tool policy of the current session, from `system_init.tool_policy`. */
export const chatSessionToolPolicyAtom = atom<ToolPolicy | null>(null)

/**
 * Provider picked for the NEXT new conversation. `null` = let the server
 * resolve its default. Remembered across reloads: it is the user's last choice.
 */
const SELECTED_PROVIDER_KEY = 'chat-selected-provider'

/** localStorage that never throws (private window, blocked site data): the pick is then just not remembered. */
const safeLocalStorage = (): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> => ({
  getItem: (key) => {
    try {
      return localStorage.getItem(key)
    } catch {
      return null
    }
  },
  setItem: (key, value) => {
    try {
      localStorage.setItem(key, value)
    } catch {
      /* not remembered */
    }
  },
  removeItem: (key) => {
    try {
      localStorage.removeItem(key)
    } catch {
      /* nothing to forget */
    }
  },
})
const selectedProviderStorage = createJSONStorage<ProviderId | null>(safeLocalStorage)

export const chatSelectedProviderAtom = atomWithStorage<ProviderId | null>(SELECTED_PROVIDER_KEY, null, selectedProviderStorage, {
  getOnInit: true,
})

function findInstance(list: ProvidersResponse | null, id: ProviderId | null): ProviderInstance | null {
  if (id === null) return null
  return list?.providers.find((p) => p.id === id) ?? null
}

/**
 * The stored pick, when it can still be used: listed by the server, and not an
 * instance whose program is missing (`cli_not_found`: Claude Code without its
 * CLI) — a pick that can never open. Any other failure (unreachable, signed out…)
 * keeps the pick: the opening then says what is wrong with THAT instance. No list
 * yet: the pick stands.
 */
export function usablePickedProvider(list: ProvidersResponse | null, picked: ProviderId | null): ProviderId | null {
  if (!picked) return null
  if (!list) return picked
  const instance = findInstance(list, picked)
  return instance && instance.health?.error?.code !== 'cli_not_found' ? picked : null
}

// ----------------------------------------------------------------------------
// Routing mode (primary / mixed / full)
// ----------------------------------------------------------------------------

/**
 * - `loading` / `ready` — the usual.
 * - `unsupported` — the backend has no routing routes (404): mode `primary`.
 * - `error` — the fetch failed: mode `primary` too (the identity behaviour), retried on the next load.
 */
export interface RoutingSettingsEntry {
  state: 'idle' | 'loading' | 'ready' | 'unsupported' | 'error'
  settings: RoutingSettingsResponse | null
}

const IDLE_ROUTING: RoutingSettingsEntry = { state: 'idle', settings: null }

const routingSettingsFamily = new Map<string, ReturnType<typeof atom<RoutingSettingsEntry>>>()

/**
 * Effective routing settings, cached per project slug (`''` = the global ones).
 * A family: one atom per key, created on first use and kept.
 */
export function routingSettingsAtom(slug: string | null | undefined) {
  const key = slug ?? ''
  let a = routingSettingsFamily.get(key)
  if (!a) {
    a = atom<RoutingSettingsEntry>(IDLE_ROUTING)
    routingSettingsFamily.set(key, a)
  }
  return a
}

/** Requests in flight, per key: overlapping loads share one request. */
const routingInFlight = new Map<string, Promise<void>>()

/**
 * Load the effective routing settings of a project (global ones without a
 * slug) into `routingSettingsAtom(slug)`. Never throws. `force` re-reads an
 * already loaded entry (after the settings page saved).
 */
export const loadRoutingSettingsAtom = atom(null, (get, set, params: { slug?: string | null; force?: boolean }) => {
  const key = params.slug ?? ''
  const target = routingSettingsAtom(key)
  const entry = get(target)
  if (!params.force && (entry.state === 'ready' || entry.state === 'unsupported')) return Promise.resolve()
  const running = routingInFlight.get(key)
  if (running) return running
  set(target, { state: 'loading', settings: entry.settings })
  const promise = (key ? routingApi.getProject(key) : routingApi.get())
    .then((settings) => {
      set(target, { state: 'ready', settings })
    })
    .catch((err: unknown) => {
      const status = err instanceof ApiError ? err.status : null
      set(target, { state: status === 404 || status === 405 ? 'unsupported' : 'error', settings: null })
    })
    .finally(() => {
      routingInFlight.delete(key)
    })
  routingInFlight.set(key, promise)
  return promise
})

/** Project the conversation being composed is about (`''` = none: the global settings apply). */
export const chatRoutingSlugAtom = atom<string>((get) => get(chatSelectedProjectAtom)?.slug ?? '')

/** Settings in force for that project, `null` until loaded / without routing routes. */
export const chatRoutingSettingsAtom = atom<RoutingSettingsResponse | null>((get) => get(routingSettingsAtom(get(chatRoutingSlugAtom))).settings)

/**
 * What the NEXT conversation was given in the menu: the Auto switch (`null` = not
 * touched, the settings decide) and the (provider, model) picks. They belong to
 * the draft only: they go out with the first message and are reset, so one chat
 * never changes another.
 */
export const chatDraftAutoAtom = atom<boolean | null>(null)
export const chatDraftSelectionAtom = atom<RoutingPick[]>([])

/** The routing mode the draft stands for - read from the two above, never stored. `null` = the settings decide. */
export const chatDraftRoutingModeAtom = atom<ConversationRoutingMode | null>((get) =>
  modeOf(get(chatDraftAutoAtom), get(chatDraftSelectionAtom), pickModelResolver(get(providersAtom))),
)

/**
 * Mode of THIS conversation. Once it exists: what its record says (or what this
 * chat was switched to), never the settings - they may have changed since; a
 * record that names no mode reads `full` when PO chose its model, else `primary`.
 * Before the first message: the draft's own choice, else the settings' (what
 * the server will apply to it).
 */
export const chatRoutingModeAtom = atom<ConversationRoutingMode>((get) => {
  if (get(chatSessionIdAtom)) {
    const record = get(chatSessionRoutingAtom)
    return record?.routing_mode ?? (record?.routed_by === 'auto' ? 'full' : 'primary')
  }
  // A server default model of `auto` opens every untouched conversation in Auto (the backend
  // reads it as `routing_mode: full`), whatever the settings' mode says.
  return get(chatDraftRoutingModeAtom) ?? conversationModeOfServer(get(chatRoutingSettingsAtom)?.mode, get(chatPermissionConfigAtom)?.default_model)
})

/**
 * True once the user chose a provider/model for the NEXT conversation through
 * the "Advanced" path. In `full` nothing is sent unless this is set; in `mixed` the
 * pool goes out (its pilot only as the server's fallback); in `primary` the picker is
 * the way and this is irrelevant.
 */
export const chatForcedTargetAtom = atom<boolean>(false)

/**
 * A stored pick that can no longer be used (see `usablePickedProvider`) is dropped
 * with what it carried — its model and its ticks in the draft — so the chip and the
 * request agree: never a model id of one instance sent without its instance.
 * A new conversation only: an open session keeps its provider.
 */
export const dropStalePickAtom = atom(null, (get, set) => {
  if (get(chatSessionIdAtom)) return
  const list = get(providersAtom)
  const stored = get(chatSelectedProviderAtom)
  if (!list || !stored || usablePickedProvider(list, stored)) return
  set(chatSelectedProviderAtom, null)
  set(chatSessionModelAtom, null)
  const rest = get(chatDraftSelectionAtom).filter((p) => p.provider !== stored)
  set(chatDraftSelectionAtom, rest)
  if (rest.length === 0) set(chatForcedTargetAtom, false)
  set(chatOneOffProviderPickAtom, false)
})

/**
 * The pick was made for ONE opening (a candidate of `provider_not_chosen`), not
 * in the menu: once that conversation opens, it is not remembered for the next.
 * Stored next to the pick it covers, so a reload does not turn the candidate into
 * a permanent choice: the next opening, a dismissed card or a new conversation
 * still clear both.
 */
export const chatOneOffProviderPickAtom = atomWithStorage<boolean>(
  'chat-selected-provider-one-off',
  false,
  createJSONStorage<boolean>(safeLocalStorage),
  { getOnInit: true },
)

/**
 * The opening a one-off candidate pick was for is over without opening (card
 * dismissed, new conversation): the pick goes with it, and the draft is back to
 * the settings. A pick made in the menu meanwhile already cleared the flag.
 */
export const clearOneOffProviderPickAtom = atom(null, (get, set) => {
  if (!get(chatOneOffProviderPickAtom)) return
  set(chatOneOffProviderPickAtom, false)
  set(chatSelectedProviderAtom, null)
  set(chatForcedTargetAtom, false)
  set(chatDraftAutoAtom, null)
  set(chatDraftSelectionAtom, [])
  if (!get(chatSessionIdAtom)) set(chatSessionModelAtom, null)
})

/** How the CURRENT session was routed, from its record. `null` = not said. */
export interface ChatSessionRouting {
  routed_by: RoutedBy | null
  route_reason: string | null
  routing_mode: ConversationRoutingMode | null
  /** The models ticked for this conversation, when its record names them. */
  routing_pool?: { provider: string; model: string }[] | null
  /**
   * The user chose this conversation's routing (Auto or models ticked in the menu): its record
   * names its mode, or the menu changed it. Absent = the mode is the settings' of the moment.
   */
  chosen?: boolean
}
export const chatSessionRoutingAtom = atom<ChatSessionRouting | null>(null)

/** The routing part of a session record, `null` when it says nothing about routing. */
export function sessionRoutingOf(session: {
  routed_by?: RoutedBy | null
  route_reason?: string | null
  routing_mode?: ConversationRoutingMode | null
  routing_pool?: { provider: string; model: string }[] | null
}): ChatSessionRouting | null {
  const { routed_by = null, route_reason = null, routing_mode = null, routing_pool } = session
  if (!routed_by && !route_reason && !routing_mode) return null
  // The server stores a mode on the record only when the conversation asked for one.
  const chosen = routing_mode ? { chosen: true } : {}
  return routing_pool && routing_pool.length > 0 ? { routed_by, route_reason, routing_mode, routing_pool, ...chosen } : { routed_by, route_reason, routing_mode, ...chosen }
}

/**
 * The learning stage THIS conversation's decisions are taken at (decision R-S1, as the server
 * applies it): Auto, or two models ticked or more, chosen by the user on the conversation is
 * the `auto` stage for it, whatever the settings say; otherwise the settings' stage.
 */
export function conversationStage(routing: ChatSessionRouting | null, settingsStage: LearningStage | null): LearningStage | null {
  const routes = routing?.chosen === true && (routing.routing_mode === 'full' || (routing.routing_pool?.length ?? 0) > 1)
  return routes ? 'auto' : settingsStage
}

/**
 * Provider the composer's capabilities and menus are about: the session's, or
 * — before any session exists — the picked one, then the server default, then
 * Claude Code. A PROFILE to reason with, not a claim about who answers: see
 * `chatEffectiveProviderIdAtom` for that.
 *
 * `null` when the server SAID there is no default (`default_provider: null`,
 * backend #722: Claude Code's CLI is absent and nothing else is configured or
 * several instances could answer) and nothing is picked: the user must choose
 * a provider, and Claude Code is never assumed. Only a list that says nothing
 * about a default (an older backend) still means Claude Code.
 */
export const chatTargetProviderIdAtom = atom<ProviderId | null>((get) => {
  const ofSession = get(chatSessionProviderAtom)
  if (ofSession) return ofSession.id
  if (get(chatSessionIdAtom)) return CLAUDE_CODE_PROVIDER_ID
  const list = get(providersAtom)
  const picked = usablePickedProvider(list, get(chatSelectedProviderAtom))
  if (picked) return picked
  if (list?.default === null && get(providersLoadStateAtom) !== 'unsupported') return null
  return list?.default?.provider ?? CLAUDE_CODE_PROVIDER_ID
})

/**
 * Id of the provider the composer is talking to — `null` when nobody is yet.
 * In `full`, before a session exists and unless the user forced a target, PO
 * has not chosen: the badge must not claim a provider.
 */
export const chatEffectiveProviderIdAtom = atom<ProviderId | null>((get) => {
  if (!get(chatSessionProviderAtom) && !get(chatSessionIdAtom) && get(chatRoutingModeAtom) === 'full' && !get(chatForcedTargetAtom)) {
    return null
  }
  return get(chatTargetProviderIdAtom)
})

/** The instance behind `chatTargetProviderIdAtom`, when the list knows it. */
export const chatEffectiveProviderAtom = atom<ProviderInstance | null>((get) =>
  findInstance(get(providersAtom), get(chatTargetProviderIdAtom)),
)

/**
 * What the current conversation can do.
 *
 * Order: the last `system_init` snapshot → the (instance, model) entry of the
 * provider list → the fallback profile, which is the FULL Claude profile for a
 * Claude/legacy session and the minimal one for an unknown third-party instance.
 */
const chatSessionResolvedCapabilitiesAtom = atom<ProviderCapabilities>((get) => {
  const id = get(chatTargetProviderIdAtom)
  const ref = get(chatSessionProviderAtom)
  const instance = get(chatEffectiveProviderAtom)
  const base = instance
    ? capabilitiesFor(instance, get(chatSessionModelAtom) ?? instance.default_model)
    : normalizeCapabilities(null, id === null ? MINIMAL_CAPABILITIES : capabilitiesFallback(id, ref?.kind))
  const snapshot = get(chatSessionCapabilitiesSnapshotAtom)
  const inherited = snapshot ? normalizeCapabilities(snapshot, base) : base
  // A remembered picker profile is not the implicit opening's provider. Before a session,
  // images follow the actual named pair or resolved server default, not that display profile.
  const draftImages = get(chatSessionIdAtom) ? null : draftImageEvidence(get)
  return draftImages ? { ...inherited, ...draftImages } : inherited
})

export const chatSessionCapabilitiesAtom = atom<ProviderCapabilities>((get) => {
  const instance = get(chatEffectiveProviderAtom)
  const snapshot = get(chatSessionCapabilitiesSnapshotAtom)
  const merged = get(chatSessionResolvedCapabilitiesAtom)
  // `images: true` is the fallback of a LEGACY Claude Code session (it takes
  // attachments today). On the agent engine Claude Code takes none in v1: when
  // that engine is known and nobody declared `images`, the fallback must not
  // offer attachments that would be dropped.
  const model = get(chatSessionModelAtom) ?? instance?.default_model
  const declared =
    snapshot?.images !== undefined ||
    instance?.capabilities?.images !== undefined ||
    instance?.models.find((m) => m.id === model)?.capabilities?.images !== undefined
  // Routing only widens the winning snapshot/model/instance layer. A negative lower
  // catalogue layer or routing pool must never take away a positive session snapshot.
  const effective = get(chatComposerEffectiveCapabilitiesAtom)?.images
  if (effective?.value && (effective.source === 'routing_pool' || !get(chatSessionIdAtom))) return { ...merged, images: true }
  if (!declared && merged.images && get(chatSessionEngineAtom).engine === 'agent') return { ...merged, images: false }
  return merged
})

/** One resolution of instance → model → snapshot, before the existing gate widens it.
 * Consumers pass this explicitly to pair-agnostic banner/popover components.
 */
export const chatSessionImageDiagnosticAtom = atom<ImageDiagnostic>((get) => {
  const resolved = get(chatSessionResolvedCapabilitiesAtom)
  const effective = get(chatComposerEffectiveCapabilitiesAtom)?.images
  return {
    evidence: { images: resolved.images, images_source: resolved.images_source },
    ...(effective ? {
      effective: {
        value: effective.value,
        source: effective.source,
        cause: effective.cause,
        ...(effective.unavailable_reasons ? { unavailable_reasons: [...new Set(effective.unavailable_reasons)] } : {}),
      },
    } : {}),
  }
})

/** The shared evidence-based image diagnostic; the boolean gate is unchanged. */
export type { ImagesCause } from '@/constants/engine'
export const chatSessionImagesCauseAtom = atom((get) => {
  if (get(chatSessionCapabilitiesAtom).images) return null
  const diagnostic = get(chatSessionImageDiagnosticAtom)
  if (!get(chatSessionIdAtom) && !diagnostic.effective && get(chatRoutingModeAtom) !== 'primary') return 'routing_unprobed'
  return imagesLimitation(
    diagnostic.evidence,
    diagnostic.effective ? { images: diagnostic.effective } : null,
    get(chatSessionProviderAtom)?.kind ?? get(chatEffectiveProviderAtom)?.kind,
    get(chatSessionEngineAtom).degraded.includes('images'),
  ) ?? 'unprobed'
})

/** The first opening and its prospective read MUST project the same menu choices. */
export function draftOpeningChoice(get: Getter, slug: string) {
  const chosenMode = get(chatDraftRoutingModeAtom)
  const settings = get(routingSettingsAtom(slug)).settings
  const mode = chosenMode ?? conversationModeOfServer(settings?.mode, get(chatPermissionConfigAtom)?.default_model)
  const explicit = chosenMode ? chosenMode !== 'full' : settings ? get(chatForcedTargetAtom) : mode === 'primary'
  const resolve = pickModelResolver(get(providersAtom))
  const pool = chosenMode === 'mixed'
    ? distinctModels(get(chatDraftSelectionAtom), resolve).map((pick) => ({ provider: pick.provider, model: resolve(pick) }))
    : null
  const picked = usablePickedProvider(get(providersAtom), get(chatSelectedProviderAtom))
  const provider = explicit && picked && get(providersLoadStateAtom) !== 'unsupported' && get(providersAtom)?.providers.some((p) => p.id === picked) ? picked : undefined
  return { chosenMode, mode, explicit, pool, provider }
}

/** The pair an opening names, or the default the SERVER actually resolved. An old display
 * pick never stands in for an omitted provider/model; missing resolution stays unknown. */
export const chatDraftOpeningPairAtom = atom((get) => {
  const choice = draftOpeningChoice(get, get(chatRoutingSlugAtom))
  const resolved = get(providersAtom)?.default
  const provider = choice.provider ?? resolved?.provider
  const selectedModel = choice.explicit ? get(chatSessionModelAtom) : null
  const rawModel = selectedModel ?? (choice.provider ? get(chatDefaultModelAtom) : resolved?.model ?? resolved?.alias)
  if (!provider || !rawModel || rawModel === 'auto') return null
  return { provider, model: pickModelResolver(get(providersAtom))({ provider, model: rawModel }), explicitModel: !!selectedModel && selectedModel !== 'auto' }
})

function draftImageEvidence(get: Getter): Pick<ProviderCapabilities, 'images' | 'images_source'> | null {
  const pair = get(chatDraftOpeningPairAtom)
  if (pair) {
    const instance = findInstance(get(providersAtom), pair.provider)
    const caps = instance ? capabilitiesFor(instance, pair.model) : normalizeCapabilities(null, capabilitiesFallback(pair.provider))
    return { images: caps.images, images_source: caps.images_source }
  }
  // With an untouched routed draft, no default resolution means no image fact. Preserve the
  // legacy non-routing fallback, but never borrow a remembered third-party vision pick.
  const choice = draftOpeningChoice(get, get(chatRoutingSlugAtom))
  return !choice.explicit ? { images: false, images_source: 'unknown' } : null
}

export interface DraftPreviewScope {
  request: PreviewEffectiveCapabilitiesRequest
  workspace: string | null
  userId: string
}

/** A memoized identity by reference: changing ANY draft/auth dependency invalidates old facts
 * synchronously, before React's effect cleanup. No token is copied into a cache key or payload. */
export const chatDraftPreviewScopeAtom = atom<DraftPreviewScope | null>((get) => {
  if (get(chatSessionIdAtom) || get(authModeAtom) !== 'required' || !get(authModeConfirmedAtom)) return null
  const userId = get(currentUserAtom)?.id
  if (!userId || !isHumanPreviewToken(get(authTokenAtom), userId)) return null
  const slug = get(chatRoutingSlugAtom)
  const choice = draftOpeningChoice(get, slug)
  const pair = get(chatDraftOpeningPairAtom)
  if (!pair) return null
  return {
    workspace: get(chatDraftWorkspaceAtom), userId,
    request: {
      ...(slug ? { project_slug: slug } : {}), provider_id: pair.provider, model: pair.model,
      explicit_model: pair.explicitModel,
      provider_imposed: choice.provider !== undefined,
      // Inherited full/shadow or advisory is not an explicit Auto choice. The server alone
      // normalizes an implicit default_model:auto, exactly as for createSession.
      ...(choice.chosenMode ? { routing_mode: choice.chosenMode } : {}),
      ...(choice.pool && choice.pool.length > 1 ? { routing_pool: choice.pool } : {}),
    },
  }
})

export const chatDraftEffectiveCapabilitiesStateAtom = atom<{ scope: DraftPreviewScope; capabilities: EffectiveCapabilities | null } | null>(null)

/** Existing sessions always win. Draft results belong to ONE exact live draft/auth scope. */
export const chatComposerEffectiveCapabilitiesAtom = atom<EffectiveCapabilities | null>((get) => {
  if (get(chatSessionIdAtom)) return get(chatSessionEffectiveCapabilitiesAtom)
  const state = get(chatDraftEffectiveCapabilitiesStateAtom)
  return state?.scope === get(chatDraftPreviewScopeAtom) ? state?.capabilities ?? null : null
})

/**
 * True when a tool call can stop and wait for the human: the provider can ask
 * AND the mode is not `trust`.
 */
export const chatPermissionInteractiveAtom = atom((get) => {
  const config = get(chatPermissionConfigAtom)
  if (config === null) return false
  if (toToolPolicyMode(config.mode) === 'trust') return false
  return get(chatSessionCapabilitiesAtom).interactive_permissions
})

/**
 * The model a conversation runs on when none was picked, as the SERVER says:
 * the resolved default when it is about this provider, then the instance's own
 * default, then (Claude Code only) the configured chat model. `null` = nobody
 * said — the interface then shows "Default model", never an invented id.
 */
export const chatDefaultModelAtom = atom<string | null>((get) => {
  const id = get(chatTargetProviderIdAtom)
  const resolved = get(providersAtom)?.default
  if (resolved && resolved.provider === id) {
    const model = resolved.model ?? resolved.alias
    if (model) return model
  }
  const instance = get(chatEffectiveProviderAtom)
  if (instance?.default_model) return instance.default_model
  // A backend without provider routes has one provider, whatever a stale pick says.
  const claude =
    get(providersLoadStateAtom) === 'unsupported' ||
    (id !== null && isClaudeCodeProvider(id, instance?.kind ?? get(chatSessionProviderAtom)?.kind))
  if (claude) {
    return get(chatPermissionConfigAtom)?.default_model || null
  }
  return null
})
