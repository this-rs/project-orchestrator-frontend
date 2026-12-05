/**
 * G1 baseline on 675774. The real live reducer, REST/history assembler and bubble
 * receive raw JSON; no future production helper or Error field is imported.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, renderHook, waitFor } from '@testing-library/react'
import { Provider, createStore } from 'jotai'
import type { ReactNode } from 'react'
import type { ChatMessage, ContentBlock } from '@/types'
import {
  chatSessionCapabilitiesAtom,
  chatSessionCapabilitiesSnapshotAtom,
  chatSessionEngineAtom,
  chatSessionIdAtom,
  chatSessionModelAtom,
  chatSessionProviderAtom,
  providersAtom,
} from '@/atoms'
import { historyEventsToMessages } from '@/utils/chatAssembly'
import {
  IMAGE_REFUSAL_MESSAGE,
  IMAGE_REFUSAL_TITLE,
  LEGACY_ERRORS,
  MALFORMED_DIAGNOSTICS,
  NO_MODEL_CONCLUSION,
  imageRefusal,
} from '@/utils/__fixtures__/imageRefusalFrames'
import { ChatMessageBubble } from '@/components/chat/ChatMessageBubble'
import { ChatCapabilitiesProvider, ChatSessionProvider } from '@/components/chat/ChatSessionContext'

const io = vi.hoisted(() => ({
  getMessages: vi.fn(),
  getSession: vi.fn(),
  getBackgroundTasks: vi.fn(),
  preview: vi.fn(),
  upload: vi.fn(),
  catalogue: vi.fn(),
  probe: vi.fn(),
  health: vi.fn(),
  unexpectedFetch: vi.fn(),
}))

vi.mock('@/services/chat', () => ({
  chatApi: {
    getMessages: io.getMessages,
    getSession: io.getSession,
    getBackgroundTasks: io.getBackgroundTasks,
    previewEffectiveCapabilities: io.preview,
  },
}))
vi.mock('@/services/documents', () => ({ documentsApi: { upload: io.upload } }))
vi.mock('@/services/providers', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/providers')>()
  return { ...actual, providersApi: { ...actual.providersApi, models: io.catalogue, test: io.probe, status: io.health } }
})
vi.mock('@/services', () => {
  type Callbacks = { onEvent?: (event: Record<string, unknown>) => void }
  class FakeChatWebSocket {
    static instances: FakeChatWebSocket[] = []
    sessionId: string | null = null
    status = 'disconnected'
    lastEventSeq = 0
    isReplaying = false
    callbacks: Callbacks = {}
    constructor() { FakeChatWebSocket.instances.push(this) }
    setCallbacks(callbacks: Callbacks) { Object.assign(this.callbacks, callbacks) }
    async connect(sessionId: string) { this.sessionId = sessionId; this.status = 'connected' }
    disconnect() { this.sessionId = null; this.status = 'disconnected' }
    sendUserMessage = vi.fn(() => true)
    sendInputResponse = vi.fn(() => true)
    send = vi.fn(() => true)
    sendQueueOp = vi.fn(() => true)
    sendInterrupt = vi.fn(() => true)
    sendPermissionResponse = vi.fn(() => true)
    sendSetPermissionMode = vi.fn(() => true)
    sendSetModel = vi.fn(() => true)
  }
  return {
    ChatWebSocket: FakeChatWebSocket,
    chatApi: {
      getMessages: io.getMessages,
      getSession: io.getSession,
      getBackgroundTasks: io.getBackgroundTasks,
      previewEffectiveCapabilities: io.preview,
    },
  }
})

import { ChatWebSocket } from '@/services'
import { useChat } from '../useChat'

const SESSION = 'g1-image-refusal-session'
const FakeWS = ChatWebSocket as unknown as {
  instances: { callbacks: { onEvent: (frame: Record<string, unknown>) => void } }[]
}
const shape = (blocks: ContentBlock[]) => blocks.map(({ type, content, metadata }) => ({ type, content, metadata }))
const errors = (messages: ChatMessage[]) => messages.flatMap((message) => message.blocks).filter((block) => block.type === 'error')

function displayPair(store: ReturnType<typeof createStore>, images: boolean) {
  store.set(providersAtom, {
    providers: [{
      id: 'current-display-pair', kind: 'codex', label: 'NOT the refused operation',
      health: { status: 'healthy' }, default_model: 'current-display-model',
      capabilities: { images, images_source: images ? 'configured' : 'adapter' },
      models: [{ id: 'current-display-model' }],
    }],
    default: { provider: 'current-display-pair', model: 'current-display-model', routed_by: 'default' },
  })
  store.set(chatSessionProviderAtom, { id: 'current-display-pair', kind: 'codex' })
  store.set(chatSessionModelAtom, 'current-display-model')
  store.set(chatSessionCapabilitiesSnapshotAtom, { images, images_source: images ? 'configured' : 'adapter' })
  store.set(chatSessionEngineAtom, { engine: 'agent', degraded: [] })
}

function assertNoNewIO() {
  expect(io.upload).not.toHaveBeenCalled()
  expect(io.catalogue).not.toHaveBeenCalled()
  expect(io.probe).not.toHaveBeenCalled()
  expect(io.health).not.toHaveBeenCalled()
  expect(io.preview).not.toHaveBeenCalled()
  expect(io.unexpectedFetch).not.toHaveBeenCalled()
}

async function setup(history: Record<string, unknown>[] = [], currentImages = true) {
  io.getMessages.mockResolvedValue({ total_count: history.length, messages: history })
  const store = createStore()
  store.set(chatSessionIdAtom, SESSION)
  displayPair(store, currentImages)
  const wrapper = ({ children }: { children: ReactNode }) => <Provider store={store}>{children}</Provider>
  const hook = renderHook(() => useChat(), { wrapper })
  try {
    await waitFor(() => {
      expect(FakeWS.instances.length).toBeGreaterThan(0)
      expect(hook.result.current.isLoadingHistory).toBe(false)
    })
    act(() => displayPair(store, currentImages))
    return {
      ...hook, store,
      emit: (frame: Record<string, unknown>) => act(() => FakeWS.instances[FakeWS.instances.length - 1].callbacks.onEvent(frame)),
    }
  } catch (error) {
    hook.unmount()
    throw error
  }
}

function expectNoInventedAttribution(text: string) {
  expect(text).not.toContain('This model does not accept images')
  expect(text).not.toContain('Images are not passed to this provider yet: the model itself was never asked')
}

beforeEach(() => {
  FakeWS.instances.length = 0
  vi.clearAllMocks()
  localStorage.clear()
  io.getSession.mockResolvedValue({ id: SESSION, cwd: '/synthetic/g1', model: 'current-display-model' })
  io.getBackgroundTasks.mockResolvedValue({ tasks: [] })
  io.unexpectedFetch.mockRejectedValue(new Error('G1 fixture forbids real network'))
  vi.stubGlobal('fetch', io.unexpectedFetch)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('G1 live, replay and public transcript', () => {
  it('live and wrapped replay preserve the same exact positive evidence as persisted history', async () => {
    const frame = {
      ...imageRefusal(true, 'reported'),
      created_at: '2026-12-05T00:00:00.000Z',
      parent_tool_use_id: 'image-attempt-parent',
    }
    const hook = await setup()
    let live: ReturnType<typeof shape> = []
    let replay: ReturnType<typeof shape> = []
    const snapshot = hook.store.get(chatSessionCapabilitiesSnapshotAtom)
    const capabilities = hook.store.get(chatSessionCapabilitiesAtom)
    try {
      hook.emit({ type: 'streaming_status', is_streaming: true })
      hook.emit(frame)
      live = shape(errors(hook.result.current.messages))
      expect(hook.result.current.isStreaming).toBe(false)
      hook.emit({ type: 'streaming_status', is_streaming: true })
      hook.emit({ type: 'error', replaying: true, created_at: frame.created_at, data: frame })
      replay = shape(errors(hook.result.current.messages).slice(1))
      expect(hook.result.current.isStreaming).toBe(true)
      expect(hook.store.get(chatSessionCapabilitiesSnapshotAtom)).toEqual(snapshot)
      expect(hook.store.get(chatSessionCapabilitiesAtom)).toEqual(capabilities)
    } finally { hook.unmount() }
    assertNoNewIO()
    expect(live).toHaveLength(1)
    expect(replay).toHaveLength(1)
    expect(live[0].metadata, 'G1_LIVE_IMAGE_EVIDENCE_MISSING').toEqual({
      code: 'images_refused', reason: 'unsupported', index: 0,
      image_diagnostic: { evidence: { images: true, images_source: 'reported' } },
      parent_tool_use_id: 'image-attempt-parent', created_at: '2026-12-05T00:00:00.000Z',
    })
    expect(replay).toEqual(live)
    expect(live).toEqual(shape(errors(historyEventsToMessages([frame]))))
  })

  it('REST-loaded history retains the attempted catalog evidence and does not widen a closed current gate', async () => {
    const frame = imageRefusal(false, 'catalog')
    const hook = await setup([frame], false)
    let blocks: ReturnType<typeof shape> = []
    const snapshot = hook.store.get(chatSessionCapabilitiesSnapshotAtom)
    const capabilities = hook.store.get(chatSessionCapabilitiesAtom)
    try {
      blocks = shape(errors(hook.result.current.messages))
      expect(hook.store.get(chatSessionCapabilitiesAtom).images).toBe(false)
      expect(hook.store.get(chatSessionCapabilitiesSnapshotAtom)).toEqual(snapshot)
      expect(hook.store.get(chatSessionCapabilitiesAtom)).toEqual(capabilities)
    } finally { hook.unmount() }
    assertNoNewIO()
    expect(blocks).toHaveLength(1)
    expect(blocks[0].metadata, 'G1_REST_IMAGE_EVIDENCE_MISSING').toEqual({
      code: 'images_refused', reason: 'unsupported', index: 0,
      image_diagnostic: { evidence: { images: false, images_source: 'catalog' } },
    })
    expect(blocks).toEqual(shape(errors(historyEventsToMessages([frame]))))
  })

  it('the real bubble calls true/reported Unsupported an operation refusal, independent of the displayed pair', () => {
    const message = historyEventsToMessages([imageRefusal(true, 'reported')])[0]
    const store = createStore()
    store.set(chatSessionIdAtom, SESSION)
    displayPair(store, false)
    const view = () => <Provider store={store}>
      <ChatCapabilitiesProvider capabilities={store.get(chatSessionCapabilitiesAtom)}>
        <ChatSessionProvider sessionId={SESSION}>
          <ChatMessageBubble message={message} onRespondPermission={() => true} onRespondInput={() => true} />
        </ChatSessionProvider>
      </ChatCapabilitiesProvider>
    </Provider>
    const mounted = render(view())
    let first = ''
    let second = ''
    try {
      first = mounted.container.textContent ?? ''
      act(() => displayPair(store, true))
      mounted.rerender(view())
      second = mounted.container.textContent ?? ''
      expect(store.get(chatSessionCapabilitiesAtom).images).toBe(true)
    } finally { mounted.unmount() }
    assertNoNewIO()
    expect(first).toContain(IMAGE_REFUSAL_MESSAGE)
    expect(second).toBe(first)
    expectNoInventedAttribution(first)
    expect(first, 'G1_OPERATION_REFUSAL_EXPLANATION_MISSING').toContain(IMAGE_REFUSAL_TITLE)
    expect(first).toContain(NO_MODEL_CONCLUSION)
  })

  it('the real bubble keeps false/unknown unestablished rather than borrowing a positive current pair', () => {
    const message = historyEventsToMessages([imageRefusal(false, 'unknown')])[0]
    const store = createStore()
    store.set(chatSessionIdAtom, SESSION)
    displayPair(store, true)
    const mounted = render(<Provider store={store}>
      <ChatSessionProvider sessionId={SESSION}>
        <ChatMessageBubble message={message} onRespondPermission={() => true} onRespondInput={() => true} />
      </ChatSessionProvider>
    </Provider>)
    let text = ''
    try { text = mounted.container.textContent ?? '' } finally { mounted.unmount() }
    assertNoNewIO()
    expectNoInventedAttribution(text)
    expect(store.get(chatSessionCapabilitiesAtom).images).toBe(true)
    expect(text).toContain(IMAGE_REFUSAL_MESSAGE)
    expect(text, 'G1_UNESTABLISHED_REFUSAL_EXPLANATION_MISSING').toContain('Image support has not been established for this model/provider')
  })

  it('legacy invalid/unreadable/quota/context/future frames remain plain failures in live and replay', async () => {
    const hook = await setup()
    let blocks: ContentBlock[] = []
    try {
      for (const frame of LEGACY_ERRORS) {
        hook.emit(frame)
        hook.emit({ type: 'error', replaying: true, data: frame })
      }
      blocks = errors(hook.result.current.messages)
    } finally { hook.unmount() }
    assertNoNewIO()
    expect(blocks).toHaveLength(2 * LEGACY_ERRORS.length)
    for (const [index, frame] of LEGACY_ERRORS.entries()) {
      expect(blocks[2 * index].content).toBe(frame.message)
      expect(blocks[2 * index + 1].content).toBe(frame.message)
      expect(blocks[2 * index].metadata?.image_diagnostic).toBeUndefined()
      expect(blocks[2 * index + 1].metadata?.image_diagnostic).toBeUndefined()
    }
  })

  it('absent/null/malformed diagnostics do not create an image conclusion in the real bubble', () => {
    for (const diagnostic of MALFORMED_DIAGNOSTICS) {
      const frame = imageRefusal(false, 'catalog')
      if (diagnostic === undefined) delete frame.image_diagnostic
      else frame.image_diagnostic = diagnostic
      const message = historyEventsToMessages([frame])[0]
      const mounted = render(<Provider store={createStore()}>
        <ChatMessageBubble message={message} onRespondPermission={() => true} onRespondInput={() => true} />
      </Provider>)
      let text = ''
      try { text = mounted.container.textContent ?? '' } finally { mounted.unmount() }
      expect(text).toContain(IMAGE_REFUSAL_MESSAGE)
      expectNoInventedAttribution(text)
      expect(text).not.toContain(NO_MODEL_CONCLUSION)
    }
    assertNoNewIO()
  })
})
