import { afterEach, describe, expect, it, vi } from 'vitest'
import { api } from './api'
import { codeApi } from './code'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('codeApi.search', () => {
  it('gives the files that the API found: they are under `hits`', async () => {
    const hit = {
      document: { id: '1', path: '/repo/src/retry.ts', language: 'typescript', symbols: ['retry'] },
      score: 0.87,
    }
    const get = vi.spyOn(api, 'get').mockResolvedValue({
      hits: [hit],
      ranked: { items: [{ ...hit.document, score: 0.87 }], total_candidates: 1, score_range: [0.87, 0.87], natural_clusters: [] },
    })

    expect(await codeApi.search('retry', { workspace_slug: 'ws' })).toEqual([hit])
    expect(get).toHaveBeenCalledWith('/code/search?query=retry&workspace_slug=ws')
  })
})
