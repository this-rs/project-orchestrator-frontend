/**
 * One card per typed provider failure: what it says, and the action it offers.
 *
 * Run with: npx vitest run src/components/chat/ProviderStateCard.test.tsx
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { Provider, createStore } from 'jotai'
import { MemoryRouter } from 'react-router-dom'
import type { ProviderErrorInfo } from '@/types/provider'

const status = vi.fn()
const list = vi.fn()
const unlock = vi.fn()
vi.mock('@/services/vault', async (orig) => ({
  ...(await orig<typeof import('@/services/vault')>()),
  vaultApi: { unlock: (...a: unknown[]) => unlock(...a) },
}))
vi.mock('@/services/providers', () => ({
  providersApi: { status: (...a: unknown[]) => status(...a), list: (...a: unknown[]) => list(...a) },
}))

import { chatSessionPermissionOverrideAtom, providersAtom, providersLoadStateAtom } from '@/atoms'
import { NO_PROVIDER_ERROR, retryBySendingText, sandboxTrustRefusedText } from '@/constants/providerErrors'
import { ProviderStateCard } from './ProviderStateCard'

function mount(error: ProviderErrorInfo, props: Partial<Parameters<typeof ProviderStateCard>[0]> = {}) {
  const store = createStore()
  render(
    <Provider store={store}>
      <MemoryRouter>
        <ProviderStateCard error={error} {...props} />
      </MemoryRouter>
    </Provider>,
  )
  // The card is announced (role="alert") whatever its tone.
  const card = screen.getByRole('alert')
  return { store, card, link: (name: RegExp | string) => within(card).getByRole('link', { name }) }
}

const err = (code: ProviderErrorInfo['code'], extra: Partial<ProviderErrorInfo> = {}): ProviderErrorInfo => ({
  code,
  message: '',
  ...extra,
})

beforeEach(() => {
  status.mockReset()
  list.mockReset()
  unlock.mockReset()
})

describe('ProviderStateCard', () => {
  it('auth_required — never offers a plain Retry, even when the server says retryable', () => {
    const { card } = mount(err('auth_required', { provider_id: 'codex', retryable: true }), { onRetry: vi.fn() })
    expect(within(card).queryByRole('button', { name: /^retry$/i })).toBeNull()
  })

  it('no_provider — links to the provider settings', () => {
    const { card, link } = mount(NO_PROVIDER_ERROR)
    expect(card.getAttribute('data-error-code')).toBe('no_provider')
    expect(card.textContent).toContain('No provider available')
    expect(link(/provider settings/i).getAttribute('href')).toBe('/providers')
  })

  it('endpoint_not_allowed — names the project and the origin, links to the project consent', () => {
    const { card, link } = mount(err('endpoint_not_allowed', { project_slug: 'demo', origin: 'https://api.deepseek.com', consent_scope: 'project' }))
    expect(card.textContent).toContain('Project "demo"')
    expect(card.textContent).toContain('https://api.deepseek.com')
    expect(link(/consent/i).getAttribute('href')).toBe('/providers?project=demo#consent')
  })

  it('endpoint_not_allowed — falls back on the project the chat is about', () => {
    const { card, link } = mount(err('endpoint_not_allowed', { origin: 'http://localhost:8080', consent_scope: 'project' }), { projectSlug: 'alpha' })
    expect(card.textContent).toContain('Project "alpha"')
    expect(link(/consent/i).getAttribute('href')).toBe('/providers?project=alpha#consent')
  })

  it('auth_required — shows the command to run, copies it, and Re-check asks the status and reloads the list', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.assign(navigator, { clipboard: { writeText } })
    status.mockResolvedValue({ status: 'healthy' })
    list.mockResolvedValue({ providers: [{ id: 'codex', kind: 'codex', label: 'Codex', health: { status: 'healthy' }, models: [] }] })
    const { card, store } = mount(err('auth_required', { provider_id: 'codex', login_hint: 'codex login', message: 'Codex is not signed in' }))

    const command = card.querySelector('code')
    expect(command?.textContent).toBe('codex login')
    expect(card.textContent).toContain('does not sign in for you')

    fireEvent.click(within(card).getByRole('button', { name: /copy the command/i }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('codex login'))

    fireEvent.click(within(card).getByRole('button', { name: /re-check/i }))
    await waitFor(() => expect(status).toHaveBeenCalledWith('codex'))
    await waitFor(() => expect(store.get(providersLoadStateAtom)).toBe('ready'))
    expect(store.get(providersAtom)?.providers[0].id).toBe('codex')
    expect((await within(card).findByRole('status')).textContent).toContain('Signed in')
    // Never a "Retry" that would pretend to sign in.
    expect(within(card).queryByRole('button', { name: /^retry$/i })).toBeNull()
  })

  it('auth_required for an unreadable vault key — gives the steps with links, not a command to copy', async () => {
    const login_hint = "store the provider key in the vault and grant it to provider instance 'deepseek'"
    const { card, link } = mount(
      err('auth_required', {
        provider_id: 'deepseek',
        login_hint,
        message: 'The provider requires a login before it can be used.',
      }),
    )
    expect(card.textContent).toContain('Vault key access required')
    expect(card.textContent).not.toMatch(/sign-in required|requires a login/i)
    // A sentence about the vault is never offered as a shell command.
    expect(card.querySelector('code')).toBeNull()
    expect(within(card).queryByRole('button', { name: /copy the command/i })).toBeNull()
    expect(card.textContent).toContain('Agent access does not cover providers')
    expect(card.textContent).not.toContain('has expired')
    const steps = within(card).getByTestId('auth-vault-steps')
    expect(within(steps).getAllByRole('listitem')).toHaveLength(3)
    expect(link(/open the vault/i).getAttribute('href')).toBe('/vault')
    expect(link(/open the instance settings/i).getAttribute('href')).toBe('/providers?instance=deepseek')
    status.mockResolvedValue({ status: 'auth_required', login_hint })
    list.mockResolvedValue({ providers: [] })
    fireEvent.click(within(card).getByRole('button', { name: /re-check/i }))
    expect((await within(card).findByRole('status')).textContent).toContain('Vault key access required')
  })

  it('a native result without a hint uses only the named API instance and its credential reference', async () => {
    const { card, store } = mount(err('auth_required', { provider_id: 'deepseek' }))
    act(() => store.set(providersAtom, { providers: [{
      id: 'deepseek', kind: 'openai_compatible', label: 'DeepSeek',
      credential_ref: 'vault:ds-key', health: { status: 'unknown' }, models: [],
    }] }))
    expect(await within(card).findByTestId('auth-vault-steps')).toBeTruthy()
    expect(card.textContent).toContain('ds-key')
    expect(card.textContent).not.toMatch(/sign-in required/i)
  })

  it('an old anonymous auth failure does not invent a CLI command or target a provider', () => {
    const { card } = mount(err('auth_required', { message: 'The provider requires a login before it can be used.' }))
    expect(card.textContent).not.toMatch(/sign-in required|command below|requires a login/i)
    expect(within(card).queryByTestId('auth-vault-steps')).toBeNull()
    expect(within(card).getByRole('link', { name: /instance settings/i }).getAttribute('href')).toBe('/providers')
  })

  it('auth_required for a missing env variable — names the variable, no command', () => {
    const { card } = mount(
      err('auth_required', { provider_id: 'x', login_hint: 'set the environment variable DEEPSEEK_KEY on the server' }),
    )
    expect(card.querySelector('code')).toBeNull()
    expect(card.textContent).toContain('DEEPSEEK_KEY')
  })

  it('auth_required — a healthy re-check turns the card into "restored" and offers to send again', async () => {
    status.mockResolvedValue({ status: 'healthy' })
    list.mockResolvedValue({ providers: [] })
    const onRetry = vi.fn()
    const { card } = mount(
      err('auth_required', {
        provider_id: 'deepseek',
        login_hint: "store the provider key in the vault and grant it to provider instance 'deepseek'",
      }),
      { onRetry },
    )
    expect(card.getAttribute('data-tone')).toBe('error')
    fireEvent.click(within(card).getByRole('button', { name: /re-check/i }))
    await waitFor(() => expect(card.textContent).toContain('The provider answers again'))
    expect(card.textContent).not.toMatch(/sign-in|signed in/i)
    // No more red alarm and no more procedure: the way is open.
    expect(card.getAttribute('data-tone')).toBe('warning')
    expect(within(card).queryByTestId('auth-vault-steps')).toBeNull()
    fireEvent.click(within(card).getByRole('button', { name: /send again/i }))
    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it('auth_required — still signed out after a re-check is said, not hidden', async () => {
    status.mockResolvedValue({ status: 'auth_required', login_hint: 'codex login' })
    list.mockResolvedValue({ providers: [] })
    const { card } = mount(err('auth_required', { provider_id: 'codex', login_hint: 'codex login' }))
    fireEvent.click(within(card).getByRole('button', { name: /re-check/i }))
    expect((await within(card).findByRole('status')).textContent).toContain('Still not signed in')
  })

  it('credentials_locked — links to the vault and says there is no fallback', () => {
    const { card, link } = mount(err('credentials_locked'))
    expect(card.textContent).toContain('There is no fallback to another provider')
    expect(link(/vault/i).getAttribute('href')).toBe('/vault')
  })

  it('credentials_locked on Auto — unlocks in place, then sends again', async () => {
    const onRetry = vi.fn()
    unlock.mockResolvedValue({})
    const { card } = mount(err('credentials_locked', { fallbacks: [] }), { onRetry, onRetryWith: vi.fn() })
    expect(card.textContent).toContain('Unlock it to send your message.')
    expect(within(card).queryByTestId('locked-vault-fallback')).toBeNull()
    fireEvent.change(within(card).getByPlaceholderText(/passphrase/i), { target: { value: 'secret phrase' } })
    fireEvent.click(within(card).getByRole('button', { name: /^unlock$/i }))
    await waitFor(() => expect(onRetry).toHaveBeenCalledTimes(1))
    expect(unlock).toHaveBeenCalledWith('secret phrase', 60)
  })

  it('credentials_locked on Auto — offers the models that need no vault', () => {
    const onRetryWith = vi.fn()
    const fallbacks = [
      { provider_id: 'ollama', model: 'qwen3' },
      { provider_id: 'codex', model: 'gpt-5' },
    ]
    const { card } = mount(err('credentials_locked', { fallbacks }), { onRetry: vi.fn(), onRetryWith })
    expect(card.textContent).toContain('or continue on a model that needs no vault')
    const buttons = within(card).getAllByTestId('locked-vault-fallback')
    expect(buttons.map((b) => b.textContent)).toEqual(['Use qwen3 (ollama)', 'Use gpt-5 (codex)'])
    fireEvent.click(buttons[1])
    expect(onRetryWith).toHaveBeenCalledWith(fallbacks[1])
  })

  it('unauthorized — links to the instance in the settings', () => {
    const { link } = mount(err('unauthorized', { provider_id: 'deepseek' }))
    expect(link(/instance settings/i).getAttribute('href')).toBe('/providers?instance=deepseek')
  })

  it('endpoint_unreachable — shows the redacted detail and a working Retry', () => {
    const onRetry = vi.fn()
    const { card } = mount(err('endpoint_unreachable', { detail: 'connect ECONNREFUSED 127.0.0.1:8080' }), { onRetry })
    expect(card.querySelector('pre')?.textContent).toBe('connect ECONNREFUSED 127.0.0.1:8080')
    fireEvent.click(within(card).getByRole('button', { name: /retry/i }))
    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it('endpoint_unreachable — without a retry handler, says how to retry instead of a dead button', () => {
    const { card } = mount(err('endpoint_unreachable'))
    expect(within(card).queryByRole('button', { name: /retry/i })).toBeNull()
    expect(card.textContent).toContain(retryBySendingText())
  })

  it('model_no_tools — says to choose another model', () => {
    const { card } = mount(err('model_no_tools', { model: 'tiny-1b' }))
    expect(card.textContent).toContain('Model "tiny-1b" cannot call tools')
    expect(card.textContent).toContain('Choose another model')
  })

  it('context_too_small — gives needed and available tokens when known', () => {
    const { card } = mount(err('context_too_small', { needed: 48000, available: 8192 }))
    expect(card.textContent).toContain('48,000 tokens are needed, 8,192 are available')
  })

  it('context_too_small — without figures, still explains', () => {
    const { card } = mount(err('context_too_small'))
    expect(card.textContent).toContain('too small for this conversation')
    expect(card.textContent).not.toContain('undefined')
  })

  it('instance_not_found — cannot be resumed, offers a new conversation', () => {
    const onNewConversation = vi.fn()
    const { card } = mount(err('instance_not_found'), { onNewConversation })
    expect(card.textContent).toContain('has been deleted')
    fireEvent.click(within(card).getByRole('button', { name: /start a new conversation/i }))
    expect(onNewConversation).toHaveBeenCalledTimes(1)
    expect(within(card).queryByRole('button', { name: /retry/i })).toBeNull()
  })

  it('cli_not_found — names the missing program', () => {
    const { card } = mount(err('cli_not_found', { program: 'codex' }))
    expect(card.textContent).toContain('"codex" is not installed')
  })

  it('rate_limited — says how long to wait, Retry when retryable', () => {
    const onRetry = vi.fn()
    const { card } = mount(err('rate_limited', { retry_after_ms: 12_000, retryable: true }), { onRetry })
    expect(card.textContent).toContain('Try again in 12 s')
    fireEvent.click(within(card).getByRole('button', { name: /retry/i }))
    expect(onRetry).toHaveBeenCalled()
  })

  it('unsupported — names the capability', () => {
    const { card } = mount(err('unsupported', { capability: 'resume' }))
    expect(card.textContent).toContain('does not support "resume"')
  })

  it.each([
    ['overloaded', 'Provider overloaded'],
    ['timeout', 'The provider timed out'],
    ['process_exited', 'The provider process exited'],
    ['protocol', 'Unexpected answer from the provider'],
    ['turn_in_progress', 'A turn is already running'],
    ['invalid_request', 'Request refused'],
    ['closed', 'The session is closed'],
    ['provider_conflict', 'Provider conflict'],
  ] as const)('%s — a clean message, Retry only when the server says it is retryable', (code, title) => {
    const onRetry = vi.fn()
    const first = mount(err(code, { message: 'server sentence', retryable: true }), { onRetry })
    expect(first.card.textContent).toContain(title)
    expect(first.card.textContent).toContain('server sentence')
    fireEvent.click(within(first.card).getByRole('button', { name: /retry/i }))
    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it.each(['overloaded', 'timeout', 'process_exited', 'protocol', 'turn_in_progress', 'invalid_request', 'closed', 'provider_conflict', 'provider_error', 'provider_unknown', 'provider_unavailable'] as const)(
    '%s — no Retry when not retryable',
    (code) => {
      const { card } = mount(err(code, { retryable: false }), { onRetry: vi.fn() })
      expect(within(card).queryByRole('button', { name: /retry/i })).toBeNull()
    },
  )

  it('Dismiss is offered only when a handler is given', () => {
    const onDismiss = vi.fn()
    const { card } = mount(err('timeout'), { onDismiss })
    fireEvent.click(within(card).getByRole('button', { name: 'Dismiss' }))
    expect(onDismiss).toHaveBeenCalled()
  })

  it('renders outside a router too (a transcript mounted alone): links degrade to anchors', () => {
    render(<ProviderStateCard error={err('credentials_locked')} />)
    expect(screen.getByRole('link', { name: /vault/i }).getAttribute('href')).toBe('/vault')
  })
})

describe('ProviderStateCard — every code the backend can send', () => {
  const codes = [
    'security_gate_closed',
    'origin_mismatch',
    'endpoint_invalid_url',
    'endpoint_scheme_not_allowed',
    'endpoint_http_outside_loopback',
    'endpoint_credentials_in_url',
    'endpoint_host_missing',
    'endpoint_private_address',
    'envelope_unbound_token',
    'envelope_parent_not_found',
    'envelope_depth_exceeded',
    'envelope_too_many_children',
    'envelope_cwd_outside_parent',
    'envelope_add_dir_outside_parent',
    'envelope_project_mismatch',
    'envelope_workspace_mismatch',
    'envelope_not_a_child',
    'tool_not_in_profile',
    'endpoint_unresolvable',
    'endpoint_redirects_not_allowed',
    'credential_test_requires_saved_instance',
    'engine_unavailable',
  ] as const

  it.each(codes)('%s — has its own title and a sentence that says what to do', (code) => {
    const { card } = mount(err(code))
    expect(card.getAttribute('data-error-code')).toBe(code)
    const [title, sentence] = Array.from(card.querySelectorAll('p')).map((p) => p.textContent ?? '')
    expect(title.length).toBeGreaterThan(8)
    expect(sentence.length).toBeGreaterThan(30)
    expect(title).not.toBe(code)
  })

  it('security_gate_closed — says authentication must be on', () => {
    const { card } = mount(err('security_gate_closed'))
    expect(card.textContent).toMatch(/authentication/i)
  })

  it('provider_error — says it failed to open, offers another provider, and Retry only when retryable', () => {
    const { card, link } = mount(err('provider_error', { message: 'upstream said 502', retryable: true }), { onRetry: vi.fn() })
    expect(card.textContent).toContain('The provider failed to open the session')
    expect(card.textContent).toContain('upstream said 502')
    expect(link(/another provider/i).getAttribute('href')).toBe('/providers')
    expect(within(card).getByRole('button', { name: /retry/i })).toBeTruthy()
  })

  it('engine_unavailable — offers a new conversation, never a retry', () => {
    const onNewConversation = vi.fn()
    const { card } = mount(err('engine_unavailable', { retryable: true }), { onNewConversation, onRetry: vi.fn() })
    expect(within(card).queryByRole('button', { name: /^retry$/i })).toBeNull()
    fireEvent.click(within(card).getByRole('button', { name: /new conversation/i }))
    expect(onNewConversation).toHaveBeenCalled()
  })

  it('origin_mismatch — links to the project consent', () => {
    const { link } = mount(err('origin_mismatch', { project_slug: 'demo' }))
    expect(link(/consent/i).getAttribute('href')).toBe('/providers?project=demo#consent')
  })

  it.each(['endpoint_invalid_url', 'endpoint_private_address', 'endpoint_http_outside_loopback', 'endpoint_unresolvable', 'endpoint_redirects_not_allowed', 'credential_test_requires_saved_instance'] as const)('%s — links to the instance settings', (code) => {
    const { link } = mount(err(code, { provider_id: 'deepseek' }))
    expect(link(/instance settings/i).getAttribute('href')).toBe('/providers?instance=deepseek')
  })
})

describe('ProviderStateCard — trust refused for lack of a sandbox', () => {
  it('says it in French and offers to switch to « Demander », which sets the mode of the next opening', () => {
    const onRetry = vi.fn()
    const { store, card } = mount(
      err('unsupported', { capability: 'sandbox', message: 'The provider does not support this capability: sandbox.' }),
      { onRetry },
    )
    expect(card.textContent).toContain('“Rock’n roll” mode refused')
    expect(card.textContent).toContain(sandboxTrustRefusedText())
    fireEvent.click(within(card).getByRole('button', { name: 'Switch to Ask mode' }))
    expect(store.get(chatSessionPermissionOverrideAtom)).toBe('ask')
    expect(onRetry).toHaveBeenCalled()
  })

  it('also recognises the refusal from the server sentence alone', () => {
    const { card } = mount(err('unsupported', { message: 'The provider does not support this capability: sandbox.' }))
    expect(card.textContent).toContain(sandboxTrustRefusedText())
    expect(card.textContent).not.toContain('does not support this capability')
  })
})

describe('ProviderStateCard — tone (error vs warning)', () => {
  it('defaults to error tone (role="alert", red border)', () => {
    const { card } = mount(err('no_provider'))
    expect(card.getAttribute('role')).toBe('alert')
    expect(card.getAttribute('data-tone')).toBe('error')
    expect(card.className).toContain('border-red')
  })

  it('credentials_locked WITHOUT fallbacks → error tone', () => {
    const { card } = mount(err('credentials_locked'))
    expect(card.getAttribute('role')).toBe('alert')
    expect(card.getAttribute('data-tone')).toBe('error')
  })

  it('credentials_locked WITH fallbacks → warning tone auto-detected', () => {
    const fallbacks = [{ provider_id: 'ollama', model: 'qwen3' }]
    const { card } = mount(err('credentials_locked', { fallbacks }), { onRetry: vi.fn(), onRetryWith: vi.fn() })
    expect(card.getAttribute('role')).toBe('alert')
    expect(card.getAttribute('data-tone')).toBe('warning')
    expect(card.className).toContain('border-amber')
  })

  // Review of #354, finding 3: the tone follows what the card offers, not what the error carries.
  it('credentials_locked with fallbacks but no onRetryWith (none shown) → error tone', () => {
    const fallbacks = [{ provider_id: 'ollama', model: 'qwen3' }]
    const { card } = mount(err('credentials_locked', { fallbacks }), { onRetry: vi.fn() })
    expect(within(card).queryByTestId('locked-vault-fallback')).toBeNull()
    expect(card.getAttribute('data-tone')).toBe('error')
    expect(card.className).toContain('border-red')
  })

  it('credentials_locked with fallbacks in the transcript (no handlers) → error tone', () => {
    const fallbacks = [{ provider_id: 'ollama', model: 'qwen3' }]
    const { card } = mount(err('credentials_locked', { fallbacks }))
    expect(within(card).queryByTestId('locked-vault-fallback')).toBeNull()
    expect(card.getAttribute('data-tone')).toBe('error')
  })

  it('explicit tone prop overrides auto-detection', () => {
    const { card } = mount(err('instance_not_found'), { tone: 'warning' })
    expect(card.getAttribute('role')).toBe('alert')
    expect(card.getAttribute('data-tone')).toBe('warning')
    expect(card.className).toContain('border-amber')
  })

  it('explicit error tone on credentials_locked with fallbacks', () => {
    const fallbacks = [{ provider_id: 'ollama', model: 'qwen3' }]
    const { card } = mount(err('credentials_locked', { fallbacks }), { onRetry: vi.fn(), tone: 'error' })
    expect(card.getAttribute('role')).toBe('alert')
    expect(card.getAttribute('data-tone')).toBe('error')
  })
})
