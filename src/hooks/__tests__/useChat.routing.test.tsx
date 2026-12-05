/**
 * What `useChat.createSession` sends, by routing mode: `primary` unchanged,
 * `full` (and the `mixed` pilot) neither provider nor model, the Advanced
 * path explicit.
 *
 * Run with: npx vitest run src/hooks/__tests__/useChat.routing.test.tsx
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, act, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { Provider, createStore } from 'jotai'
import {
  chatDraftAutoAtom,
  chatDraftSelectionAtom,
  chatForcedTargetAtom,
  chatPermissionConfigAtom,
  chatRoutingModeAtom,
  chatSelectedProviderAtom,
  chatSessionModelAtom,
  chatSessionRoutingAtom,
  providersAtom,
  providersLoadStateAtom,
  routingSettingsAtom,
} from '@/atoms'
import type { ProviderRoutingMode, RoutingSettingsResponse } from '@/types/routing'
import type { ProvidersResponse } from '@/types/provider'

vi.mock('@/services', () => {
  class FakeChatWebSocket {
    status = 'disconnected'
    lastEventSeq = 0
    isReplaying = false
    setCallbacks() {}
    async connect() {}
    disconnect() {}
    send() { return true }
    sendUserMessage() { return true }
  }
  return {
    ChatWebSocket: FakeChatWebSocket,
    chatApi: {
      createSession: vi.fn().mockResolvedValue({ session_id: 'new-1', stream_url: '' }),
      getMessages: vi.fn().mockResolvedValue({ total_count: 0, messages: [] }),
      getBackgroundTasks: vi.fn().mockResolvedValue({ tasks: [] }),
      getSession: vi.fn().mockResolvedValue({ cwd: '/tmp', routed_by: 'auto', route_reason: 'cheapest capable' }),
    },
  }
})
vi.mock('@/services/chat', () => ({ chatApi: {
  getSession: vi.fn().mockResolvedValue({ cwd: '/tmp' }),
  previewEffectiveCapabilities: vi.fn().mockResolvedValue({ images: { value: true, source: 'routing_pool', cause: 'pool_has_it', via: [{ provider: 'local-llama', model: 'qwen' }] } }),
} }))

vi.mock('@/services/routing', () => ({ routingApi: { get: vi.fn(), getProject: vi.fn() } }))

import { chatApi } from '@/services'
import { useChat } from '../useChat'

const PROVIDERS: ProvidersResponse = {
  providers: [
    { id: 'claude-code', kind: 'claude_code', label: 'Claude Code', builtin: true, health: { status: 'healthy' }, models: [] },
    { id: 'local-llama', kind: 'openai_compatible', label: 'Local', health: { status: 'healthy' }, models: [{ id: 'qwen' }] },
  ],
  default: { provider: 'claude-code', model: null, routed_by: 'default' },
}

const settings = (mode: ProviderRoutingMode): RoutingSettingsResponse => ({
  mode, stage: 'auto', primary: null, exploration_epsilon: 0, cost_weight: 0, latency_weight: 0, demote_after: 0, scope: 'global',
})

function setup(mode: ProviderRoutingMode) {
  const store = createStore()
  store.set(providersAtom, PROVIDERS)
  store.set(providersLoadStateAtom, 'ready')
  store.set(routingSettingsAtom(''), { state: 'ready', settings: settings(mode) })
  // A previous pick, remembered across reloads.
  store.set(chatSelectedProviderAtom, 'local-llama')
  store.set(chatSessionModelAtom, 'qwen')
  const wrapper = ({ children }: { children: ReactNode }) => <Provider store={store}>{children}</Provider>
  const rendered = renderHook(() => useChat(), { wrapper })
  return { ...rendered, store }
}

const send = async (r: ReturnType<typeof setup>) => {
  await act(async () => {
    await r.result.current.sendMessage('hello', { cwd: '/tmp' })
  })
  expect(chatApi.createSession).toHaveBeenCalledTimes(1)
  return (chatApi.createSession as ReturnType<typeof vi.fn>).mock.calls[0][0] as Record<string, unknown>
}

describe('useChat.createSession — routing mode', () => {
  beforeEach(() => vi.clearAllMocks())

  it('router present, nothing picked in the menu: the remembered pick is not sent, the settings decide', async () => {
    const body = await send(setup('primary'))
    expect(body).not.toHaveProperty('provider')
    expect(body.model).toBeUndefined()
    expect(body).not.toHaveProperty('routing_mode')
  })

  it('one model ticked = strict: that provider and model go out', async () => {
    const r = setup('full')
    act(() => {
      r.store.set(chatDraftAutoAtom, false)
      r.store.set(chatDraftSelectionAtom, [{ provider: 'local-llama', model: 'qwen' }])
    })
    const body = await send(r)
    expect(body.routing_mode).toBe('primary')
    expect(body.provider).toBe('local-llama')
    expect(body.model).toBe('qwen')
    expect(body).not.toHaveProperty('routing_pool')
  })

  it('several models ticked = mixed: the pilot and the pool go out, an alias as the model it stands for', async () => {
    const r = setup('primary')
    act(() => {
      r.store.set(chatDraftAutoAtom, false)
      r.store.set(chatDraftSelectionAtom, [
        { provider: 'local-llama', model: 'qwen' },
        { provider: 'claude-code', model: 'claude-opus-5' },
      ])
    })
    const body = await send(r)
    expect(body.routing_mode).toBe('mixed')
    expect(body.routing_pool).toEqual([
      { provider: 'local-llama', model: 'qwen' },
      { provider: 'claude-code', model: 'claude-opus-5' },
    ])
    // The pilot is the first ticked model (the server no longer pins it when a pool is given).
    expect(body.provider).toBe('local-llama')
  })

  it('mixed: an alias goes out as its model, and an alias next to that model counts once', async () => {
    const r = setup('primary')
    act(() => {
      r.store.set(providersAtom, { ...PROVIDERS, aliases: [{ alias: 'fast', provider: 'local-llama', model: 'qwen' }] } as ProvidersResponse)
      r.store.set(chatDraftAutoAtom, false)
      r.store.set(chatDraftSelectionAtom, [
        { provider: 'local-llama', model: 'fast' },
        { provider: 'local-llama', model: 'qwen' },
        { provider: 'claude-code', model: 'claude-opus-5' },
      ])
    })
    const body = await send(r)
    expect(body.routing_mode).toBe('mixed')
    expect(body.routing_pool).toEqual([
      { provider: 'local-llama', model: 'qwen' },
      { provider: 'claude-code', model: 'claude-opus-5' },
    ])
  })

  it('an alias and its model only: ONE model, strict, no pool', async () => {
    const r = setup('full')
    act(() => {
      r.store.set(providersAtom, { ...PROVIDERS, aliases: [{ alias: 'fast', provider: 'local-llama', model: 'qwen' }] } as ProvidersResponse)
      r.store.set(chatDraftAutoAtom, false)
      r.store.set(chatDraftSelectionAtom, [
        { provider: 'local-llama', model: 'qwen' },
        { provider: 'local-llama', model: 'fast' },
      ])
    })
    const body = await send(r)
    expect(body.routing_mode).toBe('primary')
    expect(body).not.toHaveProperty('routing_pool')
  })

  it('a conversation opened on the settings keeps their mode, even if the settings change afterwards', async () => {
    const r = setup('full')
    await send(r)
    act(() => r.store.set(routingSettingsAtom(''), { state: 'ready', settings: settings('primary') }))
    await waitFor(() => expect(r.store.get(chatSessionRoutingAtom)?.routing_mode).toBe('full'))
    expect(r.store.get(chatRoutingModeAtom)).toBe('full')
  })

  it('Auto: routing_mode full and nothing named, whatever was ticked', async () => {
    const r = setup('primary')
    act(() => {
      r.store.set(chatDraftAutoAtom, true)
      r.store.set(chatDraftSelectionAtom, [{ provider: 'local-llama', model: 'qwen' }])
    })
    const body = await send(r)
    expect(body.routing_mode).toBe('full')
    expect(body).not.toHaveProperty('provider')
    expect(body.model).toBeUndefined()
  })

  it('full: sends neither provider nor model, even with a remembered pick', async () => {
    const body = await send(setup('full'))
    expect(body).not.toHaveProperty('provider')
    expect(body.model).toBeUndefined()
  })

  it('settings executors_only (the old settings "mixed"): the pilot is not named either', async () => {
    const body = await send(setup('executors_only'))
    expect(body).not.toHaveProperty('provider')
    expect(body.model).toBeUndefined()
  })

  it('full + advanced: the forced provider and model are sent', async () => {
    const r = setup('full')
    act(() => r.store.set(chatForcedTargetAtom, true))
    const body = await send(r)
    expect(body.provider).toBe('local-llama')
    expect(body.model).toBe('qwen')
    // The force belonged to that conversation.
    await waitFor(() => expect(r.store.get(chatForcedTargetAtom)).toBe(false))
  })

  it('no router on this server: the remembered pick is sent, as before', async () => {
    const r = setup('primary')
    r.store.set(routingSettingsAtom(''), { state: 'unsupported', settings: null })
    const body = await send(r)
    expect(body.provider).toBe('local-llama')
  })

  it('full: the routed_by and reason of the new session are read from its record', async () => {
    const r = setup('full')
    await send(r)
    await waitFor(() =>
      // A record that does not echo the mode keeps the one the chat was opened with (the settings' here).
      expect(r.store.get(chatSessionRoutingAtom)).toEqual({ routed_by: 'auto', route_reason: 'cheapest capable', routing_mode: 'full' }),
    )
  })

  it('the choice goes out with the first message, for that conversation alone', async () => {
    const r = setup('primary')
    act(() => r.store.set(chatDraftAutoAtom, true))
    await send(r)
    // The next conversation starts from the settings again; this one keeps its own.
    await waitFor(() => expect(r.store.get(chatDraftAutoAtom)).toBeNull())
    expect(r.store.get(chatDraftSelectionAtom)).toEqual([])
    expect(r.store.get(chatSessionRoutingAtom)?.routing_mode).toBe('full')
  })

  it('without a choice in the menu no routing_mode is sent: the settings decide', async () => {
    const body = await send(setup('full'))
    expect(body).not.toHaveProperty('routing_mode')
  })

  it('a server default model of `auto`: nothing is named, no routing_mode is sent, and the conversation reads as Auto (the backend routes it)', async () => {
    const r = setup('executors_only')
    act(() => r.store.set(chatPermissionConfigAtom, { mode: 'default', allowed_tools: [], disallowed_tools: [], default_model: 'auto' }))
    expect(r.store.get(chatRoutingModeAtom)).toBe('full')
    const body = await send(r)
    expect(body).not.toHaveProperty('provider')
    expect(body.model).toBeUndefined()
    expect(body).not.toHaveProperty('routing_mode')
    // Opened as Auto: its record is read back, as for a conversation the settings put in full.
    await waitFor(() => expect(r.store.get(chatSessionRoutingAtom)?.routing_mode).toBe('full'))
    expect(r.store.get(chatRoutingModeAtom)).toBe('full')
  })

  it('a concrete server default model with executors_only settings still reads as primary', async () => {
    const r = setup('executors_only')
    act(() => r.store.set(chatPermissionConfigAtom, { mode: 'default', allowed_tools: [], disallowed_tools: [], default_model: 'claude-sonnet-5-5' }))
    expect(r.store.get(chatRoutingModeAtom)).toBe('primary')
    await send(r)
    expect(r.store.get(chatSessionRoutingAtom)?.routing_mode).toBe('primary')
  })
})

// Pins the actual useChat mount, not merely an isolated invocation of the new hook.
it('an authenticated human draft reads prospective facts before opening any session', async () => {
  const { authModeAtom, authModeConfirmedAtom, authTokenAtom, currentUserAtom, chatComposerEffectiveCapabilitiesAtom } = await import('@/atoms')
  const { chatApi: previewApi } = await import('@/services/chat')
  vi.mocked(previewApi.previewEffectiveCapabilities).mockClear()
  vi.mocked(chatApi.createSession).mockClear()
  const r = setup('full')
  act(() => {
    r.store.set(authModeAtom, 'required')
    r.store.set(authModeConfirmedAtom, true)
    r.store.set(authTokenAtom, `x.${btoa(JSON.stringify({ sub: 'person', exp: 4_000_000_000 }))}.sig`)
    r.store.set(currentUserAtom, { id: 'person', email: 'person@example.test', name: 'Person' })
    // The prospective current pair must be an actual named default, never guessed from Auto.
    r.store.set(providersAtom, { ...PROVIDERS, default: { provider: 'local-llama', model: 'qwen', routed_by: 'default' } })
  })
  await waitFor(() => expect(previewApi.previewEffectiveCapabilities).toHaveBeenCalledTimes(1))
  expect(previewApi.previewEffectiveCapabilities).toHaveBeenCalledWith({ provider_id: 'local-llama', model: 'qwen', explicit_model: false, provider_imposed: false }, expect.any(Function), expect.any(AbortSignal))
  expect(r.store.get(chatComposerEffectiveCapabilitiesAtom)?.images.value).toBe(true)
  expect(chatApi.createSession).not.toHaveBeenCalled()
})

async function implicitHumanDraft(stage: 'shadow' | 'advisory' | 'auto', rememberedVision: boolean) {
  const atoms = await import('@/atoms')
  const { chatApi: previewApi } = await import('@/services/chat')
  vi.mocked(chatApi.createSession).mockClear()
  vi.mocked(previewApi.previewEffectiveCapabilities).mockClear()
  vi.mocked(previewApi.previewEffectiveCapabilities).mockImplementation(async (request) => ({
    images: request.routing_mode === 'full' || request.provider_id === 'remembered'
      ? { value: true, source: 'routing_pool', cause: 'pool_has_it', via: [{ provider: 'remembered', model: 'vision' }] }
      : { value: false, source: 'snapshot', cause: 'not_routed' },
  }))
  const r = setup('full')
  act(() => {
    r.store.set(atoms.authModeAtom, 'required')
    r.store.set(atoms.authModeConfirmedAtom, true)
    r.store.set(atoms.authTokenAtom, `x.${btoa(JSON.stringify({ sub: 'person', exp: 4_000_000_000 }))}.sig`)
    r.store.set(atoms.currentUserAtom, { id: 'person', email: 'person@example.test', name: 'Person' })
    r.store.set(routingSettingsAtom(''), { state: 'ready', settings: { ...settings('full'), stage } })
    r.store.set(providersAtom, {
      providers: [
        { id: 'server-default', kind: 'openai_compatible', label: 'Default', default_model: 'text', health: { status: 'healthy' }, capabilities: { images: false, images_source: 'configured' }, models: [{ id: 'text' }] },
        { id: 'remembered', kind: 'openai_compatible', label: 'Remembered', default_model: 'vision', health: { status: 'healthy' }, capabilities: { images: true, images_source: 'configured' }, models: [{ id: 'vision' }] },
      ],
      default: { provider: 'server-default', model: 'text', routed_by: 'default' },
    })
    r.store.set(chatSelectedProviderAtom, rememberedVision ? 'remembered' : 'server-default')
    r.store.set(chatSessionModelAtom, rememberedVision ? 'vision' : 'text')
    r.store.set(chatDraftAutoAtom, null)
    r.store.set(chatForcedTargetAtom, false)
  })
  return { r, previewApi, atoms }
}

it.each(['shadow', 'advisory'] as const)('preview and actual opening both omit an inherited full/%s mode', async (stage) => {
  const { r, previewApi, atoms } = await implicitHumanDraft(stage, false)
  await waitFor(() => expect(previewApi.previewEffectiveCapabilities).toHaveBeenCalledTimes(1))
  const draft = vi.mocked(previewApi.previewEffectiveCapabilities).mock.calls[0][0]
  expect(draft).not.toHaveProperty('routing_mode')
  expect(draft).toMatchObject({ provider_id: 'server-default', model: 'text', explicit_model: false, provider_imposed: false })
  expect(r.store.get(atoms.chatSessionCapabilitiesAtom).images).toBe(false)
  const opening = await send(r)
  expect(opening).not.toHaveProperty('routing_mode')
  expect(opening).not.toHaveProperty('provider')
  expect(opening.model).toBeUndefined()
})

it('an implicit preview uses the resolved default, not a remembered vision pick, including the image gate', async () => {
  const { r, previewApi, atoms } = await implicitHumanDraft('auto', true)
  // Here the backend fixture answers about the actual pair, independently of inherited mode.
  vi.mocked(previewApi.previewEffectiveCapabilities).mockImplementation(async (request) => ({
    images: request.provider_id === 'remembered'
      ? { value: true, source: 'snapshot', cause: 'model_has_it' }
      : { value: false, source: 'snapshot', cause: 'not_routed' },
  }))
  await waitFor(() => expect(previewApi.previewEffectiveCapabilities).toHaveBeenCalledTimes(1))
  expect(vi.mocked(previewApi.previewEffectiveCapabilities).mock.calls[0][0]).toMatchObject({ provider_id: 'server-default', model: 'text', explicit_model: false, provider_imposed: false })
  expect(r.store.get(atoms.chatSessionCapabilitiesAtom).images).toBe(false)
  const opening = await send(r)
  expect(opening).not.toHaveProperty('provider')
  expect(opening.model).toBeUndefined()
})

it('server default_model:auto remains an implicit backend choice, not a fabricated explicit menu mode', async () => {
  const { r, previewApi } = await implicitHumanDraft('shadow', false)
  act(() => r.store.set(chatPermissionConfigAtom, { mode: 'default', default_model: 'auto' } as never))
  vi.mocked(previewApi.previewEffectiveCapabilities).mockResolvedValue({ images: { value: false, source: 'snapshot', cause: 'pool_unbuilt' } })
  await waitFor(() => expect(previewApi.previewEffectiveCapabilities).toHaveBeenCalledTimes(1))
  expect(vi.mocked(previewApi.previewEffectiveCapabilities).mock.calls[0][0]).not.toHaveProperty('routing_mode')
  const opening = await send(r)
  expect(opening).not.toHaveProperty('routing_mode')
  expect(opening.model).toBeUndefined()
  // The backend normalizes this implicit default to full; the frontend must not invent a choice.
  expect(r.store.get(chatSessionRoutingAtom)?.routing_mode).toBe('full')
})
