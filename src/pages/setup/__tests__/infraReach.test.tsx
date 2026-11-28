import { describe, it, expect, vi } from 'vitest'
import { render } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { Provider, createStore } from 'jotai'
import { setupConfigAtom, defaultSetupConfig } from '@/atoms/setup'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn().mockResolvedValue(null) }))
vi.mock('@/services/env', () => ({ isTauri: true, fetchSetupStatus: vi.fn().mockResolvedValue(false) }))

import { InfrastructurePage } from '../InfrastructurePage'

function page(over: Record<string, unknown>) {
  const store = createStore()
  store.set(setupConfigAtom, { ...defaultSetupConfig, ...over })
  return render(<Provider store={store}><MemoryRouter><InfrastructurePage /></MemoryRouter></Provider>).container.textContent ?? ''
}

describe('setup: what the web-interface line promises (desktop)', () => {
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
