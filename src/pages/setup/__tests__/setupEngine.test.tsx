import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, render, screen, fireEvent, waitFor, configure } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { Provider, createStore } from 'jotai'
import { setupConfigAtom, setupStepAtom, chatEngineChosenAtom, defaultSetupConfig, withSetupModelFallback, type SetupConfig } from '@/atoms/setup'

const invokeMock = vi.hoisted(() => vi.fn())
const envMock = vi.hoisted(() => ({ tauri: true, native: false }))

vi.mock('@tauri-apps/api/core', () => ({ invoke: invokeMock }))
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn(async () => () => {}) }))
vi.mock('@/services/env', () => ({
  get isTauri() {
    return envMock.tauri
  },
  fetchSetupStatus: vi.fn().mockResolvedValue(false),
}))
vi.mock('@/services/nativeTransport', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/services/nativeTransport')>()),
  isNativeLocal: () => envMock.native,
}))
vi.mock('@/hooks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/hooks')>()),
  useToast: () => ({ success: vi.fn(), error: vi.fn() }),
  useDragRegion: () => () => {},
}))

import { installMatchMedia } from '@/pages/__tests__/testUtils'
import { AuthPage } from '../AuthPage'
import { ChatPage } from '../ChatPage'
import { LaunchPage } from '../LaunchPage'
import { SetupWizard } from '../SetupWizard'

function renderWith(ui: React.ReactElement, patch: Partial<SetupConfig> = {}, step = 2) {
  const store = createStore()
  store.set(setupConfigAtom, { ...defaultSetupConfig, embeddingProvider: 'disabled', ...patch })
  store.set(setupStepAtom, step)
  render(
    <Provider store={store}>
      <MemoryRouter>{ui}</MemoryRouter>
    </Provider>,
  )
  return store
}

function cli(installed: boolean) {
  invokeMock.mockImplementation(async (cmd: string) => {
    if (cmd === 'check_cli_status') return { installed, version: installed ? '1.0.0' : null }
    if (cmd === 'generate_config') return '/tmp/config.yaml'
    return null
  })
}

// Waits are on the REAL state (the CLI check answered, the button enabled); this
// timeout is only a ceiling for a loaded machine, never the thing being measured.
configure({ asyncUtilTimeout: 30_000 })
// jsdom has no matchMedia; the setup chrome reads it (Reveal → useReducedMotion, HaloPointer).
installMatchMedia()

const next = () => screen.getByRole('button', { name: /next/i })

/** A login account the server will enforce: what another engine than Claude Code needs (B1). */
const WITH_LOGIN: Partial<SetupConfig> = { authMode: 'password', rootEmail: 'admin@example.com', rootPassword: 'correct-horse' }

describe('setup wizard: legacy shell and native HTTP listener', () => {
  beforeEach(() => {
    invokeMock.mockReset()
    envMock.tauri = true
    envMock.native = false
  })

  it('a legacy shell offers its OIDC callback despite the default native listener flag', () => {
    renderWith(<AuthPage />, { authMode: 'oidc', serverPort: 7742, httpEnabled: false }, 1)
    expect(screen.getByText('http://localhost:7742/auth/callback')).toBeTruthy()
    expect(screen.queryByText(/there is no local callback/)).toBeNull()
  })

  it.each(['192.0.2.23', '2001:db8::23'])('shows the selected native listener %s to the OIDC provider', (address) => {
    envMock.native = true
    renderWith(<AuthPage />, { authMode: 'oidc', serverPort: 7742, httpEnabled: true, httpBindAddr: address }, 1)
    const host = address.includes(':') ? `[${address}]` : address
    expect(screen.getByText(`http://${host}:7742/auth/callback`)).toBeTruthy()
  })

  it('the native shell only shows an unavailable callback when HTTP is off', () => {
    envMock.native = true
    renderWith(<AuthPage />, { authMode: 'oidc', httpEnabled: false }, 1)
    expect(screen.queryByText('http://localhost:6600/auth/callback')).toBeNull()
    expect(screen.getByText(/there is no local callback/)).toBeTruthy()
  })

  it.each([
    { native: false, enabled: false, address: '127.0.0.1' },
    { native: true, enabled: true, address: '127.0.0.1' },
    { native: true, enabled: true, address: '0.0.0.0' },
  ])('configures the IPv4 loopback MCP proxy (native: $native, bind: $address)', async ({ native, enabled, address }) => {
    envMock.native = native
    cli(true)
    renderWith(<ChatPage />, { chatProvider: 'claude-code', serverPort: 7742, httpEnabled: enabled, httpBindAddr: address })
    fireEvent.click(await screen.findByRole('button', { name: 'Configure MCP' }))
    await waitFor(() => expect(invokeMock).toHaveBeenCalledWith('setup_claude_code', { serverUrl: 'http://localhost:7742/mcp/sse' }), { timeout: 1_000 })
  })

  it.each([
    { enabled: false, address: '127.0.0.1' },
    { enabled: true, address: '2001:db8::23' },
    { enabled: true, address: '192.0.2.23' },
  ])('the native shell omits the proxy shortcut without IPv4 loopback (HTTP: $enabled, bind: $address)', async ({ enabled, address }) => {
    envMock.native = true
    cli(true)
    renderWith(<ChatPage />, { chatProvider: 'claude-code', httpEnabled: enabled, httpBindAddr: address })
    await screen.findByText('Claude Code CLI is installed')
    expect(screen.queryByRole('button', { name: 'Configure MCP' })).toBeNull()
    expect(invokeMock).not.toHaveBeenCalledWith('setup_claude_code', expect.anything())
  })

  it('the legacy summary omits the inactive native listener setting', () => {
    renderWith(<LaunchPage />, { httpEnabled: false }, 3)
    expect(screen.queryByText('HTTP server')).toBeNull()
  })
})

