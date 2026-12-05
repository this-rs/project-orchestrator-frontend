/** G1 baseline: only existing helpers, raw JSON and named assertion failures. */
import { describe, expect, it } from 'vitest'
import { checkEventFrame } from '@/services/chatContract'
import { historyEventsToMessages } from './chatAssembly'
import {
  IMAGE_REFUSAL_MESSAGE,
  IMAGE_SOURCES,
  LEGACY_ERRORS,
  MALFORMED_DIAGNOSTICS,
  imageRefusal,
} from './__fixtures__/imageRefusalFrames'

function errorBlock(frame: Record<string, unknown>) {
  const blocks = historyEventsToMessages([frame]).flatMap((message) => message.blocks)
  expect(blocks).toHaveLength(1)
  expect(blocks[0].type).toBe('error')
  expect(blocks[0].content).toBe(frame.message)
  return blocks[0]
}

describe('G1 image refusal JSON and persisted history', () => {
  it.each(IMAGE_SOURCES)('history preserves false/%s evidence and the legacy refusal exactly', (source) => {
    const frame = {
      ...imageRefusal(false, source),
      created_at: '2026-12-05T00:00:00.000Z',
      parent_tool_use_id: 'image-attempt-parent',
    }
    const block = errorBlock(frame)
    expect(block.metadata, 'G1_HISTORY_IMAGE_EVIDENCE_MISSING').toEqual({
      code: 'images_refused', reason: 'unsupported', index: 0,
      image_diagnostic: { evidence: { images: false, images_source: source } },
      parent_tool_use_id: 'image-attempt-parent',
      created_at: '2026-12-05T00:00:00.000Z',
    })
  })

  it('history preserves true/reported after Unsupported without rewriting it as false', () => {
    const block = errorBlock(imageRefusal(true, 'reported'))
    expect(block.metadata, 'G1_POSITIVE_IMAGE_EVIDENCE_MISSING').toEqual({
      code: 'images_refused', reason: 'unsupported', index: 0,
      image_diagnostic: { evidence: { images: true, images_source: 'reported' } },
    })
  })

  it.each(['future_source', 'absent_source'])('history treats %s as unknown, not as measured refusal', (source) => {
    const frame = imageRefusal(false, source)
    if (source === 'absent_source') frame.image_diagnostic = { evidence: { images: false } }
    const block = errorBlock(frame)
    expect(block.metadata, 'G1_UNKNOWN_IMAGE_SOURCE_FALLBACK_MISSING').toEqual({
      code: 'images_refused', reason: 'unsupported', index: 0,
      image_diagnostic: { evidence: { images: false, images_source: 'unknown' } },
    })
  })

  it('the public error contract accepts the additive optional diagnostic', () => {
    const frame = imageRefusal(true, 'reported')
    expect(checkEventFrame(frame), 'G1_OPTIONAL_ERROR_FIELD_NOT_TYPED').toEqual([])
    delete frame.image_diagnostic
    expect(checkEventFrame(frame)).toEqual([])
  })

  it('absent, null and malformed diagnostics keep their message and invent no image evidence', () => {
    for (const diagnostic of MALFORMED_DIAGNOSTICS) {
      const frame = imageRefusal(false, 'catalog')
      if (diagnostic === undefined) delete frame.image_diagnostic
      else frame.image_diagnostic = diagnostic
      const block = errorBlock(frame)
      expect(block.content).toBe(IMAGE_REFUSAL_MESSAGE)
      expect(block.metadata?.image_diagnostic).toBeUndefined()
    }
  })

  it('invalid, unreadable, quota, context and future legacy failures do not acquire image evidence', () => {
    for (const frame of LEGACY_ERRORS) {
      const block = errorBlock(frame)
      expect(block.metadata?.image_diagnostic).toBeUndefined()
      expect(block.content).toBe(frame.message)
    }
  })
})
