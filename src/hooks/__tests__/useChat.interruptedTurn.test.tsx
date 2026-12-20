/**
 * A turn the user stopped: the Claude Code CLI ends it with
 * `error_during_execution`, an empty text and `stop_reason: "interrupted"` on
 * the live stream, while the stored copy says `subtype: "interrupted"` (backend
 * #715). Neither view may show an empty error block, and a real execution error
 * still shows one.
 *
 * Run with: npx vitest run src/hooks/__tests__/useChat.interruptedTurn.test.tsx
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act, waitFor } from '@testing-library/react'
import { StrictMode, type ReactNode } from 'react'
import { Provider, createStore } from 'jotai'
import { chatSessionIdAtom } from '@/atoms'
import { historyEventsToMessages } from '@/utils/chatAssembly'

vi.mock('@/services', () => {
  type Callbacks = {
    onEvent?: (event: Record<string, unknown>) => void
    onStatusChange?: (status: string) => void
    onReplayComplete?: () => void
    onResync?: () => void
  }
  class FakeChatWebSocket {
    static instances: FakeChatWebSocket[] = []
    sessionId: string | null = null
    status = 'disconnected'
    lastEventSeq = 0
    isReplaying = false
    callbacks: Callbacks = {}
    constructor() {
      FakeChatWebSocket.instances.push(this)
    }
    setCallbacks(cb: Callbacks) {
      Object.assign(this.callbacks, cb)
    }
    async connect(sessionId: string) {
      this.sessionId = sessionId
      this.status = 'connected'
    }
    disconnect() {
      this.sessionId = null
      this.status = 'disconnected'
    }
    send() {
      return true
    }
    sendUserMessage() {
      return true
    }
    sendQueueOp() {
      return true
    }
    sendInterrupt() {
      return true
    }
    sendPermissionResponse() {
      return true
    }
    sendInputResponse() {
      return true
    }
    sentModes: string[] = []
    sendSetPermissionMode(mode: string) {
      this.sentModes.push(mode)
      return true
    }
    sendSetModel() {
      return true
    }
  }
  return {
    ChatWebSocket: FakeChatWebSocket,
    chatApi: {
      getMessages: vi.fn().mockResolvedValue({ total_count: 0, messages: [] }),
      getBackgroundTasks: vi.fn().mockResolvedValue({ tasks: [] }),
      getSession: vi.fn().mockResolvedValue({ cwd: '/tmp', model: 'claude-sonnet-4-5' }),
    },
  }
})

import { ChatWebSocket, chatApi } from '@/services'
import { useChat } from '../useChat'

type FakeWs = { callbacks: { onEvent: (event: Record<string, unknown>) => void } }
const FakeWS = ChatWebSocket as unknown as { instances: FakeWs[] }

async function setup(sessionId: string | null = 'sess-1', opts: { strict?: boolean } = {}) {
  const store = createStore()
  if (sessionId) store.set(chatSessionIdAtom, sessionId)
  // StrictMode is a guard only: under React 19 it does not replay these updaters
  // in a way a test can observe. The purity of the timing updaters is proven by
  // the `placeTimings` tests (same result twice, and after the holder is emptied).
  const wrapper = ({ children }: { children: ReactNode }) =>
    opts.strict ? <StrictMode><Provider store={store}>{children}</Provider></StrictMode> : <Provider store={store}>{children}</Provider>
  const rendered = renderHook(() => useChat(), { wrapper })
  if (sessionId) {
    await waitFor(() => {
      expect(FakeWS.instances.length).toBeGreaterThan(0)
      expect(chatApi.getMessages).toHaveBeenCalled()
      expect(rendered.result.current.isLoadingHistory).toBe(false)
    })
  }
  const emit = (event: Record<string, unknown>) =>
    act(() => {
      FakeWS.instances[FakeWS.instances.length - 1].callbacks.onEvent(event)
    })
  const ws = () => FakeWS.instances[FakeWS.instances.length - 1]
  return { ...rendered, store, emit, ws }
}

type Block = { type: string }
const errorBlocks = (messages: { blocks: Block[] }[]) => messages.flatMap((m) => m.blocks).filter((b) => b.type === 'result_error')

const T = 1_760_000_000
const use = { type: 'tool_use', id: 'toolu_1', tool: 'Bash', input: { command: 'sleep 60' } }
const stoppedLive = { type: 'result', subtype: 'error_during_execution', is_error: true, result_text: '', stop_reason: 'interrupted', duration_ms: 4200 }
const stoppedStored = { type: 'result', subtype: 'interrupted', is_error: false, stop_reason: 'interrupted', duration_ms: 4200 }
const realError = { type: 'result', subtype: 'error_during_execution', is_error: true, result_text: 'API Error: 500' }

describe('a stopped turn shows no error block', () => {
  beforeEach(() => {
    FakeWS.instances.length = 0
    vi.clearAllMocks()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('live: a stop reported as error_during_execution with stop_reason interrupted adds no error block', async () => {
    const { emit, result: hook } = await setup()
    emit({ ...use, seq: 0, created_at: T + 1 })
    emit({ ...stoppedLive, seq: 0, created_at: T + 5 })
    expect(errorBlocks(hook.current.messages)).toEqual([])
    expect(hook.current.isStreaming).toBe(false)
  })

  it('live: a result without an action still names the runtime that failed', async () => {
    const { emit, result: hook } = await setup()
    emit({ type: 'system_init', provider: { id: 'deepseek', kind: 'openai_compatible' }, seq: 0, created_at: T })
    emit({ ...realError, error_code: 'auth_required', seq: 1, created_at: T + 1 })
    expect(errorBlocks(hook.current.messages)[0]).toMatchObject({
      metadata: { provider_error: { code: 'auth_required', provider_id: 'deepseek' } },
    })
  })

  it.each([false, true])('uses the in-place switch target for an anonymous auth failure (replaying: %s)', async (replaying) => {
    const { emit, result: hook } = await setup()
    emit({ type: 'system_init', provider: 'codex', seq: 1, created_at: T })
    const move = { session_id: 'sess-1', from_provider: 'codex', to_provider: 'deepseek', model: 'deepseek-chat' }
    emit({ type: 'provider_switched', ...(replaying ? { replaying, data: move } : move), seq: 2, created_at: T + 1 })
    emit({ ...realError, error_code: 'auth_required', seq: 3, created_at: T + 2 })
    expect(errorBlocks(hook.current.messages)[0]).toMatchObject({
      metadata: { provider_error: { code: 'auth_required', provider_id: 'deepseek' } },
    })
  })

  it.each(['jumpToTail', 'loadNewerMessages'] as const)('keeps a search hit’s provider local to its past error after %s', async (backToTail) => {
    const { emit, result: hook } = await setup()
    const failure = { ...realError, error_code: 'auth_required' }
    const history = [
      { type: 'user_message', content: 'old turn', created_at: T },
      { type: 'provider_switched', to_provider: 'past', created_at: T + 1 },
      { ...failure, created_at: T + 2 },
      ...Array.from({ length: 47 }, (_, i) => ({ type: 'assistant_text', content: 'more', created_at: T + 3 + i })),
      { type: 'provider_switched', to_provider: 'current', created_at: T + 50 },
      { type: 'user_message', content: 'new turn', created_at: T + 51 },
    ]
    vi.mocked(chatApi.getSession).mockResolvedValueOnce({ provider_id: 'current' } as never)
    await vi.mocked(chatApi.getMessages).withImplementation(async (_sid, opts) => {
      const offset = opts?.offset ?? 0
      return { total_count: history.length, messages: history.slice(offset, offset + (opts?.limit ?? 50)) } as never
    }, async () => {
      await act(async () => { await hook.current.loadSession('sess-2', T + 1) })
      await waitFor(() => expect(hook.current.hasNewerMessages).toBe(true))
      expect(errorBlocks(hook.current.messages)[0]).toMatchObject({ metadata: { provider_error: { provider_id: 'past' } } })
      emit({ ...failure, seq: 53, created_at: T + 52 })
      await act(async () => { await hook.current[backToTail]() })
      expect(hook.current.hasNewerMessages).toBe(false)
      expect(errorBlocks(hook.current.messages).at(-1)).toMatchObject({ metadata: { provider_error: { provider_id: 'current' } } })
    })
  })

  it('live: a real execution error still shows its block', async () => {
    const { emit, result: hook } = await setup()
    emit({ ...use, seq: 0, created_at: T + 1 })
    emit({ ...realError, seq: 0, created_at: T + 5 })
    expect(errorBlocks(hook.current.messages)).toHaveLength(1)
  })

  it('history: neither the stored form nor an older live-shaped copy shows an error block; a real error does', () => {
    const turn = (end: Record<string, unknown>) => [
      { type: 'user_message', content: 'wait', created_at: T },
      { ...use, created_at: T + 1 },
      { ...end, created_at: T + 5 },
    ]
    expect(errorBlocks(historyEventsToMessages(turn(stoppedStored)))).toEqual([])
    expect(errorBlocks(historyEventsToMessages(turn(stoppedLive)))).toEqual([])
    expect(errorBlocks(historyEventsToMessages(turn(realError)))).toHaveLength(1)
  })
})

/**
 * Cmd/Ctrl+Enter mid-stream (front #353): the composer sends WITHOUT `queue`, which
 * the server documents as "interrupt the running response and send now" — it sets
 * the same interrupt flag as Stop, the CLI ends the turn with `stop_reason:
 * "interrupted"`, then the held message opens the next turn. The answer that was cut
 * short must read exactly as one the user stopped: its text kept, no error block,
 * the turn end on IT (not on the bubble just sent) — and the new turn streams.
 */
