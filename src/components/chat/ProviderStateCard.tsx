import { createContext, useCallback, useContext, useId, useState, type ReactNode } from 'react'
import { Link, useInRouterContext } from 'react-router-dom'
import { AlertTriangle, Check, ClipboardCopy, Loader2, RefreshCw, X } from 'lucide-react'
import { panelGlass } from '@/components/ui/panelGlass'
import { useRefreshProviders } from '@/hooks/useProviders'
import { providersApi } from '@/services/providers'
import { healthLabel } from '@/constants/providers'
import {
  providerErrorTitle,
  PROVIDER_SETTINGS_PATH,
  retryBySendingText,
  VAULT_PATH,
  providerConsentPath,
  providerErrorExplanation,
  providerInstancePath,
  authRequiredFix,
  healthAuthError,
  isSandboxRefusal,
  harnessGapOf,
} from '@/constants/providerErrors'
import { humanizeFeature } from '@/constants/engine'
import { useT } from '@/i18n'
import { useAtomValue, useSetAtom } from 'jotai'
import { chatSessionEngineAtom, chatSessionPermissionOverrideAtom, decidesForEveryoneAtom, hasDecidingAccountAtom, providersAtom } from '@/atoms'
import { ApiError, apiErrorMessage } from '@/services/api'
import { TRUST_FALLBACK_MODE } from '@/constants/toolPolicy'
import { providerDisplayName, type ConsentScope, type ProviderErrorInfo, type ProviderFallback, type ProviderId } from '@/types/provider'
import { VaultUnlock } from './VaultUnlock'
import { ProviderVaultLink } from './ProviderVaultLink'

export type ProviderCardTone = 'error' | 'warning'

interface ProviderStateCardProps {
  /** The typed failure, or the `no_provider` state (`NO_PROVIDER_ERROR`). */
  error: ProviderErrorInfo
  /** Project the conversation is about, when the error itself names none. */
  projectSlug?: string | null
  /** Try the same thing again. Without it, a retryable error says how to retry instead of offering a dead button. */
  onRetry?: () => void
  /** Send the same message again on this model (`credentials_locked` with `fallbacks`). */
  onRetryWith?: (fallback: ProviderFallback) => void
  /** Send the same message again once the vault is unlocked in the card (`credentials_locked`); defaults to `onRetry`. */
  onUnlocked?: () => void
  /** Start a new conversation (`instance_not_found`). */
  onNewConversation?: () => void
  /** Send the same message again on this instance (`provider_not_chosen`: one of its `candidates`). */
  onPickProvider?: (providerId: ProviderId) => void
  /** Send the same message again once a consent was given in the card; defaults to `onRetry`. Without either, no consent button. */
  onConsented?: () => void
  onDismiss?: () => void
  className?: string
  /** Floats over the scrolling conversation (above the composer): glass instead of a bare tint. */
  floating?: boolean
  /**
   * Visual tone of the card.
   * - `'error'` (default): red — no alternatives, the user is blocked.
   * - `'warning'`: amber — alternatives exist.
   * Only the colour changes: the card is `role="alert"` in both tones, because it
   * mounts with its content (a `status` region mounted already filled is often not
   * announced) and a refused send must be announced whichever way out is offered.
   */
  tone?: ProviderCardTone
  testId?: string
}

const ACTION_CLASS_ERROR =
  'inline-flex items-center gap-1 rounded border border-red-400/30 bg-red-500/10 px-2 py-1 text-[11px] font-medium text-red-100 hover:bg-red-500/20 focus:outline-none focus-visible:ring-1 focus-visible:ring-red-300 disabled:opacity-60'
const ACTION_CLASS_WARNING =
  'inline-flex items-center gap-1 rounded border border-amber-400/30 bg-amber-500/10 px-2 py-1 text-[11px] font-medium text-amber-100 hover:bg-amber-500/20 focus:outline-none focus-visible:ring-1 focus-visible:ring-amber-300 disabled:opacity-60'

/** Internal context: lets sub-components (SettingsLink, RecheckButton…) pick up the card's tone. */
const ToneCtx = createContext<ProviderCardTone>('error')
function useActionClass(): string {
  return useContext(ToneCtx) === 'warning' ? ACTION_CLASS_WARNING : ACTION_CLASS_ERROR
}

