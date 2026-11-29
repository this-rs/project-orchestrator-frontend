/**
 * LoginPage after the design migration: the same chrome as the setup
 * assistant (display-3 title + lead), a form in a narrow column, ONE primary,
 * the sign-in provider as a secondary glass button next to a form (primary
 * when it is the only way in), a readable error, 16 px inputs on phones.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { Provider, createStore } from 'jotai'
import { authProvidersAtom, authProvidersLoadedAtom, authModeAtom, allowRegistrationAtom, authTokenAtom, currentUserAtom } from '@/atoms'
import { rememberReturnPath, peekReturnPath } from '@/services/authManager'
import type { AuthProviderInfo } from '@/types'
import { installMatchMedia } from './testUtils'

const getOidcAuthUrl = vi.fn()
const beginNativeOidc = vi.fn()
const completeNativeOidc = vi.fn()
const setAuthToken = vi.fn()

const desktop = vi.hoisted(() => ({
  native: false,
  origin: null as string | null,
  invoke: vi.fn(),
  listen: vi.fn(),
}))

vi.mock('@/services/env', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/services/env')>()),
  get isTauri() { return desktop.native },
  isNativeLocal: () => desktop.native,
  localHttpOrigin: () => desktop.origin,
}))
vi.mock('@tauri-apps/api/core', () => ({ invoke: desktop.invoke }))
vi.mock('@tauri-apps/api/event', () => ({ listen: desktop.listen }))

vi.mock('@/services', () => ({
  authApi: {
    getProviders: vi.fn(),
    getOidcAuthUrl: (...a: unknown[]) => getOidcAuthUrl(...a),
    beginNativeOidc: (...a: unknown[]) => beginNativeOidc(...a),
    completeNativeOidc: (...a: unknown[]) => completeNativeOidc(...a),
    loginWithPassword: vi.fn(),
    register: vi.fn(),
  },
  setAuthMode: vi.fn(),
  setAuthToken: (...a: unknown[]) => setAuthToken(...a),
}))

import { LoginPage } from '../LoginPage'

installMatchMedia()

type ProviderInfo = Pick<AuthProviderInfo, 'type' | 'name' | 'native' | 'native_scheme' | 'needs_http'>

function renderLogin(providers: ProviderInfo[], allowRegistration = false) {
  const store = createStore()
  store.set(authProvidersLoadedAtom, true)
  store.set(authModeAtom, 'required')
  store.set(authProvidersAtom, providers.map((p) => ({ ...p, id: p.type })))
  store.set(allowRegistrationAtom, allowRegistration)
  const view = render(
    <Provider store={store}>
      <MemoryRouter initialEntries={['/login']}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/setup" element={<div>Setup wizard</div>} />
          <Route path="/w/beta/plans/42" element={<div>Plan page</div>} />
          <Route path="/" element={<div>Overview</div>} />
        </Routes>
      </MemoryRouter>
    </Provider>,
  )
  return { ...view, store }
}

describe('LoginPage', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    desktop.native = false
    desktop.origin = null
    sessionStorage.clear()
  })

  it('brings a person back to the page they were on when the session had expired', () => {
    const store = createStore()
    store.set(authProvidersLoadedAtom, true)
    store.set(authModeAtom, 'required')
    store.set(authProvidersAtom, [{ type: 'password', name: 'Password' }] as never)
    store.set(authTokenAtom, 'jwt')
    render(
      <Provider store={store}>
        <MemoryRouter
          initialEntries={[{ pathname: '/login', state: { from: '/w/alpha/chat?session=abc' } }]}
        >
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/w/alpha/chat" element={<div>Chat page</div>} />
            <Route path="/" element={<div>Overview</div>} />
          </Routes>
        </MemoryRouter>
      </Provider>,
    )
    expect(screen.getByText('Chat page')).toBeTruthy()
    expect(screen.queryByText('Overview')).toBeNull()
  })

  it('falls back to the remembered path after a forced logout, then forgets it', () => {
    rememberReturnPath('/w/beta/plans/42')
    const store = createStore()
    store.set(authProvidersLoadedAtom, true)
    store.set(authModeAtom, 'required')
    store.set(authProvidersAtom, [{ type: 'password', name: 'Password' }] as never)
    store.set(authTokenAtom, 'jwt')
    render(
      <Provider store={store}>
        <MemoryRouter initialEntries={['/login']}>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/w/beta/plans/42" element={<div>Plan page</div>} />
            <Route path="/" element={<div>Overview</div>} />
          </Routes>
        </MemoryRouter>
      </Provider>,
    )
    expect(screen.getByText('Plan page')).toBeTruthy()
    expect(peekReturnPath()).toBeNull()
  })

  it('names the screen once in the display scale with a lead, and keeps one primary next to a secondary provider', () => {
    const { container } = renderLogin([
      { type: 'password', name: 'Password' },
      { type: 'oidc', name: 'Google' },
    ])
    const title = screen.getByRole('heading', { level: 1 })
    expect(title.textContent).toBe('Sign in')
    expect(title.className).toContain('display-3')
    expect(screen.getByText(/Use your email and password, or your Google account/)).toBeTruthy()
    expect(container.querySelectorAll('.display-2, .display-3')).toHaveLength(1)

    const primaries = container.querySelectorAll('.btn-primary')
    expect(primaries).toHaveLength(1)
    expect(primaries[0].textContent).toBe('Sign in')
    const oidc = screen.getByRole('button', { name: 'Sign in with Google' })
    expect(oidc.className).toContain('btn-secondary')
    // Inputs are 16 px on phones (DESIGN.md § 10).
    for (const input of Array.from(container.querySelectorAll('input'))) {
      expect(input.className).toContain('text-base')
    }
  })

  it('makes the provider the primary when it is the only way in', () => {
    const { container } = renderLogin([{ type: 'oidc', name: 'Okta' }])
    expect(screen.getByText(/Continue with your Okta account/)).toBeTruthy()
    const oidc = screen.getByRole('button', { name: 'Sign in with Okta' })
    expect(oidc.className).toContain('btn-primary')
    expect(container.querySelectorAll('.btn-primary')).toHaveLength(1)
  })

  it('shows a readable alert when the provider cannot start, and the button recovers', async () => {
    getOidcAuthUrl.mockRejectedValueOnce(new Error('discovery document unreachable'))
    renderLogin([{ type: 'oidc', name: 'Google', native: true }])
    fireEvent.click(screen.getByRole('button', { name: 'Sign in with Google' }))
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toMatch(/Sign-in could not start/)
    expect(alert.textContent).toMatch(/discovery document unreachable/)
    await waitFor(() => expect((screen.getByRole('button', { name: 'Sign in with Google' }) as HTMLButtonElement).disabled).toBe(false))
  })

  it('switches to the registration form through a text link, keeping one primary', () => {
    const { container } = renderLogin([{ type: 'password', name: 'Password' }], true)
    fireEvent.click(screen.getByRole('button', { name: 'No account yet? Create one' }))
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Create your account')
    expect(screen.getByText('Create the account you will sign in with.')).toBeTruthy()
    const primaries = container.querySelectorAll('.btn-primary')
    expect(primaries).toHaveLength(1)
    expect(primaries[0].textContent).toBe('Create account')
  })
})


describe('native OIDC on a desktop with exposure off', () => {
  const scheme = 'holdings.ffs.project-orchestrator'
  const provider = { type: 'oidc', name: 'Okta', native: true, native_scheme: scheme, needs_http: false } as const
  const authUrl = 'https://issuer.example/authorize?state=state-one'
  const returned = 'holdings.ffs.project-orchestrator:/oidc/callback?code=private&state=state-one'
  const unlisten = vi.fn()
  let onReturn: (event: { payload: { url: string } }) => void

  beforeEach(() => {
    vi.resetAllMocks()
    desktop.native = true
    desktop.origin = null
    sessionStorage.clear()
    beginNativeOidc.mockResolvedValue({ auth_url: authUrl, state: 'state-one', expires_in: 300 })
    desktop.listen.mockImplementation(async (_event, handler: typeof onReturn) => {
      onReturn = handler
      return unlisten
    })
    desktop.invoke.mockImplementation(async (command: string) => command === 'oidc_return_schemes' ? [scheme] : undefined)
  })

  const oidcButton = () => screen.getByRole('button', { name: 'Sign in with Okta' })
  const openCalls = () => desktop.invoke.mock.calls.filter(([command]) => command === 'open_url')
  const start = async () => {
    await waitFor(() => expect(oidcButton().matches(':disabled')).toBe(false))
    fireEvent.click(oidcButton())
  }

  it('opens the system browser after listening, exchanges a matching return only once, and restores navigation', async () => {
    rememberReturnPath('/w/beta/plans/42')
    const { store } = renderLogin([provider, { type: 'password', name: 'Password' }])
    const user = { id: 'u', email: 'user@example.test', name: 'User' }
    completeNativeOidc.mockResolvedValue({ token: 'desktop-jwt', user })

    await start()
    await waitFor(() => expect(desktop.invoke).toHaveBeenCalledWith('open_url', { url: authUrl }))
    expect(desktop.listen).toHaveBeenCalledWith('po://oidc-callback', expect.any(Function), { target: 'main' })
    expect(desktop.invoke).toHaveBeenNthCalledWith(1, 'oidc_return_schemes')
    expect(desktop.invoke).toHaveBeenNthCalledWith(2, 'oidc_return_schemes')
    expect(desktop.invoke.mock.invocationCallOrder[1]).toBeLessThan(beginNativeOidc.mock.invocationCallOrder[0])
    expect(desktop.listen.mock.invocationCallOrder[0]).toBeLessThan(desktop.invoke.mock.invocationCallOrder[2])
    expect(screen.getByRole('button', { name: 'Sign in', exact: true }).matches(':disabled')).toBe(true)

    // A delayed return from a different attempt must not consume the active one.
    await act(async () => {
      onReturn({ payload: { url: returned.replace('state-one', 'stale') } })
      onReturn({ payload: { url: returned + '&state=state-one' } })
    })
    expect(completeNativeOidc).not.toHaveBeenCalled()

    await act(async () => {
      onReturn({ payload: { url: returned } })
      onReturn({ payload: { url: returned } })
    })
    expect(completeNativeOidc).toHaveBeenCalledExactlyOnceWith(returned)
    expect(unlisten).toHaveBeenCalledTimes(1)
    expect(setAuthToken).toHaveBeenCalledWith('desktop-jwt')
    expect(store.get(authTokenAtom)).toBe('desktop-jwt')
    expect(store.get(currentUserAtom)).toEqual(user)
    expect(screen.getByText('Plan page')).toBeTruthy()
    expect(peekReturnPath()).toBeNull()
    expect(getOidcAuthUrl).not.toHaveBeenCalled()
  })

  it('cancels a pending browser return, removes the listener, and allows another attempt', async () => {
    renderLogin([provider])
    await start()
    await waitFor(() => expect(openCalls()).toHaveLength(1))
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(unlisten).toHaveBeenCalledTimes(1))

    await act(async () => onReturn({ payload: { url: returned } }))
    expect(completeNativeOidc).not.toHaveBeenCalled()
    expect(screen.queryByRole('alert')).toBeNull()
    await start()
    await waitFor(() => expect(openCalls()).toHaveLength(2))
  })

  it('redacts failed exchanges and resets the sign-in button', async () => {
    renderLogin([provider])
    completeNativeOidc.mockRejectedValueOnce(new Error(`failure with ${returned}`))
    await start()
    await waitFor(() => expect(openCalls()).toHaveLength(1))
    await act(async () => onReturn({ payload: { url: returned } }))

    expect((await screen.findByRole('alert')).textContent).not.toContain(returned)
    expect(screen.getByRole('button', { name: 'Sign in with Okta' }).matches(':disabled')).toBe(false)
    expect(setAuthToken).not.toHaveBeenCalled()
  })

  it('cleans up when opening the browser fails without showing its URL', async () => {
    desktop.invoke.mockImplementation(async (command: string) => {
      if (command === 'open_url') throw new Error(`cannot open ${authUrl}`)
      return [scheme]
    })
    renderLogin([provider])
    await start()

    expect((await screen.findByRole('alert')).textContent).not.toContain(authUrl)
    expect(unlisten).toHaveBeenCalledTimes(1)
    expect(completeNativeOidc).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Sign in with Okta' }).matches(':disabled')).toBe(false)
  })

  it('releases the sign-in screen when the pending transaction expires', async () => {
    beginNativeOidc.mockResolvedValueOnce({ auth_url: authUrl, state: 'state-one', expires_in: 0 })
    renderLogin([provider])
    await start()

    await screen.findByRole('alert')
    expect(unlisten).toHaveBeenCalledTimes(1)
    expect(completeNativeOidc).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Sign in with Okta' }).matches(':disabled')).toBe(false)
  })

  it.each([{}, { native: false, needs_http: true }, { native: true, needs_http: false }])('links an HTTP-only profile to reconfiguration while keeping password login available (%j)', (capabilities) => {
    renderLogin([{ type: 'oidc', name: 'Okta', ...capabilities }, { type: 'password', name: 'Password' }])
    expect(screen.getByText(/needs the HTTP server/)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Sign in with Okta' }).matches(':disabled')).toBe(true)
    expect(screen.getByRole('button', { name: 'Sign in', exact: true }).matches(':disabled')).toBe(false)

    const settings = screen.getByRole('link', { name: 'Settings' })
    expect(settings.getAttribute('href')).toBe('/setup?from=tray')
    fireEvent.click(settings)
    expect(screen.getByText('Setup wizard')).toBeTruthy()
    expect(beginNativeOidc).not.toHaveBeenCalled()
    expect(getOidcAuthUrl).not.toHaveBeenCalled()
    expect(desktop.invoke).not.toHaveBeenCalled()
  })

  it.each([
    ['an incompatible scheme', ['com.example.other']],
    ['no advertised capability', undefined],
    ['a refused capability check', new Error('command not allowed')],
  ])('offers reconfiguration with HTTP off and %s', async (_case, result) => {
    if (result instanceof Error) desktop.invoke.mockRejectedValue(result)
    else desktop.invoke.mockResolvedValue(result)
    renderLogin([provider])

    expect((await screen.findByRole('link', { name: 'Settings' })).getAttribute('href')).toBe('/setup?from=tray')
    expect(oidcButton().matches(':disabled')).toBe(true)
    expect(desktop.invoke).toHaveBeenCalledExactlyOnceWith('oidc_return_schemes')
    expect(beginNativeOidc).not.toHaveBeenCalled()
    expect(getOidcAuthUrl).not.toHaveBeenCalled()
    expect(openCalls()).toHaveLength(0)
  })

  it('checks again on click before starting and falls back to the available HTTP sign-in', async () => {
    desktop.origin = 'http://localhost:6600'
    desktop.invoke.mockResolvedValueOnce([scheme]).mockResolvedValueOnce([])
    getOidcAuthUrl.mockRejectedValueOnce(new Error('web OIDC error'))
    renderLogin([provider])

    await start()

    expect((await screen.findByRole('alert')).textContent).toContain('web OIDC error')
    expect(desktop.invoke).toHaveBeenCalledTimes(2)
    expect(beginNativeOidc).not.toHaveBeenCalled()
    expect(openCalls()).toHaveLength(0)
    expect(getOidcAuthUrl).toHaveBeenCalledTimes(1)
  })

  it('keeps the configured legacy desktop path when an HTTP callback is available', async () => {
    desktop.origin = 'http://localhost:6600'
    getOidcAuthUrl.mockRejectedValueOnce(new Error('web OIDC error'))
    renderLogin([{ type: 'oidc', name: 'Okta', native: false, needs_http: true }])
    await start()
    expect((await screen.findByRole('alert')).textContent).toContain('web OIDC error')
    expect(getOidcAuthUrl).toHaveBeenCalledTimes(1)
    expect(beginNativeOidc).not.toHaveBeenCalled()
  })
})
