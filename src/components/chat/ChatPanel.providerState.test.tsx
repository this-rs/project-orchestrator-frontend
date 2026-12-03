/**
 * What the chat panel says and disables depending on the provider behind the
 * conversation: empty state without a usable instance, deleted instance,
 * provider badge, and the capability guards that live in the panel
 * (policy-only banner, compaction banner, background tasks, resume).
 *
 * With a backend without provider routes, none of it appears.
 *
 * Run with: npx vitest run src/components/chat/ChatPanel.providerState.test.tsx
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { Provider, createStore } from 'jotai'
import { MemoryRouter } from 'react-router-dom'
import type { ReactNode } from 'react'
import {
  chatBackgroundTasksAtom,
  chatDraftInputAtom,
  chatPanelModeAtom,
  chatSelectedProjectAtom,
  chatSessionCapabilitiesSnapshotAtom,
  chatSessionIdAtom,
  chatSessionModelAtom,
  chatSessionOpenErrorAtom,
  chatSessionProviderAtom,
  chatWorkspaceHasProjectsAtom,
  providersLoadStateAtom,
} from '@/atoms'
import { ApiError } from '@/services/api'
import type { BackgroundTaskInfo, Project } from '@/types'
import type { ProviderCapabilities, ProviderInstance, ProvidersResponse } from '@/types/provider'
import { policyOnlyText, resumeUnsupportedText } from '@/constants/capabilities'
import { instanceMissingComposerText, noProviderComposerText } from '@/constants/providerErrors'

const chatStub = {
  sessionId: null as string | null,
  isSending: false,
  messages: [] as unknown[],
  isStreaming: false,
  isLoadingHistory: false,
  isReplaying: false,
  hasOlderMessages: false,
  isLoadingOlder: false,
  loadOlderMessages: vi.fn(),
  hasNewerMessages: false,
  isLoadingNewer: false,
  loadNewerMessages: vi.fn(),
  hasLiveActivity: false,
  jumpToTail: vi.fn(),
  respondPermission: vi.fn(),
  respondInput: vi.fn(),
  interrupt: vi.fn(),
  changePermissionMode: vi.fn(),
  changeModel: vi.fn(),
  loadSession: vi.fn(),
  newSession: vi.fn(),
  sendMessage: vi.fn(),
  isCompacting: false,
  wsStatus: 'connected',
  sessionMeta: null,
}

const listProviders = vi.fn()
const getLiveActivity = vi.fn()

vi.mock('@/hooks', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/hooks')>()),
  useChat: () => chatStub,
  useDetachedRuns: () => ({ runs: [], hasActiveRuns: false }),
  useVisualViewportHeight: () => undefined,
  useWindowFullscreen: () => false,
  useWorkspaceSlug: () => 'ws',
}))
vi.mock('@/hooks/useChatUrlSync', () => ({ useChatUrlSync: () => undefined }))
vi.mock('@/services/chat', () => ({
  chatApi: {
    getSession: vi.fn().mockResolvedValue(null),
    getLiveActivity: (...a: unknown[]) => getLiveActivity(...a),
  },
}))
vi.mock('@/services/providers', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/services/providers')>()),
  providersApi: { list: (...a: unknown[]) => listProviders(...a), status: vi.fn() },
}))
vi.mock('@/components/discussions/AttachSessionButton', () => ({ AttachSessionButton: () => null }))
vi.mock('@/components/discussions/DiscussionTreeView', () => ({ DiscussionTreeView: () => null }))
vi.mock('./ChatMessages', () => ({ ChatMessages: ({ isCompacting }: { isCompacting?: boolean }) => <div data-testid="messages">{isCompacting ? 'Compacting context' : null}</div> }))
vi.mock('./ComposerDock', () => ({
  ComposerDock: ({ children }: { children: ReactNode }) => <div data-testid="dock">{children}</div>,
}))
// The real composer is tested on its own; here only what the panel hands it matters.
vi.mock('./ChatInput', () => ({
  ChatInput: (props: { disabled?: boolean; disabledReason?: string | null; activity?: { kind: string }[]; question?: { requestId: string } | null; onRespondInput?: (id: string, text: string) => boolean | void }) => (
    <div
      data-testid="input"
      data-disabled={String(!!props.disabled)}
      data-reason={props.disabledReason ?? ''}
      data-question={props.question?.requestId ?? ''}
      onClick={() => props.question && props.onRespondInput?.(props.question.requestId, 'sda')}
      data-activity={(props.activity ?? []).map((a) => a.kind).join(',')}
    />
  ),
}))
vi.mock('./SecretRequestTray', () => ({ SecretRequestTray: () => null }))
vi.mock('./DetachedRunsPanel', () => ({ DetachedRunsPanel: () => null }))
vi.mock('./SessionList', () => ({ SessionList: () => null }))
vi.mock('./ProjectSelect', () => ({ ProjectSelect: () => null }))
vi.mock('./PermissionSettingsPanel', () => ({ PermissionSettingsPanel: () => null }))
vi.mock('./SessionBreadcrumb', () => ({ SessionBreadcrumb: () => null }))

import { ChatPanel } from './ChatPanel'

const instance = (id: string, over: Partial<ProviderInstance> = {}): ProviderInstance => ({
  id,
  kind: id === 'claude-code' ? 'claude_code' : 'openai_compatible',
  label: id === 'claude-code' ? 'Claude Code' : 'Local llama-server',
  health: { status: 'healthy' },
  models: [],
  ...over,
})
const listOf = (...providers: ProviderInstance[]): ProvidersResponse => ({ providers })

type Store = ReturnType<typeof createStore>

function renderPanel(options: { mode?: 'open' | 'fullscreen'; prepare?: (store: Store) => void } = {}) {
  const store = createStore()
  store.set(chatPanelModeAtom, options.mode ?? 'open')
  store.set(chatWorkspaceHasProjectsAtom, true)
  store.set(chatSelectedProjectAtom, { id: 'p1', slug: 'demo', name: 'Demo', root_path: '/repo' } as unknown as Project)
  options.prepare?.(store)
  render(
    <Provider store={store}>
      <MemoryRouter>
        <ChatPanel />
      </MemoryRouter>
    </Provider>,
  )
  return store
}

/** An open conversation on a third-party instance with the given capabilities. */
const onLlama = (capabilities: Partial<ProviderCapabilities>) => (store: Store) => {
  chatStub.sessionId = 's1'
  store.set(chatSessionIdAtom, 's1')
  store.set(chatSessionProviderAtom, { id: 'local-llama', kind: 'openai_compatible', label: 'Local llama-server' })
  store.set(chatSessionModelAtom, 'qwen2.5-coder-32b')
  store.set(chatSessionCapabilitiesSnapshotAtom, capabilities)
}
/** Every capability on, so one test turns exactly one off. */
const FULL: Partial<ProviderCapabilities> = {
  interactive_permissions: true,
  permission_scopes: ['once', 'session'],
  compaction_signal: true,
  thinking: true,
  images: true,
  tools: true,
  background_tasks: true,
  tool_cancel: true,
  native_question: true,
  resume: true,
  subagents: 'nested',
}

