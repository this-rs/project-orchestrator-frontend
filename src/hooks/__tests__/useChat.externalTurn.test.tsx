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

    // Exact order: the tool call is a BOUNDARY, never a merge into A.
    const blocks = assistantBubbles(result)[0].blocks
    expect(blocks.map((b: { type: string }) => b.type)).toEqual([
      'text',
      'tool_use',
      'tool_result',
      'text',
    ])
    expect(blocks[0].content).toBe('Looking up...')
    expect(blocks[3].content).toBe('Based on the file, here is the answer.')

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

/**
 * T8, second review — SEGMENT identity for live text.
 *
 * A live `assistant_text` is the FINAL form of ONE segment; `stream_delta`
 * frames are its fragments. The stream tells the two segments of one parent
 * apart only by their ORDER (there is no segment id on the wire): so the
 * contract is positional, never textual —
 *   - a delta may only grow the OPEN segment (a provisional text block);
 *   - a final closes the OPEN segment, or opens a new one when the segment
 *     above it is already closed or a tool call sits in between;
 *   - a complete `thinking` between the fragments and the final belongs to the
 *     SAME segment (the native producer emits `delta X` → `thinking` → final X).
 * Nothing here compares texts to decide identity: two segments may carry the
 * same words and still be two segments.
 */
