// ============================================================================
// PROVIDERS — the agent harness behind a chat session
// ============================================================================
//
// A session used to mean "a Claude Code subprocess". It now runs on a provider
// INSTANCE (`claude-code`, a local llama-server, a DeepSeek endpoint, Codex…),
// and what the interface may offer depends on what that instance + model can do.
//
// Everything here is read defensively: a session created before providers
// existed carries no `provider` at all, and must behave exactly like a
// `claude-code` session with every capability on.

import type { EffortLevel } from './effort'
import { ROUTING_ERROR_CODES, type RoutingErrorCode, type RoutingSummary } from './routing'
import { lazyTexts } from '@/i18n/lazy'

/** Id of a provider INSTANCE (not of a kind): `claude-code`, `local-llama`, … */
export type ProviderId = string

/** The built-in instance. A session without a provider is one of these. */
export const CLAUDE_CODE_PROVIDER_ID: ProviderId = 'claude-code'

/**
 * What kind of harness an instance is.
 * - `claude_code` — the Claude Code CLI (built-in instance).
 * - `openai_compatible` — the native harness on an OpenAI-compatible endpoint.
 * - `codex` — Codex `app-server`.
 * - `acp` — a generic ACP agent over stdio (opencode, Gemini CLI).
 * - `claude_code_remote` — the Claude Code CLI on ANOTHER machine, over SSH (id `claude-code@<name>`).
 *
 * Open-ended on purpose: the backend enum is `#[non_exhaustive]`, so an unknown
 * kind must render (as a generic provider), never throw.
 */
export type KnownProviderKind = 'claude_code' | 'openai_compatible' | 'codex' | 'acp' | 'claude_code_remote'
export type ProviderKind = KnownProviderKind | (string & {})

/** Presets of the OpenAI-compatible kind offered by the "add instance" form. */
export type ProviderPreset = 'deepseek' | 'nim' | 'ollama' | 'vllm' | 'llama_server'

// ----------------------------------------------------------------------------
// Tool policy (neutral permission modes)
// ----------------------------------------------------------------------------

/** Provider-neutral permission mode. */
export type ToolPolicyMode = 'ask' | 'auto_edits' | 'plan_only' | 'trust'

export const TOOL_POLICY_MODES: readonly ToolPolicyMode[] = ['ask', 'auto_edits', 'plan_only', 'trust']

/**
 * Every permission-mode string the Claude CLI knows: the four the app has
 * always sent, the two renamed/added by recent CLIs (`manual`, `auto`,
 * `dontAsk`), read but never written by this app.
 */
export type LegacyPermissionMode =
  | 'default'
  | 'manual'
  | 'acceptEdits'
  | 'auto'
  | 'dontAsk'
  | 'plan'
  | 'bypassPermissions'

/**
 * Legacy (Claude) mode → neutral mode. The ONLY place where Claude mode
 * strings are given a meaning.
 *
 * `auto` (a classifier approves what looks safe) and `dontAsk` (deny what is
 * not pre-approved) have no exact neutral twin: each maps to the closest mode
 * that is NOT more permissive than the original.
 */
export const LEGACY_MODE_TO_POLICY: Readonly<Record<LegacyPermissionMode, ToolPolicyMode>> = {
  default: 'ask',
  manual: 'ask',
  dontAsk: 'ask',
  acceptEdits: 'auto_edits',
  auto: 'auto_edits',
  plan: 'plan_only',
  bypassPermissions: 'trust',
}

/** Neutral mode → the legacy string a pre-provider backend understands. */
export const POLICY_TO_LEGACY_MODE: Readonly<Record<ToolPolicyMode, 'default' | 'acceptEdits' | 'plan' | 'bypassPermissions'>> = {
  ask: 'default',
  auto_edits: 'acceptEdits',
  plan_only: 'plan',
  trust: 'bypassPermissions',
}

/**
 * Read a permission mode in either form (neutral or legacy Claude string).
 * Returns `null` for anything else: an unknown mode is never guessed.
 */
export function toToolPolicyMode(value: unknown): ToolPolicyMode | null {
  if (typeof value !== 'string') return null
  if ((TOOL_POLICY_MODES as readonly string[]).includes(value)) return value as ToolPolicyMode
  if (Object.prototype.hasOwnProperty.call(LEGACY_MODE_TO_POLICY, value)) {
    return LEGACY_MODE_TO_POLICY[value as LegacyPermissionMode]
  }
  return null
}

