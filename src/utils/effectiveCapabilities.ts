import type { EffectiveCapabilities, EffectiveCause } from '@/types/chat'

const causes: readonly EffectiveCause[] = ['model_has_it', 'not_routed', 'no_router', 'pool_unbuilt', 'pool_has_it', 'pool_lacks_it', 'pool_unavailable']
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)

/** Unknown/malformed facts never enable attachments; keep every valid rejection code. */
export function normalizeEffectiveCapabilities(value: unknown): EffectiveCapabilities | null {
  if (!object(value) || !object(value.images)) return null
  const image = value.images
  if (typeof image.value !== 'boolean' || (image.source !== 'snapshot' && image.source !== 'routing_pool') || !causes.includes(image.cause as EffectiveCause)) return null
  const via = Array.isArray(image.via) ? image.via.filter((v): v is { provider: string; model: string } => object(v) && typeof v.provider === 'string' && !!v.provider && typeof v.model === 'string' && !!v.model) : []
  // A positive has to name its evidence. False/unknown is never coerced to true.
  if (image.value && !((image.source === 'snapshot' && image.cause === 'model_has_it') || (image.source === 'routing_pool' && image.cause === 'pool_has_it' && via.length > 0))) return null
  if (!image.value && (image.cause === 'model_has_it' || image.cause === 'pool_has_it')) return null
  if (image.unavailable_reasons !== undefined && (!Array.isArray(image.unavailable_reasons) || image.unavailable_reasons.some((r) => typeof r !== 'string'))) return null
  return { images: { value: image.value, source: image.source, cause: image.cause as EffectiveCause, via, ...(Array.isArray(image.unavailable_reasons) ? { unavailable_reasons: image.unavailable_reasons as string[] } : {}) } }
}

/** Inspect declarations only to avoid sending agent/MCP/off requests. The server verifies JWTs. */
export function isHumanPreviewToken(token: string | null, userId: string): boolean {
  try {
    if (!token || token.split('.').length !== 3 || userId === '00000000-0000-0000-0000-000000000000') return false
    const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
    const claims: unknown = JSON.parse(atob(part + '='.repeat((4 - part.length % 4) % 4)))
    return object(claims) && claims.sub === userId && claims.token_type == null && typeof claims.exp === 'number' && claims.exp > Math.floor(Date.now() / 1000)
  } catch { return false }
}
