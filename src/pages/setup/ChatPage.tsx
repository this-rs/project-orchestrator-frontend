import { useAtom, useSetAtom, useAtomValue, useStore } from 'jotai'
import { useCallback, useEffect, useState } from 'react'
import { Check, Info, Loader2, RotateCw, Download } from 'lucide-react'
import { Button, Input, ProgressLine, Switch, surface } from '@/components/ui'
import { Field } from './Field'
import { StatusBanner } from './StatusBanner'
import { setupConfigAtom, chatValidAtom, chatEngineChosenAtom, setupAuthReady, setupStepAtom, trayNavigationAtom, type McpSetupStatus } from '@/atoms/setup'
import { isTauri } from '@/services/env'
import { isNativeLocal } from '@/services/nativeTransport'
import { useToast } from '@/hooks'
import { activeTranslator, useT } from '@/i18n'
import { modelCatalogAtom, modelCatalogLoadedAtom } from '@/atoms'
import type { CliVersionStatus } from '@/types'
import { POLICY_TO_LEGACY_MODE, toToolPolicyMode } from '@/types/provider'
import { setupModeOptions } from '@/constants/toolPolicy'
import { setupChatEngineOptions, setupChatTexts, setupNoEngineNote, type SetupEngineChoice } from '@/constants/setupProviders'
import { pendingSetupProviderAtom } from '@/atoms/setupProvider'
import {
  CODEX_PENDING,
  SETUP_OTHER_PRESETS,
  formFromPreset,
  pendingFromForm,
  validateOtherProviderForm,
  type OtherProviderForm,
} from '@/constants/setupProviderDraft'

/** What the `check_codex_status` probe reports about the `codex` program on the PATH. */
interface CodexProbe {
  installed: boolean
  version: string | null
  path: string | null
}

/** The codex probe. A missing or failing command reads as "not installed". */
async function probeCodex(invoke: (cmd: string) => Promise<unknown>): Promise<CodexProbe> {
  try {
    const status = await invoke('check_codex_status')
    return (status as CodexProbe | null) ?? { installed: false, version: null, path: null }
  } catch {
    return { installed: false, version: null, path: null }
  }
}

function codexLine(codex: CodexProbe | null | undefined): string {
  if (!codex) return activeTranslator().t('siteSetup.wizardExtra.codexLooking')
  if (!codex.installed) return 'codex was not found on the PATH. Install it, then come back to this step.'
  return codex.version ? `codex ${codex.version} found on this computer.` : 'codex found on this computer.'
}

/** Format bytes into a human-readable string (KB, MB, GB). */
function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