/** The policy of a session as `system_init` carries it. */
export interface ToolPolicy {
  mode: ToolPolicyMode
  /** Exact provider-native mode when known (`auto`, `dontAsk`…): kept so no information is lost. */
  native_mode?: string
  /** Patterns in Claude syntax: `Read`, `Bash(git *)`. */
  allow: string[]
  deny: string[]
}

/** Category of a tool call, supplied by the provider adapter (never guessed from the name when present). */
export type ToolCategory = 'command' | 'read' | 'edit' | 'search' | 'web' | 'mcp' | 'agent' | 'other'

export const TOOL_CATEGORIES: readonly ToolCategory[] = ['command', 'read', 'edit', 'search', 'web', 'mcp', 'agent', 'other']

export function toToolCategory(value: unknown): ToolCategory | null {
  return typeof value === 'string' && (TOOL_CATEGORIES as readonly string[]).includes(value)
    ? (value as ToolCategory)
    : null
}

// ----------------------------------------------------------------------------
// Capabilities
// ----------------------------------------------------------------------------

export const IMAGES_SOURCES = ['unknown', 'adapter', 'catalog', 'reported', 'configured', 'probed'] as const
export type ImagesSource = (typeof IMAGES_SOURCES)[number]

export type HooksSupport = 'in_protocol' | 'command' | 'none'
/** How long a permission answer may be remembered. */
export type PermissionScope = 'once' | 'session' | 'always'
export const PERMISSION_SCOPES: readonly PermissionScope[] = ['once', 'session', 'always']
export type SandboxLevel = 'none' | 'workspace' | 'full'
export type SubagentsSupport = 'nested' | 'separate_thread' | 'none'

/**
 * Where a displayed cost comes from.
 * - `reported` — the provider billed/reported it.
 * - `priced` — computed from a price table: an ESTIMATE.
 * - `free` — a local endpoint; nothing is charged.
 * - `subscription` — flat-rate plan; a dollar figure would be notional.
 * - `unknown` — no price known. NEVER shown as "$0".
 */
export type CostBasis = 'reported' | 'priced' | 'free' | 'subscription' | 'unknown'

export const COST_BASES: readonly CostBasis[] = ['reported', 'priced', 'free', 'subscription', 'unknown']

export interface ContextWindow {
  /** Tokens. */
  value: number
  /** Who said so: `reported | catalog | configured | probed | assumed`. */
  source: string
}

/** One point of `SessionHooks`, as the UI names it (the SDK's `HookPoint`). */
export type HookPoint =
  | 'before_tool'
  | 'after_tool'
  | 'before_compaction'
  | 'session_start'
  | 'user_prompt_submit'
  | 'before_stop'
  | 'before_subagent_stop'
  | 'notification'

/** Every point, in the SDK's order: the three of the tool/compaction loop first. */
export const HOOK_POINTS: readonly HookPoint[] = [
  'before_tool',
  'after_tool',
  'before_compaction',
  'session_start',
  'user_prompt_submit',
  'before_stop',
  'before_subagent_stop',
  'notification',
]

/**
 * The one normalisation of `hook_points`, shared by the normalizer and the banner: absent
 * (`undefined`/`null`) ⇒ `undefined` (the old global meaning, derived from `hooks`); a value
 * that is not an object (a string, an array…) ⇒ all `false`, conservative — nothing is trusted
 * from a declaration that is not a shape; an object ⇒ each sub-field is a boolean or `false`.
 */
export function normalizeHookPoints(raw: unknown): HookPoints | undefined {
  if (raw === undefined || raw === null) return undefined
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      session_start: false,
      user_prompt_submit: false,
      before_stop: false,
      before_subagent_stop: false,
      notification: false,
    }
  }
  const hp = raw as Record<string, unknown>
  return {
    session_start: typeof hp.session_start === 'boolean' ? hp.session_start : false,
    user_prompt_submit: typeof hp.user_prompt_submit === 'boolean' ? hp.user_prompt_submit : false,
    before_stop: typeof hp.before_stop === 'boolean' ? hp.before_stop : false,
    before_subagent_stop: typeof hp.before_subagent_stop === 'boolean' ? hp.before_subagent_stop : false,
    notification: typeof hp.notification === 'boolean' ? hp.notification : false,
  }
}

/**
 * What the UI shows per point, all EIGHT of them. The SDK's `hook_points` only carries the
 * five lifecycle ones; the three loop points are governed by `hooks` (`in_protocol` ⇒ the
 * provider calls them). When `hook_points` is absent, the five fall back to `hooks` — the old
 * global meaning — so nothing is lost and nothing is invented.
 */
