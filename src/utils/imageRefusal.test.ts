import { describe, expect, it } from 'vitest'
import { checkEventFrame } from '@/services/chatContract'
import { IMAGE_SOURCES, imageRefusal } from './__fixtures__/imageRefusalFrames'
import { imageRefusalExplanationKey, imageRefusalMetadata, readImageDiagnostic } from './imageRefusal'

describe('G1 image refusal strict reader and operation semantics', () => {
  it('preserves all six false origins and positive reported without creating routing facts', () => {
    for (const source of IMAGE_SOURCES) {
      expect(readImageDiagnostic({ evidence: { images: false, images_source: source } }))
        .toEqual({ evidence: { images: false, images_source: source } })
    }
    expect(readImageDiagnostic({ evidence: { images: true, images_source: 'reported' } }))
      .toEqual({ evidence: { images: true, images_source: 'reported' } })
  })

  it('missing and future origins become unknown without changing either boolean', () => {
    for (const images of [true, false]) {
      for (const source of [undefined, 'future_source', 'REPORTED', null, 1]) {
        expect(readImageDiagnostic({ evidence: { images, images_source: source } }))
          .toEqual({ evidence: { images, images_source: 'unknown' } })
      }
    }
  })

  it('rejects missing and malformed evidence rather than borrowing a capability profile', () => {
    for (const raw of [undefined, null, [], {}, { evidence: null }, { evidence: [] }]) {
      expect(readImageDiagnostic(raw)).toBeNull()
    }
    for (const images of [undefined, null, 'false', 'true', 0, 1, {}]) {
      expect(readImageDiagnostic({ evidence: { images, images_source: 'reported' } })).toBeNull()
    }
  })

  it('only images_refused Unsupported can carry structured evidence', () => {
    for (const code of ['rate_limited', 'context_too_small', 'cancel_refused', 'mirror_read_only', 'future_code']) {
      expect(imageRefusalMetadata({ ...imageRefusal(false, 'catalog'), code })).toBeNull()
    }
    for (const reason of ['invalid', 'unreadable', 'quota', 'context', 'future_reason', undefined]) {
      const metadata = imageRefusalMetadata({ ...imageRefusal(false, 'catalog'), reason })
      expect(metadata?.code).toBe('images_refused')
      expect(metadata?.image_diagnostic).toBeUndefined()
    }
  })

  it('preserves legacy code reason and finite index without inventing evidence', () => {
    expect(imageRefusalMetadata({ code: 'images_refused', reason: 'future_reason', index: 0 }))
      .toEqual({ code: 'images_refused', reason: 'future_reason', index: 0 })
    expect(imageRefusalMetadata({ code: 'images_refused', reason: 7, index: NaN }))
      .toEqual({ code: 'images_refused' })
  })

  it('does not promote unknown fields or mutate the attempted event', () => {
    const raw = imageRefusal(true, 'reported')
    raw.image_diagnostic = {
      evidence: { images: true, images_source: 'reported', private_detail: 'synthetic-only' },
      effective: { value: false, source: 'future_router', cause: 'quota' },
      future_field: 'not an operational fact',
    }
    const before = JSON.stringify(raw)
    expect(imageRefusalMetadata(raw)).toEqual({
      code: 'images_refused', reason: 'unsupported', index: 0,
      image_diagnostic: { evidence: { images: true, images_source: 'reported' } },
    })
    expect(JSON.stringify(raw)).toBe(before)
  })

  it('a positive fact always explains an operation refusal without model or harness blame', () => {
    for (const source of IMAGE_SOURCES) {
      expect(imageRefusalExplanationKey({ evidence: { images: true, images_source: source } }))
        .toBe('chatA-messages.imageRefusal.noModelConclusion')
    }
  })

  it('negative explanations follow the six evidence sources not a provider kind', () => {
    expect(imageRefusalExplanationKey({ evidence: { images: false } })).toBe('session.unprobed.images')
    const keys = {
      unknown: 'session.unprobed.images',
      adapter: 'chatA-messages.imageRefusal.adapterUnavailable',
      catalog: 'chatA-messages.imageRefusal.catalogUnavailable',
      reported: 'chatA-messages.imageRefusal.reportedUnavailable',
      configured: 'chatA-messages.imageRefusal.configuredUnavailable',
      probed: 'chatA-messages.imageRefusal.probedUnavailable',
    }
    for (const source of IMAGE_SOURCES) {
      expect(imageRefusalExplanationKey({ evidence: { images: false, images_source: source } })).toBe(keys[source])
    }
  })

  it('the additive public wire field remains optional for legacy frames', () => {
    const raw = imageRefusal(true, 'reported')
    expect(checkEventFrame(raw)).toEqual([])
    delete raw.image_diagnostic
    expect(checkEventFrame(raw)).toEqual([])
  })
})
