import { useState, useEffect, useRef } from 'react'
import type { ContentBlock } from '@/types'
import { supportsScope, type PermissionScope, type ToolCategory } from '@/types/provider'
import { useT } from '@/i18n'
import { policyOnlyRequestText } from '@/constants/capabilities'
import { useChatCapabilities } from './ChatSessionContext'
import { useBlockProviderKind } from './useBlockProviderKind'
import { commandText, getToolCategory } from './tools'
import { permissionConsentOf } from '@/utils/permissionConsent'
import { Terminal, Eye, FileEdit, Zap, Globe, AlertTriangle, Check, X, ChevronRight } from 'lucide-react'

// ---------------------------------------------------------------------------
// Tool category classification + colors
// ---------------------------------------------------------------------------

// Which category a tool belongs to is decided by the registry
// (`getToolCategory`): the provider adapter's `category` when the event carries
// one, the Claude tool table otherwise. No tool name is known here.

type CategoryStyle = {
  border: string
  bg: string
  text: string
  icon: string
  label: string
}

const READ_STYLE: CategoryStyle = {
  border: 'border-l-emerald-500/40',
  bg: 'bg-emerald-950/20',
  text: 'text-emerald-400',
  icon: 'text-emerald-400',
  label: 'Read',
}

const OTHER_STYLE: CategoryStyle = {
  border: 'border-l-gray-500/40',
  bg: 'bg-gray-950/20',
  text: 'text-gray-400',
  icon: 'text-gray-400',
  label: 'Tool',
}

const CATEGORY_STYLES: Record<ToolCategory, CategoryStyle> = {
  command: {
    border: 'border-l-amber-500/40',
    bg: 'bg-amber-950/20',
    text: 'text-amber-400',
    icon: 'text-amber-400',
    label: 'Command',
  },
  read: READ_STYLE,
  // Searching is reading: Glob and Grep have always been shown as "Read".
  search: READ_STYLE,
  edit: {
    border: 'border-l-blue-500/40',
    bg: 'bg-blue-950/20',
    text: 'text-blue-400',
    icon: 'text-blue-400',
    label: 'Edit',
  },
  mcp: {
    border: 'border-l-purple-500/40',
    bg: 'bg-purple-950/20',
    text: 'text-purple-400',
    icon: 'text-purple-400',
    label: 'MCP',
  },
  web: {
    border: 'border-l-cyan-500/40',
    bg: 'bg-cyan-950/20',
    text: 'text-cyan-400',
    icon: 'text-cyan-400',
    label: 'Web',
  },
  // No dedicated style for sub-agents yet: shown like any other tool.
  agent: OTHER_STYLE,
  other: OTHER_STYLE,
}

// ---------------------------------------------------------------------------
// Tool input formatter
// ---------------------------------------------------------------------------

function formatToolSummary(
  toolName: string,
  input: Record<string, unknown> | undefined,
  category: ToolCategory,
): { summary: string; detail: string | null; language: string } {
  if (!input || Object.keys(input).length === 0) {
    return { summary: toolName, detail: null, language: 'text' }
  }

  switch (category) {
    case 'command': {
      // A string for Claude's Bash, an argv array for Codex's `shell`.
      const command = commandText(input) || ''
      const desc = (input.description as string) || ''
      return { summary: desc || command.slice(0, 80) || 'Execute command', detail: command, language: 'bash' }
    }
    case 'read':
    case 'search': {
      const filePath =
        (input.file_path as string) || (input.path as string) || (input.pattern as string) || ''
      return {
        summary: filePath ? filePath.split('/').pop()! : toolName,
        detail: filePath,
        language: 'text',
      }
    }
    case 'edit': {
      const filePath = (input.file_path as string) || ''
      return {
        summary: filePath ? filePath.split('/').pop()! : toolName,
        detail: filePath,
        language: 'text',
      }
    }
    case 'mcp': {
      const parts = toolName.split('__')
      const shortName = parts[parts.length - 1] || toolName
      return {
        summary: shortName.replace(/_/g, ' '),
        detail: JSON.stringify(input, null, 2),
        language: 'json',
      }
    }
    case 'web': {
      const url = (input.url as string) || ''
      try {
        // The ORIGIN, scheme included, never the bare hostname: `http://x` and `https://x`
        // are two different destinations and two different consents, so an interface that
        // drops the scheme hides the very thing the answer is about (N23b).
        return { summary: url ? new URL(url).origin : toolName, detail: url, language: 'text' }
      } catch {
        return { summary: toolName, detail: url, language: 'text' }
      }
    }
    default:
      return { summary: toolName, detail: JSON.stringify(input, null, 2), language: 'json' }
  }
}

