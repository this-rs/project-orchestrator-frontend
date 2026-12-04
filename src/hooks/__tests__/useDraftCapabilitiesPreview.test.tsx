import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Provider, createStore, useAtomValue } from 'jotai'
import {
  authModeAtom, authModeConfirmedAtom, authTokenAtom, currentUserAtom,
  chatSessionIdAtom, chatSessionCapabilitiesSnapshotAtom, chatSessionProviderAtom,
  chatSessionEffectiveCapabilitiesStateAtom, chatDraftAutoAtom, chatDraftSelectionAtom,
  chatSelectedProviderAtom, chatSessionModelAtom, chatDraftWorkspaceAtom, chatSelectedProjectAtom,
  chatPermissionConfigAtom, providersAtom, providersLoadStateAtom, routingSettingsAtom,
  chatComposerEffectiveCapabilitiesAtom, chatSessionCapabilitiesAtom, chatSessionImagesCauseAtom,
  chatDraftPreviewScopeAtom, chatForcedTargetAtom,
} from '@/atoms'
import { useDraftCapabilitiesPreview } from '../useDraftCapabilitiesPreview'
import { ChatInput } from '@/components/chat/ChatInput'
import type { EffectiveCapabilities } from '@/types/chat'
import type { RoutingSettingsResponse } from '@/types/routing'

const preview = vi.hoisted(() => vi.fn())
const upload = vi.hoisted(() => vi.fn(() => new Promise(() => {})))
vi.mock('@/services/chat', () => ({ chatApi: { previewEffectiveCapabilities: preview, getPermissionConfig: () => Promise.resolve({ mode: 'default' }) } }))
vi.mock('@/services/documents', () => ({ documentsApi: { upload } }))
vi.mock('@/hooks', () => ({ useIsMobile: () => false }))

const yes: EffectiveCapabilities = { images: { value: true, source: 'routing_pool', cause: 'pool_has_it', via: [{ provider: 'q', model: 'vision' }] } }
const cold: EffectiveCapabilities = { images: { value: false, source: 'snapshot', cause: 'pool_unbuilt' } }
const token = (sub = 'person', type?: string, exp = 4_000_000_000) => `x.${btoa(JSON.stringify({ sub, exp, ...(type ? { token_type: type } : {}) }))}.sig`
const settings: RoutingSettingsResponse = { mode: 'full', stage: 'auto', scope: 'global', primary: null, exploration_epsilon: 0, cost_weight: 0, latency_weight: 0, demote_after: 20 }
function deferred() {
  let resolve!: (value: EffectiveCapabilities | null) => void
  let reject!: (err: Error) => void
  const promise = new Promise<EffectiveCapabilities | null>((a, b) => { resolve = a; reject = b })
  return { promise, resolve, reject }
}
function storeOf() {
  const store = createStore()
  store.set(authModeAtom, 'required')
  store.set(authModeConfirmedAtom, true)
  store.set(authTokenAtom, token())
  store.set(currentUserAtom, { id: 'person', email: 'person@example.test', name: 'Person' })
  store.set(chatPermissionConfigAtom, { mode: 'default' } as never)
  store.set(providersAtom, {
    providers: [{ id: 'p', kind: 'openai_compatible', label: 'P', default_model: 'text', health: { status: 'healthy' }, capabilities: { images: false, images_source: 'configured', tools: true }, models: [{ id: 'text' }, { id: 'other' }] },
      { id: 'q', kind: 'codex', label: 'Q', default_model: 'vision', health: { status: 'unknown' }, models: [{ id: 'vision' }] }],
    default: { provider: 'p', model: 'text', routed_by: 'default' },
  })
  store.set(providersLoadStateAtom, 'ready')
  store.set(routingSettingsAtom(''), { state: 'ready', settings })
  store.set(chatDraftAutoAtom, true)
  return store
}
function Probe() {
  useDraftCapabilitiesPreview()
  const cap = useAtomValue(chatSessionCapabilitiesAtom)
  const effective = useAtomValue(chatComposerEffectiveCapabilitiesAtom)
  const cause = useAtomValue(chatSessionImagesCauseAtom)
  return <output data-testid="preview">{JSON.stringify({ images: cap.images, effective, cause })}</output>
}
function mount(store: ReturnType<typeof createStore>, composer = false) {
  return render(<Provider store={store}><Probe />{composer && <ChatInput sessionId={null} onSend={() => {}} onQueue={() => {}} onQueueOp={() => {}} onInterrupt={() => {}} isStreaming={false} />}</Provider>)
}
const tick = () => act(async () => { await vi.advanceTimersByTimeAsync(250) })
const fact = () => JSON.parse(screen.getByTestId('preview').textContent!)
beforeEach(() => { vi.useFakeTimers(); localStorage.clear(); preview.mockReset(); upload.mockClear() })
afterEach(() => { cleanup(); vi.useRealTimers() })

