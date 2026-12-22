/**
 * How hard a model thinks before it answers ("effort"), as the server names it. All the
 * wire fields are additive: a server that predates them simply does not send any.
 */
export const EFFORT_LEVELS = ['low', 'medium', 'high', 'xhigh', 'max'] as const
export type EffortLevel = (typeof EFFORT_LEVELS)[number]

/** What a person may choose. `null` (or absent) = nothing chosen: the model's own default. */
export type EffortChoice = 'auto' | EffortLevel

/**
 * `effort_changed` on the chat stream, persisted and replayed like `model_changed`: the level
 * in use changed, or it is not the one asked for. Not in the vendored contract copy yet, hence
 * outside `ChatEvent`: when `server-events.json` carries it, the contract test asks for the move.
 */
export interface EffortChangedEvent {
  type: 'effort_changed'
  /** The level the engine uses now; `null` = not known. */
  effort: EffortLevel | null
  requested: EffortLevel | null
  source: 'user' | 'auto' | 'default'
  /** Stable code, translated here; an unknown one is not shown. */
  reason: string | null
}

export const EFFORT_SOURCES = ['user', 'auto', 'default'] as const
export const EFFORT_REASONS = ['segment_simple', 'segment_ordinary', 'segment_complex', 'stalled_turn', 'not_supported'] as const

const oneOf = <T extends string>(values: readonly T[], v: unknown): T | null => (values.includes(v as T) ? (v as T) : null)

export const readEffortLevel = (v: unknown): EffortLevel | null => oneOf(EFFORT_LEVELS, v)
export const readEffortChoice = (v: unknown): EffortChoice | null => (v === 'auto' ? 'auto' : readEffortLevel(v))

/** What a model says about effort. `supported` undefined = it says nothing, `[]` = it has no such setting. */
export interface ModelEfforts {
  supported?: EffortLevel[]
  default?: EffortLevel
}

/**
 * Reads it from a model entry. The Claude catalog (`GET /chat/models`) is camelCase where the
 * provider lists are snake_case: both spellings are read.
 */
export function readModelEfforts(model: object | null | undefined): ModelEfforts {
  const m = (model ?? {}) as Record<string, unknown>
  const listed = m.supported_efforts ?? m.supportedEfforts
  const byDefault = readEffortLevel(m.default_effort ?? m.defaultEffort)
  return {
    ...(Array.isArray(listed) ? { supported: EFFORT_LEVELS.filter((l) => listed.includes(l)) } : {}),
    ...(byDefault ? { default: byDefault } : {}),
  }
}

/** The metadata of the thread's block, from a live or a stored event. Junk reads as "not said". */
export function readEffortChanged(raw: object) {
  const e = raw as Record<string, unknown>
  return {
    effort: readEffortLevel(e.effort),
    requested: readEffortLevel(e.requested),
    source: oneOf(EFFORT_SOURCES, e.source),
    reason: oneOf(EFFORT_REASONS, e.reason),
  }
}