export function hookPointSupport(caps: ProviderCapabilities): Readonly<Record<HookPoint, boolean>> {
  const loop = caps.hooks === 'in_protocol'
  const lifecycle = caps.hook_points
  return {
    before_tool: loop,
    after_tool: loop,
    before_compaction: loop,
    session_start: lifecycle?.session_start ?? loop,
    user_prompt_submit: lifecycle?.user_prompt_submit ?? loop,
    before_stop: lifecycle?.before_stop ?? loop,
    before_subagent_stop: lifecycle?.before_subagent_stop ?? loop,
    notification: lifecycle?.notification ?? loop,
  }
}

/** The lifecycle points of `SessionHooks` a provider serves outside its loop. */
export interface HookPoints {
  /** Called once, before the first turn. */
  session_start: boolean
  /** Called before the prompt reaches the model; a block sends no request. */
  user_prompt_submit: boolean
  /** Called at the end of a turn. Not ported by Codex/ACP: named, never served. */
  before_stop: boolean
  /** Called at the end of a sub-agent's turn. */
  before_subagent_stop: boolean
  /** Called (never awaited) when a call waits for a person. */
  notification: boolean
}

/**
 * What a (provider, model) pair can do. PER MODEL, frozen on the session when
 * it opens. Each absent capability has a visible fallback in the interface —
 * a control that silently does nothing is a bug.
 */
export interface ProviderCapabilities {
  /** The provider can pause a tool call and ask the human. */
  interactive_permissions: boolean
  /** Scopes a permission answer may use. Only the listed ones are offered ("Remember for this session"…). */
  permission_scopes: PermissionScope[]
  /** Tool sandboxing. With `none`, `trust` is refused for a third-party model. */
  sandbox: SandboxLevel
  /** Secrets are kept out of the model's reach. */
  secret_isolation: boolean
  /** MCP servers can be attached per session. */
  per_session_mcp: boolean
  hooks: HooksSupport
  /** The lifecycle points of `SessionHooks` the provider serves OUTSIDE its
   *  tool/compaction loop (the boundaries it composes: before the first turn, before
   *  the request, when a call waits for a person). Absent ⇒ derived from `hooks`. */
  hook_points?: HookPoints
  subagents: SubagentsSupport
  /** The provider announces context compaction (start + boundary). */
  compaction_signal: boolean
  /** Reasoning blocks are emitted. */
  thinking: boolean
  /** Image inputs are accepted. */
  images: boolean
  /** Evidence behind the image gate; absent on older servers means unknown, not a model refusal. */
  images_source?: ImagesSource
  /** The model can call tools at all. */
  tools: boolean
  /** `null` = unknown: no token budget possible, and never an implicit 200k. */
  context_window: ContextWindow | null
  /** The model can be changed on a live session. */
  set_model_live: boolean
  /** The provider has a native "ask the user a question" tool. */
  native_question: boolean
  /** Running tools can be cancelled without ending the turn. */
  tool_cancel: boolean
  /** Long-lived background tasks are tracked. */
  background_tasks: boolean
  /** A closed session can be resumed. */
  resume: boolean
  cost: CostBasis
}

/**
 * The complete profile: what Claude Code does today. It is the fallback for a
 * session or `system_init` WITHOUT a provider, so nothing changes for sessions
 * created before providers existed.
 */
export const CLAUDE_CODE_CAPABILITIES: Readonly<ProviderCapabilities> = Object.freeze({
  interactive_permissions: true,
  permission_scopes: ['once', 'session'],
  sandbox: 'none',
  secret_isolation: true,
  per_session_mcp: true,
  hooks: 'in_protocol',
  hook_points: undefined,
  subagents: 'nested',
  compaction_signal: true,
  thinking: true,
  // The backend may declare `images: false` for Claude Code in v1; the FALLBACK
  // keeps what a pre-provider session could do, which includes attachments.
  images: true,
  images_source: 'unknown',
  tools: true,
  context_window: null,
  set_model_live: true,
  native_question: true,
  tool_cancel: true,
  background_tasks: true,
  resume: true,
  cost: 'reported',
} satisfies ProviderCapabilities)

/**
 * The floor: what is assumed of a NON-Claude provider for every capability it
 * did not declare. Conservative on purpose — an undeclared capability is
 * absent, and absent means "explained on screen", not "offered and broken".
 */
export const MINIMAL_CAPABILITIES: Readonly<ProviderCapabilities> = Object.freeze({
  interactive_permissions: false,
  permission_scopes: [],
  sandbox: 'none',
  secret_isolation: false,
  per_session_mcp: false,
  hooks: 'none',
  hook_points: undefined,
  subagents: 'none',
  compaction_signal: false,
  thinking: false,
  images: false,
  images_source: 'unknown',
  tools: false,
  context_window: null,
  set_model_live: false,
  native_question: false,
  tool_cancel: false,
  background_tasks: false,
  resume: false,
  cost: 'unknown',
} satisfies ProviderCapabilities)

