import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { IMAGE_REFUSAL_MESSAGE, IMAGE_REFUSAL_TITLE, NO_MODEL_CONCLUSION } from '@/utils/__fixtures__/imageRefusalFrames'
import { ImageRefusalBlock } from './ImageRefusalBlock'

afterEach(cleanup)

describe('G1 explicit image refusal rendering', () => {
  it.each([
    ['unknown', 'Image support has not been established for this model/provider'],
    ['adapter', 'Image transport is marked unavailable in this Project Orchestrator adapter'],
    ['catalog', 'The cached model catalogue declares image input unavailable for this pair'],
    ['reported', 'The provider declares image input unavailable for this pair'],
    ['configured', 'The instance configuration marks image input unavailable for this pair'],
    ['probed', 'An image probe reports no support for this pair'],
  ] as const)('renders negative %s as its source without granting an action', (source, explanation) => {
    const mounted = render(<ImageRefusalBlock message={IMAGE_REFUSAL_MESSAGE}
      diagnostic={{ evidence: { images: false, images_source: source } }} />)
    const text = mounted.container.textContent ?? ''
    expect(screen.getByRole('alert', { name: IMAGE_REFUSAL_TITLE }).getAttribute('data-error-code')).toBe('images_refused')
    expect(text).toContain(IMAGE_REFUSAL_MESSAGE)
    expect(text).toContain(explanation)
    expect(text).not.toContain('This model does not accept images')
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.queryByRole('link')).toBeNull()
  })

  it('positive reported evidence states the refusal without inventing a model or transport limit', () => {
    const mounted = render(<ImageRefusalBlock message={IMAGE_REFUSAL_MESSAGE}
      diagnostic={{ evidence: { images: true, images_source: 'reported' } }} />)
    const text = mounted.container.textContent ?? ''
    expect(text).toContain(IMAGE_REFUSAL_TITLE)
    expect(text).toContain(NO_MODEL_CONCLUSION)
    expect(text).not.toContain('This model does not accept images')
    expect(text).not.toContain('Image transport is marked unavailable')
  })
})
