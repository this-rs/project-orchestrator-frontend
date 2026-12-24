import { atom } from 'jotai'
import type { ChatSession } from '@/types'
import { isClaudeCodeProvider, type ProviderId, type ProviderModel } from '@/types/provider'
import { readEffortChanged, readEffortChoice, readEffortLevel, readModelEfforts, type EffortChoice, type EffortLevel, type ModelEfforts } from '@/types/effort'
import { chatDraftWorkspaceAtom, chatSessionIdAtom, newConversationDraftKey } from './chat'
import { modelCatalogAtom } from './modelCatalog'
import { providersAtom } from './providers'

// Like the text, each workspace's new conversation owns its own choice. The
// object identifies one pick, even if a later pick has exactly the same value.
interface DraftEffort { key: string; choice: EffortChoice }
const draftEffortsAtom = atom<Record<string, DraftEffort>>({})
export const currentDraftEffortAtom = atom((get) =>
  get(draftEffortsAtom)[newConversationDraftKey(get(chatDraftWorkspaceAtom))] ?? null,
)
export const consumeDraftEffortAtom = atom(null, (get, set, draft: DraftEffort | null) => {
  if (!draft || get(draftEffortsAtom)[draft.key] !== draft) return
  const rest = { ...get(draftEffortsAtom) }
  delete rest[draft.key]
  set(draftEffortsAtom, rest)
})
export const chatDraftEffortAtom = atom(
  (get) => get(currentDraftEffortAtom)?.choice ?? null,
  (get, set, choice: EffortChoice | null) => {
    if (!choice) return set(consumeDraftEffortAtom, get(currentDraftEffortAtom))
    const key = newConversationDraftKey(get(chatDraftWorkspaceAtom))
    set(draftEffortsAtom, { ...get(draftEffortsAtom), [key]: { key, choice } })
  },
)

export interface SessionEffort {
  sessionId: string
  choice: EffortChoice | null
  applied: EffortLevel | null
  /** A live event came before the first session record, so the choice is not known yet. */
  missingChoice?: boolean
  /**
   * A choice no turn has run with yet: `next` = waiting for a turn to start, `running` = that
   * turn started and the engine has not confirmed. Until then a different `applied` is normal.
   */
  awaiting: 'next' | 'running' | null
}

const sessionEffortStateAtom = atom<SessionEffort | null>(null)

/** The effort of the CURRENT conversation. Keyed by session: a previous chat's never shows. */
export const chatSessionEffortAtom = atom<SessionEffort | null>((get) => {
  const state = get(sessionEffortStateAtom)
  return state && state.sessionId === get(chatSessionIdAtom) ? state : null
})

/** Model lists read from `GET /chat/providers/{id}/models`, kept so the chip knows them once the menu is closed. */
export const providerModelCatalogsAtom = atom<Record<ProviderId, ProviderModel[]>>({})

/** A session record or an event carried an effort field. */
export const effortSeenAtom = atom(false)

// The providers listing announces support even before an engine has run.
// Also accept direct evidence from an event, record or model on older builds.
export const chatEffortSupportedAtom = atom((get) => {
  const announced = get(providersAtom)?.conversation_effort
  if (announced !== undefined) return announced
  if (get(effortSeenAtom)) return true
  const says = (m: object) => Object.keys(readModelEfforts(m)).length > 0
  return (
    (get(providersAtom)?.providers ?? []).some((p) => p.models.some(says)) ||
    get(modelCatalogAtom).some(says) ||
    Object.values(get(providerModelCatalogsAtom)).some((models) => models.some(says))
  )
})

/** What one model says about effort, from whichever list says it. */
export const modelEffortsAtom = atom((get) => {
  const providers = get(providersAtom)?.providers ?? []
  const catalogs = get(providerModelCatalogsAtom)
  const claude = get(modelCatalogAtom)
  return (provider: ProviderId | null, model: string | null): ModelEfforts => {
    if (!model) return {}
    const instance = providers.find((p) => p.id === provider)
    const isClaude = provider === null || isClaudeCodeProvider(provider, instance?.kind)
    const lists: { id: string }[][] = [catalogs[provider ?? ''] ?? [], instance?.models ?? [], isClaude ? claude : []]
    // The first list wins, field by field.
    return lists.reduce<ModelEfforts>((known, list) => ({ ...readModelEfforts(list.find((m) => m.id === model)), ...known }), {})
  }
})

/** Another server or account: nothing learned about the previous one applies. */
export const forgetEffortSupportAtom = atom(null, (_get, set) => {
  set(effortSeenAtom, false)
  set(draftEffortsAtom, {})
  set(sessionEffortStateAtom, null)
  set(providerModelCatalogsAtom, {})
})

/** The conversation just created with `choice`: no engine has confirmed anything yet. */
export const openSessionEffortAtom = atom(null, (_get, set, { sessionId, choice }: { sessionId: string; choice: EffortChoice | null }) =>
  set(sessionEffortStateAtom, { sessionId, choice, applied: null, awaiting: null }),
)

/**
 * A session record read from the server. `asked` = it answers a change the person just made: a
 * different level in use is then expected until a turn has run.
 */
export const applySessionEffortAtom = atom(null, (get, set, {
  session, sessionId, asked = false, before,
}: { session: Partial<ChatSession>; sessionId: string; asked?: boolean; before?: SessionEffort | null }) => {
  if (get(chatSessionIdAtom) !== sessionId) return
  if ('effort' in session || 'effort_applied' in session) set(effortSeenAtom, true)
  const known = get(chatSessionEffortAtom)
  // The socket or a PUT may have overtaken this GET. A first record can still
  // fill in a missing choice, but must never overwrite a newer confirmation.
  const overtaken = before !== undefined && known !== before
  if (overtaken && !asked && !known?.missingChoice) return
  const choice = readEffortChoice(session.effort)
  const applied = overtaken && known ? known.applied : readEffortLevel(session.effort_applied)
  const awaiting = asked ? (choice === applied ? null : 'next') : known?.choice === choice ? known.awaiting : null
  set(sessionEffortStateAtom, { sessionId, choice, applied, awaiting })
})

/** `effort_changed`, live or replayed: the level in use. It never changes what the person chose. */
export const applyEffortChangedAtom = atom(null, (get, set, { event, sessionId, live }: { event: object; sessionId: string; live: boolean }) => {
  set(effortSeenAtom, true)
  if (get(chatSessionIdAtom) !== sessionId) return
  const { effort, requested, source } = readEffortChanged(event)
  const known = get(chatSessionEffortAtom) ?? { sessionId, choice: null, applied: null, awaiting: null, missingChoice: true }
  // An event of the turn that was already running when the person chose is not about that choice.
  const answers = known.choice === 'auto' ? source === 'auto' : known.choice === null ? source === 'default' : requested === known.choice
  set(sessionEffortStateAtom, { ...known, applied: effort, awaiting: live && answers ? null : known.awaiting })
})

/** A turn started or ended: a pending choice is taken by the first turn that STARTS after it. */
export const effortTurnAtom = atom(null, (get, set, phase: 'started' | 'ended') => {
  const known = get(chatSessionEffortAtom)
  if (phase === 'started' && known?.awaiting === 'next') set(sessionEffortStateAtom, { ...known, awaiting: 'running' })
  if (phase === 'ended' && known?.awaiting === 'running') set(sessionEffortStateAtom, { ...known, awaiting: null })
})
