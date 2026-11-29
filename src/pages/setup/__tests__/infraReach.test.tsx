import { beforeEach, describe, it, expect, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { Provider, createStore } from 'jotai'
import { setupConfigAtom, defaultSetupConfig } from '@/atoms/setup'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn().mockResolvedValue(null) }))
const desktop = vi.hoisted(() => ({ native: true }))
vi.mock('@/services/env', () => ({ isTauri: true, fetchSetupStatus: vi.fn().mockResolvedValue(false) }))
vi.mock('@/services/nativeTransport', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/services/nativeTransport')>()),
  isNativeLocal: () => desktop.native,
}))

import { InfrastructurePage } from '../InfrastructurePage'

function page(over: Record<string, unknown>) {
  const store = createStore()
  store.set(setupConfigAtom, { ...defaultSetupConfig, ...over })
  return render(<Provider store={store}><MemoryRouter><InfrastructurePage /></MemoryRouter></Provider>).container.textContent ?? ''
}

describe('setup: what the web-interface line promises (desktop)', () => {
  beforeEach(() => { desktop.native = true })

  it('legacy shell can serve the web interface and has no native exposure switch', () => {
    desktop.native = false
    const text = page({ httpEnabled: false, serverPort: 7742 })
    expect(text).toContain('http://localhost:7742')
    expect(screen.queryByRole('switch', { name: /Open the HTTP server for other devices/ })).toBeNull()
  })

  it('OFF: promises no address, says the HTTP server is closed', () => {
    const text = page({ httpEnabled: false, publicUrl: 'https://x.example.com' })
    expect(text).toMatch(/HTTP server closed|no browser can open/i)
    expect(text).not.toMatch(/http:\/\/localhost:6600/)
  })
  it('ON with another address: shows that address, not localhost', () => {
    const text = page({ httpEnabled: true, httpBindAddr: '::1' })
    expect(text).toContain('http://[::1]:6600')
    expect(text).not.toContain('http://localhost:6600')
  })
  it('ON on a wildcard: reachable locally as localhost', () => {
    expect(page({ httpEnabled: true, httpBindAddr: '0.0.0.0' })).toContain('http://localhost:6600')
  })
})
