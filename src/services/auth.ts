/**
 * Auth API service — multi-provider auth (no-auth, password, OIDC) + JWT management.
 *
 * Auth endpoints are under /auth/* (public, no /api prefix).
 *
 * Cookie handling:
 * - All auth requests use `credentials: 'include'` so the browser sends
 *   the HttpOnly `refresh_token` cookie automatically.
 * - Login/register/OIDC responses set the cookie via Set-Cookie header.
 * - POST /auth/refresh reads the cookie (no Bearer needed) and returns
 *   a fresh access JWT in the body + a new cookie (rotation).
 * - POST /auth/logout revokes the cookie server-side.
 */

import type {
  AuthMode,
  AuthProvidersResponse,
  AuthTokenResponse,
  AuthUrlResponse,
  AuthUser,
  LoginRequest,
  NativeOidcBeginResponse,
  RefreshTokenResponse,
  RegisterRequest,
} from '@/types'

import { isTauri, getAuthBase, localHttpOrigin, bootTimeoutSignal } from './env'
import { transportFetch } from './nativeTransport'
import { withAuthCookieLock } from './authCookieLock'

/**
 * Build the origin query parameter for OAuth redirect_uri construction.
 *
 * - **Tauri desktop**: uses the active HTTP listener from the bundled app and
 *   the document origin when the browser returns to an HTTP page.
 * - **Browser**: sends `window.location.origin` — the actual host the user is
 *   browsing from (e.g. `https://dev.ffs.dev`). This lets a single backend
 *   config serve multiple frontend origins (prod domain, dev subdomain,
 *   different port, ...) without hardcoding one "the" origin.
 *
 *   The backend validates this against `allowed_origins()` (`server.public_url`
 *   / `auth.frontend_url` / `auth.additional_origins`) before using it — an
 *   origin that isn't allow-listed is rejected with 400, it never silently
 *   falls through to the static default. Add the origin to
 *   `auth.additional_origins` in config.yaml (and register the matching
 *   `{origin}/auth/callback` with the OAuth provider) to enable a new host.
 *
 *   Previously this returned `null` for browsers, meaning every non-Tauri
 *   login always used the single static `redirect_uri` from config — fine
 *   for a single-origin deployment, but any browser origin other than that
 *   one static value would get bounced to it after OAuth, landing on the
 *   wrong host with no session cookie for the origin the user started from.
 */
function getOAuthOrigin(): string | null {
  // Desktop: the local listener (null when it is OFF — no redirect target exists).
  return localHttpOrigin()
}

function refusedOAuthOrigin(error: unknown, origin: string): boolean {
  if (!(error instanceof Error) || !('status' in error) || error.status !== 400) return false
  try {
    const payload = JSON.parse(error.message) as { error?: unknown } | null
    return typeof payload?.error === 'string' && payload.error.startsWith(`Unknown origin: ${origin}. Allowed:`)
  } catch {
    return false
  }
}

async function withOAuthOrigin<T>(request: (origin: string | null) => Promise<T>): Promise<T> {
  const origin = getOAuthOrigin()
  try {
    return await request(origin)
  } catch (error) {
    // Older desktop configurations record the default HTTP port explicitly.
    // The server rejects this origin before it sends an auth code to the provider.
    if (isTauri && (origin === 'http://localhost' || origin === 'http://127.0.0.1') && refusedOAuthOrigin(error, origin)) {
      return request(`${origin}:80`)
    }
    throw error
  }
}

/**
 * Module-level auth mode cache.
 * Set by ProtectedRoute after fetching GET /auth/providers.
 * Read by api.ts to decide whether to redirect on 401.
 */
let _authMode: AuthMode = 'required'

/** Update the cached auth mode (called from ProtectedRoute) */
export function setAuthMode(mode: AuthMode): void {
  _authMode = mode
}

/** Get the current auth mode */
export function getAuthMode(): AuthMode {
  return _authMode
}

/**
 * Module-level in-memory token cache.
 * Set by authManager after login/refresh, read by api.ts for Bearer header.
 * NOT persisted — lost on page reload (refreshed via cookie on boot).
 */
let _memoryToken: string | null = null