const input = () => screen.getByTestId('input')
const ready = (store: Store) => waitFor(() => expect(store.get(providersLoadStateAtom)).toBe('ready'))

beforeEach(() => {
  vi.clearAllMocks()
  Object.assign(chatStub, { sessionId: null, isSending: false, isStreaming: false, isCompacting: false, messages: [], hasNewerMessages: false })
  listProviders.mockResolvedValue(listOf(instance('claude-code'), instance('local-llama')))
  getLiveActivity.mockResolvedValue({ generated_at: '', sessions: {} })
  window.matchMedia = ((q: string) => ({
    matches: false, media: q, onchange: null,
    addEventListener: vi.fn(), removeEventListener: vi.fn(),
    addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(),
  })) as unknown as typeof window.matchMedia
})

describe('new conversation — no usable provider', () => {
  it.each(['open', 'fullscreen'] as const)('%s: shows the no_provider card and disables the composer with the reason', async (mode) => {
    listProviders.mockResolvedValue(
      listOf(
        instance('claude-code', { health: { status: 'auth_required' } }),
        instance('local-llama', { allowed_for_project: false }),
      ),
    )
    const store = renderPanel({ mode })
    await ready(store)
    const card = await screen.findByRole('alert')
    expect(card.getAttribute('data-error-code')).toBe('no_provider')
    expect(within(card).getByRole('link', { name: /provider settings/i }).getAttribute('href')).toBe('/providers')
    expect(input().getAttribute('data-disabled')).toBe('true')
    expect(input().getAttribute('data-reason')).toBe(noProviderComposerText())
  })

  it('an empty instance list is "no provider" too', async () => {
    listProviders.mockResolvedValue(listOf())
    const store = renderPanel()
    await ready(store)
    expect((await screen.findByRole('alert')).getAttribute('data-error-code')).toBe('no_provider')
  })

  it('one healthy, allowed instance is enough: no card, composer enabled', async () => {
    const store = renderPanel()
    await ready(store)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(input().getAttribute('data-disabled')).toBe('false')
    expect(input().getAttribute('data-reason')).toBe('')
  })

  it('a backend WITHOUT provider routes: nothing appears, the composer is as it always was', async () => {
    listProviders.mockRejectedValue(new ApiError(404, 'Not Found'))
    const store = renderPanel()
    await waitFor(() => expect(store.get(providersLoadStateAtom)).toBe('unsupported'))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByTestId('provider-badge')).toBeNull()
    expect(screen.queryByTestId('policy-only-banner')).toBeNull()
    expect(input().getAttribute('data-disabled')).toBe('false')
  })

  it('a list that failed to load blocks nothing', async () => {
    listProviders.mockRejectedValue(new Error('offline'))
    const store = renderPanel()
    await waitFor(() => expect(store.get(providersLoadStateAtom)).toBe('error'))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(input().getAttribute('data-disabled')).toBe('false')
  })
})

