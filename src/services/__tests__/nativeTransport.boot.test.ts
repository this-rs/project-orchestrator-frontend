import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const host = vi.hoisted(() => ({ invoke: vi.fn(), connect: vi.fn() }))
vi.mock('@tauri-apps/api/core', () => ({ invoke: host.invoke }))
vi.mock('@tauri-apps/plugin-websocket', () => ({ default: { connect: host.connect } }))

async function boot(url: string, marker?: boolean) {
  vi.stubGlobal('window', {
    __TAURI_INTERNALS__: {},
    __PO_NATIVE_TRANSPORT__: marker,
    location: new URL(url),
  })
  const env = await import('../env')
  await env.initBackendPort()
  return { env, transport: await import('../nativeTransport') }
}

beforeEach(() => {
  vi.resetModules()
  host.invoke.mockReset()
  host.connect.mockReset()
})

afterEach(() => vi.unstubAllGlobals())

describe('desktop transport startup', () => {
  it.each([
    ['2001:0db8:0:0:0:0:0:17', 7600, 'http://[2001:db8::17]:7600'],
    ['::ffff:192.0.2.17', 7600, 'http://[::ffff:c000:211]:7600'],
    ['0:0:0:0:0:0:0:1', 7600, 'http://localhost:7600'],
    ['0.0.0.0', 80, 'http://localhost'],
  ])('serializes %s port %i as the callback origin used by the browser', async (host, port, expected) => {
    const { desktopHttpOrigin } = await import('../nativeTransport')
    expect(desktopHttpOrigin(host, port)).toBe(expected)
  })

  it.each(['tauri://localhost/', 'https://tauri.localhost/'])(
    'uses the configured HTTP port on the older bundle at %s without probing IPC',
    async (url) => {
      host.invoke.mockImplementation(async (command: string) => {
        if (command === 'get_server_port') return 7742
        throw 'command po_transport not allowed by ACL'
      })
      const { env, transport } = await boot(url)

      expect(host.invoke.mock.calls).toEqual([['get_server_port']])
      expect(transport.isNativeLocal()).toBe(false)
      expect(env.getApiBase()).toBe('http://localhost:7742/api')
      expect(env.getAuthBase()).toBe('http://localhost:7742/auth')
      expect(env.localHttpOrigin()).toBe('http://localhost:7742')
      expect(env.wsUrl('/ws/events')).toBe('ws://127.0.0.1:7742/ws/events')
    },
  )

  it.each([
    ['http://192.0.2.8:7612', 'ws://192.0.2.8:7612'],
    ['http://[2001:db8::25]:7612', 'ws://[2001:db8::25]:7612'],
    ['https://legacy.example:7612', 'wss://legacy.example:7612'],
    ['http://tauri.localhost:7612', 'ws://tauri.localhost:7612'],
  ])('uses the document origin %s for HTTP and browser WebSocket', async (origin, wsOrigin) => {
    const fetch = vi.fn().mockResolvedValue(new Response('{}'))
    const connect = vi.fn()
    vi.stubGlobal('fetch', fetch)
    vi.stubGlobal('WebSocket', class { constructor(url: string) { connect(url) } })
    const { env, transport } = await boot(`${origin}/auth/callback?code=example`, true)
    const { createWebSocket } = await import('../wsAdapter')

    expect(transport.isNativeLocal()).toBe(false)
    expect(env.getAuthBase()).toBe(`${origin}/auth`)
    expect(env.localHttpOrigin()).toBe(origin)
    await transport.transportFetch(`${env.getApiBase()}/setup-status`)
    expect(fetch).toHaveBeenCalledWith(`${origin}/api/setup-status`, {})
    await createWebSocket(env.wsUrl('/ws/events'))
    expect(connect).toHaveBeenCalledWith(`${wsOrigin}/ws/events`)
    expect(host.connect).not.toHaveBeenCalled()
    expect(host.invoke).not.toHaveBeenCalled()
  })

  it.each([
    'command po_transport not found',
    'command po_transport not allowed by ACL',
  ])('keeps IPC on a marked bundle when the host reports %s', async (error) => {
    host.invoke.mockRejectedValue(error)
    const { env, transport } = await boot('tauri://localhost/', true)

    expect(host.invoke.mock.calls).toEqual([['po_transport']])
    expect(transport.getTransportInfo()).toMatchObject({ mode: 'ipc', engine: 'failed', engineError: error })
    expect(env.getApiBase()).toBe('/api')
    expect(env.localHttpOrigin()).toBeNull()
  })

  it('reports an invalid transport reply from the marked Windows bundle', async () => {
    host.invoke.mockResolvedValue({ transport: 'http' })
    const { transport } = await boot('http://tauri.localhost/', true)

    expect(host.invoke.mock.calls).toEqual([['po_transport']])
    expect(transport.getTransportInfo()).toMatchObject({ mode: 'ipc', engine: 'failed' })
  })

  it('refreshes exposure after the first successful setup status on a slowly starting engine', async () => {
    const http = { enabled: true, bindAddr: '2001:db8::25', port: 7612, listening: true }
    host.invoke.mockResolvedValueOnce({ transport: 'ipc', engine: 'starting' })
    host.invoke.mockImplementation(async (command: string) => {
      if (command === 'po_transport') return { transport: 'ipc', engine: 'ready', http }
      return { status: 200, headers: [], body: '{"configured":true}' }
    })
    const { env } = await boot('tauri://localhost/', true)

    expect(env.localHttpOrigin()).toBeNull()
    await expect(env.fetchSetupStatus()).resolves.toBe(true)
    expect(env.localHttpOrigin()).toBe('http://[2001:db8::25]:7612')
    await expect(env.fetchSetupStatus()).resolves.toBe(true)
    expect(host.invoke.mock.calls.map(([command]) => command)).toEqual([
      'po_transport', 'po_request', 'po_transport', 'po_request',
    ])
  })
})
