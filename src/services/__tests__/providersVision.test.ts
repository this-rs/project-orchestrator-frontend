import { describe, expect, it } from 'vitest'
import { normalizeStoredInstance } from '../providers'

describe('stored native vision declarations', () => {
  it.each([true, false, null])('keeps vision %s and an enabled probe through the real wire normalizer', (vision) => {
    const stored = normalizeStoredInstance({ id: 'native', vision, vision_probe: true }, 'native')
    expect(stored.vision).toBe(vision)
    expect(stored.vision_probe).toBe(true)
  })

  it.each([{}, { vision: 'true', vision_probe: 'true' }, { vision: 1, vision_probe: 1 }])(
    'never turns absent or malformed wire facts into an opt-in', (wire) => {
      const stored = normalizeStoredInstance(wire, 'native')
      expect(stored.vision).toBeNull()
      expect(stored.vision_probe).toBe(false)
    }
  )
})
