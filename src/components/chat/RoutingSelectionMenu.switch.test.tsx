/**
 * Moving an EXISTING conversation to another provider from the routing menu: the
 * pick opens a confirmation that says what happens and takes the message to send,
 * the switch route is called with the right body, the tab follows the new session;
 * a typed refusal is said and nothing moves. Mounted through `ChatInput`.
 *
 * Run with: npx vitest run src/components/chat/RoutingSelectionMenu.switch.test.tsx
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { Provider, createStore } from 'jotai'
import { clearModelCatalogCache } from '@/components/settings/useModelCatalog'
import { providersApi } from '@/services/providers'
import { ApiError } from '@/services/api'
import { chatPendingSwitchAtom } from '@/atoms'
import {
  chatDraftInputAtom,
  chatFollowRequestAtom,
  chatPermissionConfigAtom,
  chatSessionCapabilitiesSnapshotAtom,
  chatSessionIdAtom,
  chatSessionModelAtom,
  chatSessionProviderAtom,
  chatSessionRoutingAtom,
  chatSwitchingSessionAtom,
  modelCatalogAtom,
  modelCatalogLoadedAtom,
  providersAtom,
  providersLoadStateAtom,
  routingSettingsAtom,
} from '@/atoms'
import type { ProvidersResponse } from '@/types/provider'
import type { RoutingSettingsResponse } from '@/types/routing'
import { ChatInput } from './ChatInput'

vi.mock('@/hooks', () => ({ useIsMobile: () => false }))
const changeConversationRouting = vi.hoisted(() => vi.fn())
const switchConversationProvider = vi.hoisted(() => vi.fn())
vi.mock('@/services/chat', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/services/chat')>()),
  chatApi: { getPermissionConfig: () => new Promise(() => {}) },
  changeConversationRouting,
  switchConversationProvider,
}))
vi.mock('@/services/providers', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/services/providers')>()),
  providersApi: { models: vi.fn().mockResolvedValue({ models: [] }), list: vi.fn() },
}))
vi.mock('@/services/routing', () => ({
  routingApi: { get: vi.fn(() => new Promise(() => {})), getProject: vi.fn(() => new Promise(() => {})), put: vi.fn(), putProject: vi.fn() },
}))
vi.mock('@/services/vault', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/services/vault')>()),
  vaultApi: {
    overview: vi.fn().mockResolvedValue({ initialized: true, unlocked_until: '2099-01-01T00:00:00Z', secret_count: 0, unavailable: null, secrets: [], grants: [], requests: [] }),
    unlock: vi.fn(),
  },
}))
vi.mock('@/services/documents', () => ({ documentsApi: { upload: vi.fn() } }))

const MODELS = [{ id: 'qwen' }, { id: 'phi' }]
const PROVIDERS: ProvidersResponse = {
  providers: [
    { id: 'claude-code', kind: 'claude_code', label: 'Claude Code', builtin: true, health: { status: 'healthy' }, models: [], default_model: 'claude-sonnet-5' },
    { id: 'local-llama', kind: 'openai_compatible', label: 'Local llama', health: { status: 'healthy' }, credential_ref: 'vault:llama-key', default_model: 'qwen', models: MODELS },
    { id: 'broken', kind: 'openai_compatible', label: 'Broken one', health: { status: 'unhealthy', error: { code: 'endpoint_unreachable', message: 'Endpoint unreachable' } }, models: [{ id: 'x' }] },
  ],
  default: { provider: 'claude-code', model: 'claude-sonnet-5', routed_by: 'default' },
}

const SETTINGS: RoutingSettingsResponse = { mode: 'primary', stage: 'auto', primary: null, exploration_epsilon: 0, cost_weight: 0, latency_weight: 0, demote_after: 0, scope: 'global' }

const MOVE = { session_id: 's2', stream_url: '/ws/chat/s2', previous_session_id: 's1', relayed_entries: 12, omitted_entries: 3, conversation_id: 'conv-1' }

function VaultTarget() {
  const { state } = useLocation()
  return <output data-testid="vault-target">{state?.grantProviderId ?? 'no instance'}</output>
}

/** A conversation running on Claude Code (s1), with `draft` in its composer. */
function mount({ draft = '', setModelLive = true }: { draft?: string; setModelLive?: boolean } = {}) {
  const store = createStore()
  store.set(chatSessionIdAtom, 's1')
  store.set(chatPermissionConfigAtom, { mode: 'default', allowed_tools: [], disallowed_tools: [] })
  store.set(modelCatalogAtom, [])
  store.set(modelCatalogLoadedAtom, true)
  store.set(providersAtom, PROVIDERS)
  store.set(providersLoadStateAtom, 'ready')
  store.set(routingSettingsAtom(''), { state: 'ready', settings: SETTINGS })
  store.set(chatSessionProviderAtom, { id: 'claude-code' })
  store.set(chatSessionModelAtom, 'claude-sonnet-5')
  store.set(chatSessionCapabilitiesSnapshotAtom, { set_model_live: setModelLive })
  store.set(chatSessionRoutingAtom, { routed_by: 'request', route_reason: null, routing_mode: 'primary' })
  if (draft) store.set(chatDraftInputAtom, draft)
  render(
    <Provider store={store}>
      <MemoryRouter>
        <Routes>
          <Route path="/" element={<ChatInput onSend={() => {}} onQueue={() => {}} onQueueOp={() => {}} onInterrupt={() => {}} isStreaming={false} sessionId="s1" />} />
          <Route path="/vault" element={<VaultTarget />} />
        </Routes>
      </MemoryRouter>
    </Provider>,
  )
  return store
}