describe('a conversation that could not be opened — typed card', () => {
  it('Retry sends the unsent message again, with its attachments', async () => {
    const store = renderPanel({
      prepare: (s) =>
        s.set(chatSessionOpenErrorAtom, {
          info: { code: 'endpoint_unreachable', message: 'connection refused', detail: 'ECONNREFUSED' },
          message: 'connection refused',
          text: 'hello',
          attachments: ['doc-1'],
        }),
    })
    await ready(store)
    const card = await screen.findByTestId('session-open-error')
    expect(card.getAttribute('data-error-code')).toBe('endpoint_unreachable')
    fireEvent.click(within(card).getByRole('button', { name: /retry/i }))
    expect(chatStub.sendMessage).toHaveBeenCalledWith(
      'hello',
      { cwd: '/repo', workspaceSlug: 'ws', projectSlug: undefined },
      ['doc-1'],
    )
  })

  it('Retry sends what is in the composer when the text was edited since', async () => {
    const store = renderPanel({
      prepare: (s) => {
        s.set(chatDraftInputAtom, 'hello, edited')
        s.set(chatSessionOpenErrorAtom, {
          info: { code: 'timeout', message: 'timed out', retryable: true },
          message: 'timed out',
          text: 'hello',
          attachments: [],
        })
      },
    })
    await ready(store)
    fireEvent.click(within(await screen.findByTestId('session-open-error')).getByRole('button', { name: /retry/i }))
    expect(chatStub.sendMessage.mock.calls[0][0]).toBe('hello, edited')
  })

  it('the consent card names the project the chat is about', async () => {
    renderPanel({
      prepare: (s) =>
        s.set(chatSessionOpenErrorAtom, {
          info: { code: 'endpoint_not_allowed', message: '', origin: 'https://api.deepseek.com', consent_scope: 'project' },
          message: 'Forbidden',
          text: 'hello',
          attachments: [],
        }),
    })
    const card = await screen.findByTestId('session-open-error')
    expect(within(card).getByRole('link', { name: /consent/i }).getAttribute('href')).toBe('/providers?project=demo#consent')
  })
})

describe('the header does not show the provider or the model', () => {
  // The composer says them, right where the conversation is written; the header keeps its room for
  // the title (a badge there took the whole bar of a narrow docked panel).
  it.each(['open', 'fullscreen'] as const)('%s: a third-party conversation has no provider badge in its header', async (mode) => {
    const store = renderPanel({ mode, prepare: onLlama(FULL) })
    await ready(store)
    expect(screen.queryByTestId('provider-badge')).toBeNull()
    expect(screen.queryByText(/qwen2\.5-coder-32b/)).toBeNull()
  })

  it('a session without provider on a multi-instance server has none either', async () => {
    const store = renderPanel({
      prepare: (s) => {
        chatStub.sessionId = 's1'
        s.set(chatSessionIdAtom, 's1')
        s.set(chatSessionModelAtom, 'claude-opus-4-5-20251101')
      },
    })
    await ready(store)
    expect(screen.queryByTestId('provider-badge')).toBeNull()
  })

  it('a new conversation has none (the picker says it)', async () => {
    const store = renderPanel()
    await ready(store)
    expect(screen.queryByTestId('provider-badge')).toBeNull()
  })
})

