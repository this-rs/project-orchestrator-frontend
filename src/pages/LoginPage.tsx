import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useAtom, useAtomValue, useSetAtom } from 'jotai'
import {
  allowRegistrationAtom,
  authModeAtom,
  authProvidersAtom,
  authProvidersLoadedAtom,
  authTokenAtom,
  currentUserAtom,
  isAuthenticatedAtom,
} from '@/atoms'
import { authApi, setAuthMode as setAuthModeService, setAuthToken } from '@/services'
import { isNativeLocal, isTauri, localHttpOrigin } from '@/services/env'
import { consumeReturnPath, isReturnablePath, rememberReturnPath } from '@/services/authManager'
import { supportsNativeOidcScheme, waitForNativeOidcReturn } from '@/services/nativeOidc'
import { LogIn } from 'lucide-react'
import { Spinner, Branding, Button, textLink } from '@/components/ui'
import { useT } from '@/i18n'
import { PasswordLoginForm } from '@/components/auth/PasswordLoginForm'
import { RegisterForm } from '@/components/auth/RegisterForm'
import { ProductMark, ScreenHeader, StandaloneScreen, StatusBanner } from '@/pages/setup'

/**
 * Dynamic login page that adapts to the available auth providers.
 *
 * - No-auth mode -> redirect to /workspaces immediately
 * - Password provider -> email/password form
 * - OIDC provider -> "Sign in with {name}" button
 * - Both -> password form + "or" separator + OIDC button
 * - allow_registration -> toggle to registration form
 *
 * The screen continues the setup assistant (same chrome: `display-3` title,
 * lead, glass buttons). ONE primary: the form's submit when a form is shown,
 * otherwise the single sign-in provider.
 */
