import { Link, useInRouterContext } from 'react-router-dom'
import { VAULT_PATH } from '@/constants/providerErrors'
import { useT } from '@/i18n'

/** Navigation only. The vault resolves the key name from its own provider list. */
export function ProviderVaultLink({ providerId, className }: { providerId?: string; className?: string }) {
  const { t } = useT()
  const label = t('providerErrors.authSteps.openVault')
  const style = className ?? 'inline-block text-xs text-indigo-300 underline hover:text-indigo-200'
  return useInRouterContext() ? (
    <Link to={VAULT_PATH} state={{ grantProviderId: providerId }} className={style}>{label}</Link>
  ) : (
    <a href={VAULT_PATH} className={style}>{label}</a>
  )
}
