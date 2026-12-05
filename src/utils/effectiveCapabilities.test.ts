import { describe, expect, it } from 'vitest'
import { isHumanPreviewToken, normalizeEffectiveCapabilities } from './effectiveCapabilities'

describe('strict prospective fact normalization', () => {
  it.each([null, {}, { images: null }, { images: [] }, { images: { value: 'true', source: 'snapshot', cause: 'model_has_it' } }, { images: { value: true, source: 'snapshot', cause: 'pool_unbuilt' } }, { images: { value: true, source: 'routing_pool', cause: 'pool_has_it', via: [] } }, { images: { value: true, source: 'routing_pool', cause: 'future_fact', via: [{ provider: 'p', model: 'm' }] } }, { images: { value: false, source: 'snapshot', cause: 'model_has_it' } }, { images: { value: false, source: 'routing_pool', cause: 'pool_has_it' } }, { images: { value: false, source: 'routing_pool', cause: 'pool_unavailable', unavailable_reasons: [1] } }, { images: { value: false, source: 'future_source', cause: 'pool_unbuilt' } }])('malformed/unknown payload %# does not enable images', (value) => {
    expect(normalizeEffectiveCapabilities(value)).toBeNull()
  })
  it.each(['not_routed', 'no_router', 'pool_unbuilt', 'pool_lacks_it', 'pool_unavailable'])('preserves %s without asserting a positive', (cause) => {
    expect(normalizeEffectiveCapabilities({ images: { value: false, source: 'routing_pool', cause, unavailable_reasons: ['quota_exhausted', 'new_reason'] } })).toEqual({ images: { value: false, source: 'routing_pool', cause, unavailable_reasons: ['quota_exhausted', 'new_reason'], via: [] } })
  })
  it('requires a valid named candidate for a pool positive and keeps only well-formed via entries', () => {
    expect(normalizeEffectiveCapabilities({ images: { value: true, source: 'routing_pool', cause: 'pool_has_it', via: [{ provider: '', model: 'm' }, { provider: 'p', model: 'm' }, null] } })).toEqual({ images: { value: true, source: 'routing_pool', cause: 'pool_has_it', via: [{ provider: 'p', model: 'm' }] } })
  })
  it('accepts a model snapshot positive', () => {
    expect(normalizeEffectiveCapabilities({ images: { value: true, source: 'snapshot', cause: 'model_has_it' } })?.images.value).toBe(true)
  })
})
describe('human bearer declaration gate', () => {
  const t = (claims: unknown) => `x.${btoa(JSON.stringify(claims))}.sig`
  it('requires the current principal, no typed agent/MCP token and a future expiry', () => {
    expect(isHumanPreviewToken(t({ sub: 'p', exp: 4_000_000_000 }), 'p')).toBe(true)
    for (const token of [null, 'bad', 'x.!.x', t(null), t({ sub: 'p', exp: 0 }), t({ sub: 'p', exp: 'future' }), t({ sub: 'other', exp: 4_000_000_000 }), t({ sub: 'p', token_type: 'agent_session', exp: 4_000_000_000 }), t({ sub: 'p', token_type: 'mcp', exp: 4_000_000_000 })]) expect(isHumanPreviewToken(token, 'p')).toBe(false)
    expect(isHumanPreviewToken(t({ sub: '00000000-0000-0000-0000-000000000000', exp: 4_000_000_000 }), '00000000-0000-0000-0000-000000000000')).toBe(false)
  })
})