describe('draft-only prospective capabilities', () => {
  it('debounces edits and sends only draft routing choices, never owner/permission/snapshot', async () => {
    const store = storeOf(); preview.mockResolvedValue(yes); mount(store)
    act(() => { store.set(chatDraftAutoAtom, null); store.set(chatSelectedProviderAtom, 'p'); store.set(chatSessionModelAtom, 'other'); store.set(chatForcedTargetAtom, true) })
    await act(async () => { await vi.advanceTimersByTimeAsync(249) })
    expect(preview).not.toHaveBeenCalled()
    await tick()
    expect(preview).toHaveBeenCalledTimes(1)
    expect(preview.mock.calls[0][0]).toEqual({ provider_id: 'p', model: 'other', explicit_model: true, provider_imposed: true })
    expect(preview.mock.calls[0][1](token())).toBe(true)
    expect(preview.mock.calls[0][1](token('person', 'mcp'))).toBe(false)
    expect(preview.mock.calls[0][2]).toBeInstanceOf(AbortSignal)
    expect(fact().images).toBe(true)
  })

  it('rejects a stale success immediately when the draft changes, even before effect cleanup', async () => {
    const store = storeOf(); const a = deferred(); const b = deferred()
    preview.mockReturnValueOnce(a.promise).mockReturnValueOnce(b.promise); mount(store); await tick()
    const oldSignal = preview.mock.calls[0][2] as AbortSignal
    act(() => { store.set(chatDraftAutoAtom, false); store.set(chatDraftSelectionAtom, [{ provider: 'p', model: 'text' }]); store.set(chatSessionModelAtom, 'text') })
    expect(store.get(chatComposerEffectiveCapabilitiesAtom)).toBeNull()
    expect(oldSignal.aborted).toBe(true)
    await act(async () => { a.resolve(yes) })
    expect(fact().images).toBe(false)
    await tick(); await act(async () => { b.resolve(cold) })
    expect(fact().cause).toBe('routing_unprobed')
  })

  it.each(['workspace', 'project', 'account', 'logout', 'authOff'])('discards an old response after %s changes', async (change) => {
    const store = storeOf(); const a = deferred(); preview.mockReturnValue(a.promise); mount(store); await tick()
    const oldGuard = preview.mock.calls[0][1] as (token: string | null) => boolean
    act(() => {
      if (change === 'workspace') store.set(chatDraftWorkspaceAtom, 'new-workspace')
      if (change === 'project') store.set(chatSelectedProjectAtom, { slug: 'new-project' } as never)
      if (change === 'account') { store.set(currentUserAtom, { id: 'other', email: '', name: '' }); store.set(authTokenAtom, token('other')) }
      if (change === 'logout') store.set(authTokenAtom, null)
      if (change === 'authOff') store.set(authModeAtom, 'none')
    })
    expect(oldGuard(token())).toBe(false)
    await act(async () => { a.resolve(yes) })
    expect(store.get(chatComposerEffectiveCapabilitiesAtom)).toBeNull()
    expect(fact().images).toBe(false)
  })

  it('an existing session and its snapshot always win, including late preview failures/successes', async () => {
    const store = storeOf(); const a = deferred(); preview.mockReturnValue(a.promise); mount(store); await tick()
    act(() => {
      store.set(chatSessionIdAtom, 's1')
      store.set(chatSessionProviderAtom, { id: 'p', kind: 'openai_compatible' })
      store.set(chatSessionCapabilitiesSnapshotAtom, { images: false, images_source: 'probed' })
      store.set(chatSessionEffectiveCapabilitiesStateAtom, { sessionId: 's1', capabilities: cold })
    })
    await act(async () => { a.resolve(yes) })
    expect(fact().images).toBe(false)
    expect(fact().effective).toEqual(cold)
    await tick(); expect(preview).toHaveBeenCalledTimes(1)
    act(() => store.set(chatSessionCapabilitiesSnapshotAtom, { images: true, images_source: 'probed' }))
    expect(fact().images).toBe(true)
  })

  it.each(['agent_session', 'mcp', 'vault', 'off', 'unconfirmed', 'noUser', 'noToken', 'expired', 'malformed', 'otherSubject'])('sends nothing for %s', async (why) => {
    const store = storeOf()
    if (['agent_session', 'mcp', 'vault'].includes(why)) store.set(authTokenAtom, token('person', why))
    if (why === 'off') store.set(authModeAtom, 'none')
    if (why === 'unconfirmed') store.set(authModeConfirmedAtom, false)
    if (why === 'noUser') store.set(currentUserAtom, null)
    if (why === 'noToken') store.set(authTokenAtom, null)
    if (why === 'expired') store.set(authTokenAtom, token('person', undefined, 0))
    if (why === 'malformed') store.set(authTokenAtom, 'not-a-token')
    if (why === 'otherSubject') store.set(authTokenAtom, token('other'))
    mount(store); await tick()
    expect(preview).not.toHaveBeenCalled()
    expect(store.get(chatDraftPreviewScopeAtom)).toBeNull()
  })

  it('an already-open session never sends a prospective request', async () => {
    const store = storeOf(); store.set(chatSessionIdAtom, 's1'); mount(store); await tick()
    expect(preview).not.toHaveBeenCalled()
  })

  it.each(['cold', 'error', 'malformed', 'timeout'])('%s stays unknown, never a new vision capability', async (what) => {
    const store = storeOf()
    if (what === 'error') preview.mockRejectedValue(new Error('offline'))
    else if (what === 'malformed') preview.mockResolvedValue({ images: { value: true, source: 'snapshot', cause: 'pool_unbuilt' } })
    else if (what === 'timeout') preview.mockReturnValue(new Promise(() => {}))
    else preview.mockResolvedValue(cold)
    mount(store); await tick()
    if (what === 'timeout') await act(async () => { await vi.advanceTimersByTimeAsync(10_000) })
    expect(fact().images).toBe(false)
    expect(fact().cause).not.toBe('routing')
    if (what === 'cold') expect(fact().cause).toBe('routing_unprobed')
  })

  it('clears a previously positive result synchronously when the routing changes', async () => {
    const store = storeOf(); preview.mockResolvedValue(yes); mount(store); await tick()
    expect(fact().images).toBe(true)
    act(() => store.set(chatDraftAutoAtom, false))
    expect(store.get(chatComposerEffectiveCapabilitiesAtom)).toBeNull()
    expect(store.get(chatSessionCapabilitiesAtom).images).toBe(false)
  })

  it('aborts on unmount and never accepts its pending response', async () => {
    const store = storeOf(); const a = deferred(); preview.mockReturnValue(a.promise)
    const view = mount(store); await tick(); const signal = preview.mock.calls[0][2] as AbortSignal
    view.unmount(); expect(signal.aborted).toBe(true)
    await act(async () => { a.resolve(yes) })
    expect(store.get(chatComposerEffectiveCapabilitiesAtom)).toBeNull()
  })

  it('preserves quota/context/consent reasons through the actual composer refusal', async () => {
    const store = storeOf()
    preview.mockResolvedValue({ images: { value: false, source: 'routing_pool', cause: 'pool_unavailable', unavailable_reasons: ['quota_exhausted', 'context_too_small', 'not_allowed'] } })
    const view = mount(store, true); await tick()
    const file = new File(['x'], 'image.png', { type: 'image/png' })
    fireEvent.change(view.container.querySelector('input[type="file"]')!, { target: { files: [file] } })
    expect(upload).not.toHaveBeenCalled()
    expect(fact().cause).toBe('routing_unavailable')
    const text = screen.getByTestId('images-refused').textContent!
    expect(text).not.toContain('This model does not accept images')
    expect(text).toContain('Context window too small')
    expect(text).toContain('Not allowed for this project')
    expect(text).toContain('Account quota exhausted')
    expect(store.get(chatComposerEffectiveCapabilitiesAtom)?.images.unavailable_reasons).toEqual(['quota_exhausted', 'context_too_small', 'not_allowed'])
  })

  it('a positive prospective route really enables uploading in the actual composer', async () => {
    const store = storeOf(); preview.mockResolvedValue(yes)
    const view = mount(store, true); await tick()
    fireEvent.change(view.container.querySelector('input[type="file"]')!, { target: { files: [new File(['x'], 'image.png', { type: 'image/png' })] } })
    expect(upload).toHaveBeenCalledTimes(1)
    expect(screen.queryByTestId('images-refused')).toBeNull()
  })
})

