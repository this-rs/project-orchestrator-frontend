// ============================================================================
// ENGINE — why a feature is missing from a session, with explicit causes
// ============================================================================
//
// With `CHAT_PROVIDER_PATH=agent` the session runs on the nexus engine. The
// server lists what is missing in `system_init.degraded_features`; the session's
// `capabilities` and their evidence say what the session can do. Those are different stories
// and the interface must not mix them up:
//
// - `harness`  — Project Orchestrator's engine has not ported it yet (message
//   queue, auto-continue, NATS, enrichment, hooks…). Our gap, in progress; not a
//   limit of the model.
// - `installation` — something this server installation lacks and the operator
//   can fix (`nexus_tools`: the `nexus-tools` executable was not found, so a
//   native session has no Bash/Read/Edit/WebFetch). Not a gap in our engine,
//   not a limit of the model: the text says what to install.
// - `model`    — a real limit of the model or provider, as its capabilities
//   declare it (`images: false`…).
// - `unprobed` — not measured yet (`context_window: null`). Unknown is not
//   missing: never read as "no long context". `compaction` listed while the
//   model declares a compaction signal but no window falls here too (backend
//   #725): the native harness compacts against the window, so an unknown window
//   means no automatic compaction — a fact of the model/endpoint, not our gap.
//
// A capability that is present yields nothing at all.

import type { MessageKey } from '@/i18n'
import { HOOK_POINTS, normalizeHookPoints, type HookPoint, type ProviderCapabilities, type ProviderKind } from '@/types/provider'
import type { EffectiveCapability, ImageDiagnostic } from '@/types/chat'

export type DegradationCause = 'harness' | 'installation' | 'model' | 'unprobed' | 'routing'

export interface Degradation {
  /** Feature id (`message_queue`, `images`, `context_window`…). */
  id: string
  cause: DegradationCause
  /** Codes actually received for this image route, never guessed from a generic sentence. */
  unavailable_reasons?: readonly string[]
  /** For `hooks_points`: the points the engine applies and the ones it does not, as
   *  technical identifiers (the sentence around them is translated). */
  points?: { served: string; missing: string }
}

/** Capabilities as the last `system_init` declared them (raw: any key may be absent). */
export type DeclaredCapabilities = Partial<Record<keyof ProviderCapabilities, unknown>>

/** Features the engine itself carries (or not yet): never a limit of the model. */
export const HARNESS_FEATURES: readonly string[] = ['message_queue', 'auto_continue', 'nats', 'enrichment', 'hooks', 'hooks_fallback', 'retry']

/**
 * Features missing because of the server installation, not of the engine or the
 * model (backend #637: `nexus_tools` is declared only when the executable is
 * really missing or not runnable). `resume_after_restart`: the transcript
 * directory lies inside a git work tree (a versioned HOME), so the conversation is kept in
 * memory and does not resume after a server restart (backend CTX6 follow-up).
 */
export const INSTALLATION_FEATURES: readonly string[] = ['nexus_tools', 'resume_after_restart']

/**
 * Degraded ids that the backend derives from a capability of the session. When
 * that capability is declared present, the engine is the one missing it.
 */
const CAPABILITY_OF: Readonly<Record<string, keyof ProviderCapabilities>> = {
  images: 'images',
  tools: 'tools',
  compaction: 'compaction_signal',
  project_orchestrator_tools: 'per_session_mcp',
}

export const CAUSE_ORDER: readonly DegradationCause[] = ['installation', 'harness', 'routing', 'model', 'unprobed']

/**
 * Routing facts are kept distinct: known vision refusals, an unbuilt pool, or
 * candidates excluded by other constraints. Unavailability is not a vision refusal.
 */
/** The per-point hook line: what the engine applies and what it does not. */
export const HOOK_POINTS_ENTRY = 'hooks_points'

export const ROUTING_IMAGES = 'routing_images'
export const IMAGES_POOL_UNBUILT = 'images_pool_unbuilt'

/** Why images are unavailable. Shared by the banner and composer; never enables the gate. */
export type ImagesCause = 'model' | 'harness' | 'unprobed' | 'routing' | 'routing_unprobed' | 'routing_unavailable'

export const IMAGES_ADAPTER = 'images_adapter'
export const IMAGES_UNPROBED = 'images_unprobed'
export const IMAGES_POOL_UNAVAILABLE = 'images_pool_unavailable'

