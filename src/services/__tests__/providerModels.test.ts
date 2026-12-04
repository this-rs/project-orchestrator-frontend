import { describe, expect, it } from 'vitest'
import { normalizeProviderModel } from '../providers'

const metadata = {
  id: 'vision', display_name: 'Vision model',
  supports_images: true, images_source: 'catalog', input_modalities: ['text', 'image'],
  supports_tools: true, supports_thinking: false, context_window: { value: 32768, source: 'catalog' },
  is_default: true, pricing: { input_per_mtok: 2 },
}

describe('SDK model catalogue metadata', () => {
  it('preserves evidence and maps only known facts into per-model capabilities', () => {
    expect(normalizeProviderModel(metadata)).toEqual({
      ...metadata, label: 'Vision model', capabilities: {
        images: true, images_source: 'catalog', tools: true, thinking: false,
        context_window: metadata.context_window,
      },
    })
  })
  it('does not turn a missing or null vision fact into false', () => {
    for (const supports_images of [undefined, null]) {
      const model = normalizeProviderModel({ id: 'unknown', supports_images, images_source: 'unknown' })
      expect(model?.capabilities?.images).toBeUndefined()
      expect(model?.capabilities?.images_source).toBe('unknown')
    }
  })
  it('keeps explicit refusals distinct from unknown, and accepts old id-only catalogues', () => {
    expect(normalizeProviderModel({ id: 'text', supports_images: false, images_source: 'reported' })?.capabilities)
      .toEqual({ images: false, images_source: 'reported' })
    expect(normalizeProviderModel({ id: 'old' })).toEqual({ id: 'old' })
    expect(normalizeProviderModel('old')).toEqual({ id: 'old' })
    expect(normalizeProviderModel({ id: 4 })).toBeNull()
  })
})