it('a newly proven route removes a stale model-refusal notice without silently uploading the old file', async () => {
  const store = storeOf(); const a = deferred(); preview.mockReturnValue(a.promise)
  const view = mount(store, true)
  const input = view.container.querySelector('input[type="file"]')!
  const files = [new File(['x'], 'image.png', { type: 'image/png' })]
  fireEvent.change(input, { target: { files } })
  expect(screen.getByTestId('images-refused')).toBeTruthy()
  await tick(); await act(async () => { a.resolve(yes) })
  expect(screen.queryByTestId('images-refused')).toBeNull()
  expect(upload).not.toHaveBeenCalled()
  fireEvent.change(input, { target: { files } })
  expect(upload).toHaveBeenCalledTimes(1)
})

it('a login A → B → A still invalidates the first A response', async () => {
  const store = storeOf(); const a = deferred(); preview.mockReturnValue(a.promise); mount(store); await tick()
  const first = store.get(chatDraftPreviewScopeAtom)
  act(() => {
    store.set(authTokenAtom, token('other'))
    store.set(authTokenAtom, token())
  })
  expect(store.get(chatDraftPreviewScopeAtom)).not.toBe(first)
  await act(async () => { a.resolve(yes) })
  expect(fact().images).toBe(false)
})

it('projects mixed aliases/picks exactly as the shared first-opening choice', async () => {
  const store = storeOf()
  act(() => {
    store.set(chatDraftAutoAtom, false)
    store.set(chatSelectedProviderAtom, 'p')
    store.set(chatSessionModelAtom, 'text')
    store.set(chatDraftSelectionAtom, [{ provider: 'p', model: 'text' }, { provider: 'q', model: 'vision' }])
  })
  expect(store.get(chatDraftPreviewScopeAtom)?.request).toEqual({ provider_id: 'p', model: 'text', routing_mode: 'mixed', provider_imposed: true, explicit_model: true, routing_pool: [{ provider: 'p', model: 'text' }, { provider: 'q', model: 'vision' }] })
})

it('a cached current-model positive also enables the draft when the frontend catalogue is older', async () => {
  const store = storeOf(); preview.mockResolvedValue({ images: { value: true, source: 'snapshot', cause: 'model_has_it' } })
  mount(store); await tick()
  expect(fact().images).toBe(true)
  expect(fact().cause).toBeNull()
})

it('an absent resolved server default stays unknown despite a remembered vision provider', async () => {
  const store = storeOf(); const list = store.get(providersAtom)!
  store.set(providersAtom, { ...list, default: null })
  store.set(chatSelectedProviderAtom, 'q'); store.set(chatSessionModelAtom, 'vision')
  mount(store); await tick()
  expect(preview).not.toHaveBeenCalled()
  expect(store.get(chatDraftPreviewScopeAtom)).toBeNull()
  expect(store.get(chatSessionCapabilitiesAtom).images).toBe(false)
})
