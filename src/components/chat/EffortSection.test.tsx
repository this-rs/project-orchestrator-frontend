/**
 * The effort in the composer's model menu, mounted through `ChatInput`: chip, levels offered,
 * draft and existing conversation, refusals, and an older server.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { Provider, createStore } from 'jotai'
import {
  applyEffortChangedAtom,
  applySessionEffortAtom,
  chatDraftAutoAtom,
  chatDraftEffortAtom,
  chatDraftSelectionAtom,
  chatPermissionConfigAtom,
  chatSessionIdAtom,
  chatSessionModelAtom,
  chatSessionProviderAtom,
  chatSessionRoutingAtom,
  chatStreamingAtom,
  effortSeenAtom,
  effortTurnAtom,
  modelCatalogAtom,
  modelCatalogLoadedAtom,
  providersAtom,
  providersLoadStateAtom,
  routingSettingsAtom,
} from '@/atoms'
import { ApiError } from '@/services/api'
import { providersApi } from '@/services/providers'
import { clearModelCatalogCache } from '@/components/settings/useModelCatalog'
import { I18nProvider, type LocaleCode } from '@/i18n'
import { loadLocale } from '@/i18n/store'
import type { ProviderModel, ProvidersResponse } from '@/types/provider'
import { EFFORT_CLAMPED } from '@/utils/__fixtures__/effortFrames'
import { ChatInput } from './ChatInput'
import { EffortChangedBlock } from './EffortChangedBlock'

vi.mock('@/hooks', () => ({ useIsMobile: () => false }))
const changeConversationEffort = vi.hoisted(() => vi.fn())
const getModelCatalog = vi.hoisted(() => vi.fn())
const changeConversationRouting = vi.hoisted(() => vi.fn())
vi.mock('@/services/chat', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/services/chat')>()),
  chatApi: { getPermissionConfig: () => new Promise(() => {}), getModelCatalog },
  changeConversationEffort,
  changeConversationRouting,
}))
vi.mock('@/services/providers', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/services/providers')>()),
  providersApi: { models: vi.fn(), list: vi.fn() },
}))
vi.mock('@/services/routing', () => ({ routingApi: { get: vi.fn(() => new Promise(() => {})), getProject: vi.fn(() => new Promise(() => {})) } }))
vi.mock('@/services/vault', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/services/vault')>()),
  vaultApi: { overview: vi.fn(() => new Promise(() => {})) },
}))
vi.mock('@/services/documents', () => ({ documentsApi: { upload: vi.fn() } }))

type Store = ReturnType<typeof createStore>
const MODELS: ProviderModel[] = [
  { id: 'big', supported_efforts: ['low', 'medium', 'high', 'xhigh', 'max'], default_effort: 'high' },
  { id: 'mid', supported_efforts: ['low', 'medium', 'high'] },
  { id: 'tiny', supported_efforts: [] },
  { id: 'mystery' },
]
const providers = (models: ProviderModel[]): ProvidersResponse => ({
  providers: [{ id: 'codex', kind: 'codex', label: 'Codex', health: { status: 'healthy' }, default_model: models[0].id, models }],
  default: { provider: 'codex', model: models[0].id, routed_by: 'default' },
})

function mount({ sessionId = null as string | null, models = MODELS, routing = true, prepare, locale }: { sessionId?: string | null; models?: ProviderModel[]; routing?: boolean; prepare?: (s: Store) => void; locale?: LocaleCode } = {}) {
  vi.mocked(providersApi.models).mockResolvedValue(models as never)
  const store = createStore()
  store.set(chatSessionIdAtom, sessionId)
  store.set(chatPermissionConfigAtom, { mode: 'default', allowed_tools: [], disallowed_tools: [] })
  store.set(modelCatalogLoadedAtom, true)
  store.set(providersAtom, providers(models))
  store.set(providersLoadStateAtom, 'ready')
  if (routing) {
    store.set(routingSettingsAtom(''), {
      state: 'ready',
      settings: { mode: 'primary', stage: 'auto', primary: null, exploration_epsilon: 0, cost_weight: 0, latency_weight: 0, demote_after: 0, scope: 'global' },
    })
  }
  if (sessionId) {
    store.set(chatSessionProviderAtom, { id: 'codex', kind: 'codex', label: 'Codex' } as never)
    store.set(chatSessionModelAtom, models[0].id)
  }
  prepare?.(store)
  const input = (
    <MemoryRouter>
      <Provider store={store}>
        <ChatInput onSend={() => {}} onQueue={() => {}} onQueueOp={() => {}} onInterrupt={() => {}} isStreaming={false} sessionId={sessionId} />
      </Provider>
    </MemoryRouter>
  )
  render(locale ? <I18nProvider initial={locale}>{input}</I18nProvider> : input)
  return store
}

const chip = () => screen.getByTestId('target-chip')
const effortChip = () => screen.queryByTestId('effort-chip')?.textContent ?? null
const open = () => fireEvent.click(chip())
const section = () => within(screen.getByTestId('effort-section'))
const options = () => section().getAllByRole('button').filter((b) => b.hasAttribute('aria-pressed'))
const names = () => options().map((b) => b.textContent)
const pressed = () => options().filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.textContent)
const pick = (name: string) => fireEvent.click(section().getByRole('button', { name }))
const status = () => screen.getByTestId('effort-status').textContent
const record = (s: Store, session: object) => act(() => s.set(applySessionEffortAtom, { session, sessionId: 's1' }))

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  clearModelCatalogCache()
  changeConversationEffort.mockReset().mockImplementation((_id: string, effort: unknown) => Promise.resolve({ id: 's1', effort, effort_applied: 'high' }))
})

describe('a server without effort', () => {
  it('shows nothing, in either menu, in a draft or in a session', () => {
    for (const routing of [true, false]) {
      for (const sessionId of [null, 's1']) {
        mount({ models: [{ id: 'mystery' }], routing, sessionId, prepare: (s) => s.set(applySessionEffortAtom, { session: { id: 's1' }, sessionId: 's1' }) })
        const last = screen.getAllByTestId('target-chip').at(-1)!
        fireEvent.click(last)
        expect(last.getAttribute('aria-label')).not.toMatch(/effort/i)
      }
    }
    expect(screen.queryByTestId('effort-chip')).toBeNull()
    expect(screen.queryByTestId('effort-section')).toBeNull()
  })

  it('one session record carrying the field is enough to know the server handles it', () => {
    const store = mount({ models: [{ id: 'mystery' }], sessionId: 's1' })
    expect(effortChip()).toBeNull()
    record(store, { id: 's1', effort: null })
    expect(effortChip()).toBe('· default effort')
  })
})

describe('a new conversation', () => {
  it('shows model and effort on the chip, Auto first then the levels of the model, in one menu', () => {
    const store = mount({ prepare: (s) => s.set(chatDraftSelectionAtom, [{ provider: 'codex', model: 'big' }]) })
    expect(chip().textContent).toContain('big')
    expect(effortChip()).toBe('· default (high)')
    expect(chip().getAttribute('aria-label')).toContain('Effort: default (high)')
    open()
    expect(names()).toEqual(['Auto', 'Low', 'Medium', 'High', 'Extra high', 'Max'])
    expect(pressed()).toEqual([])
    expect(status()).toBe('Nothing chosen: the model uses its own level (high).')

    pick('Max')
    expect(store.get(chatDraftEffortAtom)).toBe('max')
    expect(pressed()).toEqual(['Max'])
    expect(effortChip()).toBe('· max')
    pick('Auto')
    expect(effortChip()).toBe('· auto effort')
    expect(changeConversationEffort).not.toHaveBeenCalled()

    pick('Back to the model’s own level')
    expect(store.get(chatDraftEffortAtom)).toBeNull()
    expect(document.activeElement).toBe(section().getByRole('button', { name: 'Auto' }))
  })

  it('names the default model when nothing is ticked', () => {
    mount()
    expect(chip().textContent).toBe('Server default (big)· default (high)')
  })

  it('keeps the choice when the model changes, and says when the new model lacks it', () => {
    const store = mount({ prepare: (s) => s.set(chatDraftSelectionAtom, [{ provider: 'codex', model: 'big' }]) })
    open()
    pick('Max')
    act(() => store.set(chatDraftSelectionAtom, [{ provider: 'codex', model: 'mid' }]))
    expect(names()).toEqual(['Auto', 'Low', 'Medium', 'High'])
    expect(status()).toBe('This model does not offer max. It may run at another level.')
    act(() => store.set(chatDraftSelectionAtom, [{ provider: 'codex', model: 'tiny' }]))
    expect(screen.queryByRole('button', { name: 'Low' })).toBeNull()
    expect(status()).toBe('This model has no effort setting. Your choice (max) is kept if you change model.')
    expect(effortChip()).toBeNull()
    expect(store.get(chatDraftEffortAtom)).toBe('max')
    pick('Back to the model’s own level')
    expect(store.get(chatDraftEffortAtom)).toBeNull()
    expect(document.activeElement).toBe(screen.getByTestId('effort-section'))
    expect(changeConversationEffort).not.toHaveBeenCalled()
  })

  it('several models: their common levels; an unknown model: only Auto, with an explanation', () => {
    const store = mount({ prepare: (s) => s.set(chatDraftSelectionAtom, [{ provider: 'codex', model: 'big' }, { provider: 'codex', model: 'mid' }]) })
    open()
    expect(names()).toEqual(['Auto', 'Low', 'Medium', 'High'])
    act(() => store.set(chatDraftSelectionAtom, [{ provider: 'codex', model: 'mystery' }]))
    expect(names()).toEqual(['Auto'])
    expect(status()).toContain('Effort levels have not been announced yet.')
    act(() => store.set(chatDraftSelectionAtom, [{ provider: 'codex', model: 'big' }, { provider: 'codex', model: 'tiny' }]))
    expect(names()).toEqual(['Auto'])
    expect(status()).toContain('These models have no level in common.')
  })

  it('reads the Claude catalog again when the menu opens on a model that said nothing yet', async () => {
    const opus = { id: 'claude-opus-5', family: 'opus', version: '5', tier: 'current', shortLabel: 'Opus 5', fullLabel: 'Claude Opus 5', description: '' }
    getModelCatalog.mockResolvedValue([{ ...opus, supportedEfforts: ['low', 'max'], defaultEffort: 'low' }])
    mount({
      prepare: (s) => {
        s.set(modelCatalogAtom, [opus] as never)
        s.set(effortSeenAtom, true)
        s.set(providersAtom, { providers: [{ id: 'claude-code', kind: 'claude_code', label: 'Claude Code', health: { status: 'healthy' }, models: [] }], default: { provider: 'claude-code', model: 'claude-opus-5', routed_by: 'default' } })
      },
    })
    expect(getModelCatalog).not.toHaveBeenCalled()
    open()
    expect(names()).toEqual(['Auto'])
    await waitFor(() => expect(names()).toEqual(['Auto', 'Low', 'Max']))
    expect(effortChip()).toBe('· default (low)')
    expect(getModelCatalog).toHaveBeenCalledTimes(1)
  })

  it('stays usable when PO chooses the model', () => {
    const store = mount({ prepare: (s) => s.set(chatDraftAutoAtom, true) })
    open()
    expect(names()).toEqual(['Auto'])
    pick('Auto')
    expect(store.get(chatDraftEffortAtom)).toBe('auto')
    expect(status()).toContain('segment')
    expect(section().getByRole('button', { name: 'Auto' }).closest('[inert]')).toBeNull()
  })

  it('is in the plain model menu too, while the routing settings are not there', () => {
    const store = mount({ routing: false })
    open()
    pick('Extra high')
    expect(store.get(chatDraftEffortAtom)).toBe('xhigh')
    expect(chip().getAttribute('aria-label')).toMatch(/Effort: extra high$/)
  })

  it('keeps low selectable without offering Auto below its floor', () => {
    mount({ models: [{ id: 'weak', supported_efforts: ['low'] }] })
    open()
    expect(names()).toEqual(['Low'])
    pick('Low')
    expect(pressed()).toEqual(['Low'])
    pick('Back to the model’s own level')
    expect(document.activeElement).toBe(section().getByRole('button', { name: 'Low' }))
  })

  it('says when switching to a low-only model makes the previous Auto choice unavailable', () => {
    const store = mount({ models: [...MODELS, { id: 'weak', supported_efforts: ['low'] }] })
    open()
    pick('Auto')
    act(() => store.set(chatDraftSelectionAtom, [{ provider: 'codex', model: 'weak' }]))
    expect(names()).toEqual(['Low'])
    expect(status()).toContain('This model does not offer auto.')
    expect(status()).not.toContain('each work segment')
  })

  it('reads in French', async () => {
    await loadLocale('fr')
    mount({ locale: 'fr', prepare: (s) => s.set(chatDraftSelectionAtom, [{ provider: 'codex', model: 'big' }]) })
    await waitFor(() => expect(effortChip()).toBe('· par défaut (élevé)'))
    open()
    expect(names()).toEqual(['Auto', 'Faible', 'Moyen', 'Élevé', 'Très élevé', 'Maximum'])
  })
})

describe('an existing conversation', () => {
  const session = (prepare?: (s: Store) => void) => {
    const store = mount({ sessionId: 's1', prepare })
    record(store, { id: 's1', effort: null, effort_applied: 'high' })
    return store
  }

  it('can withdraw a saved choice even when the new model offers no levels', async () => {
    const store = mount({ sessionId: 's1', models: [{ id: 'tiny', supported_efforts: [] }] })
    record(store, { effort: 'max', effort_applied: null })
    // Let ChatInput complete the initial session-switch autofocus before the user opens the menu.
    await waitFor(() => expect(document.activeElement?.tagName).toBe('TEXTAREA'))
    open()
    expect(status()).toContain('Your choice (max) is kept')
    pick('Back to the model’s own level')
    expect(changeConversationEffort).toHaveBeenCalledWith('s1', null)
    await waitFor(() => expect(status()).toBe('This model has no effort setting.'))
    expect(document.activeElement).toBe(screen.getByTestId('effort-section'))
  })

  it('asks the server, shows its answer, and says it starts with the next message', async () => {
    const store = session((s) => s.set(chatStreamingAtom, true))
    open()
    pick('Max')
    expect(changeConversationEffort).toHaveBeenCalledWith('s1', 'max')
    await waitFor(() => expect(effortChip()).toBe('· high (next: max)'))
    expect(status()).toBe('Applies from your next message. The reply in progress does not change.')
    // That reply ends, the next one starts, then the engine confirms.
    act(() => store.set(effortTurnAtom, 'ended'))
    expect(effortChip()).toBe('· high (next: max)')
    act(() => store.set(effortTurnAtom, 'started'))
    act(() => store.set(applyEffortChangedAtom, { event: { effort: 'max', requested: 'max', source: 'user', reason: null }, sessionId: 's1', live: true }))
    expect(effortChip()).toBe('· max')
    expect(store.get(chatDraftEffortAtom)).toBeNull()
  })

  it('says in plain words that the model ran at another level than the chosen one', () => {
    const store = session()
    open()
    record(store, { id: 's1', effort: 'xhigh', effort_applied: 'high' })
    expect(effortChip()).toBe('· high (you chose extra high)')
    expect(status()).toBe('You chose extra high. The model last ran at high.')
  })

  it('a turn that ended without the engine confirming is no longer "next"', async () => {
    const store = session()
    open()
    pick('Max')
    await waitFor(() => expect(effortChip()).toBe('· high (next: max)'))
    act(() => store.set(effortTurnAtom, 'started'))
    act(() => store.set(effortTurnAtom, 'ended'))
    expect(effortChip()).toBe('· high (you chose max)')
  })

  it('never presents a request as a confirmation after the engine reports unknown', () => {
    const store = session()
    record(store, { effort: 'max', effort_applied: 'high' })
    act(() => store.set(applyEffortChangedAtom, { sessionId: 's1', live: true, event: {
      effort: null, requested: 'max', source: 'user', reason: 'not_supported',
    } }))
    expect(effortChip()).toBe('· max requested · not confirmed')
    expect(chip().getAttribute('aria-label')).toContain('max requested · not confirmed')
  })

  it('distinguishes confirmed and requested effort in the French accessible name', async () => {
    await loadLocale('fr')
    const store = mount({ sessionId: 's1', locale: 'fr' })
    record(store, { effort: 'max', effort_applied: null })
    await waitFor(() => expect(chip().getAttribute('aria-label')).toContain('maximum demandé · non confirmé'))
    record(store, { effort: 'max', effort_applied: 'max' })
    expect(effortChip()).toBe('· maximum')
  })

  it('a refusal keeps the previous state and says why, inline', async () => {
    session()
    changeConversationEffort.mockRejectedValueOnce(new ApiError(400, JSON.stringify({ error: 'x', code: 'effort_not_supported', supported: ['low', 'high'], retryable: false })))
    open()
    pick('Max')
    expect((await screen.findByTestId('effort-refusal')).textContent).toBe('This model does not offer max. Nothing has changed. Available: low, high.')
    expect(screen.getByTestId('effort-refusal').getAttribute('role')).toBe('alert')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(pressed()).toEqual([])
    expect(effortChip()).toBe('· default (high)')
    // The next success clears it.
    pick('Low')
    await waitFor(() => expect(pressed()).toEqual(['Low']))
    expect(screen.queryByTestId('effort-refusal')).toBeNull()
  })

  it('names the model in use next to the effort when PO chooses it', () => {
    const store = session()
    act(() => store.set(chatSessionRoutingAtom, { routed_by: 'auto', route_reason: null, routing_mode: 'full' }))
    record(store, { id: 's1', effort: 'auto', effort_applied: 'high' })
    expect(chip().textContent).toBe('Auto (big)· auto (high)')
  })

  it('in a narrow panel the chip keeps the model and the level, its name keeps the rest', () => {
    let resize!: (w: number) => void
    vi.stubGlobal('ResizeObserver', class {
      constructor(cb: (e: { contentRect: { width: number } }[]) => void) { resize = (width) => cb([{ contentRect: { width } }]) }
      observe() {}
      unobserve() {}
      disconnect() {}
    })
    try {
      const store = session()
      record(store, { id: 's1', effort: 'max', effort_applied: 'high' })
      act(() => resize(150))
      expect(chip().textContent).toBe('big· high')
      expect(chip().getAttribute('aria-label')).toContain('Codex › big · Effort: high (you chose max)')
      act(() => resize(500))
      expect(chip().textContent).toBe('Codex › big· high (you chose max)')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('never shows the effort of the conversation that was open before', () => {
    const store = session()
    record(store, { id: 's1', effort: 'max', effort_applied: 'max' })
    act(() => store.set(chatSessionIdAtom, 's2'))
    expect(effortChip()).not.toContain('max')
    // A late answer about the one that was left changes nothing either.
    record(store, { id: 's1', effort: 'low' })
    expect(effortChip()).not.toContain('low')
  })
})

it('EffortChangedBlock is one discreet line', () => {
  render(<EffortChangedBlock block={{ id: 'b', type: 'effort_changed', content: '', metadata: { ...EFFORT_CLAMPED } }} />)
  expect(screen.getByTestId('effort-changed').textContent).toBe('Effort →highyour choice · extra high was asked · this model does not offer the level asked')
})
