import { atom } from 'jotai'
import type { ChatSession } from '@/types'
import { isClaudeCodeProvider, type ProviderId, type ProviderModel } from '@/types/provider'
import { readEffortChanged, readEffortChoice, readEffortLevel, readModelEfforts, type EffortChoice, type EffortLevel, type ModelEfforts } from '@/types/effort'
import { chatSessionIdAtom } from './chat'
import { modelCatalogAtom } from './modelCatalog'
import { providersAtom } from './providers'

/**
 * The effort chosen for the NEXT conversation: it goes out with its creation and is reset, so
 * one chat never changes another. Independent of the model picks: changing model keeps it.
 */
export const chatDraftEffortAtom = atom<EffortChoice | null>(null)

export interface SessionEffort {
  sessionId: string
  choice: EffortChoice | null
  applied: EffortLevel | null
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

/** This server has the effort route, or a session record or an event of it carried an effort field. */
export const effortSeenAtom = atom(false)

/**
 * Does this server handle effort? The contract has no flag for it. One sign is enough: its
 * route exists (`effortRouteExists`), a model announces its levels, a session record has
 * `effort` or `effort_applied` (even `null`), or an `effort_changed` event came. None = an
 * older server, and nothing about effort is shown.
 */
export const chatEffortSupportedAtom = atom((get) => {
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
export const applySessionEffortAtom = atom(null, (get, set, { session, sessionId, asked = false }: { session: Partial<ChatSession>; sessionId: string; asked?: boolean }) => {
  if (get(chatSessionIdAtom) !== sessionId) return
  if ('effort' in session || 'effort_applied' in session) set(effortSeenAtom, true)
  const known = get(chatSessionEffortAtom)
  const choice = readEffortChoice(session.effort)
  const applied = readEffortLevel(session.effort_applied)
  const awaiting = asked ? (choice === applied ? null : 'next') : known?.choice === choice ? known.awaiting : null
  set(sessionEffortStateAtom, { sessionId, choice, applied, awaiting })
})

/** `effort_changed`, live or replayed: the level in use. It never changes what the person chose. */
export const applyEffortChangedAtom = atom(null, (get, set, { event, sessionId, live }: { event: object; sessionId: string; live: boolean }) => {
  set(effortSeenAtom, true)
  if (get(chatSessionIdAtom) !== sessionId) return
  const { effort, requested, source } = readEffortChanged(event)
  const known = get(chatSessionEffortAtom) ?? { sessionId, choice: null, applied: null, awaiting: null }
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
