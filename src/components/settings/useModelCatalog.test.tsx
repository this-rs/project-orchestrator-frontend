import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { providersApi } from '@/services/providers'
import type { ProviderModel } from '@/types/provider'
import { clearModelCatalogCache, loadModelCatalog, useModelCatalog } from './useModelCatalog'

vi.mock('@/services/providers', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/services/providers')>()),
  providersApi: { models: vi.fn() },
}))

const partial = [{ id: 'codex-default' }]
const complete = [...partial, { id: 'codex-other' }]

function deferred() {
  let resolve!: (models: ProviderModel[]) => void
  let reject!: (error: Error) => void
  const promise = new Promise<ProviderModel[]>((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

describe('saved provider model catalog', () => {
  beforeEach(() => {
    clearModelCatalogCache()
    vi.mocked(providersApi.models).mockReset()
  })
  afterEach(() => vi.restoreAllMocks())

  it('shares an in-flight read and a fresh non-empty catalog between pickers', async () => {
    const pending = deferred()
    vi.mocked(providersApi.models).mockReturnValueOnce(pending.promise)
    const first = loadModelCatalog('codex')
    expect(loadModelCatalog('codex')).toBe(first)
    pending.resolve(complete)
    expect(await first).toEqual(complete)
    expect(await loadModelCatalog('codex')).toEqual(complete)
    expect(providersApi.models).toHaveBeenCalledTimes(1)
  })

  it('re-reads a successful but partial catalog after its 30 second lifetime', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1000)
    vi.mocked(providersApi.models).mockResolvedValueOnce(partial).mockResolvedValueOnce(complete)
    await loadModelCatalog('codex')
    now.mockReturnValue(30_999)
    expect(await loadModelCatalog('codex')).toEqual(partial)
    now.mockReturnValue(31_000)
    expect(await loadModelCatalog('codex')).toEqual(complete)
    expect(providersApi.models).toHaveBeenCalledTimes(2)
  })

  it('does not cache a successful empty catalog', async () => {
    vi.mocked(providersApi.models).mockResolvedValueOnce([]).mockResolvedValueOnce(complete)
    expect(await loadModelCatalog('codex')).toEqual([])
    expect(await loadModelCatalog('codex')).toEqual(complete)
    expect(providersApi.models).toHaveBeenCalledTimes(2)
  })

  it('does not cache a rejected read', async () => {
    vi.mocked(providersApi.models).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(complete)
    await expect(loadModelCatalog('codex')).rejects.toThrow('offline')
    expect(await loadModelCatalog('codex')).toEqual(complete)
  })

  it('a forced refresh wins over an older read that finishes later', async () => {
    const old = deferred()
    vi.mocked(providersApi.models).mockReturnValueOnce(old.promise).mockResolvedValueOnce(complete)
    const first = loadModelCatalog('codex')
    await Promise.resolve()
    expect(await loadModelCatalog('codex', true)).toEqual(complete)
    old.resolve(partial)
    await first
    expect(await loadModelCatalog('codex')).toEqual(complete)
  })

  it('an older read cannot erase the newer in-flight refresh', async () => {
    const old = deferred()
    const fresh = deferred()
    vi.mocked(providersApi.models).mockReturnValueOnce(old.promise).mockReturnValueOnce(fresh.promise)
    const first = loadModelCatalog('codex')
    const refresh = loadModelCatalog('codex', true)
    old.resolve(partial)
    await old.promise
    await Promise.resolve()
    expect(loadModelCatalog('codex')).toBe(refresh)
    fresh.resolve(complete)
    expect(await first).toEqual(complete)
    await refresh
    expect(providersApi.models).toHaveBeenCalledTimes(2)
  })

  it('clearing the cache prevents an old request from repopulating it', async () => {
    const old = deferred()
    vi.mocked(providersApi.models).mockReturnValueOnce(old.promise).mockResolvedValueOnce(complete)
    const first = loadModelCatalog('codex')
    await Promise.resolve()
    clearModelCatalogCache()
    old.resolve(partial)
    await first
    expect(await loadModelCatalog('codex')).toEqual(complete)
  })

  it('ordinary readers join an ongoing forced refresh rather than receiving stale cached data', async () => {
    const fresh = deferred()
    vi.mocked(providersApi.models).mockResolvedValueOnce(partial).mockReturnValueOnce(fresh.promise)
    await loadModelCatalog('codex')
    const refresh = loadModelCatalog('codex', true)
    expect(loadModelCatalog('codex')).toBe(refresh)
    fresh.resolve(complete)
    await refresh
  })

  it('keeps the refreshed hook state when its initial read finishes late', async () => {
    const old = deferred()
    vi.mocked(providersApi.models).mockReturnValueOnce(old.promise).mockResolvedValueOnce(complete)
    const { result } = renderHook(() => useModelCatalog('codex'))
    await waitFor(() => expect(providersApi.models).toHaveBeenCalledTimes(1))
    act(() => result.current.refresh())
    await waitFor(() => expect(result.current.models).toEqual(complete))
    await act(async () => { old.resolve(partial); await old.promise })
    expect(result.current.models).toEqual(complete)
    expect(result.current.error).toBeNull()
  })

  it('gives every reader the newest result, including a second hook sharing the old read', async () => {
    const old = deferred()
    vi.mocked(providersApi.models).mockReturnValueOnce(old.promise).mockResolvedValueOnce(complete)
    const first = renderHook(() => useModelCatalog('codex'))
    const second = renderHook(() => useModelCatalog('codex'))
    await waitFor(() => expect(providersApi.models).toHaveBeenCalledTimes(1))
    act(() => first.result.current.refresh())
    await waitFor(() => expect(first.result.current.models).toEqual(complete))
    await act(async () => { old.resolve(partial); await old.promise })
    await waitFor(() => expect(second.result.current.models).toEqual(complete))
  })

  it('does not deliver an old partial list after the newest refresh returned empty', async () => {
    const old = deferred()
    vi.mocked(providersApi.models).mockReturnValueOnce(old.promise).mockResolvedValueOnce([])
    const first = loadModelCatalog('codex')
    await Promise.resolve()
    expect(await loadModelCatalog('codex', true)).toEqual([])
    old.resolve(partial)
    expect(await first).toEqual([])
  })

  it('does not deliver an old error after a newer refresh succeeded', async () => {
    const old = deferred()
    vi.mocked(providersApi.models).mockReturnValueOnce(old.promise).mockResolvedValueOnce(complete)
    const first = loadModelCatalog('codex')
    await Promise.resolve()
    await loadModelCatalog('codex', true)
    old.reject(new Error('old discovery failed'))
    expect(await first).toEqual(complete)
  })

  it('keeps existing hook models visible when refresh fails', async () => {
    vi.mocked(providersApi.models).mockResolvedValueOnce(partial).mockRejectedValueOnce(new Error('offline'))
    const { result } = renderHook(() => useModelCatalog('codex'))
    await waitFor(() => expect(result.current.models).toEqual(partial))
    act(() => result.current.refresh())
    await waitFor(() => expect(result.current.error).not.toBeNull())
    expect(result.current.models).toEqual(partial)
    expect(result.current.loading).toBe(false)
  })

  it('ignores a previous provider refresh after the hook changes provider', async () => {
    const old = deferred()
    vi.mocked(providersApi.models).mockResolvedValueOnce(partial).mockReturnValueOnce(old.promise).mockResolvedValueOnce([{ id: 'other-provider-model' }])
    const { result, rerender } = renderHook(({ id }) => useModelCatalog(id), { initialProps: { id: 'codex' } })
    await waitFor(() => expect(result.current.models).toEqual(partial))
    act(() => result.current.refresh())
    await waitFor(() => expect(providersApi.models).toHaveBeenCalledTimes(2))
    rerender({ id: 'other-provider' })
    await waitFor(() => expect(result.current.models).toEqual([{ id: 'other-provider-model' }]))
    await act(async () => { old.resolve(complete); await old.promise })
    expect(result.current.models).toEqual([{ id: 'other-provider-model' }])
  })

  it('does not stay loading or start a refresh while disabled', async () => {
    const pending = deferred()
    vi.mocked(providersApi.models).mockReturnValueOnce(pending.promise)
    const { result, rerender } = renderHook(({ enabled }) => useModelCatalog('codex', enabled), { initialProps: { enabled: true } })
    await waitFor(() => expect(providersApi.models).toHaveBeenCalledTimes(1))
    rerender({ enabled: false })
    expect(result.current.loading).toBe(false)
    act(() => result.current.refresh())
    expect(providersApi.models).toHaveBeenCalledTimes(1)
    await act(async () => { pending.resolve(complete); await pending.promise })
    expect(result.current.models).toBeNull()
  })
})