const openMenu = () => fireEvent.click(screen.getByTestId('target-chip'))
/** Open the section of another provider (closed by default on an existing chat) and pick one of its models. */
function pickOther(provider: string, label: RegExp, model: string) {
  const section = screen.getByTestId(`target-provider-${provider}`)
  fireEvent.click(within(section).getByRole('button', { name: label }))
  fireEvent.click(within(screen.getByTestId(`target-provider-${provider}`)).getByRole('checkbox', { name: model }))
}

describe('RoutingSelectionMenu - move an existing conversation to another provider', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    clearModelCatalogCache()
    vi.mocked(providersApi.models).mockImplementation((id: string) => Promise.resolve({ models: id === 'local-llama' ? MODELS : [] } as never))
    switchConversationProvider.mockReset().mockResolvedValue(MOVE)
  })

  it('a typed draft moves straight to the other provider (no confirmation), the route carries it, the tab follows', async () => {
    const store = mount({ draft: 'Now continue on the local model' })
    openMenu()
    expect(screen.getByTestId('routing-switch-hint-local-llama')).toBeTruthy()
    pickOther('local-llama', /Local llama/, 'phi')

    // No dialog: the typed message is the continuation, so the move is immediate.
    await waitFor(() =>
      expect(switchConversationProvider).toHaveBeenCalledWith('s1', {
        provider: 'local-llama',
        model: 'phi',
        message: 'Now continue on the local model',
      }),
    )
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(changeConversationRouting).not.toHaveBeenCalled()

    await waitFor(() =>
      expect(store.get(chatFollowRequestAtom)).toEqual({
        sessionId: 's2',
        fromSessionId: 's1',
        notice: null,
      }),
    )
    expect(store.get(chatSwitchingSessionAtom)).toBeNull()
    // The message left with the move: the draft is spent.
    expect(store.get(chatDraftInputAtom)).toBe('')
  })

  it('an empty composer: no popup, the move waits for the next message (it leaves when that message is sent)', () => {
    const store = mount()
    openMenu()
    pickOther('local-llama', /Local llama/, 'qwen')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(store.get(chatPendingSwitchAtom)).toEqual({
      sessionId: 's1',
      pick: { provider: 'local-llama', model: 'qwen' },
      message: '',
      refusal: null,
    })
    expect(switchConversationProvider).not.toHaveBeenCalled()
    // A click is never a silent nothing: the chip says where it will move, and the
    // reopened menu says it too and offers a cancel.
    expect(screen.getByTestId('target-chip').textContent).toContain('qwen')
    openMenu()
    expect(screen.getByTestId('routing-pending-switch')).toBeTruthy()
    fireEvent.click(within(screen.getByTestId('routing-pending-switch')).getByRole('button', { name: 'Cancel' }))
    expect(store.get(chatPendingSwitchAtom)).toBeNull()
  })

  it('a move refused at send time is said INLINE, keeps the pick, and never opens a modal', async () => {
    const store = mount()
    store.set(chatPendingSwitchAtom, {
      sessionId: 's1',
      pick: { provider: 'local-llama', model: 'qwen' },
      message: 'go on',
      refusal: { kind: 'failed' },
    })
    openMenu()
    const alert = await screen.findByTestId('switch-refusal')
    expect(alert.getAttribute('role')).toBe('alert')
    // No dialog: a refused move is part of the conversation, not a box to dismiss.
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(store.get(chatPendingSwitchAtom)).not.toBeNull()
    fireEvent.click(within(alert).getByRole('button', { name: 'Cancel' }))
    expect(store.get(chatPendingSwitchAtom)).toBeNull()
    expect(screen.queryByTestId('switch-refusal')).toBeNull()
  })

  it('a 424 with a vault action points to the vault without discarding the draft', async () => {
    switchConversationProvider.mockRejectedValue(new ApiError(424, JSON.stringify({
      code: 'auth_required', provider_id: 'local-llama',
      action: "store the provider key in the vault and grant it to provider instance 'local-llama'",
      error: 'The provider requires a login before it can be used.',
    })))
    const store = mount({ draft: 'hello' })
    openMenu()
    pickOther('local-llama', /Local llama/, 'phi')
    const refusal = await screen.findByTestId('switch-refusal')
    expect(refusal.textContent).toContain('Vault key access required')
    expect(refusal.textContent).toContain('Agent access does not cover providers')
    expect(refusal.textContent).not.toContain('has expired')
    expect(refusal.textContent).not.toMatch(/sign-in|requires a login/i)
    expect(within(refusal).getByRole('link', { name: 'Open the vault' }).getAttribute('href')).toBe('/vault')
    expect(store.get(chatDraftInputAtom)).toBe('hello')
  })

  it.each(['menu', 'send'] as const)('opens the attempted instance after a %s refusal without provider_id', async (source) => {
    const store = mount({ draft: source === 'menu' ? 'hello' : '' })
    if (source === 'menu') {
      switchConversationProvider.mockRejectedValue(new ApiError(424, JSON.stringify({
        code: 'auth_required', action: "store the provider key in the vault and grant it to provider instance 'local-llama'",
      })))
      openMenu()
      pickOther('local-llama', /Local llama/, 'phi')
    } else {
      // The pending move carries the pick, even on a server that omits both id and action.
      store.set(chatPendingSwitchAtom, {
        sessionId: 's1', pick: { provider: 'local-llama', model: 'phi' }, message: 'go on',
        refusal: { kind: 'provider', info: { code: 'auth_required', message: '' } },
      })
      openMenu()
    }
    const refusal = await screen.findByTestId('switch-refusal')
    expect(refusal.textContent).toContain('Vault key access required')
    expect(refusal.textContent).toContain('Agent access does not cover providers')
    fireEvent.click(within(refusal).getByRole('link', { name: 'Open the vault' }))
    expect((await screen.findByTestId('vault-target')).textContent).toBe('local-llama')
  })

  it('honours the instance named by the server over the pick', async () => {
    switchConversationProvider.mockRejectedValue(new ApiError(424, JSON.stringify({
      code: 'auth_required', provider_id: 'broken',
      action: "store the provider key in the vault and grant it to provider instance 'broken'",
    })))
    mount({ draft: 'hello' })
    openMenu()
    pickOther('local-llama', /Local llama/, 'phi')
    const refusal = await screen.findByTestId('switch-refusal')
    fireEvent.click(within(refusal).getByRole('link', { name: 'Open the vault' }))
    expect((await screen.findByTestId('vault-target')).textContent).toBe('broken')
  })

  it('a typed refusal (consent / endpoint guard) is said inline, and nothing moves', async () => {
    switchConversationProvider.mockRejectedValue(
      new ApiError(403, JSON.stringify({ code: 'endpoint_not_allowed', error: 'not allowed', origin: 'http://10.0.0.5:8080', project_slug: 'po', consent_scope: 'project' })),
    )
    const store = mount({ draft: 'hello' })
    openMenu()
    pickOther('local-llama', /Local llama/, 'phi')
    // The typed draft switched straight away; the move was refused, so the reason is said
    // under the chip — visible with the menu open or closed, and never in a modal.
    const refusal = await screen.findByTestId('switch-refusal')
    expect(refusal.getAttribute('role')).toBe('alert')
    expect(refusal.textContent).toContain('http://10.0.0.5:8080')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(store.get(chatFollowRequestAtom)).toBeNull()
    expect(store.get(chatDraftInputAtom)).toBe('hello')
  })

  it('an endpoint-guard refusal (no consent_scope) is titled as such, never as a project consent', async () => {
    switchConversationProvider.mockRejectedValue(
      new ApiError(403, JSON.stringify({ code: 'endpoint_not_allowed', error: 'refused', provider_id: 'local-llama' })),
    )
    mount({ draft: 'hello' })
    openMenu()
    pickOther('local-llama', /Local llama/, 'phi')
    const refusal = await screen.findByTestId('switch-refusal')
    expect(refusal.textContent).toContain('Endpoint refused.')
    expect(refusal.textContent).not.toContain('for this project')
  })

  it('an agent token (403 without a code) is told apart from a failure, and the alert can be put away', async () => {
    switchConversationProvider.mockRejectedValue(new ApiError(403, JSON.stringify({ error: 'only a signed-in user can move a conversation to another provider' })))
    const store = mount({ draft: 'hello' })
    openMenu()
    pickOther('local-llama', /Local llama/, 'phi')
    const alert = await screen.findByTestId('switch-refusal')
    expect(alert.textContent).toContain('Only a signed-in person can move a conversation')
    fireEvent.click(within(alert).getByRole('button', { name: 'Cancel' }))
    expect(screen.queryByTestId('switch-refusal')).toBeNull()
    expect(store.get(chatFollowRequestAtom)).toBeNull()
  })

  it('a provider that cannot change model live still offers the move; an unavailable provider keeps its reason', () => {
    mount({ setModelLive: false })
    openMenu()
    expect(screen.getByTestId('target-provider-claude-code').hasAttribute('inert')).toBe(true)
    expect(screen.getByTestId('target-provider-local-llama').hasAttribute('inert')).toBe(false)
    const broken = screen.getByTestId('target-provider-broken')
    expect(broken.textContent).toContain('Endpoint unreachable')
    expect(screen.queryByTestId('routing-switch-hint-broken')).toBeNull()
    expect(within(broken).queryByRole('checkbox')).toBeNull()
  })
})
