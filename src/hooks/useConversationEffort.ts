import { useEffect, useMemo, useState } from 'react'
import { useAtom, useAtomValue, useSetAtom, useStore } from 'jotai'
import {
  applySessionEffortAtom,
  chatDraftEffortAtom,
  chatEffortSupportedAtom,
  chatSessionEffortAtom,
  chatSessionIdAtom,
  chatStreamingAtom,
  effortTurnAtom,
  fetchModelCatalog,
  modelCatalogAtom,
  modelEffortsAtom,
  providersAtom,
} from '@/atoms'
import { changeConversationEffort, effortRefusal, type EffortRefusal } from '@/services/chat'
import { isClaudeCodeProvider } from '@/types/provider'
import type { EffortChoice, EffortLevel } from '@/types/effort'
import { hasNoEffortSetting, offeredEfforts, type EffortState } from '@/utils/effort'

/** Follows the turns of the current conversation: a pending choice is taken by the next one that starts. */
export function useEffortTurns(): void {
  const sessionId = useAtomValue(chatSessionIdAtom)
  const streaming = useAtomValue(chatStreamingAtom)
  const note = useSetAtom(effortTurnAtom)
  useEffect(() => {
    if (sessionId) note(streaming ? 'started' : 'ended')
  }, [sessionId, streaming, note])
}

export interface ConversationEffort {
  /** False on a server that says nothing about effort: nothing is shown. */
  supported: boolean
  /** The model(s) said they have no effort setting. */
  none: boolean
  several: boolean
  unknown: boolean
  autoAvailable: boolean
  offered: EffortLevel[]
  state: EffortState
  /** A reply is being written and does not use the choice. */
  running: boolean
  saving: boolean
  refusal: { asked: EffortChoice | null; reason: EffortRefusal } | null
  choose: (choice: EffortChoice | null) => void
}

/**
 * The effort of the conversation on screen: a draft keeps it until it is created, an existing
 * one asks the server and shows what it answers.
 *
 * @param models the (provider, model) pairs the conversation runs on; empty = not known yet.
 * @param open   the menu is on screen.
 */
export function useConversationEffort(sessionId: string | null | undefined, models: readonly { provider: string | null; model: string }[], open: boolean): ConversationEffort {
  const store = useStore()
  const supported = useAtomValue(chatEffortSupportedAtom)
  const effortsOf = useAtomValue(modelEffortsAtom)
  const session = useAtomValue(chatSessionEffortAtom)
  const [draft, setDraft] = useAtom(chatDraftEffortAtom)
  const streaming = useAtomValue(chatStreamingAtom)
  const applySession = useSetAtom(applySessionEffortAtom)
  const [saving, setSaving] = useState(false)
  const [refusal, setRefusal] = useState<{ sessionId: string; asked: EffortChoice | null; reason: EffortRefusal } | null>(null)
  const list = useAtomValue(providersAtom)
  const infos = useMemo(() => models.map((m) => effortsOf(m.provider, m.model)), [models, effortsOf])
  const isClaude = (id: string | null) => id === null || isClaudeCodeProvider(id, list?.providers.find((p) => p.id === id)?.kind)
  useFreshClaudeEfforts(open && supported && models.some((m, i) => isClaude(m.provider) && !infos[i].supported))
  const state: EffortState = {
    choice: sessionId ? (session?.choice ?? null) : draft,
    applied: sessionId ? (session?.applied ?? null) : null,
    awaiting: !!sessionId && !!session?.awaiting,
    unconfirmed: !!sessionId && !!session?.choice && session.choice !== 'auto' && !session.applied,
    modelDefault: infos.length === 1 ? (infos[0].default ?? null) : null,
  }

  const choose = (choice: EffortChoice | null) => {
    if (!sessionId) {
      setDraft(choice)
      return
    }
    if (saving) return
    setSaving(true)
    setRefusal(null)
    const before = store.get(chatSessionEffortAtom)
    changeConversationEffort(sessionId, choice)
      .then((answer) => applySession({ session: answer, sessionId, asked: true, before }))
      .catch((err) => setRefusal({ sessionId, asked: choice, reason: effortRefusal(err) }))
      .finally(() => setSaving(false))
  }

  return {
    supported,
    none: hasNoEffortSetting(infos),
    several: models.length > 1,
    unknown: !infos.length || infos.some((m) => !m.supported),
    // Auto never requests low in a conversation. A manual low remains valid.
    autoAvailable: !infos.some((m) => m.supported?.length === 1 && m.supported[0] === 'low'),
    offered: offeredEfforts(infos),
    state,
    running: !!sessionId && streaming,
    saving,
    refusal: refusal && refusal.sessionId === sessionId ? refusal : null,
    choose,
  }
}

/**
 * The server learns a model's levels from its engine, once a conversation has run: the Claude
 * catalog read at startup may predate that. It is read again when the menu opens on a Claude
 * model that says nothing (the other providers' lists already are).
 */
function useFreshClaudeEfforts(stale: boolean): void {
  const setModels = useSetAtom(modelCatalogAtom)
  useEffect(() => {
    if (stale) fetchModelCatalog(setModels)
  }, [stale, setModels])
}
