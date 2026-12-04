import { afterEach, describe, expect, it, vi } from 'vitest'
vi.mock('../authManager', () => ({ getValidToken: vi.fn(), refreshToken: vi.fn(), forceLogout: vi.fn() }))
vi.mock('../auth', () => ({ getAuthMode: () => 'required', getAuthToken: () => 'current-person-token' }))
vi.mock('../env', () => ({ isTauri: true, getApiBase: () => '/api' }))
import { chatApi } from '../chat'
import { getValidToken, refreshToken, forceLogout } from '../authManager'
import { RequestIdentityChangedError } from '../api'

const draft = { provider_id: 'p', model: 'text', explicit_model: false, provider_imposed: false, routing_mode: 'full' as const }
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks() })
describe('read-only human preview request', () => {
  it('sends one POST with the existing bearer and AbortSignal, not a session/probe', async () => {
    const response = { images: { value: false, source: 'routing_pool', cause: 'pool_unavailable', unavailable_reasons: ['quota_exhausted', 'context_too_small', 'not_allowed'] } }
    const fetch = vi.fn().mockResolvedValue(new Response(JSON.stringify(response), { status: 200 }))
    vi.stubGlobal('fetch', fetch)
    const guard = vi.fn(() => true); const controller = new AbortController()
    await expect(chatApi.previewEffectiveCapabilities(draft, guard, controller.signal)).resolves.toMatchObject(response)
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(fetch.mock.calls[0]).toEqual(['/api/chat/effective-capabilities/preview', expect.objectContaining({ method: 'POST', body: JSON.stringify(draft), signal: controller.signal, headers: expect.objectContaining({ Authorization: 'Bearer current-person-token' }) })])
    expect(guard).toHaveBeenCalledWith('current-person-token')
    expect(getValidToken).not.toHaveBeenCalled(); expect(refreshToken).not.toHaveBeenCalled()
  })
  it('refuses before sending when the live identity guard fails', async () => {
    const fetch = vi.fn(); vi.stubGlobal('fetch', fetch)
    await expect(chatApi.previewEffectiveCapabilities(draft, () => false, new AbortController().signal)).rejects.toBeInstanceOf(RequestIdentityChangedError)
    expect(fetch).not.toHaveBeenCalled()
  })
  it.each(['network', '401'])('never retries or refreshes after %s', async (failure) => {
    const fetch = failure === 'network' ? vi.fn().mockRejectedValue(new TypeError('offline')) : vi.fn().mockResolvedValue(new Response('no', { status: 401 }))
    vi.stubGlobal('fetch', fetch)
    await expect(chatApi.previewEffectiveCapabilities(draft, () => true, new AbortController().signal)).rejects.toBeDefined()
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(refreshToken).not.toHaveBeenCalled(); expect(getValidToken).not.toHaveBeenCalled(); expect(forceLogout).not.toHaveBeenCalled()
  })
  it('a malformed success is unknown, never an image capability', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ images: { value: 'true' } }), { status: 200 })))
    await expect(chatApi.previewEffectiveCapabilities(draft, () => true, new AbortController().signal)).resolves.toBeNull()
  })
})