/** Boolean capability fields, for iteration (tests, settings table). */
export const BOOLEAN_CAPABILITY_KEYS = [
  'interactive_permissions',
  'secret_isolation',
  'per_session_mcp',
  'compaction_signal',
  'thinking',
  'images',
  'tools',
  'set_model_live',
  'native_question',
  'tool_cancel',
  'background_tasks',
  'resume',
] as const satisfies readonly (keyof ProviderCapabilities)[]

/** Every key of `ProviderCapabilities` — the field-level contract test iterates over it. */
export const CAPABILITY_KEYS = [
  ...BOOLEAN_CAPABILITY_KEYS,
  'permission_scopes',
  'sandbox',
  'hooks',
  'hook_points',
  'subagents',
  'context_window',
  'images_source',
  'cost',
] as const satisfies readonly (keyof ProviderCapabilities)[]

/** `InProtocol` / `in_protocol` / `SeparateThread` → `in_protocol` / `separate_thread`. */
function snake(value: unknown): string | null {
  if (typeof value !== 'string') return null
  return value
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/[\s-]+/g, '_')
    .toLowerCase()
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[]): T | null {
  const s = snake(value)
  return s !== null && (allowed as readonly string[]).includes(s) ? (s as T) : null
}

export function toCostBasis(value: unknown): CostBasis | null {
  return oneOf(value, COST_BASES)
}

/** True for the built-in instance and for an absent provider (legacy session). */
export function isClaudeCodeProvider(provider: ProviderId | null | undefined, kind?: ProviderKind | null): boolean {
  if (kind) return snake(kind) === 'claude_code'
  return provider == null || provider === '' || provider === CLAUDE_CODE_PROVIDER_ID
}

/** True for a Claude Code on another machine (`claude_code_remote`). Never the local built-in. */
export function isRemoteClaudeCode(kind: ProviderKind | null | undefined): boolean {
  return !!kind && snake(kind) === 'claude_code_remote'
}

/**
 * How an instance is named where a human picks or reads it. A remote Claude
 * Code is ALWAYS shown by its id (`claude-code@<name>`), whatever its label: it
 * must never be mistaken for the local `claude-code`.
 */
export function providerDisplayName(instance: { id: ProviderId; kind?: ProviderKind | null; label?: string | null }): string {
  if (isRemoteClaudeCode(instance.kind)) return instance.id
  return instance.label || instance.id
}

/**
 * Read a capabilities object off the wire.
 *
 * - `raw` absent → `base` untouched.
 * - a field absent or of the wrong type → the value of `base` for that field.
 *
 * `base` is the Claude profile for a Claude/legacy session and the minimal
 * profile for anything else (see `capabilitiesFallback`).
 */
export function normalizeCapabilities(
  raw: unknown,
  base: Readonly<ProviderCapabilities> = CLAUDE_CODE_CAPABILITIES,
): ProviderCapabilities {
  const out: ProviderCapabilities = {
    ...base,
    permission_scopes: [...base.permission_scopes],
    context_window: base.context_window ? { ...base.context_window } : null,
  }
  if (typeof raw !== 'object' || raw === null) return out
  const r = raw as Record<string, unknown>
  for (const key of BOOLEAN_CAPABILITY_KEYS) {
    if (typeof r[key] === 'boolean') out[key] = r[key] as boolean
  }
  if (Array.isArray(r.permission_scopes)) {
    out.permission_scopes = r.permission_scopes
      .map((v) => oneOf<PermissionScope>(v, PERMISSION_SCOPES))
      .filter((v): v is PermissionScope => v !== null)
  }
  out.sandbox = oneOf<SandboxLevel>(r.sandbox, ['none', 'workspace', 'full']) ?? out.sandbox
  out.hooks = oneOf<HooksSupport>(r.hooks, ['in_protocol', 'command', 'none']) ?? out.hooks
  // Always recomputed from the snapshot, never inherited from the base: a snapshot that
  // declares `hooks` WITHOUT `hook_points` means the old global meaning, so a base value (a
  // catalogue's, for instance) must not leak into this session.
  out.hook_points = normalizeHookPoints(r.hook_points)
  out.subagents = oneOf<SubagentsSupport>(r.subagents, ['nested', 'separate_thread', 'none']) ?? out.subagents
  out.cost = toCostBasis(r.cost) ?? out.cost
  // Do not inherit a previous model's evidence when the wire supplies a new image gate.
  if ('images_source' in r || 'images' in r) out.images_source = oneOf<ImagesSource>(r.images_source, IMAGES_SOURCES) ?? 'unknown'
  const cw = r.context_window
  if (cw === null) {
    out.context_window = null
  } else if (typeof cw === 'object') {
    const c = cw as Record<string, unknown>
    if (typeof c.value === 'number') {
      out.context_window = { value: c.value, source: typeof c.source === 'string' ? c.source : 'reported' }
    }
  }
  return out
}

