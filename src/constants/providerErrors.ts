// ============================================================================
// PROVIDER ERRORS — the one module for what each typed failure says on screen
// ============================================================================
//
// A provider failure reaches the interface as a `code` (the `kind` of the nexus
// `ProviderError`, plus the few codes the gateway adds). Each code gets a title
// and a sentence that says what the user can DO about it; the action itself
// (link, command to copy, retry) is rendered by `ProviderStateCard`.

import type { ProviderErrorCode, ProviderErrorInfo, ProviderHealth, ProviderInstance } from '@/types/provider'
import { HARNESS_FEATURES } from './engine'
import { lazyTexts, tr } from '@/i18n/lazy'

export const PROVIDER_SETTINGS_PATH = '/providers'
export const VAULT_PATH = '/vault'

/** Both a saved instance and the wizard's tested draft have this information. */
type CredentialSource = Pick<ProviderInstance, 'kind' | 'credential_ref'>

/** Where a project's consent to send content to an endpoint is given. */
export function providerConsentPath(projectSlug: string | null | undefined): string {
  return projectSlug
    ? `${PROVIDER_SETTINGS_PATH}?project=${encodeURIComponent(projectSlug)}#consent`
    : `${PROVIDER_SETTINGS_PATH}#consent`
}

/** The settings of one instance. */
export function providerInstancePath(providerId: string | null | undefined): string {
  return providerId
    ? `${PROVIDER_SETTINGS_PATH}?instance=${encodeURIComponent(providerId)}`
    : PROVIDER_SETTINGS_PATH
}

/**
 * The title of a typed failure. `endpoint_not_allowed` says which refusal it is
 * (backend #722): the project's consent, the consent of the chats outside any
 * project, or the endpoint guard (no `consent_scope`).
 */
export function providerErrorTitle(
  error: Pick<ProviderErrorInfo, 'code' | 'consent_scope' | 'login_hint'>,
  instance?: CredentialSource | null,
): string {
  if (error.code === 'auth_required') {
    const fix = authRequiredFix(error, instance)
    if (fix.kind === 'vault') return tr('providerErrors.titles.vaultKeyAccess')
    if (fix.kind === 'env') return tr('providerAdmin.common.status.keyMissing')
  }
  if (error.code === 'endpoint_not_allowed') {
    if (!error.consent_scope) return tr('providerErrors.titles.endpointRefused')
    if (error.consent_scope === 'no_project') return tr('providerErrors.titles.endpointNotAllowedNoProject')
  }
  return PROVIDER_ERROR_TITLES[error.code]
}

