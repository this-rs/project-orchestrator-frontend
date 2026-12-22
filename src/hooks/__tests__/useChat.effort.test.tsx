/**
 * Effort through `useChat`: sent with the creation of a conversation, read from its record,
 * and followed on the stream — live and replayed.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { Provider, createStore } from 'jotai'
import { applySessionEffortAtom, chatDraftWorkspaceAtom, effortSeenAtom, forgetEffortSupportAtom, providersAtom, chatDraftEffortAtom, chatEffortSupportedAtom, chatSessionEffortAtom, chatSessionIdAtom, chatSessionOpenErrorAtom, chatStreamingAtom } from '@/atoms'
import { normalizeProvidersResponse } from '@/services/providers'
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
  vi.mocked(chatApi.getMessages).mockResolvedValue({ total_count: 0, messages: [] } as never)
  getSession.mockReset().mockResolvedValue({ cwd: '/tmp' })
})

describe('support', () => {
  it('uses the additive providers flag, not a string, without probing a fake session', () => {
    const { store } = setup()
    for (const flag of [undefined, 'true', false, true]) {
      act(() => store.set(providersAtom, normalizeProvidersResponse({ providers: [], conversation_effort: flag })))
      expect(store.get(chatEffortSupportedAtom)).toBe(flag === true)
    }
  })
})

describe('creation', () => {
  it('sends the chosen effort once, and the next conversation starts without it', async () => {
    const { store, send } = setup()
    act(() => store.set(effortSeenAtom, true))
    act(() => store.set(chatDraftEffortAtom, 'auto'))
    await send()
    expect(createSession.mock.calls[0][0]).toMatchObject({ effort: 'auto' })
    expect(store.get(chatDraftEffortAtom)).toBeNull()
    expect(store.get(chatSessionEffortAtom)).toMatchObject({ sessionId: 'new-1', choice: 'auto', applied: null })
  })

  it('keeps drafts separate even if opening another workspace resolves late with the same choice', async () => {
    let finish!: (value: never) => void
    createSession.mockReturnValueOnce(new Promise((resolve) => { finish = resolve }))
    const { store, result } = setup()
    act(() => {
      store.set(effortSeenAtom, true)
      store.set(chatDraftWorkspaceAtom, 'a')
      store.set(chatDraftEffortAtom, 'high')
    })
    let request!: Promise<void>
    act(() => { request = result.current.sendMessage('test', { cwd: '/tmp' }) })
    await waitFor(() => expect(createSession).toHaveBeenCalled())
    act(() => store.set(chatDraftWorkspaceAtom, 'b'))
    expect(store.get(chatDraftEffortAtom)).toBeNull()
    act(() => store.set(chatDraftEffortAtom, 'high'))
    await act(async () => { finish({ session_id: 'a1' } as never); await request })
    expect(store.get(chatDraftEffortAtom)).toBe('high')
    act(() => store.set(chatDraftWorkspaceAtom, 'a'))
    expect(store.get(chatDraftEffortAtom)).toBeNull()
  })

  it('does not send a hidden draft to an old server, and forgets it on account change', async () => {
    const { store, send } = setup()
    act(() => store.set(chatDraftEffortAtom, 'max'))
    await send()
    expect(createSession.mock.calls[0][0]).not.toHaveProperty('effort')
    act(() => {
      store.set(chatDraftEffortAtom, 'high')
      store.set(forgetEffortSupportAtom)
    })
    expect(store.get(chatDraftEffortAtom)).toBeNull()
  })

  it('sends no field at all when nothing was chosen', async () => {
    const { send } = setup()
    await send()
    expect(createSession.mock.calls[0][0]).not.toHaveProperty('effort')
  })

  it('a refused creation keeps the choice and the text, and says why in words', async () => {
    createSession.mockRejectedValue(new ApiError(400, JSON.stringify({ error: 'raw', code: 'effort_not_supported', supported: ['low'] })))
    const { store, send } = setup()
    act(() => store.set(effortSeenAtom, true))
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

  it('a delayed loadSession record cannot undo a new choice or a live confirmation', async () => {
    let answer!: (s: object) => void
    getSession.mockReturnValueOnce(new Promise((r) => { answer = r })).mockReturnValue(new Promise(() => {}))
    const { store, result, emit } = setup()
    await act(async () => { await result.current.loadSession('s1') })
    await waitFor(() => expect(result.current.isLoadingHistory).toBe(false))
    act(() => store.set(applySessionEffortAtom, { session: { effort: 'max' }, sessionId: 's1', asked: true }))
    emit(EFFORT_BY_USER)
    await act(async () => answer({ cwd: '/tmp', effort: 'low', effort_applied: 'low' }))
    expect(store.get(chatSessionEffortAtom)).toMatchObject({ choice: 'max', applied: 'max' })
  })

  it('a first record still provides the choice if a newer confirmation arrived first', async () => {
    let answer!: (s: object) => void
    getSession.mockReturnValueOnce(new Promise((r) => { answer = r })).mockReturnValue(new Promise(() => {}))
    const { store, result, emit } = setup()
    await act(async () => { await result.current.loadSession('s1') })
    await waitFor(() => expect(result.current.isLoadingHistory).toBe(false))
    emit(EFFORT_BY_AUTO)
    await act(async () => answer({ cwd: '/tmp', effort: 'auto', effort_applied: 'medium' }))
    expect(store.get(chatSessionEffortAtom)).toMatchObject({ choice: 'auto', applied: 'high' })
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
    expect(shape(blocks())).toEqual(history)
  })

  it('deduplicates repeated running snapshots against REST but not against a previous turn', async () => {
    const history = [{ type: 'user_message', content: 'first' }, EFFORT_BY_AUTO]
    vi.mocked(chatApi.getMessages).mockResolvedValue({ total_count: history.length, messages: history } as never)
    const { result, emit, blocks } = setup('s1')
    await waitFor(() => expect(result.current.isLoadingHistory).toBe(false))
    const count = () => blocks().filter((b) => b.type === 'effort_changed').length
    expect(count()).toBe(1)
    const snapshot = { ...EFFORT_BY_AUTO, replaying: true, seq: 0 }
    emit(snapshot)
    emit(snapshot)
    expect(count()).toBe(1)
    emit({ type: 'result', duration_ms: 100, session_id: 's1' })
    emit({ type: 'user_message', content: 'second' })
    emit(snapshot)
    expect(count()).toBe(2)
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
