import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { blob, invoke, isNativeLocal } = vi.hoisted(() => ({
  blob: vi.fn(),
  invoke: vi.fn(),
  isNativeLocal: vi.fn(),
}))
vi.mock('../env', () => ({ isTauri: true, getApiBase: () => '/api', isNativeLocal }))
vi.mock('../authManager', () => ({ getValidToken: vi.fn(), refreshToken: vi.fn(), forceLogout: vi.fn() }))
vi.mock('../auth', () => ({ getAuthMode: () => 'none', getAuthToken: () => null }))
vi.mock('../api', () => ({ api: { blob }, buildQuery: () => '', ApiError: class extends Error {} }))
vi.mock('@tauri-apps/api/core', () => ({ invoke }))

import { documentsApi } from '../documents'

describe('documentsApi.openOriginal', () => {
  beforeEach(() => {
    blob.mockReset()
    invoke.mockReset()
    isNativeLocal.mockReturnValue(true)
  })
  afterEach(() => vi.restoreAllMocks())

  it('asks the host to save the bytes even when the WebView denies popups', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    const bytes = Uint8Array.of(0, 127, 255)
    blob.mockResolvedValue(new Blob([bytes]))

    await documentsApi.openOriginal('d1', 'Résumé + plan.pdf')

    expect(open).not.toHaveBeenCalled()
    expect(blob).toHaveBeenCalledWith('/documents/d1/raw')
    expect(invoke).toHaveBeenCalledWith('po_save_original', {
      filename: 'Résumé + plan.pdf',
      bodyBase64: 'AH//',
    })
  })

  it('propagates a denied download before starting the save dialog', async () => {
    blob.mockRejectedValue(new Error('403'))
    await expect(documentsApi.openOriginal('d1', 'plan.pdf')).rejects.toThrow('403')
    expect(invoke).not.toHaveBeenCalled()
  })

  it('opens the HTTP attachment in the browser', async () => {
    isNativeLocal.mockReturnValue(false)
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    await documentsApi.openOriginal('d1', 'plan.pdf')
    expect(open).toHaveBeenCalledWith('/api/documents/d1/raw', '_blank', 'noopener')
    expect(blob).not.toHaveBeenCalled()
    expect(invoke).not.toHaveBeenCalled()
  })
})
