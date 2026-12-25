import { beforeEach, describe, expect, it, vi } from 'vitest'

const rfcApi = vi.hoisted(() => ({ get: vi.fn(), transition: vi.fn().mockResolvedValue({}) }))
vi.mock('../rfcApi', () => ({ rfcApi }))

import { attentionApi } from '../attention'

/** The server refuses `accept` from `proposed`: the way goes through `under_review`. */
describe('deciding on an RFC from Today', () => {
  beforeEach(() => vi.clearAllMocks())

  it.each([
    ['accept', { status: 'proposed' }, ['submit_review', 'accept']],
    ['accept', { status: 'proposed', current_state: 'under_review' }, ['accept']],
    ['accept', { status: 'under_review' }, ['accept']],
    ['reject', { status: 'proposed' }, ['reject']],
  ] as const)('%s one that is %o', async (verdict, rfc, steps) => {
    rfcApi.get.mockResolvedValue(rfc)
    await attentionApi.decide('rfc', 'r1', verdict)
    expect(rfcApi.transition.mock.calls).toEqual(steps.map((step) => ['r1', step]))
  })
})
