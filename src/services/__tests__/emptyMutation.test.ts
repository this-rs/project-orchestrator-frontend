import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('../authManager', () => ({
  getValidToken: () => Promise.resolve('test-token'),
  refreshToken: vi.fn(),
  forceLogout: vi.fn(),
}))
vi.mock('../auth', () => ({ getAuthMode: () => 'none' }))
vi.mock('../env', () => ({ isTauri: false, getApiBase: () => '/api' }))
vi.mock('@/refs/slugRegistry', () => ({ rememberSlugs: vi.fn() }))

import { plansApi } from '../plans'
import { projectsApi } from '../projects'
import { tasksApi } from '../tasks'

const changes: [string, () => Promise<void>][] = [
  ['/plans/p', () => plansApi.update('p', { title: 'After' })],
  ['/plans/p', () => plansApi.updateStatus('p', 'draft')],
  ['/tasks/t', () => tasksApi.update('t', { tags: [] })],
  ['/steps/s', () => tasksApi.updateStep('s', { verification: '' })],
  ['/milestones/m', () => projectsApi.updateMilestone('m', { title: 'After' })],
  ['/releases/r', () => projectsApi.updateRelease('r', { title: 'After' })],
]

describe('PATCH routes implemented by Change or Amend', () => {
  afterEach(() => vi.unstubAllGlobals())

  it.each(changes)('does not manufacture a resource after a 204 on %s', async (path, send) => {
    const fetch = vi.fn().mockResolvedValue(new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetch)
    expect(await send()).toBeUndefined()
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(fetch).toHaveBeenCalledWith('/api' + path, expect.objectContaining({ method: 'PATCH' }))
  })

  it('propagates a rejected change', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response('{"error":"refused"}', { status: 422 }))
    vi.stubGlobal('fetch', fetch)
    await expect(plansApi.update('p', { title: '' })).rejects.toMatchObject({ status: 422 })
    expect(fetch).toHaveBeenCalledTimes(1)
  })
})
