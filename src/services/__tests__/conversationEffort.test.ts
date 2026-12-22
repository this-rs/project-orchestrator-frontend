import { beforeEach, describe, expect, it, vi } from 'vitest'

const put = vi.hoisted(() => vi.fn())
vi.mock('../api', async (importOriginal) => {
  const real = await importOriginal<typeof import('../api')>()
  return { ...real, api: { ...real.api, put } }
})
import { ApiError } from '../api'
import { changeConversationEffort, effortRefusal } from '../chat'

const refused = (status: number, body: object) => new ApiError(status, JSON.stringify(body))

describe('changeConversationEffort', () => {
  beforeEach(() => put.mockReset().mockResolvedValue({ id: 's1', effort: 'max' }))

  it('PUTs the choice, and an explicit null to go back to the default', async () => {
    await expect(changeConversationEffort('s1', 'max')).resolves.toEqual({ id: 's1', effort: 'max' })
    await changeConversationEffort('s1', null)
    expect(put.mock.calls).toEqual([
      ['/chat/sessions/s1/effort', { effort: 'max' }],
      ['/chat/sessions/s1/effort', { effort: null }],
    ])
  })
})

describe('effortRefusal', () => {
  it('reads the typed refusal and its levels, and never invents one', () => {
    expect(effortRefusal(refused(400, { error: 'no', code: 'effort_not_supported', supported: ['high', 'low', 'x'] }))).toEqual({ kind: 'not_supported', supported: ['low', 'high'] })
    expect(effortRefusal(refused(400, { error: 'no', code: 'effort_not_supported' }))).toEqual({ kind: 'not_supported', supported: null })
    expect(effortRefusal(refused(400, { error: 'no', code: 'invalid_effort' }))).toEqual({ kind: 'failed' })
    expect(effortRefusal(new ApiError(404, 'gone'))).toEqual({ kind: 'not_found' })
    expect(effortRefusal(new ApiError(403, 'no'))).toEqual({ kind: 'forbidden' })
    expect(effortRefusal(new Error('offline'))).toEqual({ kind: 'failed' })
  })
})
