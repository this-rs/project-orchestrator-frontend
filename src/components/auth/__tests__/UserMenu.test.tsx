/**
 * The user menu is how people reach `/vault` (and the provider form links to
 * it): the entry must exist and lead to that route.
 */
import { describe, it, expect, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { Provider, createStore } from 'jotai'
import { UserMenu } from '../UserMenu'
import { authModeAtom, currentUserAtom } from '@/atoms'
import { settingsReturnUrlAtom, trayNavigationAtom } from '@/atoms/setup'

const desktop = vi.hoisted(() => ({ tauri: true, native: false }))

vi.mock('@/services/env', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/services/env')>()),
  get isTauri() { return desktop.tauri },
  isNativeLocal: () => desktop.native,
}))

describe('UserMenu vault entry', () => {
  vi.stubGlobal('__APP_VERSION__', 'test')
  it('navigates to /vault', () => {
    const store = createStore()
    store.set(currentUserAtom, { id: 'u1', name: 'Ada Lovelace', email: 'ada@example.com' } as never)
    render(
      <Provider store={store}>
        <MemoryRouter initialEntries={['/']}>
          <UserMenu />
          <Routes>
            <Route path="/" element={<p>home</p>} />
            <Route path="/vault" element={<p>vault route</p>} />
          </Routes>
        </MemoryRouter>
      </Provider>,
    )
    fireEvent.click(screen.getByRole('button'))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Vault' }))
    expect(screen.getByText('vault route')).toBeTruthy()
  })
})

describe('UserMenu settings entry', () => {
  vi.stubGlobal('__APP_VERSION__', 'test')
  const returnUrl = '/w/alpha/today?chat=abc#last'

  function renderMenu({ tauri = true, native = false, auth = true } = {}) {
    desktop.tauri = tauri
    desktop.native = native
    const store = createStore()
    store.set(authModeAtom, auth ? 'required' : 'none')
    if (auth) store.set(currentUserAtom, { id: 'u1', name: 'Ada Lovelace', email: 'ada@example.com' })
    render(
      <Provider store={store}>
        <MemoryRouter initialEntries={[returnUrl]}>
          <UserMenu />
          <Routes>
            <Route path="/w/alpha/today" element={<p>today route</p>} />
            <Route path="/settings" element={<p>desktop settings route</p>} />
            <Route path="/setup" element={<p>setup route</p>} />
          </Routes>
        </MemoryRouter>
      </Provider>,
    )
    return store
  }

  it('opens running desktop settings without entering the setup wizard', () => {
    const store = renderMenu({ native: true })
    fireEvent.click(screen.getByRole('button'))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Settings' }))
    expect(screen.getByText('desktop settings route')).toBeTruthy()
    expect(store.get(settingsReturnUrlAtom)).toBe(returnUrl)
    expect(store.get(trayNavigationAtom)).toBe(false)
  })

  it('keeps the reconfigure wizard entry on older desktop hosts', () => {
    const store = renderMenu()
    fireEvent.click(screen.getByRole('button'))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Settings' }))
    expect(screen.getByText('setup route')).toBeTruthy()
    expect(store.get(trayNavigationAtom)).toBe(true)
  })

  it('offers desktop settings without an account menu in no-auth native mode', () => {
    const store = renderMenu({ native: true, auth: false })
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
    expect(screen.getByText('desktop settings route')).toBeTruthy()
    expect(store.get(settingsReturnUrlAtom)).toBe(returnUrl)
  })

  it('does not add desktop settings to a browser session', () => {
    renderMenu({ tauri: false })
    fireEvent.click(screen.getByRole('button'))
    expect(screen.queryByRole('menuitem', { name: 'Settings' })).toBeNull()
  })

  it.each([{ tauri: false }, { tauri: true }])('keeps the no-auth legacy or web account menu hidden (%j)', (mode) => {
    renderMenu({ ...mode, auth: false })
    expect(screen.queryByRole('button')).toBeNull()
  })
})