/** The effective image fact, as far as the diagnostics need it. */
export interface EffectiveImagesFact {
  images: Pick<EffectiveCapability, 'value' | 'source' | 'cause'>
}

/**
 * A capability is operational; its source says who established it. A negative bool alone
 * is NOT proof that the model refuses images. Older Codex/ACP adapters did hard-code it,
 * so retain that legacy explanation only when no source was sent. New adapters are read
 * solely from their evidence, not from their kind.
 */
export function imagesLimitation(
  declared: DeclaredCapabilities | null | undefined,
  effective?: EffectiveImagesFact | null,
  kind?: ProviderKind | null,
  engineMissing = false,
): ImagesCause | null {
  const images = effective?.images
  // Routing only widens the session's capability; a negative pool never overrides a yes.
  if (declared?.images === true && !engineMissing) return null
  if (images?.source === 'routing_pool' && images.value) return null
  if (declared?.images !== false && !engineMissing) return null
  if (declared?.images === true) return 'harness'
  const source = declared?.images_source
  if (source === 'adapter' || (source === undefined && (kind === 'codex' || kind === 'acp'))) return 'harness'
  if (images?.cause === 'pool_unavailable') return 'routing_unavailable'
  if (images?.cause === 'pool_unbuilt') return 'routing_unprobed'
  if (!['catalog', 'reported', 'configured', 'probed'].includes(String(source))) return 'unprobed'
  if (images?.source === 'routing_pool' && images.cause === 'pool_lacks_it') return 'routing'
  return 'model'
}

const IMAGES_DEGRADATIONS: Readonly<Record<ImagesCause, Degradation>> = {
  model: { id: 'images', cause: 'model' },
  harness: { id: IMAGES_ADAPTER, cause: 'harness' },
  unprobed: { id: IMAGES_UNPROBED, cause: 'unprobed' },
  routing: { id: ROUTING_IMAGES, cause: 'model' },
  routing_unprobed: { id: IMAGES_POOL_UNBUILT, cause: 'unprobed' },
  routing_unavailable: { id: IMAGES_POOL_UNAVAILABLE, cause: 'routing' },
}
const IMAGE_IDS = ['images', ...Object.values(IMAGES_DEGRADATIONS).map(({ id }) => id)]

/** Classifies the same image fact for the banner that the composer reads. */
export function withEffectiveImages(
  degraded: readonly string[],
  declared: DeclaredCapabilities | null | undefined,
  effective: EffectiveImagesFact | null | undefined,
  kind?: ProviderKind | null,
): { degraded: readonly string[]; declared: DeclaredCapabilities | null | undefined } {
  if (!degraded.includes('images') && declared?.images !== false) return { degraded, declared }
  const reason = imagesLimitation(declared, effective, kind, degraded.includes('images'))
  const id = reason ? IMAGES_DEGRADATIONS[reason].id : null
  if (id === 'images') return { degraded, declared }
  const rest = degraded.filter((feature) => !IMAGE_IDS.includes(feature))
  // Evidence reclassifies an existing banner; declared limits alone must not open one.
  return { degraded: id && degraded.length > 0 ? [...rest, id] : rest, declared: { ...(declared ?? {}), images: true } }
}

/** A positive context window size is declared. */
function contextWindowKnown(declared: DeclaredCapabilities | null | undefined): boolean {
  const cw = declared?.context_window
  if (cw === null || typeof cw !== 'object') return false
  const value = (cw as { value?: unknown }).value
  return typeof value === 'number' && value > 0
}

/**
 * Fields nexus always serialises in a `Capabilities`: a declaration that carries
 * them all is complete, so an absent `context_window` there means unknown (nexus
 * skips the field when it is `None`).
 */
const ALWAYS_SERIALIZED: readonly (keyof ProviderCapabilities)[] = ['tools', 'images', 'resume', 'per_session_mcp']

/**
 * `context_window` declared unknown: `null`, no positive size, or left out of a
 * complete declaration. Left out of a partial declaration = nothing said.
 */
function contextWindowUnprobed(declared: DeclaredCapabilities | null | undefined): boolean {
  if (!declared) return false
  if (!('context_window' in declared) || declared.context_window === undefined) {
    return ALWAYS_SERIALIZED.every((field) => field in declared)
  }
  return !contextWindowKnown(declared)
}