/** Tools run in a sandbox (`workspace` or `full`). */
export function hasSandbox(caps: Pick<ProviderCapabilities, 'sandbox'>): boolean {
  return caps.sandbox !== 'none'
}

/** A permission answer may be remembered with this scope. */
export function supportsScope(caps: Pick<ProviderCapabilities, 'permission_scopes'>, scope: PermissionScope): boolean {
  return caps.permission_scopes.includes(scope)
}

/** The profile assumed for the fields a provider did not declare. */
export function capabilitiesFallback(
  provider: ProviderId | null | undefined,
  kind?: ProviderKind | null,
): Readonly<ProviderCapabilities> {
  return isClaudeCodeProvider(provider, kind) ? CLAUDE_CODE_CAPABILITIES : MINIMAL_CAPABILITIES
}

// ----------------------------------------------------------------------------
// Provider reference carried by `system_init`
// ----------------------------------------------------------------------------

/** `system_init.provider`, once read: always an id, sometimes more. */
export interface ProviderRef {
  id: ProviderId
  kind?: ProviderKind
  label?: string
}

/**
 * Read `system_init.provider`, which is an instance id (string) or an object
 * `{ id, kind?, label? }`. Absent → `null` (legacy session → Claude Code).
 */
export function toProviderRef(raw: unknown): ProviderRef | null {
  if (typeof raw === 'string') return raw === '' ? null : { id: raw }
  if (typeof raw === 'object' && raw !== null) {
    const r = raw as Record<string, unknown>
    if (typeof r.id !== 'string' || r.id === '') return null
    return {
      id: r.id,
      kind: typeof r.kind === 'string' ? (snake(r.kind) as ProviderKind) : undefined,
      label: typeof r.label === 'string' ? r.label : undefined,
    }
  }
  return null
}

/** `system_init.tool_policy`, read in either form (object, or a bare mode string). */
export function toToolPolicy(raw: unknown): ToolPolicy | null {
  if (typeof raw === 'string') {
    const mode = toToolPolicyMode(raw)
    if (!mode) return null
    // A legacy string that is not one of the four neutral names IS the native mode.
    return (TOOL_POLICY_MODES as readonly string[]).includes(raw)
      ? { mode, allow: [], deny: [] }
      : { mode, native_mode: raw, allow: [], deny: [] }
  }
  if (typeof raw !== 'object' || raw === null) return null
  const r = raw as Record<string, unknown>
  const mode = toToolPolicyMode(r.mode)
  if (!mode) return null
  const strings = (v: unknown): string[] =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  const policy: ToolPolicy = { mode, allow: strings(r.allow), deny: strings(r.deny) }
  if (typeof r.native_mode === 'string' && r.native_mode !== '') policy.native_mode = r.native_mode
  return policy
}

// ----------------------------------------------------------------------------
// Typed provider errors
// ----------------------------------------------------------------------------

/**
 * `code` of a typed provider error (HTTP body `{ code, error, … }`), plus the
 * codes the gateway adds around the provider (`no_provider`,
 * `endpoint_not_allowed`, `instance_not_found`, `provider_conflict`).
 */