/** Get the in-memory access token */
export function getAuthToken(): string | null {
  return _memoryToken
}

/** Set the in-memory access token (called by authManager on login/refresh) */
export function setAuthToken(token: string | null): void {
  _memoryToken = token
}

/**
 * Startup retry for auth requests (same logic as api.ts).
 * In Tauri desktop mode the backend may not be ready yet on cold start.
 */
const AUTH_STARTUP_RETRY_MAX = 4
const AUTH_STARTUP_RETRY_DELAYS = [300, 600, 1200, 2000]
let _authBackendReachable = !isTauri

async function authFetchWithRetry(url: string, init: RequestInit, singleUse: boolean): Promise<Response> {
  // A callback code or refresh cookie can be consumed by the server even if
  // the client never receives its response. Aborting or retrying that request
  // can strand the user with an already-used credential.
  if (singleUse) return transportFetch(url, init)

  // Boot-critical requests get a timeout so ProtectedRoute's spinner can never
  // hang forever on a stalled connection (flaky mobile networks). A fresh
  // signal is created per attempt — signals are single-use.
  if (_authBackendReachable) {
    return transportFetch(url, { ...init, signal: init.signal ?? bootTimeoutSignal() })
  }
  let lastError: unknown
  for (let attempt = 0; attempt <= AUTH_STARTUP_RETRY_MAX; attempt++) {
    try {
      const resp = await transportFetch(url, { ...init, signal: init.signal ?? bootTimeoutSignal() })
      _authBackendReachable = true
      return resp
    } catch (err) {
      lastError = err
      if (!(err instanceof TypeError)) throw err
      if (attempt < AUTH_STARTUP_RETRY_MAX) {
        await new Promise((r) => setTimeout(r, AUTH_STARTUP_RETRY_DELAYS[attempt] ?? 2000))
      }
    }
  }
  throw lastError
}

async function authRequest<T>(
  endpoint: string,
  options: RequestInit = {},
  singleUse = false,
): Promise<T> {
  const url = `${getAuthBase()}${endpoint}`
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  }

  // Add Bearer token for protected auth routes (/auth/me)
  const token = getAuthToken()
  if (token) {
    headers['Authorization'] = `Bearer ${token}`
  }

  const response = await authFetchWithRetry(url, {
    ...options,
    credentials: 'include', // Send HttpOnly refresh_token cookie
    headers: {
      ...headers,
      ...(options.headers as Record<string, string> | undefined),
    },
  }, singleUse)

  if (!response.ok) {
    const message = await response.text()
    const err = new Error(message || `HTTP ${response.status}`)
    // Expose status so callers can distinguish 401 from other errors
    ;(err as Error & { status: number }).status = response.status
    throw err
  }

  return response.json()
}