export const PROVIDER_ERROR_TITLES: Readonly<Record<ProviderErrorCode, string>> = lazyTexts<ProviderErrorCode>({
  no_provider: 'providerErrors.titles.no_provider',
  endpoint_not_allowed: 'providerErrors.titles.endpoint_not_allowed',
  instance_not_found: 'providerErrors.titles.instance_not_found',
  provider_conflict: 'providerErrors.titles.provider_conflict',
  cli_not_found: 'providerErrors.titles.cli_not_found',
  provider_error: 'providerErrors.titles.provider_error',
  provider_unknown: 'providerErrors.titles.provider_unknown',
  provider_unavailable: 'providerErrors.titles.provider_unavailable',
  auth_required: 'providerErrors.titles.auth_required',
  credentials_locked: 'providerErrors.titles.credentials_locked',
  unauthorized: 'providerErrors.titles.unauthorized',
  endpoint_unreachable: 'providerErrors.titles.endpoint_unreachable',
  model_no_tools: 'providerErrors.titles.model_no_tools',
  context_too_small: 'providerErrors.titles.context_too_small',
  rate_limited: 'providerErrors.titles.rate_limited',
  overloaded: 'providerErrors.titles.overloaded',
  timeout: 'providerErrors.titles.timeout',
  process_exited: 'providerErrors.titles.process_exited',
  protocol: 'providerErrors.titles.protocol',
  unsupported: 'providerErrors.titles.unsupported',
  turn_in_progress: 'providerErrors.titles.turn_in_progress',
  invalid_request: 'providerErrors.titles.invalid_request',
  closed: 'providerErrors.titles.closed',
  security_gate_closed: 'providerErrors.titles.security_gate_closed',
  origin_mismatch: 'providerErrors.titles.origin_mismatch',
  endpoint_invalid_url: 'providerErrors.titles.endpoint_invalid_url',
  endpoint_scheme_not_allowed: 'providerErrors.titles.endpoint_scheme_not_allowed',
  endpoint_http_outside_loopback: 'providerErrors.titles.endpoint_http_outside_loopback',
  endpoint_credentials_in_url: 'providerErrors.titles.endpoint_credentials_in_url',
  endpoint_host_missing: 'providerErrors.titles.endpoint_host_missing',
  endpoint_private_address: 'providerErrors.titles.endpoint_private_address',
  envelope_unbound_token: 'providerErrors.titles.envelope_unbound_token',
  envelope_parent_not_found: 'providerErrors.titles.envelope_parent_not_found',
  envelope_depth_exceeded: 'providerErrors.titles.envelope_depth_exceeded',
  envelope_too_many_children: 'providerErrors.titles.envelope_too_many_children',
  envelope_cwd_outside_parent: 'providerErrors.titles.envelope_cwd_outside_parent',
  envelope_add_dir_outside_parent: 'providerErrors.titles.envelope_add_dir_outside_parent',
  envelope_project_mismatch: 'providerErrors.titles.envelope_project_mismatch',
  envelope_workspace_mismatch: 'providerErrors.titles.envelope_workspace_mismatch',
  envelope_not_a_child: 'providerErrors.titles.envelope_not_a_child',
  tool_not_in_profile: 'providerErrors.titles.tool_not_in_profile',
  endpoint_unresolvable: 'providerErrors.titles.endpoint_unresolvable',
  endpoint_redirects_not_allowed: 'providerErrors.titles.endpoint_redirects_not_allowed',
  credential_test_requires_saved_instance: 'providerErrors.titles.credential_test_requires_saved_instance',
  engine_unavailable: 'providerErrors.titles.engine_unavailable',
  provider_not_chosen: 'providerErrors.titles.provider_not_chosen',
  mirror_read_only: 'providerErrors.titles.mirror_read_only',
  invalid_routing_mode: 'providerErrors.titles.invalid_routing_mode',
  invalid_learning_stage: 'providerErrors.titles.invalid_learning_stage',
  invalid_routing_weight: 'providerErrors.titles.invalid_routing_weight',
})

/**
 * Trust ("Rock’n roll") refused because the provider has no sandbox
 * (`unsupported` with capability `sandbox`, backend A35).
 */
export const sandboxTrustRefusedText = (): string => tr('providerErrors.sandboxTrustRefused')

export function isSandboxRefusal(
  error: Pick<ProviderErrorInfo, 'code' | 'capability' | 'message'>
): boolean {
  return (
    error.code === 'unsupported' &&
    (error.capability === 'sandbox' || /\bsandbox\b/i.test(error.message ?? ''))
  )
}

/**
 * The engine feature behind a failure, when the failure is Project
 * Orchestrator's gap and not the model's: an `unsupported` naming a feature the
 * agent engine has not ported yet, or a message refused during a turn on an
 * engine that does not queue (`message_queue` in `degraded_features`).
 * `null` = nothing to add: the explanation stands as it is.
 *
 * Its sentence is `session.errors.harnessGap` (i18n). A capability of the model
 * (`images`, `tools`, `context_window`) is never reported here.
 */
export function harnessGapOf(
  error: Pick<ProviderErrorInfo, 'code' | 'capability'>,
  degraded: readonly string[] = [],
): string | null {
  if (error.code === 'unsupported' && error.capability && HARNESS_FEATURES.includes(error.capability)) {
    return error.capability
  }
  if (error.code === 'turn_in_progress' && degraded.includes('message_queue')) return 'message_queue'
  return null
}

