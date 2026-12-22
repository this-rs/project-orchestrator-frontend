/**
 * Effort through `useChat`: sent with the creation of a conversation, read from its record,
 * and followed on the stream — live and replayed.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { Provider, createStore } from 'jotai'
import { applySessionEffortAtom, authModeAtom, chatDraftEffortAtom, chatEffortSupportedAtom, chatSessionEffortAtom, chatSessionIdAtom, chatSessionOpenErrorAtom, chatStreamingAtom } from '@/atoms'
import { ApiError } from '@/services/api'
import { historyEventsToMessages } from '@/utils/chatAssembly'
import { EFFORT_BY_AUTO, EFFORT_BY_USER, EFFORT_CLAMPED, EFFORT_UNKNOWN_REASON } from '@/utils/__fixtures__/effortFrames'

const sockets = vi.hoisted(() => [] as { callbacks: { onEvent: (e: Record<string, unknown>) => void } }[])
const getSession = vi.hoisted(() => vi.fn())
vi.mock('@/services', () => {
  class FakeChatWebSocket {
    status = 'disconnected'
    lastEventSeq = 0
    isReplaying = false
    callbacks = {} as never
    constructor() { sockets.push(this as never) }
    setCallbacks(cb: object) { Object.assign(this.callbacks, cb) }
    async connect() {}
    disconnect() {}
    send() { return true }
    sendUserMessage() { return true }
  }
  return {
    ChatWebSocket: FakeChatWebSocket,
    chatApi: {
      createSession: vi.fn(),
      getMessages: vi.fn().mockResolvedValue({ total_count: 0, messages: [] }),
      getBackgroundTasks: vi.fn().mockResolvedValue({ tasks: [] }),
      getSession,
    },
  }
})
vi.mock('@/services/chat', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/services/chat')>()), chatApi: { getSession } }))
const effortRouteExists = vi.hoisted(() => vi.fn())
vi.mock('@/services/effortSupport', () => ({ effortRouteExists }))
vi.mock('@/services/routing', () => ({ routingApi: { get: vi.fn().mockRejectedValue(new Error('none')), getProject: vi.fn() } }))

import { chatApi } from '@/services'
import { useChat } from '../useChat'

const createSession = vi.mocked(chatApi.createSession)

function setup(sessionId: string | null = null) {
  const store = createStore()
  store.set(chatSessionIdAtom, sessionId)
  const wrapper = ({ children }: { children: ReactNode }) => <Provider store={store}>{children}</Provider>
  const rendered = renderHook(() => useChat(), { wrapper })
  const emit = (event: object) => act(() => sockets.at(-1)!.callbacks.onEvent({ ...event }))
  const send = () => act(async () => { await rendered.result.current.sendMessage('hello', { cwd: '/tmp' }) })
  const blocks = () => rendered.result.current.messages.flatMap((m) => m.blocks)
  return { ...rendered, store, emit, send, blocks }
}

beforeEach(() => {
  sockets.length = 0
  createSession.mockReset().mockResolvedValue({ session_id: 'new-1', stream_url: '' })
  effortRouteExists.mockReset().mockResolvedValue(false)
  getSession.mockReset().mockResolvedValue({ cwd: '/tmp' })
})

describe('support', () => {
  it('is known from the route alone, before any model or conversation says anything', async () => {
    effortRouteExists.mockResolvedValue(true)
    const { store } = setup()
    act(() => store.set(authModeAtom, 'none'))
    await waitFor(() => expect(store.get(chatEffortSupportedAtom)).toBe(true))
  })

  it('stays off on a server without the route', async () => {
    const { store } = setup()
    act(() => store.set(authModeAtom, 'none'))
    await waitFor(() => expect(effortRouteExists).toHaveBeenCalled())
    expect(store.get(chatEffortSupportedAtom)).toBe(false)
  })
})

describe('creation', () => {
  it('sends the chosen effort once, and the next conversation starts without it', async () => {
    const { store, send } = setup()
    act(() => store.set(chatDraftEffortAtom, 'auto'))
    await send()
    expect(createSession.mock.calls[0][0]).toMatchObject({ effort: 'auto' })
    expect(store.get(chatDraftEffortAtom)).toBeNull()
    expect(store.get(chatSessionEffortAtom)).toMatchObject({ sessionId: 'new-1', choice: 'auto', applied: null })
  })

  it('sends no field at all when nothing was chosen', async () => {
    const { send } = setup()
    await send()
    expect(createSession.mock.calls[0][0]).not.toHaveProperty('effort')
  })

  it('a refused creation keeps the choice and the text, and says why in words', async () => {
    createSession.mockRejectedValue(new ApiError(400, JSON.stringify({ error: 'raw', code: 'effort_not_supported', supported: ['low'] })))
    const { store, send } = setup()
    act(() => store.set(chatDraftEffortAtom, 'max'))
    await send()
    expect(store.get(chatDraftEffortAtom)).toBe('max')
    expect(store.get(chatSessionOpenErrorAtom)).toMatchObject({ info: null, text: 'hello', message: 'This model does not offer max. Nothing has changed.' })
  })
})

describe('the record of the session', () => {
  it('gives the choice and the level in use when a conversation is opened', async () => {
    getSession.mockResolvedValue({ cwd: '/tmp', effort: 'max', effort_applied: 'high' })
    const { store, result } = setup()
    await act(async () => { await result.current.loadSession('s1') })
    await waitFor(() => expect(store.get(chatSessionEffortAtom)).toMatchObject({ sessionId: 's1', choice: 'max', applied: 'high' }))
  })

  it('a record without the fields does not make the server look like it handles effort', async () => {
    const { store } = setup('s1')
    await waitFor(() => expect(store.get(chatSessionEffortAtom)).not.toBeNull())
    expect(store.get(chatEffortSupportedAtom)).toBe(false)
  })

  it('an answer that left before a change made here does not undo it', async () => {
    let answer!: (s: object) => void
    getSession.mockReturnValue(new Promise((r) => { answer = r }))
    const { store } = setup('s1')
    await waitFor(() => expect(getSession).toHaveBeenCalled())
    act(() => store.set(applySessionEffortAtom, { session: { effort: 'max' }, sessionId: 's1', asked: true }))
    await act(async () => answer({ cwd: '/tmp', effort: 'low' }))
    expect(store.get(chatSessionEffortAtom)?.choice).toBe('max')
  })
})

describe('effort_changed', () => {
  it('adds the same line live, replayed and in reloaded history', async () => {
    const frames = [EFFORT_BY_USER, EFFORT_BY_AUTO, EFFORT_CLAMPED, EFFORT_UNKNOWN_REASON]
    const { result, emit, blocks } = setup('s1')
    await waitFor(() => expect(result.current.isLoadingHistory).toBe(false))
    for (const f of frames) emit(f)
    for (const f of frames) emit({ type: f.type, replaying: true, data: f })
    const shape = (all: { type: string; metadata?: Record<string, unknown> }[]) =>
      all.map(({ type, metadata: m }) => ({ type, effort: m?.effort, requested: m?.requested, source: m?.source, reason: m?.reason }))
    const history = shape(historyEventsToMessages(frames as never[]).flatMap((m) => m.blocks))
    expect(history).toHaveLength(4)
    expect(shape(blocks())).toEqual([...history, ...history])
  })

  it('updates the level in use, never the choice', async () => {
    const { store, emit, result } = setup('s1')
    await waitFor(() => expect(result.current.isLoadingHistory).toBe(false))
    act(() => store.set(applySessionEffortAtom, { session: { effort: 'auto' }, sessionId: 's1' }))
    emit(EFFORT_BY_AUTO)
    expect(store.get(chatSessionEffortAtom)).toMatchObject({ choice: 'auto', applied: 'high' })
  })

  it('an event of the running turn does not confirm a choice made meanwhile; the next turn does', async () => {
    const { store, emit, result } = setup('s1')
    await waitFor(() => expect(result.current.isLoadingHistory).toBe(false))
    act(() => store.set(chatStreamingAtom, true))
    act(() => store.set(applySessionEffortAtom, { session: { effort: 'max', effort_applied: 'medium' }, sessionId: 's1', asked: true }))
    emit(EFFORT_BY_AUTO)
    expect(store.get(chatSessionEffortAtom)).toMatchObject({ choice: 'max', applied: 'high', awaiting: 'next' })
    act(() => store.set(chatStreamingAtom, false))
    act(() => store.set(chatStreamingAtom, true))
    expect(store.get(chatSessionEffortAtom)?.awaiting).toBe('running')
    emit(EFFORT_BY_USER)
    expect(store.get(chatSessionEffortAtom)).toMatchObject({ choice: 'max', applied: 'max', awaiting: null })
  })
})