describe('the instance of the conversation was deleted', () => {
  it('instance_not_found card, composer disabled with the reason', async () => {
    listProviders.mockResolvedValue(listOf(instance('claude-code')))
    const store = renderPanel({ prepare: onLlama(FULL) })
    await ready(store)
    // Other providers work (claude-code), yet this conversation stays blocked: an error, announced.
    const card = await screen.findByRole('alert')
    expect(card.getAttribute('data-error-code')).toBe('instance_not_found')
    expect(card.getAttribute('data-tone')).toBe('error')
    expect(input().getAttribute('data-disabled')).toBe('true')
    expect(input().getAttribute('data-reason')).toBe(instanceMissingComposerText())

    fireEvent.click(within(card).getByRole('button', { name: /start a new conversation/i }))
    expect(chatStub.newSession).toHaveBeenCalled()
  })

  it('instance_not_found with no other usable provider: an error too, composer disabled', async () => {
    listProviders.mockResolvedValue(listOf(instance('claude-code', { health: { status: 'auth_required' } })))
    const store = renderPanel({ prepare: onLlama(FULL) })
    await ready(store)
    const card = await screen.findByRole('alert')
    expect(card.getAttribute('data-error-code')).toBe('instance_not_found')
    expect(card.getAttribute('data-tone')).toBe('error')
    expect(input().getAttribute('data-disabled')).toBe('true')
    expect(input().getAttribute('data-reason')).toBe(instanceMissingComposerText())
  })

  it('while the list is not loaded, nothing is declared missing', async () => {
    listProviders.mockRejectedValue(new Error('offline'))
    const store = renderPanel({ prepare: onLlama(FULL) })
    await waitFor(() => expect(store.get(providersLoadStateAtom)).toBe('error'))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(input().getAttribute('data-disabled')).toBe('false')
  })
})

describe('remote Claude Code conversation', () => {
  const onRemote = (store: Store) => {
    chatStub.sessionId = 's1'
    store.set(chatSessionIdAtom, 's1')
    store.set(chatSessionProviderAtom, { id: 'claude-code@lab', kind: 'claude_code_remote', label: 'Claude Code' })
    store.set(chatSessionModelAtom, 'claude-sonnet-5')
    store.set(chatSessionCapabilitiesSnapshotAtom, { ...FULL, per_session_mcp: false, tool_cancel: false })
  }

  it('says it has no PO tools (MCP) in this version, and names the machine', async () => {
    listProviders.mockResolvedValue(
      listOf(instance('claude-code'), instance('claude-code@lab', { kind: 'claude_code_remote', label: 'Claude Code' })),
    )
    const store = renderPanel({ prepare: onRemote })
    await ready(store)
    const banner = screen.getByTestId('remote-no-tools-banner')
    expect(banner.textContent).toContain('claude-code@lab')
    expect(banner.textContent).toContain('outils PO (MCP)')
    expect(screen.getByTestId('dock').contains(banner)).toBe(true)
  })

  it('the local Claude Code gets no such banner', async () => {
    const store = renderPanel({
      prepare: (s) => {
        chatStub.sessionId = 's1'
        s.set(chatSessionIdAtom, 's1')
      },
    })
    await ready(store)
    expect(screen.queryByTestId('remote-no-tools-banner')).toBeNull()
  })
})

