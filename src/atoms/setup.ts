import { atom } from 'jotai'
import { DEFAULT_TOOL_POLICY_MODE, type LegacyWireMode } from '@/constants/toolPolicy'
import { POLICY_TO_LEGACY_MODE } from '@/types/provider'
import { tr } from '@/i18n/lazy'
import type { MessageKey } from '@/i18n/catalog'

// ============================================================================
// Setup wizard configuration atoms
// ============================================================================

export type InfraMode = 'docker' | 'external'

export type AuthMode = 'none' | 'password' | 'oidc'

export type OidcProvider = 'google' | 'microsoft' | 'okta' | 'auth0' | 'keycloak' | 'custom'

export type McpSetupStatus = 'idle' | 'detecting' | 'configuring' | 'configured' | 'already_configured' | 'error'

// ============================================================================
// OIDC Provider definitions
// ============================================================================

export interface OidcProviderDef {
  label: string
  description: string
  /** Fixed discovery URL, or null if provider needs a tenant/realm input */
  discoveryUrl: string | null
  /** Template for building discovery URL from tenant input (Okta, Auth0) */
  discoveryTemplate?: string
  /** Label for the tenant/realm input field, if applicable */
  tenantLabel?: string
  /** Placeholder for the tenant input */
  tenantPlaceholder?: string
  /** Help link for the provider's OAuth console */
  consoleUrl?: string
}

const HAS_TENANT = new Set<OidcProvider>(['microsoft','okta','auth0','keycloak'])

const OIDC_BASE: Record<OidcProvider, Omit<OidcProviderDef, 'description' | 'tenantLabel' | 'tenantPlaceholder'>> = {
  google: {
    label: 'Google',
    discoveryUrl: 'https://accounts.google.com/.well-known/openid-configuration',
    consoleUrl: 'https://console.cloud.google.com/apis/credentials',
  },
  microsoft: {
    label: 'Microsoft',
    discoveryUrl: null,
    discoveryTemplate: 'https://login.microsoftonline.com/{tenant}/v2.0/.well-known/openid-configuration',
    consoleUrl: 'https://portal.azure.com/#blade/Microsoft_AAD_RegisteredApps',
  },
  okta: {
    label: 'Okta',
    discoveryUrl: null,
    discoveryTemplate: 'https://{tenant}.okta.com/.well-known/openid-configuration',
    consoleUrl: 'https://developer.okta.com/',
  },
  auth0: {
    label: 'Auth0',
    discoveryUrl: null,
    discoveryTemplate: 'https://{tenant}.auth0.com/.well-known/openid-configuration',
    consoleUrl: 'https://manage.auth0.com/',
  },
  keycloak: {
    label: 'Keycloak',
    discoveryUrl: null,
    discoveryTemplate: '{tenant}/realms/{realm}/.well-known/openid-configuration',
    consoleUrl: undefined,
  },
  custom: {
    label: 'Custom',
    discoveryUrl: null,
    consoleUrl: undefined,
  },
}

/** The texts of a provider (description, tenant field) are read when used, so they follow the language on screen. */
export const OIDC_PROVIDERS: Record<OidcProvider, OidcProviderDef> = Object.fromEntries(
  (Object.keys(OIDC_BASE) as OidcProvider[]).map((key) => {
    const def = {
      ...OIDC_BASE[key],
      // Brand names stay as they are; only the generic "Custom" is a word to translate.
      get label() {
        return key === 'custom' ? tr('siteRest.oidc.custom') : OIDC_BASE[key].label
      },
      get description() {
        return tr(`setupOidc.oidc.${key}.description`)
      },
    } as OidcProviderDef
    if (HAS_TENANT.has(key)) {
      Object.defineProperty(def, 'tenantLabel', { enumerable: true, get: () => tr(`setupOidc.oidc.${key}.tenantLabel` as MessageKey) })
      Object.defineProperty(def, 'tenantPlaceholder', { enumerable: true, get: () => tr(`setupOidc.oidc.${key}.tenantPlaceholder` as MessageKey) })
    }
    return [key, def]
  }),
) as Record<OidcProvider, OidcProviderDef>

/** `none` = no engine picked here: the user adds one later in Settings → Providers. */
export type ChatProviderChoice = 'claude-code' | 'none'

export interface SetupConfig {
  // Step 1 — Infrastructure
  infraMode: InfraMode
  neo4jUri: string
  neo4jUser: string
  neo4jPassword: string
  meilisearchUrl: string
  meilisearchKey: string
  natsUrl: string
  natsEnabled: boolean
  serverPort: number
  serveFrontend: boolean
  /** Desktop only: open the HTTP listener for remote clients. OFF = the app talks to its engine natively. */
  httpEnabled: boolean
  /** Desktop only: address the listener binds when `httpEnabled` (IPv4 or IPv6 literal). */
  httpBindAddr: string
  publicUrl: string

