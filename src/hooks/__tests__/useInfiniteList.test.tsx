import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act, waitFor } from '@testing-library/react'
import { useInfiniteList } from '../useInfiniteList'

// A controllable IntersectionObserver: like the real one, it only calls back when told to
// (observe() = a fresh notification with the current state, unobserve() = none).
let callbacks: Array<() => void> = []
class FakeIO {
  private cb: IntersectionObserverCallback
  private nodes = new Set<Element>()
  constructor(cb: IntersectionObserverCallback) {
    this.cb = cb
    callbacks.push(() => {
      if (this.nodes.size) this.cb([{ isIntersecting: true } as IntersectionObserverEntry], this as never)
    })
  }
  observe(n: Element) {
    this.nodes.add(n)
    // The real observer reports the initial state on observe().
    queueMicrotask(() => this.cb([{ isIntersecting: true } as IntersectionObserverEntry], this as never))
  }
  unobserve(n: Element) {
    this.nodes.delete(n)
  }
  disconnect() {
    this.nodes.clear()
  }
}

const page = (offset: number, size: number, total: number) => ({
  items: Array.from({ length: Math.min(size, total - offset) }, (_, i) => ({ id: `n${offset + i}` })),
  total,
  limit: size,
  offset,
})

describe('useInfiniteList', () => {
  beforeEach(() => {
    callbacks = []
    vi.stubGlobal('IntersectionObserver', FakeIO)
  })
  afterEach(() => vi.unstubAllGlobals())

  it('keeps loading while the sentinel stays in view (no scroll event needed)', async () => {
    const fetcher = vi.fn(async ({ limit, offset }: { limit: number; offset: number }) => page(offset, limit, 100))
    const { result } = renderHook(() => useInfiniteList({ fetcher, pageSize: 25 }))
    await waitFor(() => expect(result.current.items.length).toBe(25))
    act(() => result.current.sentinelRef(document.createElement('div')))
    await waitFor(() => expect(result.current.items.length).toBe(100))
    expect(result.current.hasMore).toBe(false)
  })

  it('does not silently end the list when a page fails: it exposes an error and can retry', async () => {
    let fail = true
    const fetcher = vi.fn(async ({ limit, offset }: { limit: number; offset: number }) => {
      if (offset >= 25 && fail) throw new Error('boom')
      return page(offset, limit, 60)
    })
    const { result } = renderHook(() => useInfiniteList({ fetcher, pageSize: 25 }))
    await waitFor(() => expect(result.current.items.length).toBe(25))
    act(() => result.current.sentinelRef(document.createElement('div')))
    await waitFor(() => expect(result.current.error).toBe(true))
    expect(result.current.hasMore).toBe(true)
    expect(result.current.sentinelProps.remaining).toBe(35)

    fail = false
    act(() => result.current.loadMore())
    await waitFor(() => expect(result.current.items.length).toBe(60))
    expect(result.current.error).toBe(false)
  })

  it('a stale request cannot release the current generation loading guard', async () => {
    let finishOld!: (p: ReturnType<typeof page>) => void
    let finishNew!: (p: ReturnType<typeof page>) => void
    const old = new Promise<ReturnType<typeof page>>(resolve => { finishOld = resolve })
    const fresh = new Promise<ReturnType<typeof page>>(resolve => { finishNew = resolve })
    const fetcher = vi.fn(async ({ limit, offset }: {limit: number; offset: number}) => page(offset, limit, 100))
    fetcher.mockResolvedValueOnce(page(0, 25, 100))
      .mockImplementationOnce(() => old)
      .mockImplementationOnce(() => fresh)
    const { result } = renderHook(() => useInfiniteList({ fetcher, pageSize: 25 }))
    await waitFor(() => expect(result.current.items.length).toBe(25))
    act(() => result.current.loadMore())
    act(() => result.current.reset())
    expect(fetcher).toHaveBeenCalledTimes(3)
    await act(async () => { finishOld(page(25, 25, 100)); await old })
    act(() => result.current.loadMore())
    expect(fetcher).toHaveBeenCalledTimes(3)
    await act(async () => { finishNew(page(0, 25, 100)); await fresh })
    expect(result.current.items).toEqual(page(0, 25, 100).items)
  })

})

describe('snapshot windows', () => {
  it('rejects a mixed prefix when revisions change but the count stays equal', async () => {
    let calls = 0
    const fetcher = vi.fn(async ({ offset, limit }: { offset: number; limit: number }) => {
      const revision = ++calls === 1 ? 'a' : 'b'
      return { ...page(offset, limit, 10), revision, items: page(offset, limit, 10).items.map(x => ({ ...x, revision })) }
    })
    const { result } = renderHook(() => useInfiniteList({ fetcher, pageSize: 2, snapshotRefresh: 0 }))
    await waitFor(() => expect(result.current.items.length).toBe(2))
    act(() => result.current.loadMore())
    await waitFor(() => expect(result.current.items.length).toBe(4))
    expect(result.current.items.map(x => x.revision)).toEqual(['b', 'b', 'b', 'b'])
    expect(fetcher.mock.calls.map(([p]) => p.offset)).toEqual([0, 2, 0])
  })

  it('retains the loaded depth across losses, retries 503 and resets only on a scope change', async () => {
    let revision = 'a'
    let failed = false
    const fetcher = vi.fn(async ({ offset, limit }: { offset: number; limit: number }) => {
      if (revision === 'b' && !failed) {
        failed = true
        throw Object.assign(new Error('offline'), { status: 503 })
      }
      const result = page(offset, limit, 160)
      return { ...result, revision, items: result.items.map(x => ({ id: revision + x.id })) }
    })
    const { result, rerender } = renderHook(
      ({ refresh, scope }) => useInfiniteList({ fetcher, pageSize: 75, snapshotRefresh: refresh, filters: { scope } }),
      { initialProps: { refresh: 0, scope: 'alpha' } },
    )
    await waitFor(() => expect(result.current.items.length).toBe(75))
    act(() => result.current.loadMore())
    await waitFor(() => expect(result.current.items.length).toBe(150))
    revision = 'b'
    rerender({ refresh: 1, scope: 'alpha' })
    expect(result.current.items.length).toBe(150)
    await waitFor(() => expect(result.current.items[149]?.id).toBe('bn149'))
    expect(fetcher.mock.calls.map(([p]) => p.offset)).toEqual([0, 75, 0, 0, 100])
    rerender({ refresh: 1, scope: 'beta' })
    expect(result.current.items.length).toBe(0)
    await waitFor(() => expect(result.current.items.length).toBe(75))
  })
})
