import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { Provider, createStore } from 'jotai'
import { setupStepAtom } from '@/atoms/setup'

const desktop = vi.hoisted(() => ({ native: false }))
vi.mock('@/services/env', () => ({ isTauri: true, isNativeLocal: () => desktop.native }))
vi.mock('@/components/settings/HttpExposureSection', () => ({
  HttpExposureSection: () => <div>live HTTP control</div>,
}))
vi.mock('@/components/settings/UpdatesSection', () => ({
  UpdatesSection: () => <div>updates section</div>,
}))
vi.mock('@/components/chat/PermissionSettingsPanel', () => ({
  PermissionSettingsPanel: () => <div>permission panel</div>,
}))

import { SettingsPage } from '../SettingsPage'

describe('SettingsPage', () => {
  it('renders the explained Chat & AI section and goes back', () => {
    render(
      <Provider>
        <MemoryRouter initialEntries={['/settings']}>
          <Routes>
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/" element={<p>home</p>} />
          </Routes>
        </MemoryRouter>
      </Provider>,
    )
    expect(screen.getByRole('heading', { level: 1, name: 'Settings' })).toBeTruthy()
    expect(screen.getByRole('region', { name: 'Chat & AI' })).toBeTruthy()
    expect(screen.getByText('permission panel')).toBeTruthy()
    expect(screen.getByRole('region', { name: 'Updates' })).toBeTruthy()
    expect(screen.queryByRole('region', { name: 'HTTP server' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(screen.getByText('home')).toBeTruthy()
  })

  it('does not embed the provider settings: it links to /providers, their only page', () => {
    render(
      <Provider>
        <MemoryRouter initialEntries={['/settings']}>
          <SettingsPage />
        </MemoryRouter>
      </Provider>,
    )
    expect(screen.queryByRole('region', { name: 'Providers' })).toBeNull()
    expect(screen.queryByRole('button', { name: /Add a provider/ })).toBeNull()
    expect(screen.getByRole('link', { name: 'Providers → /providers' }).getAttribute('href')).toBe('/providers')
  })

  it('offers the live HTTP control and opens the separate Infrastructure wizard at its first step', () => {
    desktop.native = true
    const store = createStore()
    store.set(setupStepAtom, 3)
    render(
      <Provider store={store}>
        <MemoryRouter initialEntries={['/settings']}>
          <Routes>
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/setup" element={<p>Infrastructure wizard</p>} />
          </Routes>
        </MemoryRouter>
      </Provider>,
    )
    expect(screen.getByRole('region', { name: 'HTTP server' }).textContent).toContain('live HTTP control')
    const infrastructure = screen.getByRole('link', { name: 'Infrastructure' })
    expect(infrastructure.getAttribute('href')).toBe('/setup?from=tray')
    fireEvent.click(infrastructure)
    expect(screen.getByText('Infrastructure wizard')).toBeTruthy()
    expect(store.get(setupStepAtom)).toBe(0)
  })

})