  // Step 2 — Authentication
  authMode: AuthMode
  rootEmail: string
  rootPassword: string
  oidcProvider: OidcProvider
  oidcTenant: string // tenant/domain/realm input for parameterized providers
  oidcDiscoveryUrl: string
  oidcClientId: string
  oidcClientSecret: string
  oidcProviderName: string
  oidcScopes: string
  oidcAuthEndpoint: string
  oidcTokenEndpoint: string
  oidcUserinfoEndpoint: string

  // Step 2b — Access restrictions
  allowedEmailDomain: string
  allowedEmails: string // newline-separated list

  // Step 3 — Chat AI
  /** Which engine the chat step was configured for. Absent in old configs = 'claude-code'. */
  chatProvider: ChatProviderChoice
  chatModel: string
  chatMaxSessions: number
  chatMaxTurns: number
  /** Written to the config file the desktop (Rust) reads: always a legacy Claude string. */
  chatPermissionMode: LegacyWireMode
  claudeCodeDetected: boolean
  mcpSetupStatus: McpSetupStatus
  mcpSetupMessage: string

  // Step 3b — Desktop-only settings (PATH, CLI, auto-update)
  chatProcessPath: string
  chatClaudeCliPath: string
  chatAutoUpdateCli: boolean
  chatAutoUpdateApp: boolean

  // Step 3c — Embedding provider
  embeddingProvider: 'local' | 'http' | 'disabled'
  embeddingFastembedModel: string
  embeddingUrl: string
  embeddingModel: string
  embeddingApiKey: string
  embeddingDimensions: number

  // Reconfigure mode indicators (read-only, set by read_config)
  hasOidcSecret: boolean
  hasNeo4jPassword: boolean
  hasMeilisearchKey: boolean
  hasEmbeddingApiKey: boolean
}

export const defaultSetupConfig: SetupConfig = {
  // Infrastructure
  infraMode: 'docker',
  neo4jUri: 'bolt://localhost:7687',
  neo4jUser: 'neo4j',
  neo4jPassword: '',
  meilisearchUrl: 'http://localhost:7700',
  meilisearchKey: '',
  natsUrl: 'nats://localhost:4222',
  natsEnabled: true,
  serverPort: 6600,
  serveFrontend: true,
  httpEnabled: false,
  httpBindAddr: '127.0.0.1',
  publicUrl: '',

  // Auth
  authMode: 'none',
  rootEmail: '',
  rootPassword: '',
  oidcProvider: 'custom',
  oidcTenant: '',
  oidcDiscoveryUrl: '',
  oidcClientId: '',
  oidcClientSecret: '',
  oidcProviderName: '',
  oidcScopes: 'openid email profile',
  oidcAuthEndpoint: '',
  oidcTokenEndpoint: '',
  oidcUserinfoEndpoint: '',

  // Access restrictions
  allowedEmailDomain: '',
  allowedEmails: '',

  // Chat: no engine is preselected. The Chat step picks Claude Code only when its CLI is
  // found on this computer (or when the user clicks it); Claude Code is never required.
  chatProvider: 'none',
  // Empty until the wizard reads the live catalog (ChatPage): no model id is
  // hardcoded here, the lineup changes without this file.
  chatModel: '',
  chatMaxSessions: 3,
  chatMaxTurns: 50,
  chatPermissionMode: POLICY_TO_LEGACY_MODE[DEFAULT_TOOL_POLICY_MODE],
  claudeCodeDetected: false,
  mcpSetupStatus: 'idle' as McpSetupStatus,
  mcpSetupMessage: '',

  // Desktop-only settings
  chatProcessPath: '',
  chatClaudeCliPath: '',
  chatAutoUpdateCli: false,
  chatAutoUpdateApp: true,

  // Embedding provider
  embeddingProvider: 'local',
  embeddingFastembedModel: 'multilingual-e5-base',
  embeddingUrl: '',
  embeddingModel: '',
  embeddingApiKey: '',
  embeddingDimensions: 768,

  // Reconfigure mode indicators
  hasOidcSecret: false,
  hasNeo4jPassword: false,
  hasMeilisearchKey: false,
  hasEmbeddingApiKey: false,
}

/** The full wizard configuration, shared across all setup steps */
export const setupConfigAtom = atom<SetupConfig>({ ...defaultSetupConfig })

/** Current step index (0-3) */
export const setupStepAtom = atom<number>(0)

/** Whether the config already exists (server has been set up before) */
export const configExistsAtom = atom<boolean | null>(null)

// ============================================================================
// Tray navigation atoms
// ============================================================================

/**
 * True when the current navigation originated from the system tray menu.
 *
 * Initialized **synchronously** from `window.location.search` so that the
 * value is correct on the very first render — before any useEffect runs.
 * This prevents race conditions where SetupWizard reads the atom before
 * a deferred useEffect has time to set it.
 *
 * The `useTrayNavigation()` hook is still responsible for cleaning the
 * `?from=tray` parameter from the URL after capture.
 */
export const trayNavigationAtom = atom<boolean>(
  typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('from') === 'tray',
)