export function ChatPage() {
  const { t } = useT()
  const [config, setConfig] = useAtom(setupConfigAtom)
  // The external Claude helper writes an IPv4 loopback endpoint.
  const bindAddr = config.httpBindAddr.trim()
  const canConfigureMcp = !isNativeLocal() ||
    (config.httpEnabled && (bindAddr === '127.0.0.1' || bindAddr === '0.0.0.0'))
  const setChatValid = useSetAtom(chatValidAtom)
  const isTrayNavigation = useAtomValue(trayNavigationAtom)
  const availableModels = useAtomValue(modelCatalogAtom)
  const catalogLoaded = useAtomValue(modelCatalogLoadedAtom)
  const [detectingPath, setDetectingPath] = useState(false)
  const [cliStatus, setCliStatus] = useState<CliVersionStatus | null>(null)
  const [checkingCli, setCheckingCli] = useState(false)
  const [installingCli, setInstallingCli] = useState(false)
  const [cliDetected, setCliDetected] = useState(false)
  const [cliAutoChecked, setCliAutoChecked] = useState(false)
  const [installError, setInstallError] = useState<string | null>(null)
  // Embedding model states
  const [embeddingReady, setEmbeddingReady] = useState(config.embeddingProvider === 'disabled')
  const [embeddingModelChecked, setEmbeddingModelChecked] = useState(false)
  const [embeddingModelAvailable, setEmbeddingModelAvailable] = useState(false)
  const [embeddingEstimatedSize, setEmbeddingEstimatedSize] = useState(0)
  const [downloadingModel, setDownloadingModel] = useState(false)
  const [downloadError, setDownloadError] = useState<string | null>(null)
  const [downloadProgress, setDownloadProgress] = useState<{
    downloadedBytes: number
    totalBytes: number
    percentage: number
    status: string
  } | null>(null)
  // HTTP embedding endpoint test states
  const [embeddingTestResult, setEmbeddingTestResult] = useState<{ success: boolean; dimensions?: number; latencyMs?: number } | null>(null)
  const [testingEmbedding, setTestingEmbedding] = useState(false)
  const toast = useToast()
  const store = useStore()
  const setEngineChosen = useSetAtom(chatEngineChosenAtom)
  const setStep = useSetAtom(setupStepAtom)
  const texts = setupChatTexts()
  // Pre-existing configs have no `chatProvider`: they are Claude Code.
  const isClaude = config.chatProvider !== 'none'
  // Another engine runs only behind a login account (server: `security_gate_closed`).
  const authMissing = !isClaude && !setupAuthReady(config, isTrayNavigation)

  const update = (patch: Partial<typeof config>) =>
    setConfig((prev) => ({ ...prev, ...patch }))

  // Codex is a program of this machine, chosen by its own card: the config stays on
  // `none` and the provider waits in `pendingSetupProviderAtom` until the app runs.
  const [pendingProvider, setPendingProvider] = useAtom(pendingSetupProviderAtom)
  const engine: SetupEngineChoice = pendingProvider?.kind === 'codex' ? 'codex' : config.chatProvider
  const [other, setOther] = useState<OtherProviderForm>(() => formFromPreset(SETUP_OTHER_PRESETS[0]))
  const [codex, setCodex] = useState<CodexProbe | null>(null)
  const otherPreset = SETUP_OTHER_PRESETS.find((p) => p.key === other.presetKey) ?? SETUP_OTHER_PRESETS[0]
  const otherError = engine === 'none' ? validateOtherProviderForm(other, otherPreset) : null

  // The pending provider follows the engine: the "another provider" form while that card
  // is selected, nothing for Codex (its own card set it), nothing left behind for Claude Code
  // (the CLI detection can select it without going through a click).
  useEffect(() => {
    if (engine === 'none') {
      const next = pendingFromForm(other)
      if (JSON.stringify(next) !== JSON.stringify(pendingProvider)) setPendingProvider(next)
    } else if (engine === 'claude-code' && pendingProvider !== null) {
      setPendingProvider(null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the engine and the form, not on the stored value
  }, [engine, other])


  const chooseEngine = (value: SetupEngineChoice) => {
    setEngineChosen(true)
    if (value === 'codex') {
      update({ chatProvider: 'none' })
      setPendingProvider(CODEX_PENDING)
      return
    }
    setPendingProvider(null)
    update({ chatProvider: value })
  }

  // ── Auto-detect CLI at mount ──────────────────────────────────────
  // Claude Code is preselected only when its CLI is here; otherwise the step
  // stays on "another provider". A choice the user made (or a config being
  // reconfigured) is never overridden.
  useEffect(() => {
    if (!isTauri || cliAutoChecked) return
    let cancelled = false
    ;(async () => {
      let detected = false
      try {
        const { invoke } = await import('@tauri-apps/api/core')
        const status = await invoke<CliVersionStatus>('check_cli_status')
        if (cancelled) return
        setCliStatus(status)
        detected = status.installed === true
        setCliDetected(detected)
        // Codex is probed read-only, in the same detection: its state shows under its card.
        setCodex(await probeCodex(invoke))
      } catch {
        if (!cancelled) {
          setCliDetected(false)
          setCodex({ installed: false, version: null, path: null })
        }
      } finally {
        if (!cancelled) {
          setCliAutoChecked(true)
          setConfig((prev) => ({
            ...prev,
            claudeCodeDetected: detected,
            ...(isTrayNavigation || store.get(chatEngineChosenAtom) ? {} : { chatProvider: detected ? 'claude-code' : 'none' }),
          }))
        }
      }
    })()
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once on mount
  }, [])

  // ── Propagate chatValidAtom ──────────────────────────────────────
  // Neither the CLI nor a local search model still to download gate the step.
  useEffect(() => {
    if (isTrayNavigation) {
      setChatValid(true)
      return
    }
    const embeddingOk = !isTauri || config.embeddingProvider !== 'http' || embeddingReady
    setChatValid(embeddingOk && !authMissing)
  }, [authMissing, config.embeddingProvider, embeddingReady, isTrayNavigation, setChatValid])

  // ── Check local embedding model availability ────────────────────────
  useEffect(() => {
    if (config.embeddingProvider !== 'local' || !isTauri) return
    let cancelled = false
    setEmbeddingModelChecked(false)
    ;(async () => {
      try {
        const { invoke } = await import('@tauri-apps/api/core')
        const status = await invoke<{ available: boolean; cachePath: string | null; estimatedSizeMb: number }>(
          'check_embedding_model', { modelName: config.embeddingFastembedModel }
        )
        if (cancelled) return
        setEmbeddingModelAvailable(status.available)
        setEmbeddingEstimatedSize(status.estimatedSizeMb)
        setEmbeddingReady(status.available)
      } catch {
        if (!cancelled) {
          setEmbeddingModelAvailable(false)
          setEmbeddingReady(false)
        }
      } finally {
        if (!cancelled) setEmbeddingModelChecked(true)
      }
    })()
    return () => { cancelled = true }
  }, [config.embeddingProvider, config.embeddingFastembedModel])

  // ── Update embeddingReady when provider changes ────────────────────
  useEffect(() => {
    if (config.embeddingProvider === 'disabled') {
      setEmbeddingReady(true)
    } else if (config.embeddingProvider === 'http') {
      // HTTP: ready only after successful test
      setEmbeddingReady(embeddingTestResult?.success === true)
    }
    // local provider is handled by the check_embedding_model useEffect above
  }, [config.embeddingProvider, embeddingTestResult])

  // ── Reset HTTP test when URL/model/apiKey change ───────────────────
  useEffect(() => {
    if (config.embeddingProvider !== 'http') return
    setEmbeddingTestResult(null)
    setEmbeddingReady(false)
  }, [config.embeddingUrl, config.embeddingModel, config.embeddingApiKey, config.embeddingProvider])

  // Auto-detect PATH on mount when running in Tauri and no PATH is set yet
  useEffect(() => {
    if (!isTauri || config.chatProcessPath) return
    let cancelled = false
    ;(async () => {
      try {
        const { invoke } = await import('@tauri-apps/api/core')
        const path = await invoke<string | null>('detect_shell_path')
        if (!cancelled && path) {
          setConfig((prev) => prev.chatProcessPath ? prev : { ...prev, chatProcessPath: path })
        }
      } catch { /* silently ignore — user can detect manually */ }
    })()
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- run once on mount
  }, [])

  // Configure Claude Code MCP server via Tauri invoke
  const handleConfigureMcp = useCallback(async () => {
    if (!isTauri || !canConfigureMcp) return

    update({ mcpSetupStatus: 'configuring' as McpSetupStatus, mcpSetupMessage: '' })

    try {
      const { invoke } = await import('@tauri-apps/api/core')
      const result = await invoke<{
        success: boolean
        method: string
        message: string
        filePath: string | null
      }>('setup_claude_code', { serverUrl: `http://localhost:${config.serverPort}/mcp/sse` })

      if (result.success) {
        const status: McpSetupStatus =
          result.method === 'already_configured' ? 'already_configured' : 'configured'
        update({ mcpSetupStatus: status, mcpSetupMessage: result.message })
      } else {
        update({
          mcpSetupStatus: 'error' as McpSetupStatus,
          mcpSetupMessage: result.message,
        })
      }
    } catch (e) {
      update({
        mcpSetupStatus: 'error' as McpSetupStatus,
        mcpSetupMessage: e instanceof Error ? e.message : t('siteSetup.chat.unknownError'),
      })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- update is a local helper that changes on every render
  }, [canConfigureMcp, config.serverPort, t])

  // Detect PATH from login shell (Tauri-only, no backend needed)
  const handleDetectPath = useCallback(async () => {
    if (!isTauri) return
    try {
      setDetectingPath(true)
      const { invoke } = await import('@tauri-apps/api/core')
      const path = await invoke<string | null>('detect_shell_path')
      if (path) {
        update({ chatProcessPath: path })
        toast.success(t('siteSetup.chat.toastPathDetected'))
      } else {
        toast.error(t('siteSetup.chat.toastPathNotDetected'))
      }
    } catch {
      toast.error(t('siteSetup.chat.toastPathFailed'))
    } finally {
      setDetectingPath(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- update is a local helper
  }, [toast, t])

  // Check CLI version via Tauri invoke (no backend/auth required)
  const handleCheckCli = useCallback(async () => {
    try {
      setCheckingCli(true)
      if (isTauri) {
        const { invoke } = await import('@tauri-apps/api/core')
        const status = await invoke<CliVersionStatus>('check_cli_status')
        setCliStatus(status)
        setCliDetected(status.installed)
        setConfig((prev) => ({ ...prev, claudeCodeDetected: status.installed }))
      } else {
        toast.error(t('siteSetup.chat.toastCliDesktopOnly'))
      }
    } catch {
      toast.error(t('siteSetup.chat.toastCliCheckFailed'))
    } finally {
      setCheckingCli(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- setConfig changes on render
  }, [toast, t])

  // Install/update CLI via Tauri invoke (no backend/auth required)
  const handleInstallCli = useCallback(async (version?: string) => {
    try {
      setInstallingCli(true)
      setInstallError(null)
      if (isTauri) {
        const { invoke } = await import('@tauri-apps/api/core')
        const result = await invoke<{ success: boolean; version: string | null; message: string; cli_path: string | null }>('install_cli', { version: version ?? null })

        // Always verify CLI status after install attempt — the install script
        // may have succeeded even if download_cli reported failure (e.g. the
        // official script installed to ~/.local/bin but post-install checks
        // didn't find it in the process PATH).
        let status: CliVersionStatus | null = null
        try {
          status = await invoke<CliVersionStatus>('check_cli_status')
        } catch {
          // check_cli_status failed — fall through to result-only logic
        }

        if (result.success || status?.installed) {
          toast.success(result.success ? result.message : t('siteSetup.chat.toastCliDetected'))
          if (status) {
            setCliStatus(status)
            setCliDetected(status.installed)
            setConfig((prev) => ({ ...prev, claudeCodeDetected: status!.installed }))
          } else {
            setCliDetected(true)
            setConfig((prev) => ({ ...prev, claudeCodeDetected: true }))
          }
          setInstallError(null)
        } else {
          setInstallError(result.message)
          toast.error(result.message)
        }
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : t('siteSetup.chat.installFailed')
      setInstallError(msg)
      toast.error(msg)
    } finally {
      setInstallingCli(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- setConfig changes on render
  }, [toast, t])

  // ── Download local ONNX model ────────────────────────────────────
  const handleDownloadModel = useCallback(async () => {
    if (!isTauri) return
    setDownloadingModel(true)
    setDownloadError(null)
    setDownloadProgress(null)

    let unlisten: (() => void) | null = null
    try {
      const { invoke } = await import('@tauri-apps/api/core')
      const { listen } = await import('@tauri-apps/api/event')

      // Listen for progress events from the Rust backend
      unlisten = await listen<{
        downloadedBytes: number
        totalBytes: number
        percentage: number
        status: string
      }>('embedding-download-progress', (event) => {
        setDownloadProgress(event.payload)
      })

      const result = await invoke<{ success: boolean; modelPath: string; error: string | null }>(
        'download_embedding_model', { modelName: config.embeddingFastembedModel }
      )
      if (result.success) {
        setEmbeddingModelAvailable(true)
        setEmbeddingReady(true)
        toast.success(t('siteSetup.chat.toastModelDownloaded'))
      } else {
        setDownloadError(result.error || t('siteSetup.chat.downloadFailed'))
        toast.error(result.error || t('siteSetup.chat.downloadFailed'))
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : t('siteSetup.chat.downloadFailed')
      setDownloadError(msg)
      toast.error(msg)
    } finally {
      unlisten?.()
      setDownloadingModel(false)
      setDownloadProgress(null)
    }
  }, [config.embeddingFastembedModel, toast, t])

  // ── Test HTTP embedding endpoint ────────────────────────────────────
  const handleTestEmbedding = useCallback(async () => {
    if (!isTauri) return
    setTestingEmbedding(true)
    try {
      const { invoke } = await import('@tauri-apps/api/core')
      const result = await invoke<{ success: boolean; dimensions: number | null; latencyMs: number; error: string | null }>(
        'test_embedding_endpoint', {
          url: config.embeddingUrl,
          model: config.embeddingModel,
          apiKey: config.embeddingApiKey || null,
        }
      )
      setEmbeddingTestResult({
        success: result.success,
        dimensions: result.dimensions ?? undefined,
        latencyMs: result.latencyMs,
      })
      if (result.success) {
        setEmbeddingReady(true)
        if (result.dimensions) {
          update({ embeddingDimensions: result.dimensions })
        }
        toast.success(t('siteSetup.chat.endpointOkToast', { dimensions: result.dimensions ?? '', ms: result.latencyMs }))
      } else {
        setEmbeddingReady(false)
        toast.error(result.error || t('siteSetup.chat.testFailed'))
      }
    } catch (e) {
      setEmbeddingTestResult({ success: false })
      setEmbeddingReady(false)
      toast.error(e instanceof Error ? e.message : t('siteSetup.chat.testFailed'))
    } finally {
      setTestingEmbedding(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- update changes on render
  }, [config.embeddingUrl, config.embeddingModel, config.embeddingApiKey, toast, t])

  const mcpSuccess =
    config.mcpSetupStatus === 'configured' || config.mcpSetupStatus === 'already_configured'

  const sizeLabel = (mb: number) => (mb >= 1000 ? `${(mb / 1000).toFixed(1)} GB` : `${mb} MB`)

  return (
    <div className="space-y-6">
      {/* Engine choice: Claude Code keeps the original path; Codex and another provider are added once the app runs */}
      <fieldset className={`${surface} space-y-3 p-4 md:p-5`}>
        <legend className="px-1 text-sm font-semibold text-gray-200">{t('siteSetup.chat.engine')}</legend>
        <div role="radiogroup" aria-label={t('siteSetup.chat.engine')} className="grid gap-3 sm:grid-cols-3">
          {setupChatEngineOptions().map((opt) => (
            <ChoiceCard
              key={opt.value}
              role="radio"
              selected={engine === opt.value}
              onClick={() => chooseEngine(opt.value)}
              title={opt.label}
              description={opt.description}
            />
          ))}
        </div>
        {isTauri && (
          <p className="text-xs leading-4 text-gray-400" role="status" data-testid="setup-codex-status">
            {codexLine(codex)}
          </p>
        )}
        {engine === 'none' && <OtherProviderFields form={other} onChange={setOther} error={otherError} />}
        {!isClaude && (
          <p className="text-xs leading-4 text-gray-400" data-testid="setup-no-engine-note">
            {setupNoEngineNote()}
          </p>
        )}
        {engine === 'none' && isTauri && cliAutoChecked && !cliDetected && (
          <p className="text-xs leading-4 text-gray-400" data-testid="setup-cli-absent-note">
            {texts.cliAbsentNote}
          </p>
        )}
        {authMissing && (
          <StatusBanner
            tone="warning"
            title={texts.authRequiredTitle}
            role="status"
            className="mt-1"
            action={
              <Button variant="secondary" size="sm" onClick={() => setStep(1)}>
                {texts.authRequiredAction}
              </Button>
            }
          >
            <p data-testid="setup-auth-required">{texts.authRequiredBody}</p>
          </StatusBanner>
        )}
      </fieldset>

      {isClaude && (<>
      {/* Model selection */}
      <div className={`${surface} space-y-5 p-4 md:p-5`}>
        <div>
          <p className="mb-3 text-sm font-semibold text-gray-200">{t('siteSetup.chat.defaultModel')}</p>
          {availableModels.length === 0 && (
            <p className="text-xs leading-4 text-gray-500">
              {catalogLoaded
                ? t('siteSetup.chat.noModels')
                : t('siteSetup.chat.loadingModels')}
            </p>
          )}
          <div className="grid gap-3 sm:grid-cols-3" role="group" aria-label={t('siteSetup.chat.defaultModel')}>
            {availableModels.map((m) => (
              <ChoiceCard
                key={m.id}
                selected={config.chatModel === m.id}
                onClick={() => update({ chatModel: m.id })}
                title={m.fullLabel}
                description={m.description}
                tag={m.tier === 'legacy' ? t('siteSetup.chat.legacy') : undefined}
              />
            ))}
          </div>
          <p className="mt-3 text-xs leading-4 text-gray-500">{t('siteSetup.chat.modelHint')}</p>
        </div>

        {/* Max sessions */}
        <div>
          <label htmlFor="setup-max-sessions" className="mb-1.5 block text-sm font-medium text-gray-300">
            {t('siteSetup.chat.maxSessions')}
          </label>
          <div className="flex items-center gap-4">
            <input
              id="setup-max-sessions"
              type="range"
              min={1}
              max={10}
              value={config.chatMaxSessions}
              onChange={(e) => update({ chatMaxSessions: parseInt(e.target.value) })}
              className="h-2 min-w-0 flex-1 cursor-pointer appearance-none rounded-lg bg-white/[0.1] accent-indigo-600"
            />
            <span className="w-8 text-center text-sm font-medium text-gray-100 tabular-nums">
              {config.chatMaxSessions}
            </span>
          </div>
          <p className="mt-1.5 text-xs leading-4 text-gray-500">{t('siteSetup.chat.maxSessionsHint')}</p>
        </div>

        {/* Max turns */}
        <div>
          <label htmlFor="setup-max-turns" className="mb-1.5 block text-sm font-medium text-gray-300">
            {t('siteSetup.chat.maxTurns')}
          </label>
          <div className="flex items-center gap-4">
            <input
              id="setup-max-turns"
              type="range"
              min={1}
              max={500}
              value={config.chatMaxTurns}
              onChange={(e) => update({ chatMaxTurns: parseInt(e.target.value) })}
              className="h-2 min-w-0 flex-1 cursor-pointer appearance-none rounded-lg bg-white/[0.1] accent-indigo-600"
            />
            <span className="w-10 text-center text-sm font-medium text-gray-100 tabular-nums">
              {config.chatMaxTurns}
            </span>
          </div>
          <p className="mt-1.5 text-xs leading-4 text-gray-500">{t('siteSetup.chat.maxTurnsHint')}</p>
        </div>
      </div>

      {/* Permission mode */}
      <div className={`${surface} p-4 md:p-5`}>
        <p className="text-sm font-semibold text-gray-200">{t('siteSetup.chat.permissions')}</p>
        <p className="mb-3 mt-1 text-xs leading-4 text-gray-500">{t('siteSetup.chat.permissionsHint')}</p>
        <div className="grid gap-3 sm:grid-cols-2" role="group" aria-label={t('siteSetup.chat.permissions')}>
          {setupModeOptions().map((m) => {
            // The config file keeps the legacy Claude string: the desktop (Rust) reads it.
            const selected = toToolPolicyMode(config.chatPermissionMode) === m.mode
            return (
              <ChoiceCard
                key={m.mode}
                selected={selected}
                onClick={() => update({ chatPermissionMode: POLICY_TO_LEGACY_MODE[m.mode] })}
                title={m.label}
                description={m.description}
              />
            )
          })}
        </div>
      </div>

      </>)}

      {/* Embedding Provider */}
      <div className={`${surface} space-y-4 p-4 md:p-5`}>
        <div>
          <h3 className="text-sm font-semibold text-gray-200">{t('siteSetup.chat.embedding')}</h3>
          <p className="mt-1 text-xs leading-4 text-gray-500">{t('siteSetup.chat.embeddingHint')}</p>
        </div>

        {/* Provider selection */}
        <div className="grid gap-3 sm:grid-cols-3" role="group" aria-label={t('siteSetup.chat.embedding')}>
          {([
            { value: 'local' as const, label: t('siteSetup.chat.embeddingLocal'), description: t('siteSetup.chat.embeddingLocalDesc') },
            { value: 'http' as const, label: t('siteSetup.chat.embeddingHttp'), description: t('siteSetup.chat.embeddingHttpDesc') },
            { value: 'disabled' as const, label: t('siteSetup.chat.embeddingOff'), description: t('siteSetup.chat.embeddingOffDesc') },
          ]).map((p) => (
            <ChoiceCard
              key={p.value}
              selected={config.embeddingProvider === p.value}
              onClick={() => update({ embeddingProvider: p.value })}
              title={p.label}
              description={p.description}
            />
          ))}
        </div>

        {/* Local model picker */}
        {config.embeddingProvider === 'local' && (
          <div className="space-y-3 border-t border-white/[0.06] pt-4">
            <div>
              <label htmlFor="setup-fastembed-model" className="mb-1 block text-sm font-medium text-gray-300">
                {t('siteSetup.chat.searchModel')}
              </label>
              {/* Native select: the `Select` primitive has no option groups (reported) */}
              <select
                id="setup-fastembed-model"
                value={config.embeddingFastembedModel}
                onChange={(e) => update({ embeddingFastembedModel: e.target.value })}
                className="w-full rounded-lg border border-border-default bg-surface-base px-3 py-2 text-base text-gray-100 input-focus-glow md:text-sm"
              >
                <optgroup label={t('siteSetup.chat.groupMultilingual')}>
                  <option value="multilingual-e5-base">multilingual-e5-base (768d, ~1.1 GB)</option>
                  <option value="multilingual-e5-small">multilingual-e5-small (384d, ~500 MB)</option>
                  <option value="multilingual-e5-large">multilingual-e5-large (1024d, ~2.3 GB)</option>
                </optgroup>
                <optgroup label={t('siteSetup.chat.groupEnglish')}>
                  <option value="bge-small-en-v1.5">bge-small-en-v1.5 (384d, ~150 MB)</option>
                  <option value="bge-base-en-v1.5">bge-base-en-v1.5 (768d, ~450 MB)</option>
                  <option value="all-minilm-l6-v2">all-MiniLM-L6-v2 (384d, ~100 MB)</option>
                  <option value="nomic-embed-text-v1.5">nomic-embed-text-v1.5 (768d, ~550 MB)</option>
                  <option value="gte-base-en-v1.5">gte-base-en-v1.5 (768d, ~550 MB)</option>
                </optgroup>
                <optgroup label={t('siteSetup.chat.groupLarge')}>
                  <option value="bge-m3">{t('siteSetup.chat.optionBgeM3')}</option>
                  <option value="bge-large-en-v1.5">bge-large-en-v1.5 (1024d)</option>
                  <option value="snowflake-arctic-embed-l">snowflake-arctic-embed-l (1024d)</option>
                </optgroup>
              </select>
              <p className="mt-1 text-xs leading-4 text-gray-500">
                {t('siteSetup.chat.searchModelDefaultBefore')}{' '}
                <span className="font-mono">multilingual-e5-base</span>
                {t('siteSetup.chat.searchModelDefaultAfter')}
              </p>
            </div>

            {/* Model availability status */}
            {isTauri && !embeddingModelChecked && (
              <StatusBanner
                tone="neutral"
                title={t('siteSetup.chat.checkingModel')}
                role="status"
                icon={<Loader2 className="mt-0.5 h-5 w-5 shrink-0 animate-spin text-gray-400" aria-hidden="true" />}
              />
            )}

            {isTauri && embeddingModelChecked && embeddingModelAvailable && (
              <StatusBanner tone="success" title={t('siteSetup.chat.modelReady')} role="status" />
            )}

            {isTauri && embeddingModelChecked && !embeddingModelAvailable && (
              <StatusBanner
                tone="warning"
                title={t('siteSetup.chat.modelMissing')}
                role="status"
                action={
                  !downloadingModel && (
                    <Button variant="secondary" size="sm" onClick={handleDownloadModel}>
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      {downloadError
                        ? t('siteSetup.chat.retryDownload')
                        : embeddingEstimatedSize > 0
                          ? t('siteSetup.chat.downloadModelSize', { size: sizeLabel(embeddingEstimatedSize) })
                          : t('siteSetup.chat.downloadModel')}
                    </Button>
                  )
                }
              >
                <p>
                  {t('siteSetup.chat.modelOnce')}
                  {embeddingEstimatedSize > 0 && <span className="ml-1 text-gray-500">{t('siteSetup.chat.modelAbout', { size: sizeLabel(embeddingEstimatedSize) })}</span>}
                </p>
                <p data-testid="setup-embedding-later">{texts.embeddingLater}</p>
                {downloadError && (
                  <p role="alert" className="break-words text-xs leading-4 text-red-300">
                    {downloadError}
                  </p>
                )}
                {downloadingModel && (
                  <div className="space-y-1.5">
                    {downloadProgress && downloadProgress.totalBytes > 0 ? (
                      <>
                        <ProgressLine value={downloadProgress.percentage} label={t('siteSetup.chat.progressLabel')} size="md" />
                        <p className="flex justify-between text-xs leading-4 text-gray-400 tabular-nums">
                          <span>{formatBytes(downloadProgress.downloadedBytes)} / {formatBytes(downloadProgress.totalBytes)}</span>
                          <span>{Math.min(100, downloadProgress.percentage).toFixed(0)}%</span>
                        </p>
                      </>
                    ) : (
                      <p className="flex items-center gap-2 text-xs leading-4 text-gray-400">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                        {downloadProgress && downloadProgress.downloadedBytes > 0
                          ? t('siteSetup.chat.downloadedSoFar', { size: formatBytes(downloadProgress.downloadedBytes) })
                          : t('siteSetup.chat.preparingDownload')}
                      </p>
                    )}
                  </div>
                )}
              </StatusBanner>
            )}
          </div>
        )}

        {/* HTTP provider settings */}
        {config.embeddingProvider === 'http' && (
          <div className="space-y-3 border-t border-white/[0.06] pt-4">
            <Field
              label={t('siteSetup.chat.endpointUrl')}
              value={config.embeddingUrl}
              onChange={(v) => update({ embeddingUrl: v })}
              placeholder="http://localhost:11434/v1/embeddings"
              mono
            />
            <div className="grid grid-cols-2 gap-3">
              <Field label={t('siteSetup.chat.model')} value={config.embeddingModel} onChange={(v) => update({ embeddingModel: v })} placeholder="nomic-embed-text" mono />
              <Field
                label={t('siteSetup.chat.dimensions')}
                type="number"
                value={String(config.embeddingDimensions)}
                onChange={(v) => update({ embeddingDimensions: parseInt(v) || 768 })}
                placeholder="768"
                mono
              />
            </div>
            <Field
              label={t('siteSetup.chat.apiKey')}
              type="password"
              value={config.embeddingApiKey}
              onChange={(v) => update({ embeddingApiKey: v })}
              placeholder={config.hasEmbeddingApiKey ? '••••••••' : t('siteSetup.chat.apiKeyOptional')}
              hint={config.hasEmbeddingApiKey && !config.embeddingApiKey ? t('siteSetup.chat.keyConfigured') : undefined}
              mono
            />

            {/* Test endpoint button + result */}
            <div className="space-y-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={handleTestEmbedding}
                disabled={testingEmbedding || !config.embeddingUrl || !config.embeddingModel}
              >
                {testingEmbedding ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    {t('siteSetup.chat.testingEndpoint')}
                  </>
                ) : (
                  <>
                    <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />
                    {embeddingTestResult ? t('siteSetup.chat.retestEndpoint') : t('siteSetup.chat.testEndpoint')}
                  </>
                )}
              </Button>

              {embeddingTestResult && embeddingTestResult.success && (
                <StatusBanner tone="success" title={t('siteSetup.chat.endpointOk')} role="status">
                  <p className="tabular-nums">
                    {embeddingTestResult.dimensions && <>{t('siteSetup.chat.dimensionsCount', { count: embeddingTestResult.dimensions })}</>}
                    {embeddingTestResult.latencyMs != null && <> · {embeddingTestResult.latencyMs} ms</>}
                  </p>
                </StatusBanner>
              )}

              {embeddingTestResult && !embeddingTestResult.success && (
                <StatusBanner tone="danger" title={t('siteSetup.chat.testFailed')} role="alert">
                  <p>{t('siteSetup.chat.testFailedHint')}</p>
                </StatusBanner>
              )}

              {!embeddingTestResult && !testingEmbedding && (
                <p className="text-xs leading-4 text-gray-500">{t('siteSetup.chat.testRequired')}</p>
              )}
            </div>
          </div>
        )}
      </div>

      {isClaude && (<>
      {/* Claude Code CLI — detection, paths, version management, auto-update */}
      <div className={`${surface} space-y-4 p-4 md:p-5`}>
        {/* CLI status banner */}
        <div>
          <h3 className="text-sm font-semibold text-gray-200">Claude Code CLI</h3>
          <p className="mt-1 text-xs leading-4 text-gray-500">{t('siteSetup.chat.cliHint')}</p>
        </div>

        {isTauri && !cliAutoChecked && (
          <StatusBanner
            tone="neutral"
            title={t('siteSetup.chat.detectingCli')}
            role="status"
            icon={<Loader2 className="mt-0.5 h-5 w-5 shrink-0 animate-spin text-gray-400" aria-hidden="true" />}
          />
        )}

        {isTauri && cliAutoChecked && !cliDetected && (
          <StatusBanner
            tone="warning"
            title={texts.cliOptionalTitle}
            role="status"
            action={
              <Button variant="secondary" size="sm" onClick={() => handleInstallCli()} disabled={installingCli}>
                {installingCli ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    {t('siteSetup.chat.installOfficial')}
                  </>
                ) : (
                  <>
                    <Download className="h-4 w-4" aria-hidden="true" />
                    {installError ? t('siteSetup.chat.retryInstall') : t('siteSetup.chat.installCli')}
                  </>
                )}
              </Button>
            }
          >
            <p>{texts.cliOptionalBody}</p>
            {installError && (
              <p className="break-words text-xs leading-4 text-red-300">{installError}</p>
            )}
          </StatusBanner>
        )}

        {isTauri && cliAutoChecked && cliDetected && (
          <StatusBanner tone="success" title={t('siteSetup.chat.cliInstalled')} role="status">
            {cliStatus?.installed_version && (
              <p className="font-mono text-xs leading-4 text-gray-400">v{cliStatus.installed_version}</p>
            )}
          </StatusBanner>
        )}

        {/* Process PATH */}
        <div className="space-y-2 border-t border-white/[0.06] pt-4">
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-0 flex-1 basis-56">
              <Input
                label={t('siteSetup.chat.processPath')}
                value={config.chatProcessPath}
                onChange={(e) => update({ chatProcessPath: e.target.value })}
                placeholder={t('siteSetup.chat.inheritedPath')}
                className="font-mono"
              />
            </div>
            <Button variant="secondary" size="sm" flat onClick={handleDetectPath} disabled={detectingPath} className="mb-px">
              {detectingPath ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />}
              {t('siteSetup.chat.detect')}
            </Button>
          </div>
          <p className="text-xs leading-4 text-gray-500">
            {config.chatProcessPath ? t('siteSetup.chat.pathUsed') : t('siteSetup.chat.pathInherited')}
          </p>
        </div>

        {/* Claude CLI Path */}
        <Field
          label={t('siteSetup.chat.cliPath')}
          value={config.chatClaudeCliPath}
          onChange={(v) => update({ chatClaudeCliPath: v })}
          placeholder={t('siteSetup.chat.autoDetected')}
          hint={t('siteSetup.chat.cliPathHint')}
          mono
        />

        {/* CLI Version Management */}
        <div className="border-t border-white/[0.06] pt-4">
          <h4 className="mb-2 text-sm font-medium text-gray-300">{t('siteSetup.chat.cliVersion')}</h4>

          <div className="space-y-2 rounded-lg border border-white/[0.06] bg-white/[0.02] px-4 py-3">
            {cliStatus === null ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs leading-4 text-gray-500">{t('siteSetup.chat.checkVersion')}</p>
                <Button variant="secondary" size="sm" flat onClick={handleCheckCli} disabled={checkingCli}>
                  {checkingCli ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />}
                  {t('siteSetup.chat.check')}
                </Button>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className={`h-2 w-2 shrink-0 rounded-full ${cliStatus.installed ? 'bg-emerald-400' : 'bg-red-400'}`} aria-hidden="true" />
                    <span className="text-xs leading-4 text-gray-300">
                      {cliStatus.installed
                        ? <>{t('siteSetup.chat.versionWord')}{' '}<span className="font-mono text-gray-200">{cliStatus.installed_version}</span></>
                        : t('siteSetup.chat.notInstalled')}
                    </span>
                    {cliStatus.is_local_build && (
                      <span className="rounded border border-white/[0.08] px-1.5 text-[11px] text-gray-400">{t('siteSetup.chat.localBuild')}</span>
                    )}
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    flat
                    onClick={handleCheckCli}
                    disabled={checkingCli}
                    aria-label={t('siteSetup.chat.checkAgainLabel')}
                    title={t('siteSetup.chat.checkAgainTitle')}
                    className="btn-icon size-9 p-0! md:size-8"
                  >
                    {checkingCli ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <RotateCw className="h-3.5 w-3.5" aria-hidden="true" />}
                  </Button>
                </div>

                {cliStatus.latest_version && (
                  <p className="text-xs leading-4 text-gray-500">
                    {t('siteSetup.chat.latestWord')}{' '}<span className="font-mono">{cliStatus.latest_version}</span>
                    {cliStatus.update_available && !cliStatus.is_local_build && (
                      <span className="ml-1.5 text-emerald-400">{t('siteSetup.chat.updateAvailable')}</span>
                    )}
                  </p>
                )}

                {cliStatus.update_available && (
                  <Button variant="secondary" size="sm" flat onClick={() => handleInstallCli(cliStatus.latest_version ?? undefined)} disabled={installingCli}>
                    {installingCli ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <Download className="h-3.5 w-3.5" aria-hidden="true" />}
                    {installingCli
                      ? t('siteSetup.chat.installing')
                      : cliStatus.is_local_build
                        ? t('siteSetup.chat.installViaNpm')
                        : t('siteSetup.chat.installVersion', { version: String(cliStatus.latest_version) })}
                  </Button>
                )}

                {cliStatus.cli_path && (
                  <p className="truncate font-mono text-xs leading-4 text-gray-500" title={cliStatus.cli_path}>
                    {cliStatus.cli_path}
                  </p>
                )}
              </>
            )}
          </div>
        </div>

        {/* Auto-update CLI toggle */}
        <div className="border-t border-white/[0.06] pt-4">
          <Switch
            checked={config.chatAutoUpdateCli}
            onChange={(checked) => update({ chatAutoUpdateCli: checked })}
            label={
              <span className="block min-w-0 text-sm">
                <span className="block font-medium text-gray-200">{t('siteSetup.chat.updateOnStart')}</span>
                <span className="mt-0.5 block text-xs leading-4 text-gray-500">{t('siteSetup.chat.updateOnStartHint')}</span>
              </span>
            }
          />
        </div>
      </div>

      {/* External Claude Code MCP proxy */}
      {canConfigureMcp && (
      <div className={`${surface} space-y-3 p-4 md:p-5`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1 basis-56">
            <h3 className="text-sm font-semibold text-gray-200">{t('siteSetup.chat.mcp')}</h3>
            <p className="mt-1 text-xs leading-4 text-gray-500">{t('siteSetup.chat.mcpHint')}</p>
          </div>
          <div className="flex items-center gap-2">
            {mcpSuccess && (
              <span className="flex items-center gap-1 text-xs font-medium text-emerald-400">
                <Check className="h-4 w-4" aria-hidden="true" />
                {config.mcpSetupStatus === 'already_configured' ? t('siteSetup.chat.alreadyConfigured') : t('siteSetup.chat.configured')}
              </span>
            )}
            <Button
              variant="secondary"
              size="sm"
              onClick={handleConfigureMcp}
              disabled={config.mcpSetupStatus === 'configuring' || mcpSuccess}
            >
              {config.mcpSetupStatus === 'configuring' ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  {t('siteSetup.chat.configuring')}
                </>
              ) : (
                t('siteSetup.chat.configureMcp')
              )}
            </Button>
          </div>
        </div>

        {/* Status message */}
        {config.mcpSetupStatus === 'error' && (
          <StatusBanner tone="danger" title={t('siteSetup.chat.mcpFailed')} role="alert">
            <p className="break-words">{config.mcpSetupMessage}</p>
          </StatusBanner>
        )}
        {mcpSuccess && config.mcpSetupMessage && (
          <p className="text-xs leading-4 text-gray-400">{config.mcpSetupMessage}</p>
        )}
      </div>
      )}

      </>)}

      {/* Info box */}
      <div className={`${surface} flex gap-3 p-4`}>
        <Info className="mt-0.5 h-5 w-5 shrink-0 text-gray-500" aria-hidden="true" />
        <p className="min-w-0 text-xs leading-relaxed text-gray-500">
          {t('siteSetup.chat.infoBefore')}{' '}
          <code className="rounded bg-white/[0.06] px-1 py-0.5 text-gray-400">config.yaml</code>
          {t('siteSetup.chat.infoMiddle')}{' '}
          <code className="rounded bg-white/[0.06] px-1 py-0.5 text-gray-400">orchestrator setup-claude</code>.
        </p>
      </div>
    </div>
  )
}

// ============================================================================
// ChoiceCard — one option of an exclusive choice (model, mode, provider)
// ============================================================================

/**
 * An option in a grid of exclusive choices: an opaque surface (content, not a
 * button in the glass sense), the chosen one says so with a glyph and
 * `aria-pressed` / `aria-checked`, never with colour alone.
 */
/**
 * The fields of "another provider": a preset, its id and address, its model, and the vault
 * name of its key. The key itself is never typed here: it goes into the vault after launch.
 */
function OtherProviderFields({
  form,
  onChange,
  error,
}: {
  form: OtherProviderForm
  onChange: (next: OtherProviderForm) => void
  error: string | null
}) {
  const { t } = useT()
  const preset = SETUP_OTHER_PRESETS.find((p) => p.key === form.presetKey) ?? SETUP_OTHER_PRESETS[0]
  const pickPreset = (key: string) => {
    const next = SETUP_OTHER_PRESETS.find((p) => p.key === key) ?? SETUP_OTHER_PRESETS[0]
    onChange({ ...formFromPreset(next), vaultName: '' })
  }
  return (
    <div className="space-y-3" data-testid="setup-other-provider">
      <label className="block space-y-1">
        <span className="text-xs font-medium text-gray-300">Provider</span>
        <select
          className="w-full rounded-lg border border-white/[0.08] bg-white/[0.03] px-3 py-2 text-sm text-gray-200"
          value={form.presetKey}
          onChange={(e) => pickPreset(e.target.value)}
        >
          {SETUP_OTHER_PRESETS.map((p) => (
            <option key={p.key} value={p.key}>{p.label}</option>
          ))}
        </select>
      </label>
      <Field label="Id" value={form.id} onChange={(v) => onChange({ ...form, id: v })} placeholder="deepseek" mono />
      <Field label="Address" value={form.baseUrl} onChange={(v) => onChange({ ...form, baseUrl: v })} placeholder="https://api.example.com/v1" mono />
      <Field label="Model" value={form.model} onChange={(v) => onChange({ ...form, model: v })} placeholder={preset.model_hint ?? 'model name'} />
      {preset.credential_kind === 'vault' && (
        <Field
          label={t('siteSetup.wizardExtra.vaultNameLabel')}
          value={form.vaultName}
          onChange={(v) => onChange({ ...form, vaultName: v })}
          placeholder="deepseek-key"
          mono
          hint={t('siteSetup.wizardExtra.vaultNameHint')}
        />
      )}
      {error && (
        <p className="text-xs leading-4 text-amber-300" role="alert" data-testid="setup-other-provider-error">
          {error}
        </p>
      )}
    </div>
  )
}

function ChoiceCard({
  selected,
  onClick,
  title,
  description,
  tag,
  role,
}: {
  selected: boolean
  onClick: () => void
  title: string
  description?: string
  /** A short qualifier after the title (« legacy »). */
  tag?: string
  /** `radio` inside a `radiogroup` (then `aria-checked`), otherwise a toggle button (`aria-pressed`). */
  role?: 'radio'
}) {
  const ariaState = role === 'radio' ? { 'aria-checked': selected } : { 'aria-pressed': selected }
  return (
    <button
      type="button"
      role={role}
      onClick={onClick}
      {...ariaState}
      className={`flex min-w-0 flex-col items-start gap-1.5 rounded-xl border p-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-indigo-500/60 ${
        selected
          ? 'border-indigo-500/50 bg-indigo-500/10'
          : 'border-white/[0.06] bg-white/[0.02] hover:border-white/[0.12] hover:bg-white/[0.04]'
      }`}
    >
      <span className="flex w-full items-center justify-between gap-2">
        <span className={`min-w-0 break-words text-sm font-medium ${selected ? 'text-gray-50' : 'text-gray-200'}`}>
          {title}
          {tag && <span className="ml-1.5 rounded border border-white/[0.08] px-1.5 text-[11px] font-normal text-gray-400">{tag}</span>}
        </span>
        {selected && <Check className="h-4 w-4 shrink-0 text-indigo-300" aria-hidden="true" />}
      </span>
      {description && <span className="text-xs leading-4 text-gray-500">{description}</span>}
    </button>
  )
}
