import type { MessageKey } from '@/i18n/catalog'
import type { ImageDiagnostic } from '@/types/chat'
import { IMAGES_SOURCES, type ImagesSource } from '@/types/provider'

const object = (raw: unknown): Record<string, unknown> | null =>
  typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? raw as Record<string, unknown> : null

/** Read the attempted pair's evidence, never a fallback profile or a current session.
 * G1 sends evidence only: no routing fact is inferred from this operation's refusal.
 */
export function readImageDiagnostic(raw: unknown): ImageDiagnostic | null {
  const evidence = object(object(raw)?.evidence)
  if (!evidence || typeof evidence.images !== 'boolean') return null
  const source = evidence.images_source
  return {
    evidence: {
      images: evidence.images,
      images_source: typeof source === 'string' && (IMAGES_SOURCES as readonly string[]).includes(source)
        ? source as ImagesSource : 'unknown',
    },
  }
}

export type ImageRefusalMetadata = {
  code: 'images_refused'
  reason?: string
  index?: number
  image_diagnostic?: ImageDiagnostic
}

/** Shared by live and persisted-history reducers. Legacy message text stays on the block.
 * Only Unsupported(images) receives evidence; malformed/old frames keep their fallback.
 */
export function imageRefusalMetadata(raw: unknown): ImageRefusalMetadata | null {
  const event = object(raw)
  if (event?.code !== 'images_refused') return null
  const diagnostic = event.reason === 'unsupported' ? readImageDiagnostic(event.image_diagnostic) : null
  return {
    code: 'images_refused',
    ...(typeof event.reason === 'string' ? { reason: event.reason } : {}),
    ...(typeof event.index === 'number' && Number.isFinite(event.index) ? { index: event.index } : {}),
    ...(diagnostic ? { image_diagnostic: diagnostic } : {}),
  }
}

const NEGATIVE_EXPLANATIONS: Readonly<Record<ImagesSource, MessageKey>> = {
  unknown: 'session.unprobed.images',
  adapter: 'chatA-messages.imageRefusal.adapterUnavailable',
  catalog: 'chatA-messages.imageRefusal.catalogUnavailable',
  reported: 'chatA-messages.imageRefusal.reportedUnavailable',
  configured: 'chatA-messages.imageRefusal.configuredUnavailable',
  probed: 'chatA-messages.imageRefusal.probedUnavailable',
}

/** Unsupported after a positive fact establishes an operation refusal, not model blindness. */
export function imageRefusalExplanationKey(diagnostic: ImageDiagnostic): MessageKey {
  return diagnostic.evidence.images
    ? 'chatA-messages.imageRefusal.noModelConclusion'
    : NEGATIVE_EXPLANATIONS[diagnostic.evidence.images_source ?? 'unknown']
}