describe('a send that interrupts the running answer reads as a stop', () => {
  beforeEach(() => {
    FakeWS.instances.length = 0
    vi.clearAllMocks()
  })

  const view = (messages: { role: string; duration_ms?: number; blocks: { type: string; content?: string }[] }[]) =>
    messages.map((m) => ({
      role: m.role,
      text: m.blocks.filter((b) => b.type === 'text').map((b) => b.content).join(''),
      duration_ms: m.duration_ms,
    }))

  it('keeps the cut answer as a stopped turn, identical to Stop, and streams the next one', async () => {
    const { emit, result: hook } = await setup()
    emit({ type: 'user_message', content: 'explain', seq: 0, created_at: T })
    emit({ type: 'streaming_status', is_streaming: true })
    emit({ type: 'stream_delta', text: 'Half an ans' })
    // Cmd/Ctrl+Enter: the composer calls sendMessage, no `queue`.
    await act(async () => {
      await hook.current.sendMessage('stop, do this instead')
    })
    // The server interrupts the turn exactly as Stop does…
    emit({ ...stoppedLive, seq: 0, created_at: T + 2 })
    // …then the held message opens the next turn.
    emit({ type: 'user_message', content: 'stop, do this instead', seq: 0, created_at: T + 3 })
    emit({ type: 'streaming_status', is_streaming: true })
    emit({ type: 'stream_delta', text: 'Doing it' })

    expect(errorBlocks(hook.current.messages)).toEqual([])
    // The turn end is the cut answer's (as after Stop, and as the reloaded history
    // shows it: the user message is stored after the interrupted result), not an
    // empty boundary under the bubble just sent.
    expect(view(hook.current.messages)).toEqual([
      { role: 'user', text: 'explain', duration_ms: undefined },
      { role: 'assistant', text: 'Half an ans', duration_ms: 4200 },
      { role: 'user', text: 'stop, do this instead', duration_ms: undefined },
      { role: 'assistant', text: 'Doing it', duration_ms: undefined },
    ])
    expect(hook.current.isStreaming).toBe(true)

    // Same shape as the stored conversation once reloaded.
    const stored = historyEventsToMessages([
      { type: 'user_message', content: 'explain', created_at: T },
      { type: 'assistant_text', content: 'Half an ans', created_at: T + 1 },
      { ...stoppedStored, created_at: T + 2 },
      { type: 'user_message', content: 'stop, do this instead', created_at: T + 3 },
      { type: 'assistant_text', content: 'Doing it', created_at: T + 4 },
    ] as never[])
    expect(view(stored).map(({ role, text }) => ({ role, text }))).toEqual(
      view(hook.current.messages).map(({ role, text }) => ({ role, text })),
    )
    expect(stored[1].duration_ms).toBe(4200)
  })

  /**
   * The interrupt is not instantaneous: the cut answer can emit one last live
   * frame AFTER the forced bubble is on screen (the round trip to the engine and
   * back). That frame opens an assistant message below the bubble, and the turn
   * then ends on THAT message — so the bubble waiting for its echo no longer sits
   * in the turn the `result` closes.
   *
   * The echo still belongs to it. Missing it draws the message twice, which is
   * what the user sees with Cmd/Ctrl+Enter and with the queue's "send now".
   */
  it('keeps the forced message to a single bubble when the cut answer streams one more frame', async () => {
    const { emit, result: hook } = await setup()
    emit({ type: 'user_message', content: 'explain', seq: 0, created_at: T })
    emit({ type: 'streaming_status', is_streaming: true })
    emit({ type: 'stream_delta', text: 'Half an ans' })
    // Cmd/Ctrl+Enter: the composer calls sendMessage, no `queue`. The bubble is
    // on screen at once.
    await act(async () => {
      await hook.current.sendMessage('stop, do this instead')
    })
    // One frame of the cut answer still lands, below the bubble.
    emit({ type: 'stream_delta', text: 'wer.', seq: 0, created_at: T + 2 })
    // …the turn ends on it, and the held message opens the next turn.
    emit({ ...stoppedLive, seq: 0, created_at: T + 3 })
    emit({ type: 'user_message', content: 'stop, do this instead', seq: 0, created_at: T + 4 })
    emit({ type: 'streaming_status', is_streaming: true })
    emit({ type: 'stream_delta', text: 'Doing it' })

    const sent = hook.current.messages
      .filter((m) => m.role === 'user')
      .map((m) => m.blocks.filter((b) => b.type === 'text').map((b) => b.content).join(''))
    // The echo is the one the bubble is waiting for: it must never open a second
    // bubble below it.
    expect(sent).toEqual(['explain', 'stop, do this instead'])
  })

  /**
   * The same late frame must also stay on the answer it belongs to. It arrives
   * before the cut turn's `result`, so it is part of that turn: the word it carries
   * finishes the sentence the user was reading when they hit Cmd/Ctrl+Enter, and the
   * turn's duration belongs to that message — not to a fragment drawn under the
   * message the user has just sent.
   */
  it('puts the cut answer\'s last frame on the answer, above the message that cut it', async () => {
    const { emit, result: hook } = await setup()
    emit({ type: 'user_message', content: 'explain' })
    emit({ type: 'streaming_status', is_streaming: true })
    emit({ type: 'stream_delta', text: 'Half an ans' })
    await act(async () => {
      await hook.current.sendMessage('stop, do this instead')
    })
    emit({ type: 'stream_delta', text: 'wer.', seq: 0, created_at: T + 2 })
    emit({ ...stoppedLive, seq: 0, created_at: T + 3 })
    emit({ type: 'user_message', content: 'stop, do this instead', seq: 0, created_at: T + 4 })
    emit({ type: 'streaming_status', is_streaming: true })
    emit({ type: 'stream_delta', text: 'Doing it' })

    expect(view(hook.current.messages)).toEqual([
      { role: 'user', text: 'explain', duration_ms: undefined },
      { role: 'assistant', text: 'Half an answer.', duration_ms: 4200 },
      { role: 'user', text: 'stop, do this instead', duration_ms: undefined },
      { role: 'assistant', text: 'Doing it', duration_ms: undefined },
    ])
  })
})