describe('setup wizard: chat engine choice', () => {
  beforeEach(() => {
    invokeMock.mockReset()
    envMock.tauri = true
  })

  it('B4: CLI absent → Claude Code is not preselected, the step passes without it, install stays offered', async () => {
    cli(false)
    const store = renderWith(<SetupWizard />, WITH_LOGIN)
    await waitFor(() => expect(invokeMock).toHaveBeenCalledWith('check_cli_status'))
    expect(await screen.findByTestId('setup-cli-absent-note')).toBeTruthy()
    expect(store.get(setupConfigAtom).chatProvider).toBe('none')
    expect((screen.getByRole('radio', { name: /^Claude Code/ }) as HTMLElement).getAttribute('aria-checked')).toBe('false')
    expect(screen.queryByText('Claude Code CLI')).toBeNull()
    await waitFor(() => expect((next() as HTMLButtonElement).disabled).toBe(false))
  })

  it('B4: Claude Code picked without its CLI → optional banner with install, Next not greyed', async () => {
    cli(false)
    renderWith(<SetupWizard />)
    await waitFor(() => expect(invokeMock).toHaveBeenCalledWith('check_cli_status'))
    fireEvent.click(await screen.findByRole('radio', { name: /^Claude Code/ }))
    expect(await screen.findByText('Claude Code is not installed')).toBeTruthy()
    expect(screen.queryByText('Claude Code CLI is required')).toBeNull()
    expect(screen.getByRole('button', { name: /Install Claude Code CLI/ })).toBeTruthy()
    await waitFor(() => expect((next() as HTMLButtonElement).disabled).toBe(false))
  })

  it('CLI present → Claude Code is preselected and the step can be passed', async () => {
    cli(true)
    const store = renderWith(<SetupWizard />)
    await waitFor(() => expect(store.get(setupConfigAtom).chatProvider).toBe('claude-code'))
    expect(await screen.findByText('Claude Code CLI')).toBeTruthy()
    await waitFor(() => expect((next() as HTMLButtonElement).disabled).toBe(false))
  })

  it('a choice the user made is not undone by the CLI detection', async () => {
    cli(false)
    const store = createStore()
    store.set(setupConfigAtom, { ...defaultSetupConfig, embeddingProvider: 'disabled', chatProvider: 'claude-code' })
    store.set(chatEngineChosenAtom, true)
    store.set(setupStepAtom, 2)
    render(
      <Provider store={store}>
        <MemoryRouter><SetupWizard /></MemoryRouter>
      </Provider>,
    )
    await screen.findByText('Claude Code is not installed')
    expect(store.get(setupConfigAtom).chatProvider).toBe('claude-code')
  })

  it('a click made while the CLI detection is still running is not undone when it answers', async () => {
    let answer: (v: unknown) => void = () => {}
    invokeMock.mockImplementation((cmd: string) =>
      cmd === 'check_cli_status' ? new Promise((resolve) => { answer = resolve }) : Promise.resolve(null),
    )
    const store = renderWith(<ChatPage />, WITH_LOGIN)
    await waitFor(() => expect(invokeMock).toHaveBeenCalledWith('check_cli_status'))
    fireEvent.click(screen.getByRole('radio', { name: /another provider/i }))
    await act(async () => { answer({ installed: true, version: '1.0.0' }) })
    await waitFor(() => expect(store.get(setupConfigAtom).claudeCodeDetected).toBe(true))
    expect(store.get(setupConfigAtom).chatProvider).toBe('none')
  })

  it('another provider: no CLI needed, Claude fields hidden, step passable with a login account', async () => {
    cli(true)
    renderWith(<SetupWizard />, WITH_LOGIN)
    await screen.findByText('Claude Code CLI')
    fireEvent.click(screen.getByRole('radio', { name: /another provider/i }))
    // The click re-renders asynchronously: wait for the Claude fields to go before asserting they are gone.
    await waitFor(() => expect(screen.queryByText('Claude Code CLI')).toBeNull())
    expect(screen.queryByText('Default Model')).toBeNull()
    expect(screen.queryByText('Configure MCP')).toBeNull()
    expect(screen.getByTestId('setup-no-engine-note').textContent).toMatch(/Settings/)
    await waitFor(() => expect((next() as HTMLButtonElement).disabled).toBe(false))
  })

  it('B4: a local search model not downloaded yet does not block the step; continuing is offered', async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === 'check_cli_status') return { installed: false, version: null }
      if (cmd === 'check_embedding_model') return { available: false, cachePath: null, estimatedSizeMb: 1100 }
      return null
    })
    renderWith(<SetupWizard />, { ...WITH_LOGIN, embeddingProvider: 'local' })
    expect(await screen.findByTestId('setup-embedding-later')).toBeTruthy()
    await waitFor(() => expect((next() as HTMLButtonElement).disabled).toBe(false))
  })

  it('going on without the local model starts no download of its own (it would race the server start), and says the first start may be long', async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === 'check_cli_status') return { installed: false, version: null }
      if (cmd === 'check_embedding_model') return { available: false, cachePath: null, estimatedSizeMb: 1100 }
      return null
    })
    const store = renderWith(<SetupWizard />, { ...WITH_LOGIN, embeddingProvider: 'local', embeddingFastembedModel: 'bge-small-en-v1.5' })
    const note = await screen.findByTestId('setup-embedding-later')
    expect(note.textContent).toMatch(/several minutes/)
    expect(note.textContent).not.toMatch(/background/)
    await waitFor(() => expect((next() as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(next())
    await waitFor(() => expect(store.get(setupStepAtom)).toBe(3))
    await act(async () => {})
    expect(invokeMock).not.toHaveBeenCalledWith('download_embedding_model', expect.anything())
  })

  it('the "Download the model" button still downloads it', async () => {
    invokeMock.mockImplementation(async (cmd: string) => {
      if (cmd === 'check_cli_status') return { installed: false, version: null }
      if (cmd === 'check_embedding_model') return { available: false, cachePath: null, estimatedSizeMb: 150 }
      if (cmd === 'download_embedding_model') return { success: true, modelPath: '/m', error: null }
      return null
    })
    renderWith(<ChatPage />, { ...WITH_LOGIN, embeddingProvider: 'local', embeddingFastembedModel: 'bge-small-en-v1.5' })
    fireEvent.click(await screen.findByRole('button', { name: /Download the model/ }))
    await waitFor(() =>
      expect(invokeMock).toHaveBeenCalledWith('download_embedding_model', { modelName: 'bge-small-en-v1.5' }),
    )
    expect(await screen.findByText('Search model downloaded and ready')).toBeTruthy()
  })

  it('web mode: the login banner is a status, not an alert, when the step opens', async () => {
    envMock.tauri = false
    renderWith(<ChatPage />)
    await screen.findByTestId('setup-auth-required')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('B1: another engine without a login account → Next blocked, the reason said, a way back to Authentication', async () => {
    cli(false)
    const store = renderWith(<SetupWizard />)
    const reason = await screen.findByTestId('setup-auth-required')
    expect(reason.textContent).toMatch(/only runs Claude Code/)
    expect(screen.getByText('Another provider needs a login account')).toBeTruthy()
    await waitFor(() => expect((next() as HTMLButtonElement).disabled).toBe(true))
    fireEvent.click(screen.getByRole('button', { name: 'Set up a login account' }))
    expect(store.get(setupStepAtom)).toBe(1)
  })

  it('B1: a password without its account details still counts as no login', async () => {
    cli(false)
    renderWith(<SetupWizard />, { authMode: 'password', rootEmail: '', rootPassword: '' })
    await screen.findByTestId('setup-auth-required')
    await waitFor(() => expect((next() as HTMLButtonElement).disabled).toBe(true))
  })

  it('B1: Claude Code needs no login account', async () => {
    cli(true)
    renderWith(<SetupWizard />)
    await screen.findByText('Claude Code CLI')
    expect(screen.queryByTestId('setup-auth-required')).toBeNull()
    await waitFor(() => expect((next() as HTMLButtonElement).disabled).toBe(false))
  })

  it('B1: the Authentication step says why "No authentication" limits the chat to Claude Code', () => {
    renderWith(<AuthPage />, {}, 1)
    expect(screen.getByTestId('setup-auth-none-providers').textContent).toMatch(/only use Claude Code/)
  })

  it('selecting the engine writes chatProvider without touching Claude fields', async () => {
    cli(false)
    const store = renderWith(<ChatPage />)
    fireEvent.click(await screen.findByRole('radio', { name: /another provider/i }))
    const c = store.get(setupConfigAtom)
    expect(c.chatProvider).toBe('none')
    expect(c.chatClaudeCliPath).toBe('')
    expect(store.get(chatEngineChosenAtom)).toBe(true)
    fireEvent.click(screen.getByRole('radio', { name: /^Claude Code/ }))
    expect(store.get(setupConfigAtom).chatProvider).toBe('claude-code')
  })
})

describe('setup wizard: launch summary and generated config', () => {
  beforeEach(() => {
    invokeMock.mockReset()
    envMock.tauri = true
    cli(true)
  })

  it('summarises a non-Claude choice and links to /settings after generation', async () => {
    renderWith(<LaunchPage />, { chatProvider: 'none', chatModel: 'x' }, 3)
    expect(screen.getByText('Chat provider')).toBeTruthy()
    expect(screen.getByText(/To configure in Settings/)).toBeTruthy()
    expect(screen.queryByText('Chat Model')).toBeNull()
    expect(screen.queryByText('Auto-update CLI')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /generate config/i }))
    const link = await screen.findByRole('link', { name: /create the vault and add a chat provider/i })
    expect(link.getAttribute('href')).toBe('/settings')
    const [, args] = invokeMock.mock.calls.find((c) => c[0] === 'generate_config')!
    expect(args.config.chatProvider).toBe('none')
    expect(args.config.chatModel).toBe('')
    expect(args.config.chatClaudeCliPath).toBe('')
    expect(args.config.chatAutoUpdateCli).toBe(false)
  })

  it('Claude Code summary is unchanged and keeps the model fallback', async () => {
    renderWith(<LaunchPage />, { chatProvider: 'claude-code', chatModel: '' }, 3)
    expect(screen.getByText('Chat Model')).toBeTruthy()
    expect(screen.queryByText('Chat provider')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /generate config/i }))
    await waitFor(() => expect(invokeMock).toHaveBeenCalledWith('generate_config', expect.anything()))
    const [, args] = invokeMock.mock.calls.find((c) => c[0] === 'generate_config')!
    expect(args.config.chatProvider).toBe('claude-code')
    expect(args.config.chatModel).not.toBe('')
    expect(screen.queryByRole('link', { name: /add a chat provider/i })).toBeNull()
  })

  it('withSetupModelFallback never invents Claude values for another provider', () => {
    const out = withSetupModelFallback({ ...defaultSetupConfig, chatProvider: 'none' as const, chatClaudeCliPath: '/x', chatAutoUpdateCli: true })
    expect(out.chatModel).toBe('')
    expect(out.chatClaudeCliPath).toBe('')
    expect(out.chatAutoUpdateCli).toBe(false)
  })
})

