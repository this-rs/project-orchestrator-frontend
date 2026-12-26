import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

interface Handlers {
  onopen?: () => void
  onmessage?: (e: { data: string }) => void
  onclose?: () => void
}
const opened: { url: string; handlers: Handlers; closed: boolean; sent: string[] }[] = []
/** What a new socket is: a browser's opens later (0), Tauri's is open already (1). */
let state = 1

vi.mock('./auth', () => ({ getAuthMode: () => 'none', fetchWsTicket: async () => null }))
vi.mock('./authManager', () => ({ forceLogout: vi.fn() }))
vi.mock('./env', () => ({ wsUrl: (p: string) => p }))
vi.mock('./wsAdapter', () => ({
  ReadyState: { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 },
  createWebSocket: async (url: string, handlers: Handlers) => {
    const rec = { url, handlers, closed: false, sent: [] as string[] }
    opened.push(rec)
    if (state === 1) handlers.onopen?.()
    return {
      readyState: state,
      send: (said: string) => rec.sent.push(said),
      close: () => {
        rec.closed = true
      },
      onmessage: null,
      onclose: null,
      onerror: null,
    }
  },
}))

import { EventBusClient } from './eventBus'

const settle = async (ms: number) => {
  await vi.advanceTimersByTimeAsync(ms)
  await Promise.resolve()
}