describe('useChat — live text segments of one parent (T8 second review)', () => {
  beforeEach(() => {
    FakeWS.instances.length = 0
    vi.clearAllMocks()
  })

  const blocksOf = (r: Rendered) => assistantBubbles(r)[0]?.blocks ?? []
  const textBlocks = (r: Rendered) =>
    blocksOf(r)
      .filter((b: { type: string }) => b.type === 'text')
      .map((b: { content?: string }) => b.content ?? '')
  const typeOrder = (r: Rendered) => blocksOf(r).map((b: { type: string }) => b.type)

  it('A(delta+final) then B(delta+final) of the same parent renders A then B', async () => {
    const { result, ws, store } = await setup()
    act(() => {
      ws.callbacks.onEvent({ type: 'user_message', content: 'question', seq: 0 })
      ws.callbacks.onEvent({ type: 'streaming_status', is_streaming: true, seq: 0 })
      // Segment A: fragments then its final.
      ws.callbacks.onEvent({ type: 'stream_delta', text: 'A-frag', seq: 0 })
      ws.callbacks.onEvent({ type: 'assistant_text', content: 'A', seq: 0 })
      // Segment B of the SAME parent: fragments then its final.
      ws.callbacks.onEvent({ type: 'stream_delta', text: 'B-frag', seq: 0 })
      ws.callbacks.onEvent({ type: 'assistant_text', content: 'B', seq: 0 })
    })
    // Two closed segments: B's delta may not grow A, and B's final may not
    // overwrite it.
    expect(textBlocks(result)).toEqual(['A', 'B'])

    act(() => {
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
    expect(textBlocks(result)).toEqual(['A', 'B'])
  })

  it('two distinct finals of the same parent coexist, in arrival order', async () => {
    const { result, ws, store } = await setup()
    act(() => {
      ws.callbacks.onEvent({ type: 'user_message', content: 'question', seq: 0 })
      ws.callbacks.onEvent({ type: 'streaming_status', is_streaming: true, seq: 0 })
      // Two providers of text with no fragment at all: each final is a segment.
      ws.callbacks.onEvent({ type: 'assistant_text', content: 'first final', seq: 0 })
      ws.callbacks.onEvent({ type: 'assistant_text', content: 'second final', seq: 0 })
    })
    expect(textBlocks(result)).toEqual(['first final', 'second final'])

    act(() => {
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
    expect(textBlocks(result)).toEqual(['first final', 'second final'])
  })

  it('native producer: delta X → complete thinking → final X shows a single X', async () => {
    // nexus providers/native/loop.rs emits the text fragment, then the WHOLE
    // thinking block, then the final text of that same segment. The final must
    // close the segment the fragment opened, not open a twin segment.
    const { result, ws, store } = await setup()
    act(() => {
      ws.callbacks.onEvent({ type: 'user_message', content: 'question', seq: 0 })
      ws.callbacks.onEvent({ type: 'streaming_status', is_streaming: true, seq: 0 })
      ws.callbacks.onEvent({ type: 'stream_delta', text: 'X', seq: 0 })
      ws.callbacks.onEvent({ type: 'thinking', content: 'reasoning about X', seq: 0 })
      ws.callbacks.onEvent({ type: 'assistant_text', content: 'X', seq: 0 })
    })
    expect(textBlocks(result)).toEqual(['X'])
    expect(typeOrder(result)).toEqual(['text', 'thinking'])
    expect(blocksOf(result)[1].content).toBe('reasoning about X')

    act(() => {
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
    expect(textBlocks(result)).toEqual(['X'])
  })

  it('A then tool then B stay three ordered segments, with their full texts', async () => {
    const { result, ws, store } = await setup()
    act(() => {
      ws.callbacks.onEvent({ type: 'user_message', content: 'question', seq: 0 })
      ws.callbacks.onEvent({ type: 'streaming_status', is_streaming: true, seq: 0 })
      ws.callbacks.onEvent({ type: 'stream_delta', text: 'A-frag', seq: 0 })
      ws.callbacks.onEvent({ type: 'assistant_text', content: 'A', seq: 0 })
      ws.callbacks.onEvent({ type: 'tool_use', id: 'tu-9', tool: 'Read', input: { file: 'x' }, seq: 0 })
      ws.callbacks.onEvent({ type: 'tool_result', id: 'tu-9', result: 'ok', is_error: false, seq: 0 })
      ws.callbacks.onEvent({ type: 'stream_delta', text: 'B-frag', seq: 0 })
      ws.callbacks.onEvent({ type: 'assistant_text', content: 'B', seq: 0 })
    })
    expect(typeOrder(result)).toEqual(['text', 'tool_use', 'tool_result', 'text'])
    expect(textBlocks(result)).toEqual(['A', 'B'])

    act(() => {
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
  })

  it('a final of another parent never closes this parent’s open segment', async () => {
    const { result, ws, store } = await setup()
    act(() => {
      ws.callbacks.onEvent({ type: 'user_message', content: 'question', seq: 0 })
      ws.callbacks.onEvent({ type: 'streaming_status', is_streaming: true, seq: 0 })
      ws.callbacks.onEvent({ type: 'stream_delta', text: 'main frag', seq: 0, parent_tool_use_id: 'P-main' })
      ws.callbacks.onEvent({ type: 'assistant_text', content: 'main final', seq: 0, parent_tool_use_id: 'P-main' })
      // A sub-agent's final, with the SAME words as nothing above: new block.
      ws.callbacks.onEvent({ type: 'assistant_text', content: 'sub final', seq: 0, parent_tool_use_id: 'P-sub' })
    })
    expect(textBlocks(result)).toEqual(['main final', 'sub final'])
    expect(blocksOf(result).map((b: { metadata?: Record<string, unknown> }) => b.metadata?.parent_tool_use_id)).toEqual([
      'P-main',
      'P-sub',
    ])

    act(() => {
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
  })

  it('a reconnect replaying the same assistant_text does not draw it twice', async () => {
    const { result, ws, store } = await setup()
    act(() => {
      ws.callbacks.onEvent({ type: 'user_message', content: 'question', seq: 0 })
      ws.callbacks.onEvent({ type: 'streaming_status', is_streaming: true, seq: 0 })
      ws.callbacks.onEvent({ type: 'stream_delta', text: 'A-frag', seq: 0 })
      ws.callbacks.onEvent({ type: 'assistant_text', content: 'A', seq: 0 })
      ws.callbacks.onEvent({ type: 'stream_delta', text: 'B-frag', seq: 0 })
      ws.callbacks.onEvent({ type: 'assistant_text', content: 'B', seq: 0 })
    })
    expect(textBlocks(result)).toEqual(['A', 'B'])

    // The socket drops and replays the persisted records of the running stream.
    act(() => {
      ws.callbacks.onEvent({ type: 'assistant_text', replaying: true, seq: 4, data: { content: 'A' } })
      ws.callbacks.onEvent({ type: 'assistant_text', replaying: true, seq: 6, data: { content: 'B' } })
    })
    expect(textBlocks(result)).toEqual(['A', 'B'])

    act(() => {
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
    expect(textBlocks(result)).toEqual(['A', 'B'])
  })

  describe('a replayed final closes the segment it reconciles (T8 review of #493)', () => {
    const openStream = (ws: Awaited<ReturnType<typeof setup>>['ws']) => {
      ws.callbacks.onEvent({ type: 'user_message', content: 'question', seq: 0 })
      ws.callbacks.onEvent({ type: 'streaming_status', is_streaming: true, seq: 0 })
    }
    const replayFinal = (
      ws: Awaited<ReturnType<typeof setup>>['ws'],
      content: string,
      extra: Record<string, unknown> = {},
    ) => ws.callbacks.onEvent({ type: 'assistant_text', replaying: true, seq: 4, data: { content, ...extra } })
    const stateOf = (r: Rendered, content: string) =>
      blocksOf(r).find((b: { type: string; content?: string }) => b.type === 'text' && b.content === content)
        ?.metadata?.text_state

    it('exact: A fragments, A replayed, then B: B never extends A and B\'s final never erases it', async () => {
      const { result, ws } = await setup()
      act(() => {
        openStream(ws)
        ws.callbacks.onEvent({ type: 'stream_delta', text: 'A', seq: 0 })
      })
      act(() => {
        replayFinal(ws, 'A')
      })
      expect(textBlocks(result)).toEqual(['A'])
      act(() => {
        ws.callbacks.onEvent({ type: 'stream_delta', text: 'B-frag', seq: 0 })
        ws.callbacks.onEvent({ type: 'assistant_text', content: 'B', seq: 0 })
      })
      expect(textBlocks(result)).toEqual(['A', 'B'])
      expect(stateOf(result, 'A')).toBe('final')
    })

    it('prefix: A half-streamed, A replayed in full (replace), then B: A is closed and kept', async () => {
      const { result, ws } = await setup()
      act(() => {
        openStream(ws)
        ws.callbacks.onEvent({ type: 'stream_delta', text: 'A-fra', seq: 0 })
      })
      act(() => {
        replayFinal(ws, 'A-fragment')
      })
      expect(textBlocks(result)).toEqual(['A-fragment'])
      act(() => {
        ws.callbacks.onEvent({ type: 'stream_delta', text: 'B-frag', seq: 0 })
        ws.callbacks.onEvent({ type: 'assistant_text', content: 'B', seq: 0 })
      })
      expect(textBlocks(result)).toEqual(['A-fragment', 'B'])
      expect(stateOf(result, 'A-fragment')).toBe('final')
    })

    it('once the replay closed A, the next fragment opens its own block', async () => {
      const { result, ws } = await setup()
      act(() => {
        openStream(ws)
        ws.callbacks.onEvent({ type: 'stream_delta', text: 'A', seq: 0 })
        replayFinal(ws, 'A')
        ws.callbacks.onEvent({ type: 'stream_delta', text: 'next', seq: 0 })
      })
      expect(textBlocks(result)).toEqual(['A', 'next'])
    })

    it('a sub-text of a larger open block does NOT close it (skip, not exact)', async () => {
      const { result, ws } = await setup()
      act(() => {
        openStream(ws)
        ws.callbacks.onEvent({ type: 'stream_delta', text: 'see A here', seq: 0 })
      })
      act(() => {
        replayFinal(ws, 'A')
      })
      expect(textBlocks(result)).toEqual(['see A here'])
      expect(stateOf(result, 'see A here')).toBe('provisional')
      act(() => {
        ws.callbacks.onEvent({ type: 'stream_delta', text: ' and more', seq: 0 })
      })
      expect(textBlocks(result)).toEqual(['see A here and more'])
    })

    it('a block the replay is a PREFIX of (a superset block) does NOT close it', async () => {
      const { result, ws } = await setup()
      act(() => {
        openStream(ws)
        ws.callbacks.onEvent({ type: 'stream_delta', text: 'A and the rest', seq: 0 })
      })
      act(() => {
        replayFinal(ws, 'A')
      })
      expect(stateOf(result, 'A and the rest')).toBe('provisional')
      act(() => {
        ws.callbacks.onEvent({ type: 'stream_delta', text: ' still going', seq: 0 })
      })
      expect(textBlocks(result)).toEqual(['A and the rest still going'])
    })

    it('a final replayed for another parent never closes this parent\'s block', async () => {
      const { result, ws } = await setup()
      act(() => {
        openStream(ws)
        ws.callbacks.onEvent({ type: 'stream_delta', text: 'A', seq: 0 })
      })
      act(() => {
        replayFinal(ws, 'A', { parent_tool_use_id: 'toolu_sub' })
      })
      // The main block stays open; the other parent's text is its own block.
      expect(stateOf(result, 'A')).toBeDefined()
      const main = blocksOf(result).find(
        (b: { type: string; metadata?: Record<string, unknown> }) =>
          b.type === 'text' && b.metadata?.parent_tool_use_id === undefined,
      )
      expect(main?.metadata?.text_state).toBe('provisional')
    })

    it('the closed block keeps its parent', async () => {
      const { result, ws } = await setup()
      act(() => {
        openStream(ws)
        ws.callbacks.onEvent({ type: 'stream_delta', text: 'A', parent_tool_use_id: 'toolu_sub', seq: 0 })
      })
      act(() => {
        replayFinal(ws, 'A', { parent_tool_use_id: 'toolu_sub' })
      })
      const block = blocksOf(result).find((b: { type: string }) => b.type === 'text')
      expect(block?.metadata?.parent_tool_use_id).toBe('toolu_sub')
      expect(block?.metadata?.text_state).toBe('final')
    })
  })

})