/**
 * A link that works where the card is rendered: inside the app's router it is
 * a client-side `Link`; in a transcript mounted without one (isolated views,
 * tests) it degrades to a plain anchor rather than throwing.
 */
function SettingsLink({ to, children }: { to: string; children: ReactNode }) {
  const inRouter = useInRouterContext()
  const cls = useActionClass()
  return inRouter ? (
    <Link to={to} className={cls}>
      {children}
    </Link>
  ) : (
    <a href={to} className={cls}>
      {children}
    </a>
  )
}

/** The command the user must run themselves, with a copy button. */
function LoginCommand({ command }: { command: string }) {
  const { t } = useT()
  const [copied, setCopied] = useState(false)
  const cls = useActionClass()
  const copy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(command)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // No clipboard (insecure context): the command stays selectable on screen.
    }
  }, [command])
  return (
    <div className="mt-1.5 flex items-center gap-1.5">
      <code className="min-w-0 flex-1 select-all break-all rounded bg-black/40 px-2 py-1 font-mono text-[11px] text-red-50">
        {command}
      </code>
      <button type="button" onClick={copy} className={cls} aria-label={t('siteChat.providerState.copyAria')}>
        {copied ? <Check className="h-3 w-3" aria-hidden="true" /> : <ClipboardCopy className="h-3 w-3" aria-hidden="true" />}
        {copied ? t('siteChat.providerState.copied') : t('siteChat.providerState.copy')}
      </button>
    </div>
  )
}

type Recheck = { state: 'idle' } | { state: 'checking' } | { state: 'done'; text: string }

/**
 * Ask the server for the instance's health NOW and reload the list. PO never
 * drives a CLI login: the user runs the command, this only looks again.
 */
function RecheckButton({ providerId, keyIssue, onRecovered }: { providerId?: string; keyIssue: boolean; onRecovered: () => void }) {
  const { t } = useT()
  const refresh = useRefreshProviders()
  const [recheck, setRecheck] = useState<Recheck>({ state: 'idle' })
  const actionClass = useActionClass()
  const run = useCallback(async () => {
    setRecheck({ state: 'checking' })
    try {
      const health = providerId ? await providersApi.status(providerId) : null
      await refresh()
      // The card must say it is over: a small line under a red "sign-in required" reads as "not seen".
      if (health?.status === 'healthy') onRecovered()
      const auth = health && healthAuthError(health)
      const text = !health
        ? t('siteChat.providerState.providerListReloaded')
        : health.status === 'healthy'
          ? t(keyIssue ? 'providerAdmin.common.status.connected' : 'siteChat.providerState.signedIn')
          : auth?.code === 'auth_required' && authRequiredFix(auth).kind === 'login'
            ? t('siteChat.providerState.stillNotSignedIn')
            : t('siteChat.providerState.providerStatus', { status: healthLabel(health) })
      setRecheck({ state: 'done', text })
    } catch {
      setRecheck({ state: 'done', text: t('siteChat.providerState.statusNotChecked') })
    }
  }, [providerId, keyIssue, refresh, onRecovered, t])
  return (
    <>
      <button type="button" onClick={run} disabled={recheck.state === 'checking'} className={actionClass}>
        {recheck.state === 'checking' ? (
          <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
        ) : (
          <RefreshCw className="h-3 w-3" aria-hidden="true" />
        )}
        {t('siteChat.providerState.recheck')}
      </button>
      {recheck.state === 'done' && (
        <span role="status" className="text-[11px] text-red-100/90">
          {recheck.text}
        </span>
      )}
    </>
  )
}

/**
 * One card for every typed provider failure and for the "no provider" state:
 * what happened, and the action that gets the user out of it.
 *
 * Used above the composer (a conversation that could not be opened, the empty
 * state of a new conversation, a deleted instance) and inside the transcript
 * (a `session_error` carrying a `code`).
 */