export function LoginPage() {
  const { t } = useT()
  const navigate = useNavigate()
  const location = useLocation()
  const fromState = (location.state as { from?: unknown } | null)?.from
  const isAuthenticated = useAtomValue(isAuthenticatedAtom)
  const authMode = useAtomValue(authModeAtom)
  const providers = useAtomValue(authProvidersAtom)
  const allowRegistration = useAtomValue(allowRegistrationAtom)
  const [providersLoaded, setProvidersLoaded] = useAtom(authProvidersLoadedAtom)
  const setAuthMode = useSetAtom(authModeAtom)
  const setProviders = useSetAtom(authProvidersAtom)
  const setAllowRegistration = useSetAtom(allowRegistrationAtom)
  const setToken = useSetAtom(authTokenAtom)
  const setUser = useSetAtom(currentUserAtom)

  const [showRegister, setShowRegister] = useState(false)
  const [oidcLoading, setOidcLoading] = useState(false)
  const [oidcError, setOidcError] = useState<string | null>(null)
  const [nativePhase, setNativePhase] = useState<'waiting' | 'completing' | null>(null)
  const nativeAttempt = useRef<AbortController | null>(null)
  const [nativeCapability, setNativeCapability] = useState<{ scheme: string; supported: boolean } | null>(null)

  useEffect(() => () => {
    nativeAttempt.current?.abort()
    nativeAttempt.current = null
  }, [])

  // ProtectedRoute hands the page it bounced from in the router state. Keep it
  // with the forced-logout memory so that every sign-in path (password form,
  // registration, OIDC callback after a full-page round trip) finds it in one
  // place. Declared first: effects run in order within a component.
  useEffect(() => {
    if (isReturnablePath(fromState)) rememberReturnPath(fromState)
  }, [fromState])

  // Fetch providers if not already loaded (e.g. navigating to /login directly)
  useEffect(() => {
    if (providersLoaded) return

    authApi
      .getProviders()
      .then((resp) => {
        const mode = resp.auth_required ? 'required' : 'none'
        setAuthMode(mode)
        setAuthModeService(mode)
        setProviders(resp.providers)
        setAllowRegistration(resp.allow_registration)
        setProvidersLoaded(true)
      })
      .catch(() => {
        setAuthMode('none')
        setAuthModeService('none')
        setProvidersLoaded(true)
      })
  }, [providersLoaded, setAuthMode, setProviders, setAllowRegistration, setProvidersLoaded])

  // Redirect if already authenticated or no-auth mode
  useEffect(() => {
    if (!providersLoaded) return
    if (isAuthenticated || authMode === 'none') {
      navigate(consumeReturnPath(), { replace: true })
    }
  }, [providersLoaded, isAuthenticated, authMode, navigate])

  const hasPassword = providers.some((p) => p.type === 'password')
  const oidcProvider = providers.find((p) => p.type === 'oidc')
  const nativeScheme = isTauri && oidcProvider?.native === true && oidcProvider.needs_http !== true && isNativeLocal()
    ? oidcProvider.native_scheme
    : undefined
  const checkingNativeScheme = !!nativeScheme && nativeCapability?.scheme !== nativeScheme
  const hasNativeOidc = !!nativeScheme && nativeCapability?.scheme === nativeScheme && nativeCapability.supported
  const needsHttpListener = isTauri && !!oidcProvider && !checkingNativeScheme && !hasNativeOidc && localHttpOrigin() === null

  useEffect(() => {
    if (!nativeScheme) return
    let active = true
    void supportsNativeOidcScheme(nativeScheme).then((supported) => {
      if (active) setNativeCapability({ scheme: nativeScheme, supported })
    })
    return () => { active = false }
  }, [nativeScheme])

  const handleNativeOidcLogin = async (scheme: string): Promise<boolean> => {
    if (nativeAttempt.current) return true
    const controller = new AbortController()
    nativeAttempt.current = controller
    setNativePhase('waiting')
    setOidcError(null)
    try {
      const supported = await supportsNativeOidcScheme(scheme)
      controller.signal.throwIfAborted()
      if (!supported) {
        setNativeCapability({ scheme, supported })
        return false
      }

      const attempt = await authApi.beginNativeOidc(controller.signal)
      const url = await waitForNativeOidcReturn(attempt, controller.signal)
      controller.signal.throwIfAborted()
      setNativePhase('completing')
      const { token, user } = await authApi.completeNativeOidc(url)
      if (controller.signal.aborted) return true

      setAuthToken(token)
      setUser(user)
      setToken(token)
      // The existing auth effect returns to the page remembered before login.
    } catch {
      // Native/OAuth errors can carry the callback URL. Show only localised copy.
      if (!controller.signal.aborted) setOidcError(t('auth.callback.failed'))
    } finally {
      if (nativeAttempt.current === controller) {
        nativeAttempt.current = null
        setNativePhase(null)
      }
    }
    return true
  }

  const handleOidcLogin = async () => {
    if (nativeScheme && hasNativeOidc && await handleNativeOidcLogin(nativeScheme)) return
    if (isTauri && localHttpOrigin() === null) return

    setOidcLoading(true)
    setOidcError(null)
    try {
      const { auth_url } = await authApi.getOidcAuthUrl()
      // Cover the viewport with a dark overlay before navigating away.
      // This prevents a white flash while the browser loads the provider page
      // (Google, Microsoft, etc.) and when it navigates back to /auth/callback.
      const overlay = document.createElement('div')
      overlay.id = 'sso-overlay'
      overlay.style.cssText =
        'position:fixed;inset:0;z-index:99999;background:#0f1117'
      document.body.appendChild(overlay)
      window.location.href = auth_url
    } catch (e) {
      document.getElementById('sso-overlay')?.remove()
      setOidcError(e instanceof Error ? e.message : t('auth.login.startFailed'))
      setOidcLoading(false)
    }
  }

  // Still loading providers
  if (!providersLoaded) {
    return (
      <StandaloneScreen width="xs" center>
        <div className="flex justify-center" aria-busy="true" aria-label={t('auth.login.loadingAria')}>
          <Spinner size="lg" />
        </div>
      </StandaloneScreen>
    )
  }

  const oidcBusy = oidcLoading || nativePhase !== null || checkingNativeScheme
  const showsForm = (hasPassword && !showRegister) || (allowRegistration && showRegister)
  const lead = showRegister
    ? t('auth.login.leadRegister')
    : hasPassword && oidcProvider
      ? t('auth.login.leadBoth', { name: oidcProvider.name })
      : oidcProvider
        ? t('auth.login.leadOidc', { name: oidcProvider.name })
        : t('auth.login.leadPassword')

  return (
    <StandaloneScreen width="xs" center footer={<Branding />}>
      <ScreenHeader kicker={<ProductMark />} title={showRegister ? t('auth.login.register') : t('auth.login.signIn')} lead={lead} />

      <div className="mt-8 space-y-6">
        {/* Password login or registration form */}
        {showsForm && (
          <fieldset disabled={nativePhase !== null} className="m-0 min-w-0 border-0 p-0">
            {hasPassword && !showRegister && <PasswordLoginForm />}
            {allowRegistration && showRegister && <RegisterForm />}
          </fieldset>
        )}

        {/* Separator when both password/register and OIDC are available */}
        {showsForm && oidcProvider && (
          <div className="relative" role="separator" aria-label={t('auth.login.or')}>
            <div className="absolute inset-0 flex items-center" aria-hidden="true">
              <div className="w-full border-t border-white/[0.1]" />
            </div>
            <div className="relative flex justify-center text-sm">
              <span className="bg-surface-base px-3 text-gray-500">{t('auth.login.or')}</span>
            </div>
          </div>
        )}

        {/* OIDC SSO button: secondary next to a form, the primary when it is the only way in */}
        {oidcProvider && (
          <div className="space-y-3">
            <Button
              variant={showsForm ? 'secondary' : 'primary'}
              onClick={handleOidcLogin}
              loading={oidcBusy}
              disabled={needsHttpListener}
              className="w-full"
            >
              {!oidcBusy && <LogIn className="h-4 w-4" aria-hidden="true" />}
              {t('auth.login.oidc', { name: oidcProvider.name })}
            </Button>

            {needsHttpListener && (
              <div className="space-y-2 text-sm">
                <p className="text-gray-400">{t('auth.login.desktopNoListener')}</p>
                <Link to="/setup?from=tray" className={textLink}>
                  {t('auth.menu.settings')}
                </Link>
              </div>
            )}

            {nativePhase === 'waiting' && (
              <Button variant="ghost" className="w-full" onClick={() => nativeAttempt.current?.abort()}>
                {t('ui.cancel')}
              </Button>
            )}

            {oidcError && (
              <StatusBanner tone="danger" title={t('auth.login.oidcFailed')} role="alert">
                <p className="break-words">{oidcError}</p>
              </StatusBanner>
            )}
          </div>
        )}

        {/* Registration toggle */}
        {allowRegistration && (
          <div className="text-center">
            <button type="button" onClick={() => setShowRegister(!showRegister)} disabled={nativePhase !== null} className={`min-h-9 px-2 text-sm ${textLink}`}>
              {showRegister ? t('auth.login.toSignIn') : t('auth.login.toRegister')}
            </button>
          </div>
        )}
      </div>
    </StandaloneScreen>
  )
}