/** `value` as JSON with its object keys sorted, as the backend compares and shows an input. */
function canonicalJson(value: unknown): string {
  const sorted = (v: unknown): unknown =>
    Array.isArray(v)
      ? v.map(sorted)
      : v && typeof v === 'object'
        ? Object.fromEntries(
            Object.keys(v as Record<string, unknown>)
              .sort()
              .map((k) => [k, sorted((v as Record<string, unknown>)[k])]),
          )
        : v
  return JSON.stringify(sorted(value ?? {}))
}

/**
 * The destination a web call reaches, as the call itself names it (`scheme://host[:port]`),
 * or `null` when the call names no destination.
 *
 * Shown, never asserted as the subject of a consent: PO computes that subject itself
 * (`chat::provider::nexus_tools::consent_subject`, which also upgrades `http://` to the
 * `https://` endpoint nexus-tools really connects to), and says what the answer covered in
 * `permission_decision.rule`. This interface therefore reports the destination of the CALL
 * and leaves the scope of the answer to PO — a second derivation here would let the screen
 * name one origin while PO records another.
 */
function destinationOf(
  category: ToolCategory,
  input: Record<string, unknown> | undefined,
): string | null {
  if (category !== 'web') return null
  const url = input?.url
  if (typeof url !== 'string' || !url) return null
  try {
    return new URL(url).origin
  } catch {
    return null
  }
}

/**
 * What a "for the session" approval of this call would cover, worded like the rule the
 * backend sends back (`permission_decision.rule`, `chat::session_grants`): the identical
 * call only, so the command line for a command, the input otherwise. The `description` of
 * a command is not part of what the backend compares.
 */
function sessionGrantPreview(toolName: string, input: Record<string, unknown> | undefined): string {
  if (input && typeof input.command === 'string') {
    // Every field the backend compares, sorted, as its rule reads (`Bash: ls [timeout=5000]`):
    // a sandbox-disabled call never reads like a sandboxed one.
    const extras = Object.keys(input)
      .filter((k) => k !== 'command' && k !== 'description')
      .sort()
      .map((k) => `${JSON.stringify(k)}=${canonicalJson(input[k])}`)
    const line = `${toolName}: ${input.command.trim()}`
    return extras.length ? `${line} [${extras.join(', ')}]` : line
  }
  return `${toolName} ${canonicalJson(input)}`
}

/** Durable command approval: the backend binds it to the executable, not its arguments. */
function alwaysGrantPreview(toolName: string, input: Record<string, unknown> | undefined): string {
  if (input && typeof input.command === 'string') {
    const executable = input.command.trim().split(/\s+/, 1)[0] || input.command.trim()
    const extras = Object.keys(input)
      .filter((key) => key !== 'command' && key !== 'description')
      .sort()
      .map((key) => `${JSON.stringify(key)}=${canonicalJson(input[key])}`)
    const scope = `${toolName}: ${executable} (arguments variables)`
    return extras.length ? `${scope} [${extras.join(', ')}]` : scope
  }
  return sessionGrantPreview(toolName, input)
}

// ---------------------------------------------------------------------------
// Category icons (compact)
// ---------------------------------------------------------------------------