/**
 * Sorts what a session cannot do by cause. `degraded` is the engine's list,
 * `declared` the capabilities of the same `system_init`.
 */
/**
 * The eight hook points as the raw `system_init` declares them. The three loop points follow
 * `hooks`; the five lifecycle ones come from `hook_points`, absent ⇒ `hooks` (the old global
 * meaning). `null` when the engine declares no `hook_points`: the `hooks`/`hooks_fallback`
 * labels then say everything, and no per-point line is invented.
 */
function declaredHookPoints(declared?: DeclaredCapabilities | null): { served: string; missing: string } | null {
  const np = normalizeHookPoints(declared?.hook_points)
  const loop = declared?.hooks === 'in_protocol'
  const support: Record<HookPoint, boolean> = {
    before_tool: loop,
    after_tool: loop,
    before_compaction: loop,
    // A declared-but-malformed `hook_points` is `false`, never `loop`: only an ABSENT field
    // falls back to the old global meaning.
    session_start: np?.session_start ?? loop,
    user_prompt_submit: np?.user_prompt_submit ?? loop,
    before_stop: np?.before_stop ?? loop,
    before_subagent_stop: np?.before_subagent_stop ?? loop,
    notification: np?.notification ?? loop,
  }
  const served = HOOK_POINTS.filter((point) => support[point])
  const missing = HOOK_POINTS.filter((point) => !support[point])
  // No line when nothing is served (the hooks labels say it) nor when nothing is missing
  // (everything is served: there is no "not ported" to report).
  if (served.length === 0 || missing.length === 0) return null
  return { served: served.join(', '), missing: missing.join(', ') }
}

export function classifyDegradations(
  degraded: readonly string[],
  declared?: DeclaredCapabilities | null,
  kind?: ProviderKind | null,
): Degradation[] {
  const found = new Map<string, DegradationCause>()
  for (const id of degraded) {
    if (id === 'context_window') {
      // Listed by the engine: unprobed unless a size is declared (then nothing is missing).
      if (!contextWindowKnown(declared)) found.set(id, 'unprobed')
      continue
    }
    if (id === 'images') {
      const reason = imagesLimitation(declared, null, kind, true)
      if (reason) {
        const item = IMAGES_DEGRADATIONS[reason]
        found.set(item.id, item.cause)
      }
      continue
    }
    const imageFact = Object.values(IMAGES_DEGRADATIONS).find((item) => item.id === id)
    if (imageFact) {
      found.set(id, imageFact.cause)
      continue
    }
    if (INSTALLATION_FEATURES.includes(id)) {
      // The operator can fix it: say what to install, not "work in progress".
      found.set(id, 'installation')
      continue
    }
    if (id === 'compaction' && declared?.compaction_signal === true && !contextWindowKnown(declared)) {
      // The model signals compaction, but its window is unknown: nothing to compact against.
      found.set(id, 'unprobed')
      continue
    }
    const capability = CAPABILITY_OF[id]
    if (capability) {
      // The model has it, the engine does not carry it: our gap.
      found.set(id, declared?.[capability] === true ? 'harness' : 'model')
      continue
    }
    // Engine features, known or not: an id the engine sends is about the engine.
    found.set(id, 'harness')
  }
  // Real limits the capabilities declare, even if the engine did not list them.
  if (declared?.images === false && !degraded.includes('images')) {
    const reason = imagesLimitation(declared, null, kind)
    if (reason) {
      const item = IMAGES_DEGRADATIONS[reason]
      found.set(item.id, item.cause)
    }
  }
  if (declared?.tools === false && !found.has('tools')) found.set('tools', 'model')
  if (contextWindowUnprobed(declared) && !found.has('context_window')) found.set('context_window', 'unprobed')

  const items: Degradation[] = [...found].map(([id, cause]) => ({ id, cause }))
  // A provider that declares per-point support gets its OWN line, next to `hooks` and
  // `hooks_fallback`: which points it applies, which it does not. Absent ⇒ no line (the old
  // global meaning is already said by those two labels).
  const points = declaredHookPoints(declared)
  if (points) items.push({ id: HOOK_POINTS_ENTRY, cause: 'harness', points })
  return items.sort((a, b) => CAUSE_ORDER.indexOf(a.cause) - CAUSE_ORDER.indexOf(b.cause))
}

/**
 * What the capability banner lists for a session: nothing while the engine names no missing
 * feature (the declared limits alone do not raise the banner), the classified list otherwise.
 */
