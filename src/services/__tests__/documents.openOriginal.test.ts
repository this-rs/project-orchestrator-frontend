import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const blob = vi.hoisted(() => vi.fn())
vi.mock('../env', () => ({ isTauri: true, getApiBase: () => '/api', isNativeLocal: () => true }))
vi.mock('../authManager', () => ({ getValidToken: vi.fn(), refreshToken: vi.fn(), forceLogout: vi.fn() }))
vi.mock('../auth', () => ({ getAuthMode: () => 'none', getAuthToken: () => null }))
vi.mock('../api', () => ({ api: { blob }, buildQuery: () => '', ApiError: class extends Error {} }))
vi.mock('../nativeTransport', () => ({ transportFetch: vi.fn() }))

import { documentsApi } from '../documents'

function fakeWindow() {
  return { opener: 'parent', location: { href: '' }, close: vi.fn() }
}

describe('documentsApi.openOriginal over IPC', () => {
  beforeEach(() => { blob.mockReset() })
  afterEach(() => vi.restoreAllMocks())

  it('opens the window inside the click, cuts the opener, then loads the bytes', async () => {
    const win = fakeWindow()
    const open = vi.spyOn(window, 'open').mockReturnValue(win as unknown as Window)
    URL.createObjectURL = vi.fn(() => 'blob:x')
    URL.revokeObjectURL = vi.fn()
    blob.mockResolvedValue(new Blob(['x']))
    const p = documentsApi.openOriginal('d1')
    expect(open).toHaveBeenCalledTimes(1) // synchronous: before the blob is read
    await p
    expect(win.opener).toBeNull()
    expect(win.location.href).toBe('blob:x')
    expect(win.close).not.toHaveBeenCalled()
  })

  it('closes the window and rethrows when the bytes cannot be read', async () => {
    const win = fakeWindow()
    vi.spyOn(window, 'open').mockReturnValue(win as unknown as Window)
    blob.mockRejectedValue(new Error('403'))
    await expect(documentsApi.openOriginal('d1')).rejects.toThrow('403')
    expect(win.close).toHaveBeenCalled()
  })

  it('reports a blocked popup', async () => {
    vi.spyOn(window, 'open').mockReturnValue(null)
    await expect(documentsApi.openOriginal('d1')).rejects.toThrow(/refused/)
    expect(blob).not.toHaveBeenCalled()
  })
})