/** `12 s`, `2 min` — how long a rate limit asks to wait. */
export function formatRetryDelay(ms: number): string {
  const seconds = Math.max(1, Math.ceil(ms / 1000))
  if (seconds < 90) return tr('providerErrors.delay.seconds', { n: seconds })
  return tr('providerErrors.delay.minutes', { n: Math.ceil(seconds / 60) })
}

/** Why a provider asks for a sign-in, and so what the person has to do. */
export type AuthFix =
  | { kind: 'vault' }
  | { kind: 'env'; variable: string }
  | { kind: 'login'; command: string }
  | { kind: 'unknown' }

/**
 * Reads the server's `login_hint` (`action`) of an `auth_required` failure.
 * It is a COMMAND only for a CLI sign-in; for a key that cannot be read the backend
 * writes a sentence (`credentials.rs`: "store the provider key in the vault…",
 * "set the environment variable X on the server"). Showing that sentence as a
 * copyable command misleads, so the three cases are told apart here, once.
 */
export function authRequiredFix(error: { login_hint?: string | null }, instance?: CredentialSource | null): AuthFix {
  const hint = error.login_hint?.trim()
  // Native turn results can omit the hint. An API adapter has no CLI login:
  // a remote 401/403 is 'unauthorized', not 'auth_required'. Never guess for
  // a remote CLI, which may need to sign in even when its SSH key is granted.
  if (!hint && (instance?.kind === 'openai_compatible' || instance?.kind === 'anthropic')
    && instance.credential_ref?.startsWith('vault:')) return { kind: 'vault' }
  if (!hint) return { kind: 'unknown' }
  if (hint.startsWith('store the provider key in the vault')) return { kind: 'vault' }
  const env = /^set the environment variable (\S+) on the server$/.exec(hint)
  if (env) return { kind: 'env', variable: env[1] }
  return { kind: 'login', command: hint }
}

/** The wire groups vault failures, rejected keys and CLI logins under one health state. */
export function healthAuthError(health: ProviderHealth): ProviderErrorInfo | null {
  if (health.status !== 'auth_required' && health.error?.code !== 'auth_required') return null
  return {
    code: 'auth_required',
    message: '',
    ...health.error,
    login_hint: health.error?.login_hint ?? health.login_hint ?? undefined,
  }
}

