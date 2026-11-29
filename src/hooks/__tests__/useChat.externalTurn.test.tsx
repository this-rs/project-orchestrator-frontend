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
})