export type ProviderErrorCode =
  | 'no_provider'
  | 'endpoint_not_allowed'
  | 'instance_not_found'
  | 'provider_conflict'
  | 'cli_not_found'
  | 'auth_required'
  | 'credentials_locked'
  | 'unauthorized'
  | 'endpoint_unreachable'
  | 'model_no_tools'
  | 'context_too_small'
  | 'rate_limited'
  | 'overloaded'
  | 'timeout'
  | 'process_exited'
  | 'protocol'
  | 'unsupported'
  | 'turn_in_progress'
  | 'invalid_request'
  | 'closed'
  /** Gateway codes of the backend (`provider-additions.json`). */
  | 'provider_error'
  | 'provider_unknown'
  | 'provider_unavailable'
  /** Refusals of the settings API and of the delegation envelope (`provider_handlers.rs`, `envelope.rs`). */
  | 'security_gate_closed'
  | 'origin_mismatch'
  | 'endpoint_invalid_url'
  | 'endpoint_scheme_not_allowed'
  | 'endpoint_http_outside_loopback'
  | 'endpoint_credentials_in_url'
  | 'endpoint_host_missing'
  | 'endpoint_private_address'
  | 'envelope_unbound_token'
  | 'envelope_parent_not_found'
  | 'envelope_depth_exceeded'
  | 'envelope_too_many_children'
  | 'envelope_cwd_outside_parent'
  | 'envelope_add_dir_outside_parent'
  | 'envelope_project_mismatch'
  | 'envelope_workspace_mismatch'
  | 'envelope_not_a_child'
  | 'tool_not_in_profile'
  /** Endpoint guard and connection test (`endpoint_guard.rs`, `provider_handlers.rs`). */
  | 'endpoint_unresolvable'
  | 'endpoint_redirects_not_allowed'
  | 'credential_test_requires_saved_instance'
  /** 409 on resuming a session opened on the agent engine once it is switched off. */
  | 'engine_unavailable'
  /** 409: nothing names a provider, Claude Code's CLI is absent, several instances can answer (`candidates`). */
  | 'provider_not_chosen'
  /** 409: a message sent to the read-only mirror of a Claude Code sub-agent (P18c). */
  | 'mirror_read_only'
  /** 400 of the routing settings routes (`routing_handlers.rs`, see `types/routing.ts`). */
  | RoutingErrorCode

export const PROVIDER_ERROR_CODES: readonly ProviderErrorCode[] = [
  'no_provider',
  'endpoint_not_allowed',
  'instance_not_found',
  'provider_conflict',
  'cli_not_found',
  'auth_required',
  'credentials_locked',
  'unauthorized',
  'endpoint_unreachable',
  'model_no_tools',
  'context_too_small',
  'rate_limited',
  'overloaded',
  'timeout',
  'process_exited',
  'protocol',
  'unsupported',
  'turn_in_progress',
  'invalid_request',
  'closed',
  'provider_error',
  'provider_unknown',
  'provider_unavailable',
  'security_gate_closed',
  'origin_mismatch',
  'endpoint_invalid_url',
  'endpoint_scheme_not_allowed',
  'endpoint_http_outside_loopback',
  'endpoint_credentials_in_url',
  'endpoint_host_missing',
  'endpoint_private_address',
  'envelope_unbound_token',
  'envelope_parent_not_found',
  'envelope_depth_exceeded',
  'envelope_too_many_children',
  'envelope_cwd_outside_parent',
  'envelope_add_dir_outside_parent',
  'envelope_project_mismatch',
  'envelope_workspace_mismatch',
  'envelope_not_a_child',
  'tool_not_in_profile',
  'endpoint_unresolvable',
  'endpoint_redirects_not_allowed',
  'credential_test_requires_saved_instance',
  'engine_unavailable',
  'provider_not_chosen',
  'mirror_read_only',
  ...ROUTING_ERROR_CODES,
]

/** A model the conversation can open on without the locked vault. */
export interface ProviderFallback {
  provider_id: ProviderId
  model: string
}

/** The `fallbacks` of an error body: well-formed entries only. */
function readFallbacks(v: unknown): ProviderFallback[] | undefined {
  if (!Array.isArray(v)) return undefined
  const out = v.flatMap((f): ProviderFallback[] =>
    typeof f === 'object' && f !== null &&
    typeof (f as Record<string, unknown>).provider_id === 'string' &&
    typeof (f as Record<string, unknown>).model === 'string'
      ? [{ provider_id: (f as Record<string, string>).provider_id, model: (f as Record<string, string>).model }]
      : [],
  )
  return out
}

/**
 * Which consent an `endpoint_not_allowed` misses (backend #722):
 * - `project`: the project's (`PUT /api/projects/{slug}/llm-consents/{id}`), any signed-in person;
 * - `no_project`: the one of the chats outside any project (`PUT /api/chat/llm-consents/{id}`), root only.
 * Absent = the endpoint guard refused the URL itself: no consent would help.
 */
export type ConsentScope = 'project' | 'no_project'

function readConsentScope(v: unknown): ConsentScope | undefined {
  return v === 'project' || v === 'no_project' ? v : undefined
}

/** The `candidates` of a `provider_not_chosen`: instance ids only. */
function readCandidates(v: unknown): ProviderId[] | undefined {
  if (!Array.isArray(v)) return undefined
  return v.filter((c): c is string => typeof c === 'string' && c !== '')
}