describe('capability guards of the panel', () => {
  it('interactive_permissions: false — the "Policy only" banner is shown above the composer', async () => {
    const store = renderPanel({ prepare: onLlama({ ...FULL, interactive_permissions: false }) })
    await ready(store)
    const banner = screen.getByTestId('policy-only-banner')
    expect(banner.textContent).toContain(policyOnlyText())
    expect(screen.getByTestId('dock').contains(banner)).toBe(true)
  })

  it('interactive_permissions: true — no banner', async () => {
    const store = renderPanel({ prepare: onLlama(FULL) })
    await ready(store)
    expect(screen.queryByTestId('policy-only-banner')).toBeNull()
  })

  it('compaction_signal: false — no compaction banner, even if a compaction flag is set', async () => {
    chatStub.isCompacting = true
    const store = renderPanel({ prepare: onLlama({ ...FULL, compaction_signal: false }) })
    await ready(store)
    expect(screen.queryByText('Compacting context')).toBeNull()
  })

  it('compaction_signal: true — the banner shows while compacting', async () => {
    chatStub.isCompacting = true
    const store = renderPanel({ prepare: onLlama(FULL) })
    await ready(store)
    expect(screen.getByText('Compacting context')).toBeTruthy()
  })

  const TASKS = [
    { id: 't1', kind: 'bash', description: 'npm run dev', started_at: new Date().toISOString(), last_seen_at: new Date().toISOString(), pid: null },
  ] as unknown as BackgroundTaskInfo[]

  it('background_tasks: false — tracked tasks are not listed in the activity bar', async () => {
    const store = renderPanel({
      prepare: (s) => {
        onLlama({ ...FULL, background_tasks: false })(s)
        s.set(chatBackgroundTasksAtom, TASKS)
      },
    })
    await ready(store)
    expect(input().getAttribute('data-activity')).toBe('')
  })

  it('background_tasks: true — tracked tasks are listed', async () => {
    const store = renderPanel({
      prepare: (s) => {
        onLlama(FULL)(s)
        s.set(chatBackgroundTasksAtom, TASKS)
      },
    })
    await ready(store)
    expect(input().getAttribute('data-activity')).not.toBe('')
  })

  it('resume: false on a session whose process is gone — sending is disabled, with the explanation', async () => {
    getLiveActivity.mockResolvedValue({ generated_at: '', sessions: { s1: { live: false } } })
    const store = renderPanel({ prepare: onLlama({ ...FULL, resume: false }) })
    await ready(store)
    await waitFor(() => expect(input().getAttribute('data-disabled')).toBe('true'))
    expect(input().getAttribute('data-reason')).toBe(resumeUnsupportedText())
    expect(resumeUnsupportedText()).toContain('This provider cannot resume a conversation')
  })

  it('resume: false, session absent from live activity (quiet) — also blocked', async () => {
    const store = renderPanel({ prepare: onLlama({ ...FULL, resume: false }) })
    await ready(store)
    await waitFor(() => expect(input().getAttribute('data-reason')).toBe(resumeUnsupportedText()))
  })

  it('resume: false but the process is alive — the conversation goes on', async () => {
    getLiveActivity.mockResolvedValue({ generated_at: '', sessions: { s1: { live: true } } })
    const store = renderPanel({ prepare: onLlama({ ...FULL, resume: false }) })
    await ready(store)
    await waitFor(() => expect(getLiveActivity).toHaveBeenCalled())
    expect(input().getAttribute('data-disabled')).toBe('false')
  })

  it('resume: false while a turn streams — never blocked, never asked', async () => {
    chatStub.isStreaming = true
    const store = renderPanel({ prepare: onLlama({ ...FULL, resume: false }) })
    await ready(store)
    expect(getLiveActivity).not.toHaveBeenCalled()
    expect(input().getAttribute('data-disabled')).toBe('false')
  })

  it('resume: true — live activity is not even asked', async () => {
    const store = renderPanel({ prepare: onLlama(FULL) })
    await ready(store)
    expect(getLiveActivity).not.toHaveBeenCalled()
    expect(input().getAttribute('data-disabled')).toBe('false')
  })
})

