import { describe, expect, it, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, fireEvent } from '@testing-library/react'

const ipc = vi.hoisted(() => ({ invoke: vi.fn() }))
vi.mock('@tauri-apps/api/core', () => ({ invoke: ipc.invoke, Channel: class {} }))

import { HttpExposureSection } from './HttpExposureSection'
import { setTransportInfo } from '@/services/nativeTransport'

const base = { enabled: false, bindAddr: '127.0.0.1', port: 6600, listening: false }
const host = (http: Record<string, unknown>) => ({ transport: 'ipc', engine: 'ready', http })

function boot(http = base) {
  setTransportInfo({ mode: 'ipc', engine: 'ready', http: http as typeof base })
}

describe('HttpExposureSection (Settings, IPC host)', () => {
  beforeEach(() => { ipc.invoke.mockReset() })

  it('turns ON: sends enabled+bindAddr, shows the real listening state, refreshes the transport cache', async () => {
    boot()
    const on = { enabled: true, bindAddr: '0.0.0.0', port: 6600, listening: true }
    ipc.invoke.mockImplementation(async (cmd: string) => (cmd === 'set_http_exposure' ? on : host(on)))
    render(<HttpExposureSection />)
    fireEvent.click(screen.getByRole('switch'))
    const addr = screen.getByLabelText(/Listening address/i)
    fireEvent.change(addr, { target: { value: '0.0.0.0' } })
    fireEvent.click(screen.getByRole('button', { name: /save/i }))
    await waitFor(() => expect(ipc.invoke).toHaveBeenCalledWith('set_http_exposure', { enabled: true, bindAddr: '0.0.0.0' }))
    await waitFor(() => expect(screen.getByRole('status').textContent).toMatch(new RegExp('0.0.0.0:6600'.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))))
    expect(ipc.invoke).toHaveBeenCalledWith('po_transport') // cache re-read after the answer
  })

  it('turns OFF', async () => {
    boot({ enabled: true, bindAddr: '127.0.0.1', port: 6600, listening: true })
    ipc.invoke.mockImplementation(async (cmd: string) => (cmd === 'set_http_exposure' ? base : host(base)))
    render(<HttpExposureSection />)
    fireEvent.click(screen.getByRole('switch'))
    fireEvent.click(screen.getByRole('button', { name: /save/i }))
    await waitFor(() => expect(ipc.invoke).toHaveBeenCalledWith('set_http_exposure', { enabled: false, bindAddr: '127.0.0.1' }))
    await waitFor(() => expect(screen.getByRole('status').textContent).toMatch(/no port|off|not/i))
  })

  it('shows a bind error: enabled=true, listening=false, error', async () => {
    boot()
    const bad = { enabled: true, bindAddr: '127.0.0.1', port: 6600, listening: false, error: 'address in use' }
    ipc.invoke.mockImplementation(async (cmd: string) => (cmd === 'set_http_exposure' ? bad : host(bad)))
    render(<HttpExposureSection />)
    fireEvent.click(screen.getByRole('switch'))
    fireEvent.click(screen.getByRole('button', { name: /save/i }))
    await waitFor(() => expect(screen.getByRole('status').textContent).toMatch(new RegExp('address in use'.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))))
  })

  it('shows the host refusal and keeps the form', async () => {
    boot()
    ipc.invoke.mockRejectedValue({ kind: 'config', detail: 'bad address' })
    render(<HttpExposureSection />)
    fireEvent.click(screen.getByRole('switch'))
    fireEvent.click(screen.getByRole('button', { name: /save/i }))
    await waitFor(() => expect(screen.getByRole('alert').textContent).toMatch(new RegExp('config: bad address'.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))))
  })

  it('refuses an invalid address without calling the host', async () => {
    boot()
    render(<HttpExposureSection />)
    fireEvent.click(screen.getByRole('switch'))
    const addr = screen.getByLabelText(/Listening address/i)
    fireEvent.change(addr, { target: { value: 'nope' } })
    expect(screen.getByRole('button', { name: /save/i }).hasAttribute('disabled')).toBe(true)
    expect(ipc.invoke).not.toHaveBeenCalled()
  })

  it('a double click sends ONE call', async () => {
    boot()
    let release!: (v: unknown) => void
    ipc.invoke.mockImplementation((cmd: string) =>
      cmd === 'set_http_exposure' ? new Promise((r) => { release = r }) : Promise.resolve(host(base)))
    render(<HttpExposureSection />)
    fireEvent.click(screen.getByRole('switch'))
    const save = screen.getByRole('button', { name: /save/i })
    fireEvent.click(save); fireEvent.click(save)
    await waitFor(() => expect(ipc.invoke.mock.calls.filter(([c]) => c === 'set_http_exposure')).toHaveLength(1))
    await new Promise((r) => setTimeout(r, 20))
    expect(ipc.invoke.mock.calls.filter(([c]) => c === 'set_http_exposure')).toHaveLength(1)
    release({ ...base, enabled: true, listening: true })
  })

  it('lets the person retry after a bind failure, once the port is free', async () => {
    boot({ enabled: true, bindAddr: '127.0.0.1', port: 6600, listening: false, error: 'address in use' } as typeof base)
    const ok = { enabled: true, bindAddr: '127.0.0.1', port: 6600, listening: true }
    ipc.invoke.mockImplementation(async (cmd: string) => (cmd === 'set_http_exposure' ? ok : host(ok)))
    render(<HttpExposureSection />)
    const save = screen.getByRole('button', { name: /save/i })
    expect(save.hasAttribute('disabled')).toBe(false) // enabled=true, nothing edited, yet retry is possible
    fireEvent.click(save)
    await waitFor(() => expect(ipc.invoke).toHaveBeenCalledWith('set_http_exposure', { enabled: true, bindAddr: '127.0.0.1' }))
    await waitFor(() => expect(screen.getByRole('status').textContent).toMatch(/127\.0\.0\.1:6600/))
    await waitFor(() => expect(screen.getByRole('button', { name: /save/i }).hasAttribute('disabled')).toBe(true))
  })

  it('brackets an IPv6 address in the status line', () => {
    boot({ enabled: true, bindAddr: '::1', port: 6600, listening: true })
    render(<HttpExposureSection />)
    expect(screen.getByRole('status').textContent).toContain('[::1]:6600')
  })
})