/** A provider error as the interface handles it. Never carries a credential. */
export interface ProviderErrorInfo {
  code: ProviderErrorCode
  /** Human sentence from the server (already redacted). */
  message: string
  provider_id?: ProviderId
  /** `auth_required`: the command the user must run in a terminal. */
  login_hint?: string
  /** `rate_limited`: milliseconds to wait. */
  retry_after_ms?: number
  /** Redacted technical detail (`endpoint_unreachable`, `protocol`, `invalid_request`). */
  detail?: string
  /** `cli_not_found`: the program that is missing. */
  program?: string
  /** `context_too_small`: tokens needed / available. */
  needed?: number
  available?: number
  /** `unsupported`: which capability. */
  capability?: string
  retryable?: boolean
  /** `endpoint_not_allowed`: where the project's content would go. */
  origin?: string
  project_slug?: string
  model?: string
  /** `credentials_locked` on an Auto opening: models that need no vault, best first (present, maybe empty, only then). */
  fallbacks?: ProviderFallback[]
  /** `endpoint_not_allowed`: the consent that is missing; absent = an endpoint-guard refusal. */
  consent_scope?: ConsentScope
  /** `provider_not_chosen`: the instances that can answer here, to pick one from. */
  candidates?: ProviderId[]
  /** HTTP status the error arrived with, when it came over REST. */
  status?: number
}

/**
 * Read a typed provider error off an already-parsed object (REST body, WS
 * `session_error`, `health.error`). `null` when the object carries no known
 * `code`: a code is never invented. Pure, so both chat reducers can use it.
 */
export function readProviderError(body: unknown, status?: number): ProviderErrorInfo | null {
  if (typeof body !== 'object' || body === null) return null
  const b = body as Record<string, unknown>
  const str = (v: unknown) => (typeof v === 'string' && v !== '' ? v : undefined)
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)
  const known = (v: unknown): v is ProviderErrorCode =>
    typeof v === 'string' && (PROVIDER_ERROR_CODES as readonly string[]).includes(v)
  let code: unknown = b.code ?? b.kind
  let message = str(b.error) ?? str(b.message) ?? ''
  if (!known(code)) {
    // A 403 of the gateway has no `code` field: its body is `{"error": "<code>: <message>"}`.
    const prefixed = /^([a-z_]+):\s*(.*)$/s.exec(message)
    if (prefixed && known(prefixed[1])) {
      code = prefixed[1]
      message = prefixed[2]
    }
  }
  if (!known(code)) return null
  return {
    code,
    message,
    provider_id: str(b.provider_id) ?? str(b.provider),
    // `action` is the backend's name for the command to run (`claude login`…).
    login_hint: str(b.login_hint) ?? str(b.action),
    retry_after_ms: num(b.retry_after_ms) ?? (num(b.retry_after) !== undefined ? num(b.retry_after)! * 1000 : undefined),
    detail: str(b.detail),
    program: str(b.program),
    needed: num(b.needed),
    available: num(b.available),
    capability: str(b.capability),
    retryable: typeof b.retryable === 'boolean' ? b.retryable : undefined,
    origin: str(b.origin),
    project_slug: str(b.project_slug),
    model: str(b.model),
    fallbacks: readFallbacks(b.fallbacks),
    consent_scope: readConsentScope(b.consent_scope),
    candidates: readCandidates(b.candidates),
    status,
  }
}

// ----------------------------------------------------------------------------
// Instances (GET /api/chat/providers)
// ----------------------------------------------------------------------------

export type ProviderHealthStatus = 'healthy' | 'degraded' | 'unhealthy' | 'auth_required' | 'unknown'

export interface ProviderHealth {
  status: ProviderHealthStatus
  /** Set when not healthy. */
  error?: ProviderErrorInfo | null
  /** Version of the CLI / server, when known. */
  version?: string | null
  /** `auth_required`: the command to run. PO never drives a CLI login itself. */
  login_hint?: string | null
  checked_at?: string | null
}

/** A model of an instance, with ITS capabilities (they are per model). */
export interface ProviderModel {
  id: string
  /** Additive SDK catalogue metadata; declarations are not measurements. */
  display_name?: string
  context_window?: ContextWindow | null
  supports_tools?: boolean | null
  supports_images?: boolean | null
  images_source?: ImagesSource
  input_modalities?: string[] | null
  supports_thinking?: boolean | null
  is_default?: boolean
  pricing?: Record<string, unknown> | null
  label?: string
  capabilities?: Partial<ProviderCapabilities>
  /** Logical aliases pointing at this model (`fast`, `default`, …). */
  aliases?: string[]
  /** Effort levels the model accepts: absent = not said, `[]` = it has no such setting. */
  supported_efforts?: EffortLevel[]
  /** The level it uses when none is asked. */
  default_effort?: EffortLevel
}