describe('setup wizard: re-reading an existing config', () => {
  beforeEach(() => {
    invokeMock.mockReset()
    envMock.tauri = true
    window.history.pushState({}, '', '/setup?from=tray')
  })

  async function reread(existing: Record<string, unknown>) {
    invokeMock.mockImplementation(async (cmd: string) => (cmd === 'read_config' ? existing : null))
    const { trayNavigationAtom } = await import('@/atoms/setup')
    const store = createStore()
    store.set(trayNavigationAtom, true)
    store.set(setupStepAtom, 3)
    render(
      <Provider store={store}>
        <MemoryRouter>
          <SetupWizard />
        </MemoryRouter>
      </Provider>,
    )
    await waitFor(() => expect(invokeMock).toHaveBeenCalledWith('read_config'))
    await waitFor(() => expect(store.get(setupConfigAtom).serverPort).toBe(7777))
    return store
  }

  it('a config without chatProvider is Claude Code', async () => {
    const store = await reread({ serverPort: 7777, chatModel: 'claude-opus-4' })
    expect(store.get(setupConfigAtom).chatProvider).toBe('claude-code')
    expect(store.get(setupConfigAtom).chatModel).toBe('claude-opus-4')
  })

  it('chatProvider "none" is kept', async () => {
    const store = await reread({ serverPort: 7777, chatProvider: 'none' })
    expect(store.get(setupConfigAtom).chatProvider).toBe('none')
  })
})
