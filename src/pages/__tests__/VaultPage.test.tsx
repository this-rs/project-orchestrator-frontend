/**
 * Stand-alone vault page (`/vault`, linked from chat cards).
 *
 * Checks what the page promises: names only (a value is never rendered),
 * grants readable as "what → who, until when", and changes locked behind the
 * passphrase when this tab holds no unlock proof (e.g. after a reload).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ApiError } from '@/services/api'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { SettingsErrorCard } from '@/components/settings/SettingsErrorCard'
import { VaultPage } from '../VaultPage'
import type { VaultOverview } from '@/services/vault'

let proofHeld = true
const overview = vi.fn<() => Promise<VaultOverview>>()
const unlock = vi.fn()
const createGrant = vi.fn()
const putSecret = vi.fn()
const deleteSecret = vi.fn()
const revokeGrant = vi.fn()
const listProviders = vi.fn()
vi.mock('@/services/providers', async (orig) => ({
  ...(await orig<typeof import('@/services/providers')>()),
  providersApi: { list: (...a: unknown[]) => listProviders(...a) },
}))
vi.mock('@/services/vault', async (orig) => ({
  ...(await orig<typeof import('@/services/vault')>()),
  vaultApi: {
    overview: () => overview(),
    unlock: (...a: unknown[]) => unlock(...a),
    createGrant: (...a: unknown[]) => createGrant(...a),
    putSecret: (...a: unknown[]) => putSecret(...a),
    deleteSecret: (...a: unknown[]) => deleteSecret(...a),
    revokeGrant: (...a: unknown[]) => revokeGrant(...a),
  },
  hasUnlockProof: () => proofHeld,
}))

const OPEN: VaultOverview = {
  initialized: true,
  unlocked_until: '2099-01-01T10:00:00Z',
  secret_count: 1,
  unavailable: null,
  secrets: [
    {
      name: 'acme-api-token',
      description: 'acme-api-token, vault default',
      created_at: '2026-10-01T00:00:00Z',
      updated_at: '2026-10-01T00:00:00Z',
    },
  ],
  grants: [
    {
      id: 'g1',
      secrets: { kind: 'names', names: ['acme-api-token'] },
      scope: { kind: 'project', value: 'po' },
      created_at: '2026-10-01T00:00:00Z',
      expires_at: '2099-01-02T00:00:00Z',
      note: 'requested: publish diagrams',
    },
  ],
  requests: [],
}

function mount() {
  render(
    <MemoryRouter>
      <VaultPage />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  proofHeld = true
  overview.mockReset()
  unlock.mockReset().mockImplementation(async () => { proofHeld = true })
  createGrant.mockReset().mockResolvedValue({})
  putSecret.mockReset().mockResolvedValue(undefined)
  deleteSecret.mockReset().mockResolvedValue(undefined)
  revokeGrant.mockReset().mockResolvedValue(undefined)
  listProviders.mockReset().mockResolvedValue({
    providers: [
      { id: 'claude-code', kind: 'claude_code', label: 'Claude Code', builtin: true, models: [] },
      { id: 'deepseek', kind: 'openai_compatible', label: 'DeepSeek', models: [] },
    ],
  })
})

describe('VaultPage', () => {
  it('shows names and grants, never a value, with the page chrome', async () => {
    overview.mockResolvedValue(OPEN)
    mount()
    expect(screen.getByRole('button', { name: /Back/ })).toBeTruthy()
    expect(await screen.findByText('acme-api-token, vault default')).toBeTruthy()
    expect(screen.getByText('Agent access')).toBeTruthy()
    expect(screen.getByText(/→ project po/)).toBeTruthy()
    expect(screen.getByText(/Open until/)).toBeTruthy()
    // The only value-bearing field is the empty "add a secret" input.
    const valueField = screen.getByLabelText('Secret value') as HTMLTextAreaElement
    expect(valueField.dataset.masked).toBe('true')
    expect(valueField.value).toBe('')
  })

  it('asks the passphrase before any change when this tab holds no proof', async () => {
    proofHeld = false
    overview.mockResolvedValue(OPEN)
    mount()
    expect(await screen.findByText(/enter the passphrase to make changes/)).toBeTruthy()
    expect(screen.queryByLabelText('Secret value')).toBeNull()
    expect((screen.getByRole('button', { name: 'Grant' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it.each([
    [403, 'this change needs the vault passphrase', 'Confirm'],
    [409, 'vault is locked', 'Unlock'],
  ] as const)('asks again after a rejected grant (%s), preserving the choice without replaying it', async (status, message, action) => {
    overview.mockResolvedValue(OPEN)
    listProviders.mockResolvedValue({ providers: [
      { id: 'deepseek', label: 'DeepSeek', credential_ref: 'vault:acme-api-token' },
    ] })
    createGrant.mockImplementationOnce(async () => {
      // withProof forgets the rejected proof before returning the error.
      proofHeld = false
      throw new ApiError(status, message)
    })
    mount()
    fireEvent.change(await screen.findByLabelText('Scope'), { target: { value: 'provider' } })
    await screen.findByRole('option', { name: 'DeepSeek' })
    fireEvent.change(screen.getByLabelText('Provider instance'), { target: { value: 'deepseek' } })
    fireEvent.change(screen.getByLabelText('Duration'), { target: { value: '60' } })
    const grant = screen.getByRole('button', { name: 'Grant' }) as HTMLButtonElement
    fireEvent.click(grant)

    const pass = await screen.findByLabelText('Vault passphrase')
    expect(grant.disabled).toBe(true)
    expect(screen.queryByLabelText('Secret value')).toBeNull()
    expect(unlock).not.toHaveBeenCalled()
    fireEvent.change(pass, { target: { value: 'test-only' } })
    fireEvent.click(screen.getByRole('button', { name: action }))
    await waitFor(() => expect(grant.disabled).toBe(false))
    expect(unlock).toHaveBeenCalledTimes(1)
    expect(createGrant).toHaveBeenCalledTimes(1)
    expect(revokeGrant).not.toHaveBeenCalled()
    expect(putSecret).not.toHaveBeenCalled()
    fireEvent.click(grant)
    await waitFor(() => expect(createGrant).toHaveBeenNthCalledWith(2, {
      secrets: { kind: 'names', names: ['acme-api-token'] },
      scope: { kind: 'provider', value: 'deepseek' },
      minutes: 60,
    }))
  })

  it('says so when the vault file cannot be read', async () => {
    overview.mockResolvedValue({ ...OPEN, unavailable: 'malformed file' })
    mount()
    expect((await screen.findByRole('alert')).textContent).toContain('malformed file')
  })

  it.each([true, false])('opens the actual provider grant from a refusal, without writing on navigation (proof: %s)', async (proof) => {
    proofHeld = proof
    overview.mockResolvedValue(OPEN)
    listProviders.mockResolvedValue({ providers: [
      { id: 'deepseek', label: 'DeepSeek', origin: 'https://api.deepseek.com', credential_ref: 'vault:acme-api-token' },
      { id: 'other', label: 'Other', credential_ref: 'vault:not-stored' },
    ] })
    const error = {
      code: 'auth_required' as const, message: '', provider_id: 'deepseek',
      login_hint: "store the provider key in the vault and grant it to provider instance 'deepseek'",
    }
    render(
      <MemoryRouter>
        <Routes>
          <Route path="/" element={<SettingsErrorCard error={error} />} />
          <Route path="/vault" element={<VaultPage />} />
        </Routes>
      </MemoryRouter>,
    )
    fireEvent.click(screen.getByRole('link', { name: 'Open the vault' }))
    await screen.findByText('https://api.deepseek.com')
    const field = (name: string) => screen.getByLabelText(name) as HTMLSelectElement
    expect(field('Scope').value).toBe('provider')
    expect(field('Provider instance').value).toBe('deepseek')
    expect(field('Secrets').value).toBe('acme-api-token')
    expect(createGrant).not.toHaveBeenCalled()
    expect(putSecret).not.toHaveBeenCalled()
    const grant = screen.getByRole('button', { name: 'Grant' }) as HTMLButtonElement
    expect(grant.disabled).toBe(!proof)
    if (!proof) return
    fireEvent.change(field('Provider instance'), { target: { value: 'other' } })
    expect(field('Secrets').value).toBe('')
    expect(grant.disabled).toBe(true)
    fireEvent.change(field('Provider instance'), { target: { value: 'deepseek' } })
    fireEvent.change(field('Duration'), { target: { value: '60' } })
    fireEvent.click(grant)
    await waitFor(() => expect(createGrant).toHaveBeenCalledExactlyOnceWith({
      secrets: { kind: 'names', names: ['acme-api-token'] },
      scope: { kind: 'provider', value: 'deepseek' },
      minutes: 60,
    }))
  })

  it.each([false, true])('distinguishes the every-agent deadline from this instance’s grant (has grant: %s)', async (hasGrant) => {
    const example = OPEN.grants[0]
    const instanceGrant = {
      ...example, id: 'target', scope: { kind: 'provider', value: 'deepseek' }, expires_at: '2099-01-12T12:00:00Z',
    }
    overview.mockResolvedValue({
      ...OPEN, grants: [
        { ...example, scope: { kind: 'anywhere' }, expires_at: '2099-01-19T12:00:00Z' },
        { ...instanceGrant, id: 'wrong-instance', scope: { kind: 'provider', value: 'other' } },
        { ...instanceGrant, id: 'wrong-key', secrets: { kind: 'names', names: ['unrelated'] } },
        ...(hasGrant ? [instanceGrant] : []),
      ],
    })
    listProviders.mockResolvedValue({ providers: [
      { id: 'deepseek', label: 'DeepSeek', credential_ref: 'vault:acme-api-token' },
    ] })
    mount()
    await screen.findByLabelText('Scope')
    fireEvent.change(screen.getByLabelText('Scope'), { target: { value: 'provider' } })
    await screen.findByRole('option', { name: 'DeepSeek' })
    fireEvent.change(screen.getByLabelText('Provider instance'), { target: { value: 'deepseek' } })
    const note = screen.getByTestId('provider-grant-status').textContent
    expect(note).toContain(hasGrant ? 'DeepSeek has a grant' : 'does not authorize DeepSeek')
    const deadline = new Date(hasGrant ? instanceGrant.expires_at : '2099-01-19T12:00:00Z')
    expect(note).toContain(deadline.toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }))
    fireEvent.change(screen.getByLabelText('Secrets'), { target: { value: '' } })
    expect(screen.queryByTestId('provider-grant-status')).toBeNull()
    expect(createGrant).not.toHaveBeenCalled()
    expect(revokeGrant).not.toHaveBeenCalled()
  })

  it('re-reads grant deadlines before the vault itself locks', async () => {
    vi.useFakeTimers()
    try {
      const deadline = new Date(Date.now() + 15 * 60_000).toISOString()
      const base = { ...OPEN, unlocked_until: new Date(Date.now() + 2 * 60 * 60_000).toISOString() }
      overview.mockResolvedValueOnce({ ...base, grants: [{ ...OPEN.grants[0], expires_at: deadline }] })
        .mockResolvedValue({ ...base, grants: [] })
      await act(async () => mount())
      expect(screen.getByText(/→ project po/)).toBeTruthy()
      await act(async () => { await vi.advanceTimersByTimeAsync(14 * 60_000) })
      expect(overview).toHaveBeenCalledTimes(1)
      await act(async () => { await vi.advanceTimersByTimeAsync(61_000) })
      expect(overview).toHaveBeenCalledTimes(2)
      expect(screen.queryByText(/→ project po/)).toBeNull()
      expect(screen.getByText(/Open until/)).toBeTruthy()
    } finally {
      vi.useRealTimers()
    }
  })

  it('never widens a named secret to all secrets on a scope change', async () => {
    overview.mockResolvedValue(OPEN)
    mount()
    const secrets = await screen.findByLabelText('Secrets') as HTMLSelectElement
    fireEvent.change(secrets, { target: { value: 'acme-api-token' } })
    for (const value of ['anywhere', 'project', 'provider', 'anywhere']) {
      fireEvent.change(screen.getByLabelText('Scope'), { target: { value } })
      expect(secrets.value).toBe('acme-api-token')
    }
    expect(createGrant).not.toHaveBeenCalled()
  })

  it.each(['anywhere', 'provider'])('clears a deleted named secret before granting to scope %s', async (scope) => {
    overview.mockResolvedValueOnce(OPEN).mockResolvedValue({ ...OPEN, secrets: [], secret_count: 0 })
    mount()
    fireEvent.change(await screen.findByLabelText('Scope'), { target: { value: scope } })
    if (scope === 'provider') {
      await screen.findByRole('option', { name: 'DeepSeek' })
      fireEvent.change(screen.getByLabelText('Provider instance'), { target: { value: 'deepseek' } })
    }
    const secrets = screen.getByLabelText('Secrets') as HTMLSelectElement
    fireEvent.change(secrets, { target: { value: 'acme-api-token' } })
    const grant = screen.getByRole('button', { name: 'Grant' }) as HTMLButtonElement
    expect(grant.disabled).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Delete the secret acme-api-token' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm deletion' }))
    await waitFor(() => expect(screen.queryByRole('option', { name: 'acme-api-token' })).toBeNull())
    expect(secrets.value).toBe('')
    expect(grant.disabled).toBe(true)
    fireEvent.click(grant)
    expect(createGrant).not.toHaveBeenCalled()
  })

  it('keeps the legal vault name "__all__" distinct from an all-secrets grant', async () => {
    overview.mockResolvedValue({ ...OPEN, secrets: [{ ...OPEN.secrets[0], name: '__all__' }] })
    mount()
    fireEvent.change(await screen.findByLabelText('Scope'), { target: { value: 'anywhere' } })
    fireEvent.change(screen.getByLabelText('Secrets'), { target: { value: '__all__' } })
    fireEvent.click(screen.getByRole('button', { name: 'Grant' }))
    expect(createGrant).toHaveBeenCalledExactlyOnceWith({
      secrets: { kind: 'names', names: ['__all__'] }, scope: { kind: 'anywhere' }, minutes: 1440,
    })
  })

  it('grants a secret to a provider instance (server-side read), for one named secret only', async () => {
    overview.mockResolvedValue(OPEN)
    mount()
    await screen.findByText('Agent access')
    fireEvent.change(screen.getByLabelText('Scope'), { target: { value: 'provider' } })
    const grant = screen.getByRole('button', { name: 'Grant' }) as HTMLButtonElement
    const instance = await screen.findByLabelText('Provider instance')
    await waitFor(() => expect(screen.getByRole('option', { name: 'DeepSeek' })).toBeTruthy())
    // The built-in Claude Code has no endpoint to authenticate to: not offered.
    expect(screen.queryByRole('option', { name: 'Claude Code' })).toBeNull()
    fireEvent.change(instance, { target: { value: 'deepseek' } })
    // "all secrets" cannot be granted to a provider: it is no longer offered, and the page says why Grant is off.
    expect(screen.queryByRole('option', { name: 'all secrets' })).toBeNull()
    expect((screen.getByLabelText('Secrets') as HTMLSelectElement).value).toBe('')
    expect(grant.disabled).toBe(true)
    expect(screen.getByTestId('provider-grant-why').textContent).toMatch(/one secret/)
    fireEvent.change(screen.getByLabelText('Secrets'), { target: { value: 'acme-api-token' } })
    expect(grant.disabled).toBe(false)
    fireEvent.click(grant)
    await waitFor(() =>
      expect(createGrant).toHaveBeenCalledWith(
        expect.objectContaining({
          secrets: { kind: 'names', names: ['acme-api-token'] },
          scope: { kind: 'provider', value: 'deepseek' },
        }),
      ),
    )
  })

  it('shows an existing provider grant as "Instance de provider : <id>", not as a blank scope', async () => {
    overview.mockResolvedValue({
      ...OPEN,
      grants: [{ ...OPEN.grants[0], id: 'g2', scope: { kind: 'provider', value: 'deepseek' } }],
    })
    mount()
    expect(await screen.findByText(/→ Provider instance: deepseek/)).toBeTruthy()
  })

  describe('secrets', () => {
    const KEY = '-----BEGIN OPENSSH PRIVATE KEY-----\nTOPSECRETLINE1\nTOPSECRETLINE2\n-----END OPENSSH PRIVATE KEY-----\n'
    const fill = (name: string, value: string) => {
      fireEvent.change(screen.getByLabelText('Secret name'), { target: { value: name } })
      fireEvent.change(screen.getByLabelText('Secret value'), { target: { value } })
    }
    const consoleSpies = () =>
      (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}))

    it('is masked by default, toggles, and gives the SSH hint', async () => {
      overview.mockResolvedValue(OPEN)
      mount()
      const field = (await screen.findByLabelText('Secret value')) as HTMLTextAreaElement
      expect(field.tagName).toBe('TEXTAREA')
      expect(field.dataset.masked).toBe('true')
      expect(field.className).toContain('text-security')
      expect(field.getAttribute('autocomplete')).toBe('off')
      expect(field.getAttribute('spellcheck')).toBe('false')
      fireEvent.click(screen.getByRole('button', { name: 'Show' }))
      expect(field.dataset.masked).toBe('false')
      fireEvent.click(screen.getByRole('button', { name: 'Hide' }))
      expect(field.dataset.masked).toBe('true')
      expect(screen.getByText(/dedicated key without a passphrase/)).toBeTruthy()
    })

    it('sends exactly {name, value} (multi-line kept) and clears the field', async () => {
      overview.mockResolvedValue(OPEN)
      mount()
      await screen.findByLabelText('Secret name')
      fill('ssh-vps', KEY)
      fireEvent.click(screen.getByRole('button', { name: 'Save' }))
      await waitFor(() => expect(putSecret).toHaveBeenCalledTimes(1))
      expect(putSecret).toHaveBeenCalledWith('ssh-vps', KEY, undefined)
      await waitFor(() => expect((screen.getByLabelText('Secret value') as HTMLTextAreaElement).value).toBe(''))
      expect(document.body.innerHTML).not.toContain('TOPSECRETLINE')
    })

    it('on failure: clears the value, guides to unlock, and echoes nothing (DOM, console)', async () => {
      const spies = consoleSpies()
      putSecret.mockRejectedValue(new ApiError(409, `vault is locked (${KEY})`))
      overview.mockResolvedValue(OPEN)
      mount()
      await screen.findByLabelText('Secret name')
      fill('ssh-vps', KEY)
      fireEvent.click(screen.getByRole('button', { name: 'Save' }))
      const alert = await screen.findByText(/The vault is locked/)
      expect(alert.textContent).toContain('unlock it')
      expect((screen.getByLabelText('Secret value') as HTMLTextAreaElement).value).toBe('')
      expect(document.body.innerHTML).not.toContain('TOPSECRETLINE')
      for (const spy of spies) expect(JSON.stringify(spy.mock.calls)).not.toContain('TOPSECRET')
      spies.forEach((x) => x.mockRestore())
    })

    it('rejects names the backend would reject', async () => {
      overview.mockResolvedValue(OPEN)
      mount()
      await screen.findByLabelText('Secret name')
      fill('bad name/x', KEY)
      expect(screen.getByText(/Invalid name/)).toBeTruthy()
      expect((screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true)
    })

    it('asks before overwriting an existing name', async () => {
      overview.mockResolvedValue(OPEN)
      mount()
      await screen.findByLabelText('Secret name')
      fill('acme-api-token', KEY)
      fireEvent.click(screen.getByRole('button', { name: 'Save' }))
      expect(putSecret).not.toHaveBeenCalled()
      expect(screen.getByText(/already exists/)).toBeTruthy()
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
      expect(putSecret).not.toHaveBeenCalled()
      fireEvent.click(screen.getByRole('button', { name: 'Save' }))
      fireEvent.click(screen.getByRole('button', { name: 'Replace' }))
      await waitFor(() => expect(putSecret).toHaveBeenCalledWith('acme-api-token', KEY, undefined))
    })

    it('deletes only after a second explicit click', async () => {
      overview.mockResolvedValue(OPEN)
      mount()
      fireEvent.click(await screen.findByRole('button', { name: 'Delete the secret acme-api-token' }))
      expect(deleteSecret).not.toHaveBeenCalled()
      fireEvent.click(screen.getByRole('button', { name: 'Confirm deletion' }))
      await waitFor(() => expect(deleteSecret).toHaveBeenCalledWith('acme-api-token'))
    })

    it('revokes a grant only after confirmation', async () => {
      overview.mockResolvedValue(OPEN)
      mount()
      fireEvent.click(await screen.findByRole('button', { name: 'Revoke' }))
      expect(revokeGrant).not.toHaveBeenCalled()
      fireEvent.click(screen.getByRole('button', { name: 'Confirm revocation' }))
      await waitFor(() => expect(revokeGrant).toHaveBeenCalledWith('g1'))
    })

    it('never renders a value field from the response, only metadata', async () => {
      overview.mockResolvedValue({
        ...OPEN,
        secrets: [{ ...OPEN.secrets[0], value: 'LEAKED-VALUE', size: 12 } as never],
      })
      mount()
      await screen.findByText(/created .* modified/)
      expect(document.body.innerHTML).not.toContain('LEAKED-VALUE')
    })

    it('lists pending agent requests with the shared answer card', async () => {
      overview.mockResolvedValue({
        ...OPEN,
        requests: [
          { id: 'r1', name: 'deploy-key', reason: 'deploy', session_id: 's1', exists: false, created_at: '2026-10-01T00:00:00Z' },
        ],
      })
      mount()
      expect(await screen.findByText('Pending requests')).toBeTruthy()
      expect(screen.getByText('deploy-key')).toBeTruthy()
    })
  })
})
