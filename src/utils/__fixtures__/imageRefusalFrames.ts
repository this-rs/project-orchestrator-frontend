/**
 * IMAGES57ff/G1: JSON frames, deliberately NOT typed as the future ChatEvent.
 * They must compile against 675774 before Error.image_diagnostic is introduced.
 * The legacy code/reason/message match backend 4c31's Unsupported(images) wire.
 */
export const IMAGE_REFUSAL_MESSAGE = "Error: Image input is unavailable through this conversation's agent adapter or model: the message was not sent."
export const IMAGE_SOURCES = ['unknown', 'adapter', 'catalog', 'reported', 'configured', 'probed'] as const
export const IMAGE_REFUSAL_TITLE = 'Image request refused for this operation'
export const NO_MODEL_CONCLUSION = 'This refusal does not establish a model image limitation'

/** Parse JSON so these fixtures cannot silently borrow a future production type. */
export function imageRefusal(images: boolean, source: string): Record<string, unknown> {
  return JSON.parse(JSON.stringify({
    type: 'error',
    code: 'images_refused',
    reason: 'unsupported',
    message: IMAGE_REFUSAL_MESSAGE,
    index: 0,
    image_diagnostic: { evidence: { images, images_source: source } },
  })) as Record<string, unknown>
}

export const LEGACY_ERRORS: Record<string, unknown>[] = [
  { type: 'error', code: 'images_refused', reason: 'invalid', message: 'Image media type is invalid' },
  { type: 'error', code: 'images_refused', reason: 'unreadable', message: 'The image could not be read' },
  { type: 'error', code: 'rate_limited', reason: 'quota', message: 'The account quota was reached' },
  { type: 'error', code: 'context_too_small', reason: 'context', message: 'The turn does not fit the context window' },
  { type: 'error', code: 'images_refused', reason: 'future_image_reason', message: 'A future image refusal, unchanged' },
  { type: 'error', message: 'An old untyped failure, unchanged' },
]

export const MALFORMED_DIAGNOSTICS: unknown[] = [
  undefined,
  null,
  {},
  { evidence: null },
  { evidence: { images: 'false', images_source: 'catalog' } },
  { evidence: { images_source: 'reported' } },
]
