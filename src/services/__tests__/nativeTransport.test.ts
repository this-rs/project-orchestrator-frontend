/**
 * #1343 — a desktop session with the HTTP listener OFF keeps its requests and
 * streams on IPC; web (and desktop-on-HTTP) keep fetch / WebSocket untouched.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const ipc = vi.hoisted(() => ({
  invoke: vi.fn(),
  channels: [] as { onmessage: (ev: unknown) => void }[],
}))
vi.mock('@tauri-apps/api/core', () => ({
  invoke: ipc.invoke,
  Channel: class {
    onmessage: (ev: unknown) => void = () => {}
    constructor() { ipc.channels.push(this) }
  },
}))

const getInfo = (nt: typeof import('../nativeTransport')) => nt.getTransportInfo()!

async function load(tauri: boolean, info: unknown) {
  vi.resetModules()
  if (tauri) (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {}
  else delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__
  ipc.invoke.mockImplementation(async (cmd: string) => {
    if (cmd === 'po_transport') {
      if (info === 'absent') throw `Command po_transport not found`
      if (info === 'broken') throw { kind: 'origin_refused' }
      if (info === 'refused') throw 'command po_transport not allowed by ACL'
      return info
    }
    throw new Error(`unexpected ${cmd}`)
  })
  const env = await import('../env')
  await env.initBackendPort()
  return { env, nt: await import('../nativeTransport') }
}

// Same JSON as desktop/src-tauri/src/ipc.rs (`TransportInfo`, camelCase).
const IPC_OFF = { transport: 'ipc', engine: 'ready', http: { enabled: false, bindAddr: '127.0.0.1', port: 6600, listening: false } }

describe('native-local desktop (HTTP listener OFF)', () => {
  let fetchSpy: ReturnType<typeof vi.fn>
  beforeEach(() => {
    ipc.invoke.mockReset(); ipc.channels.length = 0
    fetchSpy = vi.fn(); vi.stubGlobal('fetch', fetchSpy)
  })
  afterEach(() => { vi.unstubAllGlobals(); delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ })

  it('sends api calls through po_request, never fetch, and returns a real Response', async () => {
    const { nt } = await load(true, IPC_OFF)
    ipc.invoke.mockImplementation(async (cmd: string, args: Record<string, unknown>) => {
      expect(cmd).toBe('po_request')
      expect(args).toEqual({ request: expect.objectContaining({ method: 'POST', path: '/api/plans?x=1', body: '{"a":1}' }) })
      expect((args.request as Record<string, unknown>).bodyBase64).toBeUndefined() // exclusive with body
      return { status: 201, headers: [['content-type', 'application/json']], body: '{"ok":true}' }
    })
    const res = await nt.transportFetch('/api/plans?x=1', {
      method: 'post', body: '{"a":1}', headers: { Authorization: 'Bearer t', Cookie: 'forged=1' }, credentials: 'include',
    })
    expect(res.status).toBe(201)
    expect(await res.json()).toEqual({ ok: true })
    const sent = (ipc.invoke.mock.calls.at(-1)![1] as { request: { headers: [string, string][] } }).request.headers
    expect(sent).toContainEqual(['authorization', 'Bearer t'])
    expect(sent.map(([k]) => k)).not.toContain('cookie') // the jar lives on the host
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('uses po_request for both native sign-in requests with no listener', async () => {
    await load(true, IPC_OFF)
    const { authApi } = await import('../auth')
    const attempt = { auth_url: 'https://issuer.example/authorize', state: 'state-one', expires_in: 300 }
    const session = { token: 'desktop-jwt', user: { id: 'u', name: 'User', email: 'user@example.test' } }
    const url = 'holdings.ffs.project-orchestrator:/oidc/callback?state=state-one&code=private'
    ipc.invoke
      .mockResolvedValueOnce({ status: 200, headers: [], body: JSON.stringify(attempt) })
      .mockResolvedValueOnce({ status: 200, headers: [], body: JSON.stringify(session) })

    await expect(authApi.beginNativeOidc(new AbortController().signal)).resolves.toEqual(attempt)
    await expect(authApi.completeNativeOidc(url)).resolves.toEqual(session)

    expect(ipc.invoke).toHaveBeenNthCalledWith(2, 'po_request', {
      request: expect.objectContaining({ method: 'POST', path: '/auth/oidc/native/begin' }),
    })
    expect(ipc.invoke).toHaveBeenNthCalledWith(3, 'po_request', {
      request: expect.objectContaining({
        method: 'POST',
        path: '/auth/oidc/native/complete',
        body: JSON.stringify({ url }),
      }),
    })
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('uses routes, not hosts: getApiBase/getAuthBase/wsUrl carry no localhost', async () => {
    const { env } = await load(true, IPC_OFF)
    expect(env.getApiBase()).toBe('/api')
    expect(env.getAuthBase()).toBe('/auth')
    expect(env.wsUrl('/ws/events')).toBe('/ws/events')
    expect(env.localHttpOrigin()).toBeNull() // no listener: no OIDC redirect target
  })

  it('keeps IPC when the external listener is ON on another address', async () => {
    const { env, nt } = await load(true, { ...IPC_OFF, http: { enabled: true, bindAddr: '::1', port: 7777, listening: true } })
    expect(nt.isNativeLocal()).toBe(true)
    expect(env.getApiBase()).toBe('/api')
    expect(env.localHttpOrigin()).toBe('http://localhost:7777')
    expect(getInfo(nt).http.bindAddr).toBe('::1')
  })

  it('turns an IPC failure into a TypeError (the startup retry loops rely on it)', async () => {
    const { nt } = await load(true, IPC_OFF)
    ipc.invoke.mockRejectedValue({ kind: 'engine_not_ready', detail: null })
    await expect(nt.transportFetch('/api/x')).rejects.toBeInstanceOf(TypeError)
    ipc.invoke.mockRejectedValue({ kind: 'engine_failed', detail: 'neo4j down' })
    await expect(nt.transportFetch('/api/x')).rejects.toThrow(/neo4j down/)
  })

  it('keeps a refused request as a typed error, not a network error', async () => {
    const { nt } = await load(true, IPC_OFF)
    ipc.invoke.mockRejectedValue({ kind: 'invalid_request', detail: 'bad header' })
    const err = await nt.transportFetch('/api/x').catch((e) => e)
    expect(err).toBeInstanceOf(nt.IpcRequestError)
    expect(err).not.toBeInstanceOf(TypeError)
    expect(err.kind).toBe('invalid_request')
  })

  it('decodes empty, text and binary responses', async () => {
    const { nt } = await load(true, IPC_OFF)
    ipc.invoke.mockResolvedValueOnce({ status: 204, headers: [], body: null, bodyBase64: null })
    const empty = await nt.transportFetch('/api/x', { method: 'DELETE' })
    expect(empty.status).toBe(204); expect(await empty.text()).toBe('')
    ipc.invoke.mockResolvedValueOnce({ status: 200, headers: [], body: 'héllo' })
    expect(await (await nt.transportFetch('/api/x')).text()).toBe('héllo')
    ipc.invoke.mockResolvedValueOnce({ status: 200, headers: [], bodyBase64: btoa(String.fromCharCode(0, 255, 1)) })
    expect([...new Uint8Array(await (await nt.transportFetch('/api/x')).arrayBuffer())]).toEqual([0, 255, 1])
    ipc.invoke.mockResolvedValueOnce({ status: 200, headers: [], body: '' })
    expect(await (await nt.transportFetch('/api/x')).text()).toBe('')
  })

  it('rejects with AbortError when the signal fires first', async () => {
    const { nt } = await load(true, IPC_OFF)
    ipc.invoke.mockReturnValue(new Promise(() => {}))
    const ctl = new AbortController()
    const p = nt.transportFetch('/api/x', { signal: ctl.signal })
    await vi.waitFor(() => expect(ipc.invoke).toHaveBeenCalledWith('po_request', expect.anything()))
    ctl.abort()
    await expect(p).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('serialises multipart uploads (file bytes + boundary) over IPC', async () => {
    const { nt } = await load(true, IPC_OFF)
    ipc.invoke.mockResolvedValue({ status: 200, headers: [], body: '' })
    const form = new FormData(); form.append('file', new File(['hello'], 'a.txt'))
    await nt.transportFetch('/api/documents', { method: 'POST', body: form })
    const a = (ipc.invoke.mock.calls.at(-1)![1] as { request: { headers: [string, string][]; bodyBase64: string; body?: string } }).request
    expect(a.body).toBeUndefined()
    expect(a.headers.find(([k]) => k === 'content-type')![1]).toMatch(/^multipart\/form-data; boundary=/)
    expect(atob(a.bodyBase64)).toContain('name="file"')
  })

  it('opens the event stream on a channel, not a socket', async () => {
    await load(true, IPC_OFF)
    const { createWebSocket } = await import('../wsAdapter')
    ipc.invoke.mockImplementation(async (cmd: string) => (cmd === 'po_ws_open' ? 42 : undefined))
    const WS = vi.fn(); vi.stubGlobal('WebSocket', WS)
    const got: string[] = []
    const ws = await createWebSocket('/ws/events', { onopen: () => got.push('open'), onmessage: (e) => got.push(e.data) })
    expect(ipc.invoke).toHaveBeenCalledWith('po_ws_open', expect.objectContaining({ path: '/ws/events' }))
    ipc.channels[0].onmessage({ event: 'open' })
    ipc.channels[0].onmessage({ event: 'text', data: 'hi' })
    expect(got).toEqual(['open', 'hi'])
    ws.send('ping')
    await vi.waitFor(() => expect(ipc.invoke).toHaveBeenCalledWith('po_ws_send', { id: 42, data: 'ping' }))
    ws.close()
    await vi.waitFor(() => expect(ipc.invoke).toHaveBeenCalledWith('po_ws_close', expect.objectContaining({ id: 42 })))
    expect(WS).not.toHaveBeenCalled()
  })

  it('delivers binary stream frames decoded from dataBase64', async () => {
    await load(true, IPC_OFF)
    const { createWebSocket } = await import('../wsAdapter')
    ipc.invoke.mockImplementation(async (cmd: string) => (cmd === 'po_ws_open' ? 1 : undefined))
    const got: ArrayBuffer[] = []
    await createWebSocket('/ws/events', { onmessage: (e) => got.push(e.data as ArrayBuffer) })
    ipc.channels[0].onmessage({ event: 'binary', dataBase64: btoa(String.fromCharCode(1, 2, 255)) })
    expect([...new Uint8Array(got[0])]).toEqual([1, 2, 255])
  })

  it('routes api.ts and the auth layer through IPC end to end', async () => {
    await load(true, IPC_OFF)
    ipc.invoke.mockImplementation(async (cmd: string, args: Record<string, unknown>) => {
      if (cmd !== 'po_request') throw new Error(cmd)
      const path = (args.request as { path: string }).path
      const body = path === '/auth/providers' ? '{"auth_mode":"none"}' : '{"configured":true}'
      return { status: 200, headers: [['content-type', 'application/json']], body }
    })
    const { authApi } = await import('../auth')
    const { api } = await import('../api')
    const { fetchSetupStatus } = await import('../env')
    expect(await authApi.getProviders()).toEqual({ auth_mode: 'none' })
    expect(await api.get('/setup-status')).toEqual({ configured: true })
    expect(await fetchSetupStatus()).toBe(true)
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})

describe('the host tells native from older', () => {
  beforeEach(() => { ipc.invoke.mockReset() })
  afterEach(() => { vi.unstubAllGlobals(); delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ })

  it('a native host whose po_transport errors stays on IPC and carries the error', async () => {
    const { nt, env } = await load(true, 'broken')
    expect(nt.isNativeLocal()).toBe(true)
    expect(getInfo(nt).engineError).toMatch(/origin_refused/)
    expect(env.getApiBase()).toBe('/api')
  })

  it('reports an engine that failed to start without leaving IPC', async () => {
    const { nt } = await load(true, { ...IPC_OFF, engine: 'failed', engineError: 'port busy' })
    expect(nt.isNativeLocal()).toBe(true)
    expect(getInfo(nt)).toMatchObject({ engine: 'failed', engineError: 'port busy' })
  })

  it('binds the OIDC origin to the listener when it is really bound', async () => {
    const { env } = await load(true, { ...IPC_OFF, http: { enabled: true, bindAddr: '192.168.1.5', port: 7777, listening: true } })
    expect(env.localHttpOrigin()).toBe('http://192.168.1.5:7777')
  })

  it('enabled but not bound (before restart): no redirect target', async () => {
    const { env } = await load(true, { ...IPC_OFF, http: { enabled: true, bindAddr: '0.0.0.0', port: 7777, listening: false } })
    expect(env.localHttpOrigin()).toBeNull()
  })
})

describe('web and desktop-on-HTTP keep their transports', () => {
  beforeEach(() => { ipc.invoke.mockReset(); vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{}'))) })
  afterEach(() => { vi.unstubAllGlobals(); delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ })

  it('browser: plain fetch, same-origin relative URL, no invoke', async () => {
    const { env, nt } = await load(false, undefined)
    await nt.transportFetch(`${env.getApiBase()}/x`, { method: 'GET' })
    expect(fetch).toHaveBeenCalledWith('/api/x', { method: 'GET' })
    expect(ipc.invoke).not.toHaveBeenCalled()
  })

  it.each([['a host answering something else', { transport: 'http' }], ['older host (command missing)', 'absent']])(
    'tauri on %s: localhost URLs and the native websocket plugin as before',
    async (_n, info) => {
      const { env, nt } = await load(true, info)
      expect(nt.isNativeLocal()).toBe(false)
      expect(env.getApiBase()).toBe('http://localhost:6600/api')
      expect(env.wsUrl('/ws/events')).toBe('ws://127.0.0.1:6600/ws/events')
      await nt.transportFetch(`${env.getApiBase()}/x`)
      expect(fetch).toHaveBeenCalledWith('http://localhost:6600/api/x', {})
    },
  )
})

describe('absent command vs refused command', () => {
  it.each([
    ['command po_transport not found', true],
    ['Unknown command: po_transport', true],
    ['command po_transport not allowed by ACL', false],
    ['origin_refused', false],
  ])('%s → missing=%s', async (msg, missing) => {
    const { isMissingCommand } = await import('../nativeTransport')
    expect(isMissingCommand(msg)).toBe(missing)
  })

  it('a refused po_transport keeps IPC and surfaces the refusal, never HTTP', async () => {
    const { nt } = await load(true, 'refused')
    expect(nt.isNativeLocal()).toBe(true)
    expect(nt.getTransportInfo()?.engineError).toMatch(/not allowed/)
  })
})

describe('IPC stream: channel and invoke race', () => {
  beforeEach(() => { ipc.invoke.mockReset(); ipc.channels.length = 0 })
  afterEach(() => { vi.unstubAllGlobals(); delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ })

  async function open(opener: (ch: { onmessage: (e: unknown) => void }) => void) {
    await load(true, IPC_OFF)
    const { createWebSocket } = await import('../wsAdapter')
    const calls: string[] = []
    ipc.invoke.mockImplementation(async (cmd: string) => {
      calls.push(cmd)
      if (cmd === 'po_ws_open') {
        opener(ipc.channels[0])
        return 7
      }
      return undefined
    })
    return { calls, createWebSocket }
  }

  it('channel open BEFORE the id: onopen fires once and send works inside it', async () => {
    const { calls, createWebSocket } = await open((ch) => ch.onmessage({ event: 'open' }))
    const seen: number[] = []
    // The socket object is not handed out until the factory returns, so inside onopen
    // the observable contract is: readyState is OPEN (the id is already known).
    const ws = await createWebSocket('/ws/events', { onopen: () => { seen.push(1) } })
    expect(seen).toEqual([1])
    expect((ws as unknown as { readyState: number }).readyState).toBe(1)
    ws.send('hello')
    await vi.waitFor(() => expect(calls).toContain('po_ws_send'))
    expect(ipc.invoke).toHaveBeenCalledWith('po_ws_send', { id: 7, data: 'hello' })
  })

  it('channel open before the id: send() from inside onopen reaches the host with that id', async () => {
    await load(true, IPC_OFF)
    const { IpcWebSocket } = await import('../nativeTransport')
    ipc.invoke.mockImplementation(async (cmd: string) => {
      if (cmd === 'po_ws_open') { ipc.channels[0].onmessage({ event: 'open' }); return 7 }
      return undefined
    })
    const ws = new IpcWebSocket()
    ws.onopen = () => ws.send('hello')
    await ws.init('/ws/events')
    await vi.waitFor(() => expect(ipc.invoke).toHaveBeenCalledWith('po_ws_send', { id: 7, data: 'hello' }))
  })

  it('channel open AFTER the id: onopen fires once', async () => {
    await load(true, IPC_OFF)
    const { createWebSocket } = await import('../wsAdapter')
    ipc.invoke.mockResolvedValue(7)
    const onopen = vi.fn()
    await createWebSocket('/ws/events', { onopen })
    ipc.channels[0].onmessage({ event: 'open' })
    ipc.channels[0].onmessage({ event: 'open' })
    expect(onopen).toHaveBeenCalledTimes(1)
  })

  it('a host close that arrived before the id: onclose once, no onopen', async () => {
    const { createWebSocket } = await open((ch) => ch.onmessage({ event: 'close', code: 1000, reason: 'bye' }))
    const onopen = vi.fn(); const onclose = vi.fn()
    await createWebSocket('/ws/events', { onopen, onclose })
    expect(onopen).not.toHaveBeenCalled()
    expect(onclose).toHaveBeenCalledTimes(1)
    expect(onclose.mock.calls[0][0].wasClean).toBe(true)
  })

  it('close() while opening: no onopen, the host is told to close, onclose once', async () => {
    await load(true, IPC_OFF)
    const { IpcWebSocket } = await import('../nativeTransport')
    let release!: (id: number) => void
    ipc.invoke.mockImplementation((cmd: string) => (cmd === 'po_ws_open' ? new Promise<number>((r) => { release = r }) : Promise.resolve(undefined)))
    const ws = new IpcWebSocket()
    const onopen = vi.fn(); const onclose = vi.fn()
    ws.onopen = onopen; ws.onclose = onclose
    const opening = ws.init('/ws/events')
    await vi.waitFor(() => expect(ipc.channels.length).toBe(1))
    ws.close(1000, 'bye')
    release(9)
    ipc.channels[0].onmessage({ event: 'open' })
    await opening
    expect(onopen).not.toHaveBeenCalled()
    expect(onclose).toHaveBeenCalledTimes(1)
    expect(ipc.invoke).toHaveBeenCalledWith('po_ws_close', { id: 9, code: 1000, reason: 'bye' })
  })

  it('a host close with 1006 is reported as not clean', async () => {
    await load(true, IPC_OFF)
    const { createWebSocket } = await import('../wsAdapter')
    ipc.invoke.mockResolvedValue(3)
    const onclose = vi.fn()
    await createWebSocket('/ws/events', { onclose })
    ipc.channels[0].onmessage({ event: 'close', code: 1006, reason: '' })
    expect(onclose.mock.calls[0][0]).toMatchObject({ code: 1006, wasClean: false })
  })

  it('a failed open is 1006, not clean', async () => {
    await load(true, IPC_OFF)
    const { createWebSocket } = await import('../wsAdapter')
    ipc.invoke.mockRejectedValue('engine_not_ready')
    const onclose = vi.fn()
    await createWebSocket('/ws/events', { onclose })
    expect(onclose.mock.calls[0][0]).toMatchObject({ code: 1006, wasClean: false })
  })
})