/** What happened and what to do, in one or two sentences. Never carries a credential. */
export function providerErrorExplanation(
  error: ProviderErrorInfo,
  projectSlug?: string | null,
  instance?: ProviderInstance | null,
): string {
  switch (error.code) {
    case 'endpoint_not_allowed': {
      const where = error.origin ? tr('providerErrors.explain.toOrigin', { origin: error.origin }) : tr('providerErrors.explain.toThis')
      // No `consent_scope`: the endpoint guard refused the URL itself, no consent would help.
      if (!error.consent_scope) return tr('providerErrors.explain.endpointRefused')
      if (error.consent_scope === 'no_project') return tr('providerErrors.explain.endpointNotAllowedNoProject', { where })
      const project = error.project_slug ?? projectSlug
      return tr('providerErrors.explain.endpoint_not_allowed', {
        who: project ? tr('providerErrors.explain.whoProject', { project }) : tr('providerErrors.explain.whoThis'),
        where,
      })
    }
    case 'model_no_tools':
      return tr('providerErrors.explain.model_no_tools', {
        subject: error.model ? tr('providerErrors.explain.modelNamed', { model: error.model }) : tr('providerErrors.explain.modelThis'),
      })
    case 'context_too_small': {
      const sizes =
        error.needed != null && error.available != null
          ? tr('providerErrors.explain.sizesBoth', { needed: error.needed, available: error.available })
          : error.needed != null
            ? tr('providerErrors.explain.sizesNeeded', { needed: error.needed })
            : error.available != null
              ? tr('providerErrors.explain.sizesAvailable', { available: error.available })
              : ''
      return sizes
        ? tr('providerErrors.explain.context_too_small', { sizes })
        : tr('providerErrors.explain.context_too_small_plain')
    }
    case 'cli_not_found':
      return error.program
        ? tr('providerErrors.explain.cli_not_found', { program: error.program })
        : tr('providerErrors.explain.cli_not_found_generic')
    case 'rate_limited':
      return error.retry_after_ms != null
        ? tr('providerErrors.explain.rate_limited_in', { delay: formatRetryDelay(error.retry_after_ms) })
        : tr('providerErrors.explain.rate_limited')
    case 'unsupported':
      if (isSandboxRefusal(error)) return sandboxTrustRefusedText()
      return error.capability
        ? tr('providerErrors.explain.unsupported_capability', { capability: error.capability })
        : tr('providerErrors.explain.unsupported')
    case 'credentials_locked':
      // Auto was refused (the server lists its fallbacks, maybe none), not one provider.
      if (error.fallbacks) {
        return error.fallbacks.length
          ? tr('providerErrors.explain.credentialsLockedAutoFallbacks')
          : tr('providerErrors.explain.credentialsLockedAuto')
      }
      return tr('providerErrors.explain.credentials_locked')
    case 'auth_required': {
      // What to do depends on WHY: a key that cannot be read (vault / env), or a program to sign in to.
      const fix = authRequiredFix(error, instance)
      if (fix.kind === 'vault') return tr('providerErrors.explain.auth_required_vault')
      if (fix.kind === 'env') return tr('providerErrors.explain.auth_required_env', { variable: fix.variable })
      return tr('providerErrors.explain.auth_required')
    }
    case 'no_provider':
    case 'unauthorized':
    case 'endpoint_unreachable':
    case 'instance_not_found':
    case 'overloaded':
    case 'timeout':
    case 'process_exited':
    case 'protocol':
    case 'turn_in_progress':
    case 'invalid_request':
    case 'closed':
    case 'provider_conflict':
    case 'provider_error':
    case 'provider_unknown':
    case 'provider_unavailable':
    case 'security_gate_closed':
    case 'origin_mismatch':
    case 'endpoint_invalid_url':
    case 'endpoint_scheme_not_allowed':
    case 'endpoint_http_outside_loopback':
    case 'endpoint_credentials_in_url':
    case 'endpoint_host_missing':
    case 'endpoint_private_address':
    case 'envelope_unbound_token':
    case 'envelope_parent_not_found':
    case 'envelope_depth_exceeded':
    case 'envelope_too_many_children':
    case 'envelope_cwd_outside_parent':
    case 'envelope_add_dir_outside_parent':
    case 'envelope_project_mismatch':
    case 'envelope_workspace_mismatch':
    case 'envelope_not_a_child':
    case 'tool_not_in_profile':
    case 'endpoint_unresolvable':
    case 'endpoint_redirects_not_allowed':
    case 'credential_test_requires_saved_instance':
    case 'engine_unavailable':
    case 'provider_not_chosen':
    case 'mirror_read_only':
    case 'invalid_routing_mode':
    case 'invalid_learning_stage':
    case 'invalid_routing_weight':
      return tr(`providerErrors.explain.${error.code}`)
  }
}

/** The `no_provider` state, for the empty state of a new conversation (no server error behind it). */
export const NO_PROVIDER_ERROR: ProviderErrorInfo = { code: 'no_provider', message: '' }

/** Shown with a composer disabled because nothing can receive the message. */
export const noProviderComposerText = (): string => tr('providerErrors.noProviderComposer')
export const instanceMissingComposerText = (): string => tr('providerErrors.instanceMissingComposer')
export const retryBySendingText = (): string => tr('providerErrors.retryBySending')
/** Shown with the composer of a read-only mirror (`mirror_of`, P18c): its sub-agent runs in the parent's Claude Code. */
export const mirrorReadOnlyComposerText = (): string => tr('providerErrors.mirrorReadOnlyComposer')
