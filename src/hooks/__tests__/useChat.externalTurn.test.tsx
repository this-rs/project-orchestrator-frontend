/**
 * T8 (plan Full API) — a turn sent from OUTSIDE this browser (an MCP
 * `chat(send_message)` on a conversation this tab has open) must show up live:
 * the user message, then the answer, each once, with no refresh.
 *
 * Nothing is sent from here: there is no optimistic bubble to echo. The hook
 * receives the frames exactly as the socket hands them (`onEvent`), in the
 * order the server emits them, and the messages state is what the test reads.
 *
 * The transport is a fake (`FakeChatWebSocket`, the harness of
 * `useChat.sendResult.test.tsx`): what is under test is the CONSUMPTION — how
 * `useChat` turns an external turn into bubbles — never the socket, never the
 * server. The one replay this harness can do is a frame handed again with
 * `replaying: true` and a `seq`, as a reconnect snapshot does mid-turn.
 *
 * Run with: npx vitest run src/hooks/__tests__/useChat.externalTurn.test.tsx
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, act, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { Provider, createStore } from 'jotai'
import { chatSessionIdAtom, chatStreamingAtom } from '@/atoms'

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
    connectCalls: unknown[][] = []
    userMessagesSent: unknown[][] = []

    constructor() {
      FakeChatWebSocket.instances.push(this)
    }
    setCallbacks(cb: Callbacks) {
      Object.assign(this.callbacks, cb)
    }
    async connect(sessionId: string, ...rest: unknown[]) {
      this.connectCalls.push([sessionId, ...rest])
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
    sendUserMessage(...args: unknown[]) {
      this.userMessagesSent.push(args)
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
    sendSetPermissionMode() {
      return true
    }
    sendSetModel() {
      return true
    }
  }

  return {
    ChatWebSocket: FakeChatWebSocket,
    chatApi: {
      getMessages: vi.fn().mockResolvedValue({ total_count: 0, messages: [], events: [] }),
      getBackgroundTasks: vi.fn().mockResolvedValue({ tasks: [] }),
      getSession: vi.fn().mockResolvedValue({ cwd: '/tmp' }),
    },
  }
})

import { ChatWebSocket, chatApi } from '@/services'
import { useChat } from '../useChat'

type FakeWs = InstanceType<typeof ChatWebSocket> & {
  callbacks: { onEvent: (event: Record<string, unknown>) => void }
  userMessagesSent: unknown[][]
}
const FakeWS = ChatWebSocket as unknown as { instances: FakeWs[] }

const SESSION = 'sess-open-in-this-tab'
const EXTERNAL_TEXT = 'Bonjour depuis MCP'
const ANSWER_TEXT = 'Réponse à la question posée depuis MCP'

async function setup() {
  const store = createStore()
  store.set(chatSessionIdAtom, SESSION)
  const wrapper = ({ children }: { children: ReactNode }) => (
    <Provider store={store}>{children}</Provider>
  )
  const rendered = renderHook(() => useChat(), { wrapper })
  await waitFor(() => {
    expect(FakeWS.instances.length).toBeGreaterThan(0)
    expect(chatApi.getMessages).toHaveBeenCalled()
    expect(rendered.result.current.isLoadingHistory).toBe(false)
  })
  return { ...rendered, store, ws: FakeWS.instances[FakeWS.instances.length - 1] }
}

type Rendered = { current: ReturnType<typeof useChat> }
const userBubbles = (r: Rendered) => r.current.messages.filter((m) => m.role === 'user')
const assistantBubbles = (r: Rendered) => r.current.messages.filter((m) => m.role === 'assistant')
const textOf = (m: { blocks: { type: string; content?: string }[] }) =>
  m.blocks.filter((b) => b.type === 'text').map((b) => b.content ?? '').join('')

describe('useChat — a turn sent from outside this browser (MCP) arrives live', () => {
  beforeEach(() => {
    FakeWS.instances.length = 0
    vi.clearAllMocks()
  })

  it('shows the external user message once, then the answer once, without any local send', async () => {
    const { result, ws, store } = await setup()
    expect(result.current.messages).toHaveLength(0)

    // 1. The server broadcasts the user_message of the external sender. A live
    //    frame carries `seq: 0` (the durable seq is only known to the replay).
    act(() => {
      ws.callbacks.onEvent({ type: 'user_message', content: EXTERNAL_TEXT, seq: 0 })
    })
    expect(userBubbles(result)).toHaveLength(1)
    expect(textOf(userBubbles(result)[0])).toBe(EXTERNAL_TEXT)
    // Not an optimistic bubble: nothing here is waiting for an echo.
    expect(userBubbles(result)[0].awaitingEcho).not.toBe(true)
    // And nothing was sent by this tab.
    expect(ws.userMessagesSent).toHaveLength(0)

    // 2. The turn runs and answers.
    act(() => {
      ws.callbacks.onEvent({ type: 'streaming_status', is_streaming: true, seq: 0 })
    })
    expect(store.get(chatStreamingAtom)).toBe(true)
    act(() => {
      // Live, the answer's text comes as `stream_delta` frames; `assistant_text`
      // is the persisted form, consumed on replay only.
      ws.callbacks.onEvent({ type: 'stream_delta', text: ANSWER_TEXT, seq: 0 })
    })
    expect(assistantBubbles(result)).toHaveLength(1)
    expect(textOf(assistantBubbles(result)[0])).toBe(ANSWER_TEXT)

    // 3. The turn ends.
    act(() => {
      ws.callbacks.onEvent({
        type: 'result',
        session_id: SESSION,
        duration_ms: 1234,
        subtype: 'success',
        is_error: false,
        stop_reason: 'completed',
        seq: 0,
      })
    })
    await waitFor(() => expect(store.get(chatStreamingAtom)).toBe(false))

    // Exactly one of each, in order.
    const roles = result.current.messages.map((m) => m.role)
    expect(roles).toEqual(['user', 'assistant'])
    expect(userBubbles(result)).toHaveLength(1)
    expect(assistantBubbles(result)).toHaveLength(1)
  })

  it('a reconnect snapshot replaying the same user_message mid-turn does not draw it twice', async () => {
    const { result, ws } = await setup()

    act(() => {
      ws.callbacks.onEvent({ type: 'user_message', content: EXTERNAL_TEXT, seq: 0 })
      ws.callbacks.onEvent({ type: 'streaming_status', is_streaming: true, seq: 0 })
      // Live, the answer's text comes as `stream_delta` frames; `assistant_text`
      // is the persisted form, consumed on replay only.
      ws.callbacks.onEvent({ type: 'stream_delta', text: ANSWER_TEXT, seq: 0 })
    })
    expect(userBubbles(result)).toHaveLength(1)

    // The socket drops and comes back with its cursor: the server replays what
    // is persisted, the opening user_message among it, with its durable seq and
    // the replay envelope (content nested under `data`).
    act(() => {
      ws.callbacks.onEvent({
        type: 'user_message',
        replaying: true,
        seq: 7,
        data: { content: EXTERNAL_TEXT },
      })
    })

    // Same message, shown once: it is the opener of the turn in progress.
    expect(userBubbles(result)).toHaveLength(1)
    expect(textOf(userBubbles(result)[0])).toBe(EXTERNAL_TEXT)
    expect(assistantBubbles(result)).toHaveLength(1)
  })

  it('after the turn ended, a user_message with the same text is a NEW message, not a duplicate', async () => {
    // The contract of `userEchoTarget`: the opener of a turn already closed by
    // its result never captures a later message, even with the same text — a
    // second external send of "ok" is a second message.
    const { result, ws, store } = await setup()
    act(() => {
      ws.callbacks.onEvent({ type: 'user_message', content: 'ok', seq: 0 })
      ws.callbacks.onEvent({ type: 'stream_delta', text: 'first answer', seq: 0 })
      ws.callbacks.onEvent({
        type: 'result',
        session_id: SESSION,
        duration_ms: 10,
        subtype: 'success',
        is_error: false,
        stop_reason: 'completed',
        seq: 0,
      })
    })
    await waitFor(() => expect(store.get(chatStreamingAtom)).toBe(false))
    expect(userBubbles(result)).toHaveLength(1)

    act(() => {
      ws.callbacks.onEvent({ type: 'user_message', content: 'ok', seq: 0 })
    })
    expect(userBubbles(result)).toHaveLength(2)
  })

  it('a live assistant_text WITHOUT any stream_delta displays the answer (provider that emits final text only)', async () => {
    // Some providers (OpenAI-compatible, error recovery, non-streaming mode)
    // emit assistant_text directly without stream_delta fragments. The answer
    // must be visible, not silently dropped.
    const { result, ws, store } = await setup()
    expect(result.current.messages).toHaveLength(0)

    // 1. External user message
    act(() => {
      ws.callbacks.onEvent({ type: 'user_message', content: EXTERNAL_TEXT, seq: 0 })
    })
    expect(userBubbles(result)).toHaveLength(1)

    // 2. Streaming starts, but NO stream_delta — only assistant_text (final)
    act(() => {
      ws.callbacks.onEvent({ type: 'streaming_status', is_streaming: true, seq: 0 })
    })
    expect(store.get(chatStreamingAtom)).toBe(true)
    act(() => {
      // The final text, without any preceding delta
      ws.callbacks.onEvent({ type: 'assistant_text', content: ANSWER_TEXT, seq: 0 })
    })
    // This is the bug: assistant_text live is ignored, so the answer is invisible
    expect(assistantBubbles(result)).toHaveLength(1)
    expect(textOf(assistantBubbles(result)[0])).toBe(ANSWER_TEXT)

    // 3. Turn ends
    act(() => {
      ws.callbacks.onEvent({
        type: 'result',
        session_id: SESSION,
        duration_ms: 500,
        subtype: 'success',
        is_error: false,
        stop_reason: 'completed',
        seq: 0,
      })
    })
    await waitFor(() => expect(store.get(chatStreamingAtom)).toBe(false))
    expect(result.current.messages.map((m) => m.role)).toEqual(['user', 'assistant'])
  })

  it('assistant_text finalizes a partial stream_delta (prefix → full text)', async () => {
    // The real bench observed: stream_delta("T8 ") then assistant_text("T8 answer").
    // The final text must be "T8 answer", not the partial "T8 ".
    const { result, ws, store } = await setup()

    act(() => {
      ws.callbacks.onEvent({ type: 'user_message', content: 'question', seq: 0 })
      ws.callbacks.onEvent({ type: 'streaming_status', is_streaming: true, seq: 0 })
      // Partial delta arrives
      ws.callbacks.onEvent({ type: 'stream_delta', text: 'T8 ', seq: 0 })
    })
    expect(textOf(assistantBubbles(result)[0])).toBe('T8 ')

    // Then the final text arrives — it is the COMPLETE answer, not a continuation
    act(() => {
      ws.callbacks.onEvent({ type: 'assistant_text', content: 'T8 answer', seq: 0 })
    })
    // The displayed text must be the FINAL, not the partial prefix
    expect(assistantBubbles(result)).toHaveLength(1)
    expect(textOf(assistantBubbles(result)[0])).toBe('T8 answer')

    act(() => {
      ws.callbacks.onEvent({
        type: 'result',
        session_id: SESSION,
        duration_ms: 100,
        subtype: 'success',
        is_error: false,
        stop_reason: 'completed',
        seq: 0,
      })
    })
    await waitFor(() => expect(store.get(chatStreamingAtom)).toBe(false))
  })

  it('a second text block after tool_use (same parent) is not dropped', async () => {
    // Pattern: text A → tool_use → text B (all same parent). Text B must appear.
    const { result, ws, store } = await setup()
    const TOOL_PARENT = 'tool-parent-123'

    act(() => {
      ws.callbacks.onEvent({ type: 'user_message', content: 'question', seq: 0 })
      ws.callbacks.onEvent({ type: 'streaming_status', is_streaming: true, seq: 0 })
      // First text segment
      ws.callbacks.onEvent({ type: 'stream_delta', text: 'Looking up...', seq: 0, parent_tool_use_id: TOOL_PARENT })
    })
    expect(textOf(assistantBubbles(result)[0])).toBe('Looking up...')

    act(() => {
      // Tool use
      ws.callbacks.onEvent({
        type: 'tool_use',
        id: 'tu-1',
        tool: 'Read',
        input: { file: 'x.rs' },
        seq: 0,
        parent_tool_use_id: TOOL_PARENT,
      })
      // Tool result
      ws.callbacks.onEvent({
        type: 'tool_result',
        id: 'tu-1',
        result: 'file contents',
        is_error: false,
        seq: 0,
        parent_tool_use_id: TOOL_PARENT,
      })
    })

    act(() => {
      // Second text segment after the tool — same parent, different content
      ws.callbacks.onEvent({ type: 'assistant_text', content: 'Based on the file, here is the answer.', seq: 0, parent_tool_use_id: TOOL_PARENT })
    })

    // Both text segments must be present (or the second replaces the first if that's the contract)
    // At minimum, the second text must NOT be silently dropped
    const blocks = assistantBubbles(result)[0].blocks.filter((b: { type: string }) => b.type === 'text')
    const allText = blocks.map((b: { content?: string }) => b.content ?? '').join(' ')
    expect(allText).toContain('Based on the file')

    act(() => {
      ws.callbacks.onEvent({
        type: 'result',
        session_id: SESSION,
        duration_ms: 100,
        subtype: 'success',
        is_error: false,
        stop_reason: 'completed',
        seq: 0,
      })
    })
    await waitFor(() => expect(store.get(chatStreamingAtom)).toBe(false))
  })
})