export const authApi = {
  // =========================================================================
  // Provider discovery
  // =========================================================================

  /** GET /auth/providers — Discover available auth modes and providers */
  getProviders: () =>
    authRequest<AuthProvidersResponse>('/providers'),

  // =========================================================================
  // Password auth
  // =========================================================================

  /** POST /auth/login — Authenticate with email + password */
  loginWithPassword: (email: string, password: string) =>
    withAuthCookieLock(() => authRequest<AuthTokenResponse>('/login', {
      method: 'POST',
      body: JSON.stringify({ email, password } satisfies LoginRequest),
    })),

  /** POST /auth/register — Create a new account (when registration is enabled) */
  register: (email: string, password: string, name: string) =>
    withAuthCookieLock(() => authRequest<AuthTokenResponse>('/register', {
      method: 'POST',
      body: JSON.stringify({ email, password, name } satisfies RegisterRequest),
    })),

  // =========================================================================
  // OIDC (generic — Google, Microsoft, Okta, etc.)
  // =========================================================================

  /** GET /auth/oidc — Get OIDC authorization URL (Tauri sends origin for dynamic redirect_uri) */
  getOidcAuthUrl: () => withOAuthOrigin((origin) => {
    const qs = origin ? `?origin=${encodeURIComponent(origin)}` : ''
    return authRequest<AuthUrlResponse>(`/oidc${qs}`)
  }),

  /** POST /auth/oidc/callback — Exchange OIDC auth code for JWT + user (Tauri sends origin for redirect_uri matching) */
  exchangeOidcCode: (code: string) =>
    withAuthCookieLock(() => withOAuthOrigin((origin) => authRequest<AuthTokenResponse>('/oidc/callback', {
      method: 'POST',
      body: JSON.stringify({ code, origin }),
    }, true))),

  /** Start a desktop sign-in whose return is delivered by Tauri. */
  beginNativeOidc: (signal: AbortSignal) =>
    authRequest<NativeOidcBeginResponse>('/oidc/native/begin', { method: 'POST', signal }),

  /** Complete the single-use native transaction and update the host's cookie jar. */
  completeNativeOidc: (url: string) =>
    withAuthCookieLock(() => authRequest<AuthTokenResponse>('/oidc/native/complete', {
      method: 'POST',
      body: JSON.stringify({ url }),
    }, true)),

  // =========================================================================
  // Legacy Google endpoints (aliases — backward compatible)
  // =========================================================================

  /** @deprecated Use getOidcAuthUrl() instead */
  getGoogleAuthUrl: () => withOAuthOrigin((origin) => {
    const qs = origin ? `?origin=${encodeURIComponent(origin)}` : ''
    return authRequest<AuthUrlResponse>(`/google${qs}`)
  }),

  /** @deprecated Use exchangeOidcCode() instead */
  exchangeCode: (code: string) =>
    withAuthCookieLock(() => withOAuthOrigin((origin) => authRequest<AuthTokenResponse>('/google/callback', {
      method: 'POST',
      body: JSON.stringify({ code, origin }),
    }, true))),

  // =========================================================================
  // Token management
  // =========================================================================

  /** GET /auth/me — Get current authenticated user (requires Bearer) */
  me: () =>
    authRequest<AuthUser>('/me'),

  /** POST /auth/refresh — Get a fresh JWT token (uses cookie, no Bearer needed) */
  refresh: () =>
    authRequest<RefreshTokenResponse>('/refresh', {
      method: 'POST',
    }, true),

  /**
   * POST /auth/logout — Revoke refresh token and clear cookie.
   *
   * `keepalive: true` so the browser finishes sending this request even if a
   * navigation (e.g. forceLogout()'s `window.location.href = '/login'`
   * fallback, or React Router's replace) fires immediately after — without
   * it, a same-tick navigation can abort the in-flight fetch before the
   * server's Set-Cookie (clearing the refresh_token cookie) is ever
   * received, leaving the stale/revoked cookie in the browser. The next
   * boot then retries /auth/refresh with that same dead cookie, 401s,
   * calls forceLogout() again, and the cycle repeats indefinitely.
   */
  logout: () =>
    authRequest<void>('/logout', {
      method: 'POST',
      keepalive: true,
    }).catch(() => {
      // Best-effort — logout should not fail the UI flow
    }),

  // =========================================================================
  // WebSocket ticket (WKWebView cookie workaround)
  // =========================================================================

  /**
   * POST /auth/ws-ticket — Get an ephemeral one-time ticket for WebSocket auth.
   *
   * WKWebView (macOS/iOS) does NOT send HttpOnly cookies during WebSocket
   * upgrade requests (NSURLSession isolation). This endpoint lets the client
   * obtain a short-lived ticket (30s TTL, single-use) via a regular fetch()
   * (which DOES send cookies), then pass it as ?ticket=xxx on the WS URL.
   *
   * In no-auth mode the server returns an anonymous ticket.
   */
  getWsTicket: () =>
    authRequest<{ ticket: string }>('/ws-ticket', {
      method: 'POST',
    }),
}

/**
 * Fetch a WS ticket for WebSocket authentication.
 *
 * Returns the ticket string, or `null` if the fetch fails (no-auth mode
 * without cookie, backend not ready, network error). The WebSocket will
 * still connect — the backend falls back to cookie auth or anonymous mode.
 */
export async function fetchWsTicket(): Promise<string | null> {
  try {
    const { ticket } = await authApi.getWsTicket()
    return ticket
  } catch {
    return null
  }
}
