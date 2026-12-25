import { describe, expect, it, vi, beforeEach } from 'vitest'

const request = vi.hoisted(() => vi.fn().mockResolvedValue(undefined))
vi.mock('../api', () => ({ api: {}, apiRequest: request, buildQuery: () => '' }))

import { personasApi } from '../personas'

/** `DELETE /api/personas/{persona_id}/{files,functions}` reads what goes in its body: a path has slashes. */
describe('what a persona no longer knows', () => {
  beforeEach(() => request.mockClear())

  it.each([
    ['files', () => personasApi.removeFile('p1', 'src/api/mod.rs'), { file_path: 'src/api/mod.rs' }],
    ['functions', () => personasApi.removeFunction('p1', 'Store::open'), { function_name: 'Store::open' }],
  ])('%s are named in the body', async (kind, remove, body) => {
    await remove()
    expect(request).toHaveBeenCalledWith(`/personas/p1/${kind}`, { method: 'DELETE', body: JSON.stringify(body) })
  })
})