describe('the docked header keeps its room for the title', () => {
  // Seven 28 px buttons left the title about 70 px in a 400 px panel. Four controls stay; the less
  // frequent ones (attach, agent tree, copy, fullscreen) live under the ⋯ menu.
  it('shows four controls and folds the others under the ⋯ menu', async () => {
    const store = renderPanel({ prepare: onLlama(FULL) })
    await ready(store)
    for (const name of ['New chat', 'Permission settings', 'Conversation actions', 'Close']) {
      expect(screen.getByRole('button', { name }), name).toBeTruthy()
    }
    for (const title of ['Fullscreen', 'Copy chat as markdown', 'Agent Tree']) {
      expect(screen.queryByTitle(title), title).toBeNull()
    }
    expect(screen.queryByRole('button', { name: /attach/i })).toBeNull()
  })

  it('the menu offers attach and fullscreen, and fullscreen really switches the panel', async () => {
    const store = renderPanel({ prepare: onLlama(FULL) })
    await ready(store)
    fireEvent.click(screen.getByRole('button', { name: 'Conversation actions' }))
    expect(screen.getByRole('menuitem', { name: /Attach to a plan or task/ })).toBeTruthy()
    fireEvent.click(screen.getByRole('menuitem', { name: 'Fullscreen' }))
    expect(store.get(chatPanelModeAtom)).toBe('fullscreen')
  })

  it('a new conversation has nothing to attach: the entry is not offered', async () => {
    const store = renderPanel()
    await ready(store)
    fireEvent.click(screen.getByRole('button', { name: 'Conversation actions' }))
    expect(screen.queryByRole('menuitem', { name: /Attach to a plan or task/ })).toBeNull()
    expect(screen.getByRole('menuitem', { name: 'Fullscreen' })).toBeTruthy()
  })
})

/** Only a genuinely open question takes over the composer; stale cards never do. */
describe('questions are answered by the main composer', () => {
  const questionMessage = {
    id: 'm1',
    role: 'assistant',
    timestamp: new Date(0),
    blocks: [
      {
        id: 'b1',
        type: 'ask_user_question',
        content: '',
        metadata: {
          tool_call_id: 'q1',
          questions: [{ question: 'Which disk?', header: 'Disk', multiSelect: false, options: [{ label: 'sda' }] }],
        },
      },
    ],
  }

  it('the card is expired (the session is not waiting on anyone) and the composer stays open', async () => {
    const store = renderPanel({
      prepare: (s) => {
        onLlama(FULL)(s)
        chatStub.messages = [questionMessage] as unknown[]
      },
    })
    await ready(store)
    // The panel did read the verdict — the card's state is known, not skipped.
    await waitFor(() => expect(getLiveActivity).toHaveBeenCalled())
    expect(input().getAttribute('data-disabled')).toBe('false')
    expect(input().getAttribute('data-reason')).toBe('')
    expect(input().getAttribute('data-question')).toBe('')
  })

  const awaitingQuestion = () => {
    getLiveActivity.mockResolvedValue({
      generated_at: '',
      sessions: {
        s1: {
          live: true,
          streaming: false,
          pending_permissions: 0,
          monitors: 0,
          bash_tasks: 0,
          state: 'waiting_on_person',
          state_reason: { rule: 'question_open', age_ms: 700 },
        },
      },
    })
  }

  it.each(['open', 'fullscreen'] as const)('%s: the current question and response transport go to the composer', async (mode) => {
    awaitingQuestion()
    const store = renderPanel({
      mode,
      prepare: (s) => {
        onLlama(FULL)(s)
        chatStub.messages = [questionMessage] as unknown[]
      },
    })
    await ready(store)
    await waitFor(() => expect(getLiveActivity).toHaveBeenCalled())
    await waitFor(() => expect(input().getAttribute('data-question')).toBe('q1'))
    expect(input().getAttribute('data-disabled')).toBe('false')
    fireEvent.click(input())
    expect(chatStub.respondInput).toHaveBeenCalledWith('q1', 'sda')
    expect(chatStub.sendMessage).not.toHaveBeenCalled()
  })

  it.each(['history', 'answered', 'new user message'] as const)('%s never resurrects a question despite a stale positive verdict', async (boundary) => {
    awaitingQuestion()
    const store = renderPanel({
      prepare: (s) => {
        onLlama(FULL)(s)
        chatStub.messages = [questionMessage]
        if (boundary === 'history') chatStub.hasNewerMessages = true
        if (boundary === 'answered') chatStub.messages = [questionMessage, {
          ...questionMessage, id: 'm2', blocks: [{ ...questionMessage.blocks[0], id: 'b2', metadata: { ...questionMessage.blocks[0].metadata, tool_call_id: 'q2', submitted: true } }],
        }]
        if (boundary === 'new user message') chatStub.messages = [questionMessage, { id: 'user', role: 'user', blocks: [] }]
      },
    })
    await ready(store)
    expect(input().getAttribute('data-question')).toBe('')
    expect(input().getAttribute('data-disabled')).toBe('false')
  })

})
