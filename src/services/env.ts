/**
 * Environment detection and base URL configuration.
 *
 * In development (Vite dev server), all requests use relative paths and are
 * proxied to http://localhost:8080 by Vite.
 *
 * The bundled native desktop uses IPC. An older bundled desktop reaches its
 * engine over loopback, while an HTTP document connects to its own origin.
 */

import { initTransport, isBundledAppOrigin, isNativeLocal, getTransportInfo, transportFetch } from './nativeTransport'

export { isNativeLocal } from './nativeTransport'

/** True when running inside a Tauri webview (production build). */
export const isTauri: boolean = !!(
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__
)

/** Default desktop backend port — must match setup::DEFAULT_DESKTOP_PORT in Rust. */
const DEFAULT_DESKTOP_PORT = 6600

/**
 * Mutable backend port — starts at DEFAULT_DESKTOP_PORT.
 * Updated at startup via initBackendPort() which invokes the Tauri command
 * `get_server_port` to read the actual port from config.yaml.
 */
let _backendPort = DEFAULT_DESKTOP_PORT

/** Update the backend port (called after Tauri invoke or setup wizard). */
export function setBackendPort(port: number): void {
  _backendPort = port
}

/** Get the current backend port. */
export function getBackendPort(): number {
  return _backendPort
}

/**
 * Initialize the backend port from the Tauri desktop app config.
 *
 * In Tauri mode, calls `get_server_port` to read the real port from config.yaml
 * (which may differ from the default 6600 if the user changed it in the setup wizard).
 * In browser mode this is a no-op.
 *
 * **Must be called before rendering** to ensure all API/WS URLs use the correct port.
 */
export async function initBackendPort(): Promise<void> {
  if (!isTauri || httpPageOrigin() !== null) return
  if (await initTransport()) return

  try {
    const { invoke } = await import('@tauri-apps/api/core')
    const port = await invoke<number>('get_server_port')
    if (port && port !== _backendPort) {
      // console.log(`[env] Backend port from config: ${port} (was ${_backendPort})`)
      _backendPort = port
    }
  } catch (e) {
    console.warn('[env] Failed to get server port from Tauri, using default:', e)
  }
}

function httpPageOrigin(): string | null {
  const { protocol, origin } = window.location
  return (protocol === 'http:' || protocol === 'https:') && !isBundledAppOrigin() ? origin : null
}

/** The legacy bundled desktop needs the plugin for mixed-content WebSockets. */
export function usesTauriWebSocketPlugin(): boolean {
  return isTauri && httpPageOrigin() === null
}

function backendOrigin(): string {
  if (!isTauri || isNativeLocal()) return ''
  // Old bundles use localhost, the host of their OIDC refresh cookie.
  return httpPageOrigin() ?? `http://localhost:${_backendPort}`
}

/**
 * The HTTP origin of the local listener, or `null` when the desktop runs with
 * no listener (native-local, exposure OFF). OIDC needs it for its redirect.
 */
export function localHttpOrigin(): string | null {
  if (!isTauri) return window.location.origin
  const documentOrigin = httpPageOrigin()
  if (documentOrigin !== null) return documentOrigin
  const info = getTransportInfo()
  if (info?.mode === 'ipc') {
    // OIDC redirects the system browser back to the listener: only when it is really bound.
    if (!info.http.listening) return null
    const bind = info.http.bindAddr
    const reachable = bind === '0.0.0.0' || bind === '::' || bind === '127.0.0.1' || bind === '::1'
    const host = reachable ? 'localhost' : bind.includes(':') ? `[${bind}]` : bind
    return `http://${host}:${info.http.port}`
  }
  return `http://localhost:${_backendPort}`
}

/**
 * Timeout for boot-critical fetches (ms).
 *
 * SetupGuard and ProtectedRoute gate the whole app behind a spinner while
 * awaiting these requests. Without a timeout, a stalled request on a flaky
 * mobile network leaves the spinner up FOREVER (no error state, no retry).
 * With it, the promise settles, the guards fall through their catch paths,
 * and the app either proceeds (assume-configured) or redirects to /login.
 */
const BOOT_FETCH_TIMEOUT_MS = 15_000

/**
 * AbortSignal that fires after BOOT_FETCH_TIMEOUT_MS, or undefined when
 * AbortSignal.timeout is unavailable (very old WebViews) — fetch then behaves
 * exactly as before. Create ONE PER ATTEMPT (a signal cannot be reused).
 */
export function bootTimeoutSignal(): AbortSignal | undefined {
  return typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal
    ? AbortSignal.timeout(BOOT_FETCH_TIMEOUT_MS)
    : undefined
}

/** Base URL for REST API endpoints (/api/...). */
export function getApiBase(): string {
  return `${backendOrigin()}/api`
}

/** Base URL for auth endpoints (/auth/...). */
export function getAuthBase(): string {
  return `${backendOrigin()}/auth`
}

/**
 * Build a WebSocket URL for a given path (e.g. /ws/events).
 *
 * The legacy bundled desktop uses `127.0.0.1` because
 * `tauri-plugin-websocket` (tungstenite) resolves `localhost` via DNS
 * which may return `::1` (IPv6) first on macOS. Since the backend
 * listens on `0.0.0.0` (IPv4-only), the IPv6 connection attempt fails.
 * Using `127.0.0.1` forces IPv4 without DNS resolution.
 */
export function wsUrl(path: string): string {
  if (isNativeLocal()) return path
  if (usesTauriWebSocketPlugin()) {
    return `ws://127.0.0.1:${_backendPort}${path}`
  }
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  return `${protocol}//${window.location.host}${path}`
}

/**
 * Check whether the backend has been configured (setup wizard completed).
 * Calls GET /api/setup-status — a public, no-auth endpoint.
 * Returns `true` if configured, `false` if the setup wizard should be shown.
 * On network error (backend not ready yet), retries a few times in Tauri mode
 * before returning `null`.
 */
export async function fetchSetupStatus(): Promise<boolean | null> {
  const maxAttempts = isTauri ? 8 : 1
  const delays = [200, 400, 600, 800, 1000, 1500, 2000, 3000]

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      const resp = await transportFetch(`${getApiBase()}/setup-status`, {
        signal: bootTimeoutSignal(),
      })
      if (!resp.ok) return null
      const data: { configured: boolean } = await resp.json()
      // The startup probe can reach its deadline while the engine is booting.
      // Setup status succeeds once the router is ready, so pick up the actual
      // HTTP exposure before SetupGuard chooses the next page.
      if (getTransportInfo()?.engine === 'starting') await initTransport()
      return data.configured
    } catch {
      if (attempt < maxAttempts - 1) {
        await new Promise((r) => setTimeout(r, delays[attempt] ?? 2000))
      }
    }
  }
  return null
}