export function ProviderStateCard({
  error,
  projectSlug,
  onRetry,
  onRetryWith,
  onUnlocked,
  onNewConversation,
  onPickProvider,
  onConsented,
  onDismiss,
  className = '',
  floating = false,
  tone: toneProp,
  testId = 'provider-state-card',
}: ProviderStateCardProps) {
  // The effective tone: explicit prop wins; otherwise a warning only when the card itself
  // offers a way on: `credentials_locked` whose fallback models are shown (they are only
  // rendered with `onRetry` and `onRetryWith`). Fallbacks the card cannot offer (the
  // transcript renders it without handlers) leave the user blocked: an error.
  const offersFallbacks =
    error.code === 'credentials_locked' && !!onRetry && !!onRetryWith && (error.fallbacks?.length ?? 0) > 0
  // `auth_required` whose re-check came back healthy: the card says the way is open again.
  const [recovered, setRecovered] = useState(false)
  const tone: ProviderCardTone = recovered ? 'warning' : (toneProp ?? (offersFallbacks ? 'warning' : 'error'))
  const actionClass = tone === 'warning' ? ACTION_CLASS_WARNING : ACTION_CLASS_ERROR
  const setModeOverride = useSetAtom(chatSessionPermissionOverrideAtom)
  const sandboxRefusal = isSandboxRefusal(error)
  const [modeSwitched, setModeSwitched] = useState(false)
  const { t } = useT()
  const degraded = useAtomValue(chatSessionEngineAtom).degraded
  const providerList = useAtomValue(providersAtom)
  const decidesForEveryone = useAtomValue(decidesForEveryoneAtom)
  const hasDecidingAccount = useAtomValue(hasDecidingAccountAtom)
  // The instance the failure is about, as the SERVER named it (`provider_id`, backend #722 B6):
  // never the provider the composer happened to show.
  const instance = error.provider_id ? (providerList?.providers.find((p) => p.id === error.provider_id) ?? null) : null
  const providerName = error.provider_id ? (instance ? providerDisplayName(instance) : error.provider_id) : null
  // A consent is bound to the instance's origin: the error body never carries it, the list does.
  const origin = error.origin ?? instance?.origin ?? undefined
  const shown: ProviderErrorInfo = origin && !error.origin ? { ...error, origin } : error
  // A consent given in the card sends the message again: only where that is possible.
  const onAllowed = onConsented ?? onRetry
  // Project Orchestrator's own gap (engine not ported yet): said as ours, never as the model's.
  const harnessGap = harnessGapOf(error, degraded)
  const harnessNote = harnessGap ? t('session.errors.harnessGap', { feature: humanizeFeature(harnessGap) }) : null
  const remedy = error.code === 'auth_required' ? authRequiredFix(error, instance) : null
  const keyIssue = remedy?.kind === 'vault' || remedy?.kind === 'env'
  // An `unsupported` on an engine feature would otherwise blame the provider: the note replaces it.
  const explanation = recovered
    ? t('providerErrors.recovered.body')
    : harnessNote && error.code === 'unsupported'
      ? harnessNote
      : remedy?.kind === 'unknown' ? null : providerErrorExplanation(shown, projectSlug, instance)
  // The generic server sentence asks for a login even when the key was never read.
  const genericLogin = remedy && remedy.kind !== 'login' && error.message === 'The provider requires a login before it can be used.'
  const serverSentence =
    !recovered && !genericLogin && error.message && error.message !== explanation && !sandboxRefusal ? error.message : null
  // Why a sign-in is asked (a CLI to log in to, a key in the vault, an env variable) decides what is shown.
  const authFix = recovered ? null : remedy
  const credentialRef = instance?.credential_ref
  const secretName = credentialRef?.startsWith('vault:') ? credentialRef.slice('vault:'.length) : null
  const canRetry =
    error.code === 'endpoint_unreachable' ||
    (error.retryable === true &&
      error.code !== 'auth_required' &&
      error.code !== 'credentials_locked' &&
      error.code !== 'instance_not_found' &&
      error.code !== 'engine_unavailable' &&
      error.code !== 'no_provider')
  const showDetail =
    !!error.detail && (error.code === 'endpoint_unreachable' || error.code === 'protocol' || error.code === 'invalid_request')

  let action: ReactNode = null
  switch (error.code) {
    case 'no_provider':
      action = <SettingsLink to={PROVIDER_SETTINGS_PATH}>{t('siteChat.providerState.openProviderSettings')}</SettingsLink>
      break
    case 'endpoint_not_allowed': {
      // Which consent is missing (backend #722). None: the endpoint guard refused the URL,
      // no consent would change it — only the instance's settings can.
      const project = error.project_slug ?? projectSlug ?? null
      if (error.consent_scope === 'project') {
        action = (
          <>
            {/* Only where the message can go out again: never on a past error of the transcript. */}
            {onAllowed && project && error.provider_id && origin && (
              <ConsentButton scope="project" project={project} providerId={error.provider_id} origin={origin} onAllowed={onAllowed} />
            )}
            <SettingsLink to={providerConsentPath(project)}>{t('providerErrors.consent.review')}</SettingsLink>
          </>
        )
      } else if (error.consent_scope === 'no_project') {
        // The account that decides for everyone only (403 `root_required` for anyone
        // else): the others are told whom to ask — unless the server names NOBODY, in
        // which case there is nobody to ask and the dead end has to say what repairs it
        // (measured 24/11/2026: an OIDC-only server with no `auth.root_email`).
        action = !decidesForEveryone ? (
          hasDecidingAccount === false ? (
            <span data-testid="consent-no-deciding-account" className={`text-[11px] ${tone === 'warning' ? 'text-amber-100/90' : 'text-red-100/90'}`}>
              {t('providerErrors.consent.noDecidingAccount')}
            </span>
          ) : (
            <span data-testid="consent-ask-admin" className={`text-[11px] ${tone === 'warning' ? 'text-amber-100/90' : 'text-red-100/90'}`}>
              {t('providerErrors.consent.askAdmin')}
            </span>
          )
        ) : onAllowed && error.provider_id && origin ? (
          <ConsentButton scope="no_project" project={null} providerId={error.provider_id} origin={origin} onAllowed={onAllowed} />
        ) : onAllowed ? (
          <span data-testid="consent-ask-admin" className={`text-[11px] ${tone === 'warning' ? 'text-amber-100/90' : 'text-red-100/90'}`}>
            {t('providerErrors.consent.noOrigin')}
          </span>
        ) : null
      } else {
        action = <SettingsLink to={providerInstancePath(error.provider_id)}>{t('providerErrors.consent.openInstance')}</SettingsLink>
      }
      break
    }
    case 'provider_not_chosen':
      action = (
        <CandidateChoices
          candidates={error.candidates ?? []}
          onPick={onPickProvider}
          decidesForEveryone={decidesForEveryone}
        />
      )
      break
    case 'auth_required':
      action = (
        <>
          {authFix?.kind === 'unknown' && (
            <SettingsLink to={providerInstancePath(error.provider_id)}>{t('providerErrors.authSteps.openInstance')}</SettingsLink>
          )}
          <RecheckButton providerId={error.provider_id} keyIssue={keyIssue} onRecovered={() => setRecovered(true)} />
          {recovered && onRetry && (
            <button type="button" onClick={onRetry} className={actionClass}>
              <RefreshCw className="h-3 w-3" aria-hidden="true" />
              {t('providerErrors.recovered.resend')}
            </button>
          )}
        </>
      )
      break
    case 'credentials_locked':
      // Where the message can be sent again: unlock right here, then it goes out;
      // or, when the server offered some (Auto refused), continue on a model that
      // needs no vault. A named instance's locked key gets the same unlock-and-send,
      // without models to offer.
      action = onRetry ? (
        <LockedVaultActions fallbacks={error.fallbacks ?? []} onUnlocked={onUnlocked ?? onRetry} onPick={onRetryWith} />
      ) : (
        <SettingsLink to={VAULT_PATH}>{t('siteChat.providerState.unlockVault')}</SettingsLink>
      )
      break
    case 'unauthorized':
      action = <SettingsLink to={providerInstancePath(error.provider_id)}>{t('providerErrors.consent.openInstance')}</SettingsLink>
      break
    case 'origin_mismatch':
      action = <SettingsLink to={providerConsentPath(error.project_slug ?? projectSlug)}>{t('providerErrors.consent.review')}</SettingsLink>
      break
    case 'endpoint_invalid_url':
    case 'endpoint_scheme_not_allowed':
    case 'endpoint_http_outside_loopback':
    case 'endpoint_credentials_in_url':
    case 'endpoint_host_missing':
    case 'endpoint_private_address':
    case 'endpoint_unresolvable':
    case 'endpoint_redirects_not_allowed':
    case 'credential_test_requires_saved_instance':
      action = <SettingsLink to={providerInstancePath(error.provider_id)}>{t('providerErrors.consent.openInstance')}</SettingsLink>
      break
    case 'provider_error':
      action = <SettingsLink to={PROVIDER_SETTINGS_PATH}>{t('siteChat.providerState.chooseOtherProvider')}</SettingsLink>
      break
    case 'engine_unavailable':
    case 'instance_not_found':
      action = onNewConversation ? (
        <button type="button" onClick={onNewConversation} className={actionClass}>
          {t('siteChat.providerState.startNewConversation')}
        </button>
      ) : null
      break
    default:
      if (sandboxRefusal) {
        action = modeSwitched ? (
          <span role="status" className="text-[11px] text-red-100/90">
            {t('siteChat.providerState.askModeSelected')}
          </span>
        ) : (
          <button
            type="button"
            className={actionClass}
            onClick={() => {
              // The next opening uses `ask`, a mode every provider accepts.
              setModeOverride(TRUST_FALLBACK_MODE)
              setModeSwitched(true)
              onRetry?.()
            }}
          >
            {t('siteChat.providerState.switchToAsk')}
          </button>
        )
      }
      break
  }

  // Every class must appear as a complete string literal so Tailwind's JIT
  // scanner generates it. Never build a class via `${base}/90` interpolation.
  const isWarning = tone === 'warning'
  const borderColor = isWarning ? 'border-amber-500/30' : 'border-red-500/30'
  const bgTint = isWarning
    ? floating ? panelGlass.warning : 'bg-amber-500/10'
    : floating ? panelGlass.error : 'bg-red-500/10'
  const textPrimary = isWarning ? 'text-amber-100' : 'text-red-100'
  const textPrimary90 = isWarning ? 'text-amber-100/90' : 'text-red-100/90'
  const textSecondary = isWarning ? 'text-amber-200' : 'text-red-200'
  const textSecondary90 = isWarning ? 'text-amber-200/90' : 'text-red-200/90'
  const textSecondary70 = isWarning ? 'text-amber-200/70' : 'text-red-200/70'
  const iconColor = isWarning ? 'text-amber-400' : 'text-red-400'
  const dismissHover = isWarning ? 'hover:bg-amber-500/20' : 'hover:bg-red-500/20'

  return (
    <ToneCtx.Provider value={tone}>
      <div
        role="alert"
        data-testid={testId}
        data-error-code={error.code}
        data-tone={tone}
        className={`flex items-start gap-2 rounded-lg border ${borderColor} ${bgTint} px-3 py-2 text-xs ${textSecondary} ${className}`}
      >
        <AlertTriangle className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${iconColor}`} aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className={`font-medium ${textPrimary}`}>
            {sandboxRefusal
              ? t('siteChat.providerState.rockRefused')
              : recovered
                ? t(keyIssue ? 'providerAdmin.common.status.connected' : 'providerErrors.recovered.title')
                : remedy?.kind === 'unknown' ? t('providerErrors.titles.checkAccess') : providerErrorTitle(error, instance)}
          </p>
          {providerName && error.code !== 'provider_not_chosen' && error.code !== 'no_provider' && (
            <p data-testid="provider-error-provider" className={`mt-0.5 break-words ${textSecondary70}`}>
              {t('providerErrors.card.provider', { provider: providerName })}
            </p>
          )}
          {explanation && <p className={`mt-0.5 break-words ${textSecondary90}`}>{explanation}</p>}
          {harnessNote && error.code !== 'unsupported' && (
            <p data-testid="harness-gap-note" className={`mt-0.5 break-words ${textSecondary90}`}>
              {harnessNote}
            </p>
          )}
          {/* The server's own sentence (already redacted), when it adds something. */}
          {serverSentence && <p className={`mt-0.5 break-words ${textSecondary70}`}>{serverSentence}</p>}
          {authFix?.kind === 'login' && <LoginCommand command={authFix.command} />}
          {authFix?.kind === 'vault' && (
            <ol data-testid="auth-vault-steps" className={`mt-1.5 list-decimal space-y-1.5 pl-4 ${textSecondary90}`}>
              <li>
                {secretName
                  ? t('providerErrors.authSteps.vaultCheckKnown', { secret: secretName })
                  : t('providerErrors.authSteps.vaultCheck')}{' '}
                <ProviderVaultLink providerId={error.provider_id} className={actionClass} />
              </li>
              <li>
                {t('providerErrors.authSteps.grant')}{' '}
                <SettingsLink to={providerInstancePath(error.provider_id)}>{t('providerErrors.authSteps.openInstance')}</SettingsLink>
              </li>
              <li>{t('providerErrors.authSteps.recheck')}</li>
            </ol>
          )}
          {showDetail && (
            <pre className={`mt-1.5 max-h-24 overflow-auto whitespace-pre-wrap break-all rounded bg-black/40 px-2 py-1 font-mono text-[11px] ${textPrimary90}`}>
              {error.detail}
            </pre>
          )}
          {(action || canRetry) && (
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              {action}
              {canRetry &&
                (onRetry ? (
                  <button type="button" onClick={onRetry} className={actionClass}>
                    <RefreshCw className="h-3 w-3" aria-hidden="true" />
                    {t('siteChat.providerState.retry')}
                  </button>
                ) : (
                  <span className={`text-[11px] ${textPrimary90}`}>{retryBySendingText()}</span>
                ))}
            </div>
          )}
        </div>
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            className={`inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[11px] ${textSecondary} ${dismissHover}`}
          >
            <X className="h-3 w-3" aria-hidden="true" />
            {t('siteChat.providerState.dismiss')}
          </button>
        )}
      </div>
    </ToneCtx.Provider>
  )
}

/** Unlock the vault where the message failed (it is then sent again), or pick a model that needs none. */
function LockedVaultActions({
  fallbacks,
  onUnlocked,
  onPick,
}: {
  fallbacks: ProviderFallback[]
  onUnlocked: () => void
  onPick?: (fallback: ProviderFallback) => void
}) {
  const { t } = useT()
  const offered = onPick ? fallbacks : []
  const actionClass = useActionClass()
  const labelColor = useContext(ToneCtx) === 'warning' ? 'text-amber-100/90' : 'text-red-100/90'
  // While an unlock runs, its success sends the message: a model picked meanwhile
  // would send it a second time (review of #335, finding 1).
  const [unlocking, setUnlocking] = useState(false)
  return (
    <div className="w-full space-y-2" data-testid="locked-vault-actions">
      <VaultUnlock onUnlocked={onUnlocked} onBusyChange={setUnlocking} doneText={t('session.lockedVault.resent')} />
      {offered.length > 0 && (
        <div className="space-y-1">
          <p className={`text-[11px] ${labelColor}`}>{t('session.lockedVault.fallbacksLabel')}</p>
          <div className="flex flex-wrap gap-1.5">
            {offered.map((f) => (
              <button
                key={`${f.provider_id}/${f.model}`}
                type="button"
                onClick={() => onPick?.(f)}
                disabled={unlocking}
                className={actionClass}
                data-testid="locked-vault-fallback"
              >
                {t('session.lockedVault.useModel', { model: f.model, provider: f.provider_id })}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

/**
 * The server refused a write for not being the root account (`403 root_required`,
 * backend #722). Any other 403 (an agent token on a human-only route…) is not that.
 */
function isRootRequired(err: unknown): boolean {
  if (!(err instanceof ApiError) || err.status !== 403) return false
  let text = err.message
  try {
    const body = JSON.parse(err.message) as { code?: unknown; error?: unknown }
    if (body.code === 'root_required') return true
    if (typeof body.error === 'string') text = body.error
  } catch {
    // A plain-text body: read as is.
  }
  return text.startsWith('root_required')
}

/**
 * Allow the instance's origin where the opening was refused (`endpoint_not_allowed`
 * with a `consent_scope`): the project's consent (any signed-in person), or the one of
 * the chats outside any project (root only: the server answers 403 `root_required`
 * otherwise, and the card does not offer it). The origin is shown on the button: a
 * person consents to what they see. Once recorded, the message goes out again.
 */
function ConsentButton({
  scope,
  project,
  providerId,
  origin,
  onAllowed,
}: {
  scope: ConsentScope
  project: string | null
  providerId: ProviderId
  origin: string
  onAllowed: () => void
}) {
  const { t } = useT()
  const refresh = useRefreshProviders()
  const actionClass = useActionClass()
  const labelColor = useContext(ToneCtx) === 'warning' ? 'text-amber-100/90' : 'text-red-100/90'
  const [state, setState] = useState<{ kind: 'idle' | 'saving' | 'done' } | { kind: 'failed'; text: string }>({ kind: 'idle' })
  const allow = useCallback(async () => {
    setState({ kind: 'saving' })
    try {
      if (scope === 'no_project') await providersApi.allowOutsideProjects(providerId, origin)
      else if (project) await providersApi.allowForProject(project, providerId, origin)
      else return setState({ kind: 'idle' })
      await refresh().catch(() => {})
      setState({ kind: 'done' })
      onAllowed()
    } catch (err) {
      const text =
        scope === 'no_project' && isRootRequired(err)
          ? t('providerErrors.consent.askAdmin')
          : t('providerErrors.consent.failed', { reason: apiErrorMessage(err) })
      setState({ kind: 'failed', text })
    }
  }, [scope, project, providerId, origin, refresh, onAllowed, t])
  if (state.kind === 'done') {
    return (
      <span role="status" className={`text-[11px] ${labelColor}`}>
        {t('providerErrors.consent.allowedResent')}
      </span>
    )
  }
  return (
    <>
      <button
        type="button"
        onClick={allow}
        disabled={state.kind === 'saving'}
        className={actionClass}
        data-testid="consent-allow"
        data-consent-scope={scope}
      >
        {state.kind === 'saving' && <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />}
        {scope === 'project' && project
          ? t('providerErrors.consent.allowProject', { origin, project })
          : t('providerErrors.consent.allowNoProject', { origin })}
      </button>
      {state.kind === 'failed' && (
        <span role="status" className={`text-[11px] ${labelColor}`}>
          {state.text}
        </span>
      )}
    </>
  )
}

/**
 * `provider_not_chosen`: Claude Code's CLI is absent and several instances can answer
 * here. Send the message to one of them, or set the pilot role (the default provider
 * of every new chat) — root only: anyone else is told to ask the administrator.
 */
function CandidateChoices({
  candidates,
  onPick,
  decidesForEveryone,
}: {
  candidates: ProviderId[]
  onPick?: (providerId: ProviderId) => void
  decidesForEveryone: boolean
}) {
  const { t } = useT()
  const list = useAtomValue(providersAtom)
  const actionClass = useActionClass()
  const labelColor = useContext(ToneCtx) === 'warning' ? 'text-amber-100/90' : 'text-red-100/90'
  const labelId = useId()
  const nameOf = (id: ProviderId) => {
    const p = list?.providers.find((x) => x.id === id)
    return p ? providerDisplayName(p) : id
  }
  return (
    <div className="w-full space-y-1.5" data-testid="provider-candidates">
      {onPick && candidates.length > 0 && (
        <div className="space-y-1">
          <p id={labelId} className={`text-[11px] ${labelColor}`}>{t('providerErrors.candidates.label')}</p>
          <div role="group" aria-labelledby={labelId} className="flex flex-wrap gap-1.5">
            {candidates.map((id) => (
              <button
                key={id}
                type="button"
                onClick={() => onPick(id)}
                className={actionClass}
                data-testid="provider-candidate"
                data-provider-id={id}
              >
                {t('providerErrors.candidates.use', { provider: nameOf(id) })}
              </button>
            ))}
          </div>
        </div>
      )}
      {decidesForEveryone ? (
        <SettingsLink to={`${PROVIDER_SETTINGS_PATH}#roles`}>{t('providerErrors.candidates.setPilot')}</SettingsLink>
      ) : (
        <p data-testid="pilot-ask-admin" className={`text-[11px] ${labelColor}`}>
          {t('providerErrors.candidates.askAdminPilot')}
        </p>
      )}
    </div>
  )
}