/** URL to return to after the setup wizard completes, when the navigation
 *  originated from the tray. For example, if the tray navigated to
 *  /projects?from=tray but the backend wasn't configured yet, SetupGuard
 *  saves '/projects' here before redirecting to /setup. */
export const trayReturnUrlAtom = atom<string | null>(null)

/** URL to return to when leaving the Settings page.
 *  Set by UserMenu (via Jotai) or by the tray (via sessionStorage).
 *  SettingsPage reads this to navigate back instead of using navigate(-1),
 *  which fails when the page was opened from the tray (no browser history). */
export const settingsReturnUrlAtom = atom<string | null>(null)

// ============================================================================
// Setup wizard validation atoms (blocking navigation)
// ============================================================================

/**
 * True when the Infrastructure step prerequisites are met.
 *
 * - Docker mode: Docker Desktop must be running (`status === 'running'`)
 * - External mode: all required connection tests must pass
 *   (Neo4j + Meilisearch always, NATS only if enabled)
 *
 * Written by InfrastructurePage, read by SetupWizard to compute nextDisabled.
 * Defaults to `false` — the user must satisfy the prerequisites to proceed.
 */
/**
 * A bind address the listener can take: an IPv4 or IPv6 literal (what the host
 * validates again). Not a hostname — a name resolves differently per machine.
 */
export function isValidListenHost(host: string): boolean {
  const h = host.trim().replace(/^\[(.*)\]$/, '$1')
  if (/^(\d{1,3})(\.\d{1,3}){3}$/.test(h)) return h.split('.').every((n) => Number(n) <= 255)
  if (!h.includes(':') || !/^[0-9a-fA-F:.]+$/.test(h)) return false
  try {
    new URL(`http://[${h}]/`)
    return true
  } catch {
    return false
  }
}

/** `host:port`, with an IPv6 literal bracketed (`[::1]:6600`) — the form a URL and a person both read. */
export function formatHostPort(host: string, port: number | string): string {
  const h = host.trim().replace(/^\[(.*)\]$/, '$1')
  return `${h.includes(':') ? `[${h}]` : h}:${port}`
}

export const infraValidAtom = atom<boolean>(false)

/**
 * True when the Chat AI step prerequisites are met.
 *
 * Neither the Claude Code CLI nor the local search model gate the step: the
 * CLI is optional (offered for install), and a local model that is not
 * downloaded yet is fetched by the server when it starts. What does gate it:
 * - HTTP embedding provider: the endpoint test must have succeeded;
 * - an engine other than Claude Code: a login account must be set up
 *   (`setupAuthReady`), since the server refuses third-party providers while
 *   authentication is off (`security_gate_closed`).
 *
 * Written by ChatPage, read by SetupWizard to compute nextDisabled.
 * Defaults to `false` — the user must satisfy the prerequisites to proceed.
 */
export const chatValidAtom = atom<boolean>(false)

/**
 * True once the user clicked an engine on the Chat step: from then on the
 * step no longer follows the CLI detection (it would otherwise undo the
 * user's choice each time the step is shown again).
 */
export const chatEngineChosenAtom = atom<boolean>(false)

/**
 * Whether the wizard sets up a login account the server will enforce.
 *
 * Password: an email and a password of 8 characters or more. OIDC: a client
 * id. In reconfigure mode the stored password is never read back, so the
 * mode alone counts.
 */
export function setupAuthReady(
  config: Pick<SetupConfig, 'authMode' | 'rootEmail' | 'rootPassword' | 'oidcClientId'>,
  reconfigure = false,
): boolean {
  if (config.authMode === 'none') return false
  if (reconfigure) return true
  if (config.authMode === 'password') return config.rootEmail.trim() !== '' && config.rootPassword.length >= 8
  return config.oidcClientId.trim() !== ''
}

/**
 * Model written to the config file when the wizard reaches "Launch" with no
 * model selected — i.e. when the live catalog could not be read (first run,
 * backend not up yet). The wizard is the one place that may have to decide
 * without a backend; an EMPTY `default_model` in the generated file would
 * leave Claude Code sessions without a model. Everywhere else the default
 * comes from the backend.
 */
export const SETUP_FALLBACK_CHAT_MODEL = 'claude-sonnet-5'

/**
 * The config as it is handed to `generate_config`.
 *
 * Claude Code: never with an empty chat model. Any other engine: no Claude
 * field is written with an invented value (model, CLI path, CLI auto-update),
 * the user picks the engine later in Settings → Providers.
 */
export function withSetupModelFallback<
  T extends { chatModel: string; chatProvider?: ChatProviderChoice; chatClaudeCliPath?: string; chatAutoUpdateCli?: boolean },
>(config: T): T {
  if (config.chatProvider === 'none') {
    return { ...config, chatModel: '', chatClaudeCliPath: '', chatAutoUpdateCli: false }
  }
  return config.chatModel ? config : { ...config, chatModel: SETUP_FALLBACK_CHAT_MODEL }
}