function CategoryIcon({ category, className }: { category: ToolCategory; className?: string }) {
  const cls = className || 'w-3.5 h-3.5'
  switch (category) {
    case 'command':
      return <Terminal className={cls} />
    case 'read':
    case 'search':
      return <Eye className={cls} />
    case 'edit':
      return <FileEdit className={cls} />
    case 'mcp':
      return <Zap className={cls} />
    case 'web':
      return <Globe className={cls} />
    default:
      return <AlertTriangle className={cls} />
  }
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

interface PermissionRequestBlockProps {
  block: ContentBlock
  onRespond: (toolCallId: string, allowed: boolean, scope?: PermissionScope) => boolean | void
  disabled?: boolean
}

export function PermissionRequestBlock({
  block,
  onRespond,
  disabled,
}: PermissionRequestBlockProps) {
  const toolCallId = block.metadata?.tool_call_id as string
  const toolName = (block.metadata?.tool_name as string) || ''
  const toolInput = block.metadata?.tool_input as Record<string, unknown> | undefined

  // A decision already made (persisted, or broadcast by another tab)
  const persistedDecision = block.metadata?.decided
    ? (block.metadata.decision as 'allowed' | 'denied')
    : null

  const { t } = useT()
  // What the provider of this conversation can do: ask at all, and whether an approval
  // may last for the session, or for good (`always`, P11b: offered by the backend only to a
  // person's conversation on a project; kept by the backend, never by the provider).
  const caps = useChatCapabilities()
  const offersSession = supportsScope(caps, 'session')
  const offersAlways = supportsScope(caps, 'always')
  const decisionScope = block.metadata?.decision_scope as PermissionScope | undefined
  // What a session approval covers, as the backend says it (`Bash: git status`).
  const decisionRule = block.metadata?.decision_rule as string | undefined
  // A scope the backend refused (`permission_scope_unsupported`): `at` tells refusals apart.
  const scopeRefused = block.metadata?.scope_refused as { scope?: string; at: number } | undefined
  // A `session` answer that got neither a decision nor a refusal in time (or whose socket died).
  const scopeUnconfirmed = block.metadata?.scope_unconfirmed as { at: number } | undefined
  const providerKind = useBlockProviderKind()

  const category = getToolCategory(toolName, {
    providerKind,
    category: block.metadata?.tool_category,
    canonical: block.metadata?.tool_canonical as string | undefined,
  })
  const styles = CATEGORY_STYLES[category]
  const formatted = formatToolSummary(toolName, toolInput, category)
  const { detail, language } = formatted
  // A question about a network DESTINATION, as PO asserts it (CONSENT-WIRE): the request is
  // then asked AS an origin question, named by `consent.subject` verbatim — never by the
  // call's url, which may say `http://` where PO keys the consent on `https://`.
  const consent = permissionConsentOf(block.metadata?.consent)
  const summary = consent ? consent.subject : formatted.summary

  // Response state — a persisted decision starts as already responded
  const initialDecision = persistedDecision
  const [responded, setResponded] = useState(!!initialDecision)
  const [decision, setDecision] = useState<'allowed' | 'denied' | null>(initialDecision)
  const [showDetail, setShowDetail] = useState(false)
  const [sendFailed, setSendFailed] = useState(false)
  // A `session` answer sent, not yet confirmed: the block waits for the decision (or the
  // refusal) instead of claiming "Allowed".
  const [awaitingScope, setAwaitingScope] = useState(false)
  const [refusalSeen, setRefusalSeen] = useState<number | null>(null)
  const refused = !!scopeRefused && !persistedDecision
  if (scopeRefused && scopeRefused.at !== refusalSeen) {
    setRefusalSeen(scopeRefused.at)
    setAwaitingScope(false)
  }
  // No confirmation came back in time, or the socket was lost meanwhile (`useChat`): the
  // block is answerable again instead of waiting forever.
  const [unconfirmedSeen, setUnconfirmedSeen] = useState<number | null>(null)
  if (scopeUnconfirmed && scopeUnconfirmed.at !== unconfirmedSeen) {
    setUnconfirmedSeen(scopeUnconfirmed.at)
    setAwaitingScope(false)
  }
  // An answer the backend refused before delivering it (`permission_forbidden`): nothing was
  // answered, so the block is pending again, whatever it showed after the click.
  const answerForbidden = block.metadata?.answer_forbidden as { reason?: string; at: number } | undefined
  const [forbiddenSeen, setForbiddenSeen] = useState<number | null>(null)
  if (answerForbidden && answerForbidden.at !== forbiddenSeen && !persistedDecision) {
    setForbiddenSeen(answerForbidden.at)
    setAwaitingScope(false)
    setResponded(false)
    setDecision(null)
  }
  const forbidden = !!answerForbidden && !persistedDecision
  // Of the notices (refused scope, unconfirmed, forbidden), only the latest is shown.
  const latestNotice = [
    refused && scopeRefused ? { kind: 'refused' as const, at: scopeRefused.at } : null,
    scopeUnconfirmed && !persistedDecision ? { kind: 'unconfirmed' as const, at: scopeUnconfirmed.at } : null,
    forbidden && answerForbidden ? { kind: 'forbidden' as const, at: answerForbidden.at } : null,
  ].reduce<{ kind: 'refused' | 'unconfirmed' | 'forbidden'; at: number } | null>(
    (latest, notice) => (notice && (!latest || notice.at >= latest.at) ? notice : latest),
    null,
  )?.kind
  // A refusal of `session` is deterministic (the same call is refused again): not offered twice.
  const sessionRefused = refused && scopeRefused?.scope === 'session'
  const showSession = offersSession && !sessionRefused
  // `always` is offered only for calls the backend can safely store as a durable rule.
  const alwaysRefused = refused && scopeRefused?.scope === 'always'
  // Offered only on a call the backend said it may approve for good (`always_eligible`,
  // per request): never on a file tool, a chained or sandbox-disabled command, Codex/ACP.
  const alwaysEligible = block.metadata?.always_eligible === true
  const showAlways = offersAlways && alwaysEligible && !alwaysRefused
  // What "for the session" covers, shown BEFORE the click: this exact call, as the backend
  // describes its grant (`Bash: git status`).
  const sessionRule = sessionGrantPreview(toolName, toolInput)
  const alwaysRule = alwaysGrantPreview(toolName, toolInput)
  // A call that names a network destination (N23b). PO may be asking about the DESTINATION
  // rather than about this call — a gate on an origin the project has not consented to raises
  // the very same `permission_request` (nexus `PermissionAsk` carries no subject on the wire),
  // so this interface cannot tell the two apart. It therefore stops claiming "only this exact
  // call", which is false whenever the question is about an origin: `session` is then kept by
  // the harness against the origin, and `always` is written to the project's network consents.
  // The truth is stated by PO once the answer is in (`permission_decision.rule`, rendered above).
  // With an asserted subject, the origin question below says it all: no guess from the call.
  const destination = consent ? null : destinationOf(category, toolInput)

  // Sync with persisted decision arriving via broadcast after initial render
  if (persistedDecision && !responded) {
    setResponded(true)
    setDecision(persistedDecision)
  }

  // Entrance animation
  const [mounted, setMounted] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const raf = requestAnimationFrame(() => setMounted(true))
    return () => cancelAnimationFrame(raf)
  }, [])

  const handleRespond = (allowed: boolean, scope: PermissionScope = 'once') => {
    if (responded || awaitingScope) return
    // Only show the decision once it was actually delivered: on a dead socket
    // onRespond returns false and the agent is still waiting for an answer.
    if (onRespond(toolCallId, allowed, allowed ? scope : undefined) === false) {
      setSendFailed(true)
      return
    }
    setSendFailed(false)
    if (allowed && scope !== 'once') {
      // Confirmed by `permission_decision` (or refused): never shown as allowed before.
      setAwaitingScope(true)
      return
    }
    setResponded(true)
    setDecision(allowed ? 'allowed' : 'denied')
  }

  const isPending = !responded && !disabled

  // ─── Compact "decided" view: single line ────────────────────────────
  if (responded) {
    return (
      <div
        ref={containerRef}
        className={`my-1 flex items-center gap-2 rounded border-l-2 ${styles.border} ${styles.bg} border-white/[0.04] px-2.5 py-1.5 transition-opacity duration-(--duration-fast) ${
          mounted ? 'opacity-100' : 'opacity-0'
        }`}
      >
        <CategoryIcon category={category} className={`w-3.5 h-3.5 shrink-0 ${styles.icon}`} />
        <span className={`text-[11px] font-medium ${styles.text}`}>{styles.label}</span>
        <span className="text-[11px] text-gray-400 truncate flex-1" title={toolName}>
          {summary}
        </span>
        {decision === 'allowed' ? (
          <span className="flex items-center gap-1 text-[11px] font-medium text-emerald-400/80 shrink-0">
            <Check className="w-3 h-3" />
            {decisionScope === 'session'
              ? t('chatA-tools.permission.allowedSession')
              : decisionScope === 'always'
                ? t('chatA-tools.permission.allowedAlways')
                : t('chatA-tools.permission.allowed')}
            {(decisionScope === 'session' || decisionScope === 'always') && decisionRule && (
              <code className="font-mono text-[10px] text-emerald-300/80 truncate max-w-[16rem]" title={decisionRule}>
                {decisionRule}
              </code>
            )}
          </span>
        ) : (
          <span className="flex items-center gap-1 text-[11px] font-medium text-red-400/80 shrink-0">
            <X className="w-3 h-3" />
            {t('chatA-tools.permission.denied')}
          </span>
        )}
      </div>
    )
  }

  // ─── No interactive permissions: nothing to answer ──────────────────
  // The provider cannot pause a tool call, so Allow / Deny would be buttons
  // that do nothing. The request is shown for what it is: decided by policy.
  if (!caps.interactive_permissions) {
    return (
      <div
        ref={containerRef}
        data-testid="permission-policy-only"
        className={`my-1 rounded border-l-2 ${styles.border} ${styles.bg} border-white/[0.04] px-2.5 py-1.5`}
      >
        <div className="flex items-center gap-2">
          <CategoryIcon category={category} className={`w-3.5 h-3.5 shrink-0 ${styles.icon}`} />
          <span className={`text-[11px] font-medium ${styles.text}`}>{styles.label}</span>
          <span className="text-[11px] text-gray-400 truncate flex-1" title={toolName}>
            {summary}
          </span>
        </div>
        <p className="mt-0.5 text-[10px] text-gray-500">{policyOnlyRequestText()}</p>
      </div>
    )
  }

  // ─── Pending view: compact but with actions ─────────────────────────
  return (
    <div
      ref={containerRef}
      className={`my-1.5 rounded-lg border-l-2 border ${styles.border} ${styles.bg} border-white/[0.06] overflow-hidden transition-[transform,opacity] duration-(--duration-fast) ${
        mounted ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-1'
      }`}
      style={{
        animation: isPending ? 'permission-pulse 2.5s ease-in-out infinite' : 'none',
      }}
    >
      {isPending && (
        <style>{`
          @keyframes permission-pulse {
            0%, 100% { border-color: rgba(255,255,255,0.06); }
            50% { border-color: rgba(255,255,255,0.12); }
          }
        `}</style>
      )}

      <div className="px-2.5 py-2">
        {/* Header line: icon + label + summary + waiting dot */}
        <div className="flex items-center gap-2 mb-1.5">
          <CategoryIcon category={category} className={`w-3.5 h-3.5 shrink-0 ${styles.icon}`} />
          {consent ? (
            <h4 id={`permission-origin-${toolCallId}`} className={`text-[11px] font-medium ${styles.text} min-w-0`}>
              {t('chatA-tools.permission.originQuestion')}{' '}
              <code data-testid="permission-origin-subject" className="font-mono break-all">
                {consent.subject}
              </code>
            </h4>
          ) : (
            <span className={`text-[11px] font-medium ${styles.text}`}>
              {styles.label}: {summary}
            </span>
          )}
          <span className="ml-auto text-[10px] text-amber-400/60 flex items-center gap-1">
            <span className="inline-block w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse" />
          </span>
        </div>

        {/* Expandable detail */}
        {detail && (
          <div className="mb-1.5">
            <button
              onClick={() => setShowDetail(!showDetail)}
              className="text-[10px] text-gray-500 hover:text-gray-400 transition-colors flex items-center gap-1"
            >
              <ChevronRight className={`w-2.5 h-2.5 transition-transform ${showDetail ? 'rotate-90' : ''}`} />
              {showDetail ? 'Hide' : 'Details'}
            </button>
            {showDetail && (
              <pre
                className={`mt-1 text-[10px] rounded bg-black/30 border border-white/[0.04] p-1.5 overflow-x-auto max-h-36 ${
                  language === 'bash'
                    ? 'text-amber-300/80'
                    : language === 'json'
                      ? 'text-purple-300/80'
                      : language === 'diff'
                        ? 'text-blue-300/80'
                        : 'text-gray-400'
                }`}
              >
                <code>{detail}</code>
              </pre>
            )}
          </div>
        )}

        {/* Actions: allow once, for the session (when the session offers it), deny */}
        <div
          role="group"
          aria-label={consent ? undefined : t('chatA-tools.permission.actions')}
          aria-labelledby={consent ? `permission-origin-${toolCallId}` : undefined}
          className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handleRespond(true, 'once')}
            disabled={disabled || awaitingScope}
            aria-describedby={consent ? `permission-once-${toolCallId}` : undefined}
            className="px-2.5 py-1 text-[11px] font-medium rounded bg-emerald-600/20 text-emerald-400 hover:bg-emerald-600/30 transition-colors disabled:opacity-50 flex items-center gap-1"
          >
            <Check className="w-3 h-3" aria-hidden="true" />
            {t('chatA-tools.permission.allowOnce')}
          </button>
          {showSession && (
            <button
              type="button"
              data-scope="session"
              onClick={() => handleRespond(true, 'session')}
              disabled={disabled || awaitingScope}
              title={
                consent
                  ? t('chatA-tools.permission.originSessionHint')
                  : destination
                    ? t('chatA-tools.permission.destinationHint')
                    : t('chatA-tools.permission.sessionHint')
              }
              aria-describedby={`permission-scope-${toolCallId}`}
              className="px-2.5 py-1 text-[11px] font-medium rounded bg-emerald-600/10 text-emerald-300 hover:bg-emerald-600/20 transition-colors disabled:opacity-50"
            >
              {t('chatA-tools.permission.allowSession')}
            </button>
          )}
          {showAlways && (
            <button
              type="button"
              data-scope="always"
              onClick={() => handleRespond(true, 'always')}
              disabled={disabled || awaitingScope}
              title={
                consent
                  ? t('chatA-tools.permission.originAlwaysHint')
                  : destination
                    ? t('chatA-tools.permission.destinationAlwaysHint')
                    : t('chatA-tools.permission.alwaysHint')
              }
              aria-describedby={`permission-always-${toolCallId}`}
              className="px-2.5 py-1 text-[11px] font-medium rounded bg-emerald-600/10 text-emerald-300 hover:bg-emerald-600/20 transition-colors disabled:opacity-50"
            >
              {t('chatA-tools.permission.allowAlways')}
            </button>
          )}
          <button
            type="button"
            onClick={() => handleRespond(false)}
            disabled={disabled || awaitingScope}
            className="px-2.5 py-1 text-[11px] font-medium rounded bg-red-600/20 text-red-400 hover:bg-red-600/30 transition-colors disabled:opacity-50 flex items-center gap-1"
          >
            <X className="w-3 h-3" aria-hidden="true" />
            {t('chatA-tools.permission.deny')}
          </button>
        </div>
        {/* An origin question (CONSENT-WIRE): what each answer covers, for an ORIGIN. `session`
            is kept by the harness against the origin; `always` is written by PO to the one
            store the Settings page reads, for every destination PO lists — through the normal
            permission answer, never through the settings route. */}
        {consent && (
          <ul
            data-testid="permission-origin-scopes"
            aria-label={t('chatA-tools.permission.originScopes')}
            className="mt-1.5 space-y-0.5 text-[10px] text-gray-500"
          >
            <li id={`permission-once-${toolCallId}`}>{t('chatA-tools.permission.originOnce')}</li>
            {showSession && (
              <li id={`permission-scope-${toolCallId}`} data-testid="permission-origin-session">
                {t('chatA-tools.permission.originSession')}
              </li>
            )}
            {showAlways && (
              <li id={`permission-always-${toolCallId}`} data-testid="permission-origin-always">
                {t('chatA-tools.permission.originAlways')}
                <ul className="my-0.5 ps-3 list-disc">
                  {consent.destinations.map((origin) => (
                    <li key={origin}>
                      <code className="font-mono text-gray-400 break-all">{origin}</code>
                    </li>
                  ))}
                </ul>
                {t('chatA-tools.permission.originAlwaysRevocable')}
              </li>
            )}
          </ul>
        )}
        {!consent && showSession && !destination && (
          <p
            id={`permission-scope-${toolCallId}`}
            data-testid="permission-session-scope"
            className="mt-1.5 flex items-baseline gap-1 text-[10px] text-gray-500 min-w-0"
          >
            <span className="shrink-0">{t('chatA-tools.permission.sessionCovers')}</span>
            <code className="font-mono text-gray-400 truncate" title={sessionRule}>
              {sessionRule}
            </code>
          </p>
        )}
        {!consent && showAlways && !destination && (
          <p
            id={`permission-always-${toolCallId}`}
            data-testid="permission-always-scope"
            className="mt-1 flex items-baseline gap-1 text-[10px] text-gray-500 min-w-0"
          >
            <span className="shrink-0">{t('chatA-tools.permission.alwaysCovers')}</span>
            <code className="font-mono text-gray-400 truncate" title={alwaysRule}>
              {alwaysRule}
            </code>
          </p>
        )}
        {/* A network destination: what the answer covers is PO's to state, not this
            interface's to guess (N23b). The destination of the call is named, the scope is
            not claimed, and `always` says where it would be recorded — the one store the
            Settings page reads. */}
        {destination && (showSession || showAlways) && (
          <p
            id={`permission-scope-${toolCallId}`}
            data-testid="permission-destination-scope"
            className="mt-1.5 flex items-baseline gap-1 text-[10px] text-gray-500 min-w-0"
          >
            <span className="shrink-0">{t('chatA-tools.permission.destinationCovers')}</span>
            <code className="font-mono text-gray-400 truncate" title={destination}>
              {destination}
            </code>
          </p>
        )}
        {destination && showAlways && (
          <p
            id={`permission-always-${toolCallId}`}
            data-testid="permission-destination-always"
            className="mt-1 text-[10px] text-gray-500"
          >
            {t('chatA-tools.permission.destinationAlwaysCovers')}
          </p>
        )}
        {awaitingScope && (
          <p role="status" className="mt-1.5 text-[10px] text-gray-400">
            {t('chatA-tools.permission.awaiting')}
          </p>
        )}
        {latestNotice === 'refused' && !awaitingScope && (
          <p role="alert" className="mt-1.5 text-[10px] text-amber-400">
            {alwaysRefused ? t('chatA-tools.permission.alwaysRefused') : t('chatA-tools.permission.scopeRefused')}
          </p>
        )}
        {latestNotice === 'unconfirmed' && !awaitingScope && (
          <p role="alert" className="mt-1.5 text-[10px] text-amber-400">
            {t('chatA-tools.permission.unconfirmed')}
          </p>
        )}
        {latestNotice === 'forbidden' && !awaitingScope && (
          <p role="alert" data-testid="permission-forbidden" className="mt-1.5 text-[10px] text-amber-400">
            {answerForbidden?.reason === 'owner_unreadable'
              ? t('chatA-tools.permission.ownerUnreadable')
              : t('chatA-tools.permission.forbidden')}
          </p>
        )}
        {sendFailed && (
          <p role="alert" className="mt-1.5 text-[10px] text-red-400">
            Not sent: connection lost. Try again once reconnected.
          </p>
        )}
      </div>
    </div>
  )
}