describe('EventBusClient — watched sessions', () => {
  let bus: EventBusClient
  beforeEach(async () => {
    vi.useFakeTimers()
    opened.length = 0
    bus = new EventBusClient()
    await bus.connect()
  })
  afterEach(() => {
    bus.disconnect()
    vi.useRealTimers()
  })

  it('opens without a sessions list when nobody watches', () => {
    expect(opened).toHaveLength(1)
    expect(opened[0].url).toBe('/ws/events?continuity=1')
  })

  it('reopens once with the sorted, URL-encoded list', async () => {
    bus.setSessions('markers', ['s2', 's1'])
    await settle(400)
    expect(opened).toHaveLength(2)
    expect(opened[0].closed).toBe(true)
    expect(opened[1].url).toBe('/ws/events?continuity=1&sessions=s1%2Cs2')
  })

  it('several changes within the settle window share ONE reopening', async () => {
    bus.setSessions('a', ['s1'])
    await settle(100)
    bus.setSessions('b', ['s2'])
    await settle(100)
    bus.setSessions('a', ['s1', 's3'])
    await settle(400)
    expect(opened).toHaveLength(2)
    expect(opened[1].url).toBe('/ws/events?continuity=1&sessions=s1%2Cs2%2Cs3')
  })

  it('an unchanged list reopens nothing', async () => {
    bus.setSessions('a', ['s1'])
    await settle(400)
    bus.setSessions('a', ['s1'])
    await settle(400)
    expect(opened).toHaveLength(2)
  })

  it('one caller clearing its list does not erase another caller’s', async () => {
    bus.setSessions('a', ['s1'])
    bus.setSessions('b', ['s2'])
    await settle(400)
    bus.setSessions('a', [])
    await settle(400)
    expect(opened[opened.length - 1].url).toBe('/ws/events?continuity=1&sessions=s2')
  })

  it('stops watching when every caller is gone', async () => {
    bus.setSessions('a', ['s1'])
    await settle(400)
    bus.setSessions('a', [])
    await settle(400)
    expect(opened[opened.length - 1].url).toBe('/ws/events?continuity=1')
  })

  it('never asks for more sessions than the backend accepts', async () => {
    bus.setSessions('a', Array.from({ length: 80 }, (_, i) => `s${String(i).padStart(3, '0')}`))
    await settle(400)
    const list = decodeURIComponent(opened[1].url.split('sessions=')[1]).split(',')
    expect(list).toHaveLength(64)
  })

  it('hands a watched session’s chat frame to its listeners', async () => {
    const seen: [string, unknown][] = []
    bus.onChatFrame((sid, ev) => seen.push([sid, ev]))
    const h = opened[0].handlers
    h.onmessage?.({ data: JSON.stringify({ type: 'auth_ok' }) })
    h.onmessage?.({ data: JSON.stringify({ kind: 'chat', session_id: 's1', event: { type: 'tool_use', tool: 'Read' } }) })
    expect(seen).toEqual([['s1', { type: 'tool_use', tool: 'Read' }]])
  })

  it('repeated missed frames are not CRUD and do not close or replace the socket', () => {
    const crud = vi.fn()
    const missed = vi.fn()
    bus.on(crud)
    const off = bus.onMissed(missed)
    const h = opened[0].handlers
    h.onmessage?.({ data: JSON.stringify({ type: 'auth_ok' }) })
    for (const count of [476, 12, 801]) {
      h.onmessage?.({ data: JSON.stringify({ kind: 'missed', count }) })
    }
    expect(missed.mock.calls).toEqual([[476], [12], [801]])
    expect(crud).not.toHaveBeenCalled()
    expect(bus.status).toBe('connected')
    expect(opened).toHaveLength(1)
    off()
    h.onmessage?.({ data: JSON.stringify({ kind: 'missed', count: 99 }) })
    expect(missed).toHaveBeenCalledTimes(3)
    h.onmessage?.({ data: JSON.stringify({ entity_type: 'note', entity_id: 'n', action: 'deleted' }) })
    expect(crud).toHaveBeenCalledTimes(1)
  })

  it('detects silent losses at the next CRUD or at the next checkpoint', () => {
    const crud = vi.fn()
    const missed = vi.fn()
    bus.on(crud)
    bus.onMissed(missed)
    const send = (data: object) => opened[0].handlers.onmessage?.({ data: JSON.stringify(data) })
    send({ type: 'auth_ok' })
    const note = { entity_type: 'note', entity_id: 'n', action: 'updated' }
    send({ ...note, stream_seq: '1' })
    send({ ...note, stream_seq: '3' })
    send({ ...note, stream_seq: '3' })
    send({ kind: 'checkpoint', stream_seq: '3' })
    send({ kind: 'checkpoint', stream_seq: '5' })
    send({ kind: 'checkpoint', stream_seq: '5' })
    send({ kind: 'missed', stream_seq: '6', count: 476 })
    send({ ...note, stream_seq: '7' })
    expect(missed.mock.calls).toEqual([[1], [2], [476]])
    expect(crud.mock.calls.map(([e]) => e.stream_seq)).toEqual(['1', '3', '7'])
  })

  it('a chat frame without a session or event is ignored, and is not a CRUD event', () => {
    const crud = vi.fn()
    const chat = vi.fn()
    bus.on(crud)
    bus.onChatFrame(chat)
    const h = opened[0].handlers
    h.onmessage?.({ data: JSON.stringify({ type: 'auth_ok' }) })
    h.onmessage?.({ data: JSON.stringify({ kind: 'chat', event: { type: 'x' } }) })
    h.onmessage?.({ data: JSON.stringify({ kind: 'chat', session_id: 's1' }) })
    expect(chat).not.toHaveBeenCalled()
    expect(crud).not.toHaveBeenCalled()
  })
})

describe('EventBusClient — opening', () => {
  let bus: EventBusClient
  beforeEach(() => {
    opened.length = 0
    bus = new EventBusClient()
  })
  afterEach(() => {
    bus.disconnect()
    state = 1
  })

  it('opens one socket for all those who ask while it opens', async () => {
    await Promise.all([bus.connect(), bus.connect(), bus.connect()])
    expect(opened).toHaveLength(1)
  })

  it.each([
    ['a browser', 0],
    ['Tauri', 1],
  ])('says "ready" once, in %s: the server waits for it', async (_where, first) => {
    state = first
    await bus.connect()
    if (first === 0) opened[0].handlers.onopen?.()
    expect(opened[0].sent).toEqual(['"ready"'])
  })

  it('a disconnection that comes while it opens leaves no socket behind', async () => {
    const connecting = bus.connect()
    bus.disconnect()
    await connecting
    expect(opened.every((it) => it.closed)).toBe(true)
  })
})