/** Where a secret lives. The value itself never reaches this app. */
export type CredentialRef = `vault:${string}` | `env:${string}` | 'none'

export interface ProviderInstance {
  id: ProviderId
  kind: ProviderKind
  label: string
  /** The `claude-code` instance cannot be deleted. */
  builtin?: boolean
  preset?: ProviderPreset | null
  /** Origin (scheme://host:port) of the endpoint — what a consent is bound to. */
  origin?: string | null
  base_url?: string | null
  /** Reference only (`vault:<name>`, `env:<VAR>`, `none`). */
  credential_ref?: CredentialRef | null
  cost_source?: CostBasis | null
  health: ProviderHealth
  models: ProviderModel[]
  default_model?: string | null
  /** Instance-level capabilities, used when a model declares none. */
  capabilities?: Partial<ProviderCapabilities>
  /** Whether the project given as `project_slug` may send content to it. Absent = no project asked. */
  allowed_for_project?: boolean | null
  /** The server's default instance (`GET /api/chat/providers`). */
  is_default?: boolean
  /** `claude_code_remote` only: the machine, as stored. The pinned key itself is never listed, only its fingerprint. */
  host?: string | null
  ssh_user?: string | null
  ssh_port?: number | null
  remote_cwd?: string | null
  allow_trust?: boolean | null
  host_key_fingerprint?: string | null
}

/**
 * Which rule picked the default (persisted server-side as `routed_by`).
 * `auto` = the cognitive router chose (see `types/routing.ts`); the decision
 * carries a readable reason. `sole_instance` = nothing configured and Claude Code's CLI
 * absent: the only other instance allowed here opened it. Open-ended: an unknown rule
 * still renders as "default".
 */
export const ROUTED_BY_VALUES = [
  'session',
  'request',
  'task',
  'persona',
  'run',
  'project_rule',
  'global_rule',
  'default',
  'claude_code',
  'sole_instance',
  'fallback',
  'auto',
] as const
export type KnownRoutedBy = (typeof ROUTED_BY_VALUES)[number]
export type RoutedBy = KnownRoutedBy | (string & {})

export function isKnownRoutedBy(value: unknown): value is KnownRoutedBy {
  return typeof value === 'string' && (ROUTED_BY_VALUES as readonly string[]).includes(value)
}

export interface ResolvedDefault {
  provider: ProviderId
  model?: string | null
  alias?: string | null
  routed_by: RoutedBy
}

/** A logical model name → (instance, model). */
export interface ModelAlias {
  alias: string
  provider: ProviderId
  model: string
}

export interface ProvidersResponse {
  /** Server support, not a promise that any particular model accepts a level. */
  conversation_effort?: boolean
  providers: ProviderInstance[]
  /** What a new session gets when nothing is chosen. `null` = no usable provider. */
  default?: ResolvedDefault | null
  aliases?: ModelAlias[]
  /** Routing mode and learning stage in force (absent on a backend without the cognitive router). */
  routing?: RoutingSummary | null
}

/** Human label of a kind — one module for every provider-facing string. */
export const PROVIDER_KIND_LABELS: Readonly<Record<KnownProviderKind, string>> = lazyTexts<KnownProviderKind>({
  claude_code: 'providers.kind.claude_code',
  openai_compatible: 'providers.kind.openai_compatible',
  codex: 'providers.kind.codex',
  acp: 'providers.kind.acp',
  claude_code_remote: 'providers.kind.claude_code_remote',
})

export function providerKindLabel(kind: ProviderKind | null | undefined): string {
  if (!kind) return PROVIDER_KIND_LABELS.claude_code
  const k = snake(kind) ?? ''
  return (PROVIDER_KIND_LABELS as Record<string, string>)[k] ?? String(kind)
}

/** Capabilities of (instance, model): model-level, then instance-level, then the fallback profile. */
export function capabilitiesFor(
  instance: ProviderInstance | null | undefined,
  model: string | null | undefined,
): ProviderCapabilities {
  if (!instance) return normalizeCapabilities(null, CLAUDE_CODE_CAPABILITIES)
  const base = normalizeCapabilities(instance.capabilities, capabilitiesFallback(instance.id, instance.kind))
  const m = model ? instance.models.find((x) => x.id === model) : undefined
  return m?.capabilities ? normalizeCapabilities(m.capabilities, base) : base
}
