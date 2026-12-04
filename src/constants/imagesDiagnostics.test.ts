import { describe, expect, it } from 'vitest'
import { classifyDegradations, engineGaps, imagesLimitation, withEffectiveImages } from './engine'

const knownSources = ['catalog', 'reported', 'configured', 'probed'] as const

describe.each(['codex', 'acp', 'openai_compatible', 'anthropic'] as const)('%s image evidence', (kind) => {
  it.each(knownSources)('%s overrides old kind-based assumptions, not the gate', (images_source) => {
    expect(imagesLimitation({ images: false, images_source }, null, kind)).toBe('model')
    expect(imagesLimitation({ images: true, images_source }, null, kind)).toBeNull()
  })
  it('treats unknown and unrecognised evidence as unprobed', () => {
    for (const images_source of ['unknown', 'future-source', null]) {
      expect(imagesLimitation({ images: false, images_source }, null, kind)).toBe('unprobed')
    }
  })
  it('reports an unbuilt pool as unknown rather than a model limitation', () => {
    const facts = withEffectiveImages(['images'], { images: false, images_source: 'catalog' }, {
      images: { value: false, source: 'snapshot', cause: 'pool_unbuilt' },
    }, kind)
    expect(classifyDegradations(facts.degraded, facts.declared, kind)).toEqual([{ id: 'images_pool_unbuilt', cause: 'unprobed' }])
  })
  it('does not open a banner from image evidence alone when the engine names no gap', () => {
    for (const images_source of ['unknown', 'adapter', ...knownSources] as const) {
      const declared = { images: false, images_source }
      const facts = withEffectiveImages([], declared, null, kind)
      expect(facts.degraded).toEqual([])
      expect(engineGaps(facts.degraded, facts.declared, kind)).toEqual([])
      // Suppressing an unopened banner does not make the composer accept images.
      expect(imagesLimitation(declared, null, kind)).not.toBeNull()
    }
  })
})