export function engineGaps(
  degraded: readonly string[],
  declared?: DeclaredCapabilities | null,
  kind?: ProviderKind | null,
  imageDiagnostic?: ImageDiagnostic | null,
): Degradation[] {
  if (degraded.length === 0) return []
  const facts = imageDiagnostic
    ? withEffectiveImages(
        degraded,
        { ...declared, ...imageDiagnostic.evidence },
        imageDiagnostic.effective ? { images: imageDiagnostic.effective } : null,
        kind,
      )
    : { degraded, declared }
  const items = classifyDegradations(facts.degraded, facts.declared, kind)
  const reasons = imageDiagnostic?.effective?.unavailable_reasons
  return reasons?.length
    ? items.map((item) => IMAGE_IDS.includes(item.id) ? { ...item, unavailable_reasons: [...new Set(reasons)] } : item)
    : items
}

const HARNESS_KEYS: Readonly<Record<string, MessageKey>> = {
  hooks: 'session.harness.hooks',
  hooks_fallback: 'session.harness.hooks_fallback',
  [HOOK_POINTS_ENTRY]: 'session.harness.hook_points',
  message_queue: 'session.harness.message_queue',
  auto_continue: 'session.harness.auto_continue',
  retry: 'session.harness.retry',
  compaction: 'session.harness.compaction',
  nats: 'session.harness.nats',
  enrichment: 'session.harness.enrichment',
  images: 'session.harness.images',
  [IMAGES_ADAPTER]: 'session.harness.images_adapter',
  tools: 'session.harness.tools',
  subagents: 'session.harness.subagents',
}

const INSTALLATION_KEYS: Readonly<Record<string, MessageKey>> = {
  nexus_tools: 'session.installation.nexus_tools',
  resume_after_restart: 'session.installation.resume_after_restart',
}

const MODEL_KEYS: Readonly<Record<string, MessageKey>> = {
  images: 'session.model.images',
  tools: 'session.model.tools',
  compaction: 'session.model.compaction',
  project_orchestrator_tools: 'session.model.project_orchestrator_tools',
  [ROUTING_IMAGES]: 'routing.capabilities.banner.poolLacksImages',
}

const UNPROBED_KEYS: Readonly<Record<string, MessageKey>> = {
  [IMAGES_UNPROBED]: 'session.unprobed.images',
  [IMAGES_POOL_UNBUILT]: 'routing.capabilities.banner.imagesPoolUnbuilt',
  context_window: 'session.unprobed.context_window',
  compaction: 'session.unprobed.compaction',
}

/** `brand_new_thing` → `brand new thing`: an unknown id stays visible, never hidden. */
export function humanizeFeature(id: string): string {
  return id.replace(/[_-]+/g, ' ').trim()
}

/** The sentence of one item, as an i18n key and its variables. */
export function degradationMessage(item: Degradation): { key: MessageKey; vars?: Record<string, string> } {
  if (item.cause === 'unprobed') return { key: UNPROBED_KEYS[item.id] ?? 'session.unprobed.context_window' }
  if (item.id === IMAGES_POOL_UNAVAILABLE) return { key: 'session.routing.images_pool_unavailable' }
  if (item.id === HOOK_POINTS_ENTRY) {
    return {
      key: 'session.harness.hook_points',
      vars: { served: item.points?.served ?? '', missing: item.points?.missing ?? '' },
    }
  }
  const keys = item.cause === 'model' ? MODEL_KEYS : item.cause === 'installation' ? INSTALLATION_KEYS : HARNESS_KEYS
  const known = keys[item.id]
  if (known) return { key: known }
  return { key: 'session.harness.unknown', vars: { feature: humanizeFeature(item.id) } }
}

/** Heading and note of each cause. */
export const CAUSE_KEYS: Readonly<Record<DegradationCause, { heading: MessageKey; note: MessageKey }>> = {
  routing: { heading: 'session.degradation.routing.heading', note: 'session.degradation.routing.note' },
  installation: { heading: 'session.degradation.installation.heading', note: 'session.degradation.installation.note' },
  harness: { heading: 'session.degradation.harness.heading', note: 'session.degradation.harness.note' },
  model: { heading: 'session.degradation.model.heading', note: 'session.degradation.model.note' },
  unprobed: { heading: 'session.degradation.unprobed.heading', note: 'session.degradation.unprobed.note' },
}
