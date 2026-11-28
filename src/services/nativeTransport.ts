/**
 * Native transport — the ONE place that knows the desktop IPC contract (#1343).
 *
 * In the Tauri app the WebView talks to the engine through Tauri commands
 * instead of `http://localhost:{port}` (contract: `desktop/src-tauri/src/ipc.rs`
 * of the desktop host, #1343):
 *
 *   po_transport()  → { transport: "ipc", engine, engineError?,
 *                       http: { enabled, bindAddr, port, listening, error? } }
 *   po_request({ request: { method, path, headers?, body?, bodyBase64? } })
 *                   → { status, headers, body?, bodyBase64? }
 *                     or rejects { kind, detail }
 *   po_ws_open / po_ws_send / po_ws_close   (stream channel — see IpcWebSocket)
 *
 * The host keeps the cookie jar (HttpOnly refresh_token): `Set-Cookie` never
 * reaches the page and the page must not send `Cookie`. Bearer tokens travel
 * as before.
 *
 * Everything else (api.ts, auth.ts, wsAdapter.ts) stays transport-agnostic: it
 * calls `transportFetch` / `IpcWebSocket` and gets a real `Response` / the
 * `IWebSocket` interface back. A rename on the Rust side is a change to the
 * COMMANDS table below, nowhere else.
 */

export const COMMANDS = {
  transport: 'po_transport',
  request: 'po_request',
  wsOpen: 'po_ws_open',
  wsSend: 'po_ws_send',
  wsClose: 'po_ws_close',
  setExposure: 'set_http_exposure',
} as const

export type TransportMode = 'ipc' | 'http'

export interface HttpExposure {
  enabled: boolean
  bindAddr: string
  port: number
  /** True once the listener is really bound (never when OFF). */
  listening: boolean
  error?: string
}

export interface TransportInfo {
  mode: TransportMode
  /** Engine state as the host reports it (IPC only). */
  engine?: 'starting' | 'setup' | 'ready' | 'failed'
  /** Why the engine failed to start; the person must see it, we stay on IPC. */
  engineError?: string
  http: HttpExposure
}

/** What `po_request` rejects with: `{ kind, detail }`. */
export class IpcRequestError extends Error {
  constructor(public kind: string, public detail: string) {
    super(`${kind}${detail ? `: ${detail}` : ''}`)
    this.name = 'IpcRequestError'
  }
}

interface IpcResponse {
  status: number
  headers: [string, string][]
  body?: string | null
  bodyBase64?: string | null
}

export type WsEvent =
  | { event: 'open' }
  | { event: 'text'; data: string }
  | { event: 'binary'; dataBase64: string }
  | { event: 'close'; code: number; reason: string }
  | { event: 'error'; message: string }

let _info: TransportInfo | null = null

/** Current transport verdict. `null` until `initTransport` ran (or outside Tauri). */
export function getTransportInfo(): TransportInfo | null {
  return _info
}

/** True when the page must reach the engine through IPC rather than HTTP. */
export function isNativeLocal(): boolean {
  return _info?.mode === 'ipc'
}

/** Test seam, and the setup wizard once the host restarts with another mode. */
export function setTransportInfo(info: TransportInfo | null): void {
  _info = info
}

async function core() {
  return import('@tauri-apps/api/core')
}

function errorText(err: unknown): string {
  if (typeof err === 'string') return err
  if (err instanceof Error) return err.message
  return JSON.stringify(err ?? '')
}

/**
 * True ONLY when the host has no such command at all (an older binary).
 * Tauri answers `command X not found` for that. `command X not allowed` is
 * the opposite case: the command exists, but the capability refuses this
 * window — a native host that must keep IPC and show the refusal.
 */
export function isMissingCommand(err: unknown): boolean {
  return /\bcommand\b[^]*\bnot found\b|unknown command/i.test(errorText(err))
}

