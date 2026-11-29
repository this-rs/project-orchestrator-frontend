/**
 * HttpExposureSection — the desktop HTTP listener, from Settings (#1343).
 *
 * Only on an IPC host: there the window talks to its engine natively and the
 * listener is an opt-in door for OTHER clients. Shows the host's real state
 * (listening / bind error), not what was asked.
 */
import { useState } from 'react'
import { Switch } from '@/components/ui/Switch'
import { Button } from '@/components/ui'
import { Field } from '@/pages/setup/Field'
import { formatHostPort, isValidListenHost } from '@/atoms/setup'
import { useT } from '@/i18n'
import { getTransportInfo, ipcErrorText, setHttpExposure, type HttpExposure } from '@/services/nativeTransport'

export function HttpExposureSection() {
  const { t } = useT()
  const initial = getTransportInfo()?.http
  const [current, setCurrent] = useState<HttpExposure | undefined>(initial)
  const [enabled, setEnabled] = useState(initial?.enabled ?? false)
  const [bindAddr, setBindAddr] = useState(initial?.bindAddr || '127.0.0.1')
  const [saving, setSaving] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)

  if (!current) return null

  const invalid = enabled && !isValidListenHost(bindAddr)
  // Asking again is allowed while ON but not listening (a bind that failed, or one still pending):
  // the port may have been freed since, and nothing else would let the person retry.
  const dirty =
    enabled !== current.enabled ||
    (enabled && bindAddr.trim() !== current.bindAddr) ||
    (enabled && !current.listening)

  const save = async () => {
    if (saving || invalid) return
    setSaving(true)
    setFailure(null)
    try {
      const next = await setHttpExposure(enabled, bindAddr.trim())
      setCurrent(next)
      setEnabled(next.enabled)
      setBindAddr(next.bindAddr)
    } catch (err) {
      setFailure(ipcErrorText(err))
    } finally {
      setSaving(false)
    }
  }

  const status = current.error
    ? { tone: 'text-red-400', text: t('settingsPage.settings.httpStatusError', { error: current.error }) }
    : current.listening
      ? { tone: 'text-emerald-400', text: t('settingsPage.settings.httpStatusListening', { addr: formatHostPort(current.bindAddr, current.port) }) }
      : current.enabled
        ? { tone: 'text-amber-400', text: t('settingsPage.settings.httpStatusPending') }
        : { tone: 'text-gray-400', text: t('settingsPage.settings.httpStatusOff') }

  return (
    <div className="space-y-3 p-4">
      <Switch
        checked={enabled}
        onChange={setEnabled}
        disabled={saving}
        label={
          <span className="block min-w-0 text-sm">
            <span className="block font-medium text-gray-200">{t('siteSetup.infra.httpExpose')}</span>
            <span className="mt-0.5 block break-words text-xs leading-4 text-gray-500">{t('siteSetup.infra.httpExposeHint')}</span>
          </span>
        }
      />
      {enabled && (
        <Field
          label={t('siteSetup.infra.httpBindAddr')}
          value={bindAddr}
          onChange={(v) => setBindAddr(v.trim())}
          placeholder="127.0.0.1"
          hint={t('siteSetup.infra.httpBindAddrHint')}
          error={invalid ? t('siteSetup.infra.httpBindAddrInvalid') : undefined}
          disabled={saving}
          className="max-w-xs"
        />
      )}
      <p role="status" className={`break-words text-xs leading-4 ${status.tone}`}>{status.text}</p>
      {failure && (
        <p role="alert" className="break-words text-xs leading-4 text-red-400">
          {t('settingsPage.settings.httpSaveFailed', { error: failure })}
        </p>
      )}
      <Button size="sm" onClick={() => void save()} disabled={!dirty || invalid || saving}>
        {t('settingsPage.settings.httpSave')}
      </Button>
    </div>
  )
}