/**
 * Ask the host which transport to use.
 *
 * - The command really does not exist (an older host): HTTP, as before.
 * - The host answers `transport: "ipc"`: IPC, including when it reports an
 *   engine failure (`engineError` is kept for the boot screen).
 * - Any OTHER error from a host that has the command: stay on IPC and carry
 *   the error — silently falling back to HTTP would hit a port that is not
 *   open when exposure is OFF.
 */
export async function initTransport(): Promise<TransportInfo | null> {
  const closed: HttpExposure = { enabled: false, bindAddr: '127.0.0.1', port: 0, listening: false }
  try {
    const { invoke } = await core()
    const raw = await invoke<{
      transport?: string
      engine?: TransportInfo['engine']
      engineError?: string
      http?: Partial<HttpExposure>
    } | null>(COMMANDS.transport)
    if (raw?.transport === 'ipc') {
      _info = {
        mode: 'ipc',
        engine: raw.engine,
        engineError: raw.engineError,
        http: { ...closed, ...raw.http },
      }
      return _info
    }
  } catch (err) {
    if (!isMissingCommand(err)) {
      const detail = err instanceof IpcRequestError ? err.message : typeof err === 'string' ? err : (err as { kind?: string; detail?: string })?.kind
        ? `${(err as { kind: string }).kind}: ${(err as { detail?: string }).detail ?? ''}`
        : String((err as Error)?.message ?? err)
      _info = { mode: 'ipc', engine: 'failed', engineError: detail, http: closed }
      return _info
    }
  }
  _info = null
  return null
}

let _exposureCall: Promise<HttpExposure> | null = null

/** A readable sentence from whatever the host rejected with. */
export function ipcErrorText(err: unknown): string {
  if (typeof err === 'string') return err
  const e = err as { kind?: string; detail?: unknown; message?: string }
  if (e?.kind) return `${e.kind}${e.detail ? `: ${String(e.detail)}` : ''}`
  return e?.message ?? String(err)
}

/**
 * Turn the desktop HTTP listener on/off or move it (`set_http_exposure`, applied
 * live). Resolves with the host's real state (`listening`, `error` on a bind
 * failure) and refreshes the cached transport verdict. A second call while one
 * is in flight joins it instead of racing a second bind.
 */
export function setHttpExposure(enabled: boolean, bindAddr: string): Promise<HttpExposure> {
  if (_exposureCall) return _exposureCall
  _exposureCall = (async () => {
    const { invoke } = await core()
    const http = await invoke<HttpExposure>(COMMANDS.setExposure, { enabled, bindAddr })
    if (_info?.mode === 'ipc') _info = { ..._info, http } // fresh at once…
    await initTransport() // …then re-read what the host now says
    return getTransportInfo()?.http ?? http
  })().finally(() => { _exposureCall = null })
  return _exposureCall
}

// ---------------------------------------------------------------------------
// base64 helpers (the contract carries bytes as base64 strings)
// ---------------------------------------------------------------------------

export function bytesToBase64(bytes: Uint8Array): string {
  let bin = ''
  const CHUNK = 0x8000
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK))
  }
  return btoa(bin)
}

export function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

// ---------------------------------------------------------------------------
// REST over IPC
// ---------------------------------------------------------------------------

function abortError(): DOMException {
  return new DOMException('The operation was aborted.', 'AbortError')
}

/** Strip an absolute origin: IPC addresses a route, not a host. */
function toRoute(url: string): string {
  if (url.startsWith('/')) return url
  try {
    const u = new URL(url)
    return `${u.pathname}${u.search}`
  } catch {
    return url
  }
}

/** Header names the host owns (its `CALLER_FORBIDDEN_HEADERS`, plus origin). */
const HOST_OWNED_HEADERS = new Set([
  'cookie', 'host', 'origin', 'connection', 'content-length', 'transfer-encoding', 'upgrade',
  'forwarded', 'x-forwarded-for', 'x-forwarded-host', 'x-forwarded-proto', 'x-real-ip',
])

/** A string goes as UTF-8 `body`; anything else as `bodyBase64`. Never both. */
async function encodeBody(
  init: RequestInit,
): Promise<{ body?: string; bodyBase64?: string; extraHeaders: Record<string, string> }> {
  const body = init.body
  if (body === undefined || body === null) return { extraHeaders: {} }
  if (typeof body === 'string') return { body, extraHeaders: {} }
  // FormData / Blob / buffers: let the platform serialise (multipart boundary included).
  const probe = new Request('http://ipc.invalid/', { method: 'POST', body: body as BodyInit })
  const bytes = new Uint8Array(await probe.arrayBuffer())
  const type = probe.headers.get('content-type')
  return { bodyBase64: bytesToBase64(bytes), extraHeaders: type ? { 'content-type': type } : {} }
}

function toIpcError(err: unknown): Error {
  const e = err as { kind?: string; detail?: string } | string
  if (e && typeof e === 'object' && typeof e.kind === 'string') {
    // The engine is not there (yet): like a refused connection, so the startup retry applies.
    if (e.kind === 'engine_not_ready' || e.kind === 'engine_failed') {
      return new TypeError(`${e.kind}${e.detail ? `: ${e.detail}` : ''}`)
    }
    return new IpcRequestError(e.kind, e.detail ?? '')
  }
  return new TypeError(typeof e === 'string' ? e : String((e as Error)?.message ?? e))
}

/**
 * `fetch` for the engine. Over HTTP (browser, remote server, exposed desktop)
 * it IS `fetch`. In native-local mode the same call crosses `po_request` and
 * comes back as a genuine `Response`, so callers keep their status / header /
 * body handling untouched.
 *
 * A failure of the IPC itself (engine not ready) is a `TypeError`, like a
 * refused connection, so the startup retry loops keep working.
 */
export async function transportFetch(url: string, init: RequestInit = {}): Promise<Response> {
  if (!isNativeLocal()) return fetch(url, init)

  if (init.signal?.aborted) throw abortError()

  const headers: [string, string][] = []
  const seen = new Set<string>()
  const { body, bodyBase64, extraHeaders } = await encodeBody(init)
  const incoming = new Headers(init.headers as HeadersInit | undefined)
  for (const [k, v] of Object.entries(extraHeaders)) if (!incoming.has(k)) incoming.set(k, v)
  incoming.forEach((value, key) => {
    const name = key.toLowerCase()
    if (HOST_OWNED_HEADERS.has(name) || seen.has(name)) return
    seen.add(name)
    headers.push([name, value])
  })

  const { invoke } = await core()
  const call = invoke<IpcResponse>(COMMANDS.request, {
    request: {
      method: (init.method ?? 'GET').toUpperCase(),
      path: toRoute(url),
      headers,
      ...(body !== undefined ? { body } : {}),
      ...(bodyBase64 !== undefined ? { bodyBase64 } : {}),
    },
  })

  const signal = init.signal
  const res = await new Promise<IpcResponse>((resolve, reject) => {
    const onAbort = () => reject(abortError())
    if (signal?.aborted) return onAbort() // aborted while the body was being encoded
    signal?.addEventListener('abort', onAbort, { once: true })
    call.then(resolve, (err) => reject(toIpcError(err)))
      .finally(() => signal?.removeEventListener('abort', onAbort))
  })

  const noBody = res.status === 204 || res.status === 205 || res.status === 304
  const payload = noBody
    ? null
    : res.bodyBase64
      ? base64ToBytes(res.bodyBase64)
      : (res.body ?? '')
  return new Response(payload as BodyInit | null, { status: res.status, headers: res.headers })
}

// ---------------------------------------------------------------------------
// WebSocket over IPC channel
// ---------------------------------------------------------------------------

/**
 * `IWebSocket`-shaped client over `po_ws_open` + a Tauri `Channel`. It mirrors
 * `TauriWebSocket` (readyState tracked by hand, onopen fired once the host
 * confirms) so EventBus / ChatWebSocket cannot tell the difference.
 */
export class IpcWebSocket {
  private _readyState = 0
  private id: number | null = null
  /** Channel events that arrived before the host gave us the id (the channel can run ahead of invoke). */
  private early: WsEvent[] = []
  private opened = false
  private closeRequested: { code?: number; reason?: string } | null = null
  private pendingSends: Promise<void> = Promise.resolve()

  onopen: ((ev: Event) => void) | null = null
  onmessage: ((ev: MessageEvent) => void) | null = null
  onclose: ((ev: CloseEvent) => void) | null = null
  onerror: ((ev: Event) => void) | null = null

  get readyState(): number {
    return this._readyState
  }

  async init(path: string): Promise<void> {
    const { invoke, Channel } = await core()
    const channel = new Channel<WsEvent>()
    channel.onmessage = (ev) => {
      if (this.id === null) this.early.push(ev)
      else this.handle(ev)
    }
    let id: number
    try {
      id = await invoke<number>(COMMANDS.wsOpen, { path: toRoute(path), onEvent: channel })
    } catch (err) {
      console.error('[IpcWS] open failed:', err)
      this.early = []
      this.fail(1006, 'Connection failed')
      return
    }
    this.id = id
    // Deliver what arrived before the id, in order: `open` then `send` works inside onopen.
    const early = this.early.splice(0)
    if (this.closeRequested) {
      // close() was called while opening: a browser never announces open then.
      this.opened = true
      await this.disconnect(this.closeRequested.code, this.closeRequested.reason)
      return
    }
    for (const ev of early) this.handle(ev)
  }

  private handle(ev: WsEvent): void {
    if (this._readyState === 3) return
    switch (ev.event) {
      case 'open':
        if (this.opened) return // exactly once
        this.opened = true
        this._readyState = 1
        this.onopen?.(new Event('open'))
        break
      case 'text':
        this.onmessage?.(new MessageEvent('message', { data: ev.data }))
        break
      case 'binary':
        this.onmessage?.(new MessageEvent('message', { data: base64ToBytes(ev.dataBase64).buffer }))
        break
      case 'error':
        this.onerror?.(new Event('error'))
        break
      case 'close':
        // The host closed it: 1006 is an abnormal end, not a clean close.
        this._readyState = 3
        this.onclose?.(new CloseEvent('close', {
          code: ev.code ?? 1006,
          reason: ev.reason ?? '',
          wasClean: (ev.code ?? 1006) !== 1006,
        }))
        break
    }
  }

  private fail(code: number, reason: string): void {
    if (this._readyState === 3) return
    this._readyState = 3
    this.onerror?.(new Event('error'))
    this.onclose?.(new CloseEvent('close', { code, reason, wasClean: false }))
  }

  send(data: string): void {
    if (this._readyState !== 1 || this.id === null) {
      throw new DOMException('WebSocket is not open', 'InvalidStateError')
    }
    const id = this.id
    this.pendingSends = this.pendingSends
      .then(async () => {
        const { invoke } = await core()
        await invoke(COMMANDS.wsSend, { id, data })
      })
      .catch((err) => {
        console.error('IpcWebSocket send error:', err)
        this.onerror?.(new Event('error'))
      })
  }

  close(code?: number, reason?: string): void {
    if (this._readyState === 3 || this._readyState === 2) return
    this._readyState = 2
    if (this.id === null) {
      this.closeRequested = { code, reason } // init() finishes the close once the id is known
      return
    }
    void this.disconnect(code, reason)
  }

  private async disconnect(code?: number, reason?: string): Promise<void> {
    const id = this.id
    const hostClosed = this._readyState === 3
    try {
      await this.pendingSends
      if (id !== null && !hostClosed) {
        const { invoke } = await core()
        await invoke(COMMANDS.wsClose, { id, code, reason })
      }
    } catch {
      /* the host already dropped it */
    }
    if (this._readyState !== 3) {
      this._readyState = 3
      this.onclose?.(new CloseEvent('close', { code: code ?? 1000, reason: reason ?? '', wasClean: true }))
    }
  }
}
