/**
 * T8 (plan Full API) — a conversation created from OUTSIDE this browser (an
 * MCP `chat(send_message)` with no `session_id`) must show up in the list
 * without a refresh.
 *
 * What the application does, end to end on the client side, and what this
 * test pins:
 *   1. `/ws/events` delivers `chat_session / created` (no `project_id`);
 *   2. `useCrudEventRefresh` (mounted once in `MainLayout`) debounces it and
 *      bumps `chatSessionRefreshAtom`;
 *   3. `SessionList` re-reads the window already on screen (`reconcile`):
 *      no spinner, no remount, and the new row is there.
 *
 * The transport itself is NOT under test (the bus is a fake), only the
 * consumption: the chain from the frame to the row. `listSessions` is a mock,
 * so this proves nothing about the server's scoping of the list — a session
 * the server would not return (no workspace, no project) is a question for a
 * real instance, not for this file.
 *
 * Run with: npx vitest run src/components/chat/SessionList.mcpCreated.test.tsx
 */
import '@testing-library/jest-dom/vitest'
import { describe, it, expect, vi, beforeEach, beforeAll } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { createElement } from 'react'
import { Provider, createStore } from 'jotai'
import { chatSessionRefreshAtom } from '@/atoms'
import type { ChatSession, CrudEvent } from '@/types'

const hoisted = vi.hoisted(() => {
  const g = globalThis as { CSS?: { supports?: unknown } }
  g.CSS = { ...(g.CSS ?? {}), supports: () => false }
  return {
    listSessions: vi.fn(),
    deleteSession: vi.fn(),
    renameSession: vi.fn(),
    searchMessages: vi.fn(),
    getLiveActivity: vi.fn(),
    listProjects: vi.fn(),
    /** Subscribers of the fake CRUD event bus (`getEventBus().on`). */
    busHandlers: new Set<(e: CrudEvent) => void>(),
    missed: new Set<(count: number) => void>(),
    connectCalls: 0,
  }
})

// The fake bus carries what BOTH consumers need: `SessionList` (`on`) and the
// real `useEventBus` behind `useCrudEventRefresh` (`onStatus`, `status`,
// `connect`). Nothing is sent over a socket.
vi.mock('@/services', () => ({
  chatApi: {
    listSessions: hoisted.listSessions,
    deleteSession: hoisted.deleteSession,
    renameSession: hoisted.renameSession,
    searchMessages: hoisted.searchMessages,
    getLiveActivity: hoisted.getLiveActivity,
  },
  workspacesApi: { listProjects: hoisted.listProjects },
  getEventBus: () => ({
    status: 'connected',
    connect: () => {
      hoisted.connectCalls += 1
    },
    onStatus: () => () => {},
    onMissed: (fn: (count: number) => void) => {
      hoisted.missed.add(fn)
      return () => hoisted.missed.delete(fn)
    },
    on: (fn: (e: CrudEvent) => void) => {
      hoisted.busHandlers.add(fn)
      return () => hoisted.busHandlers.delete(fn)
    },
  }),
}))

vi.mock('@/hooks', () => ({
  useWorkspaceSlug: () => 'main-ws',
  useActiveRunTracker: () => new Map(),
  useDetachedRuns: () => ({ runs: [], isLoading: false, hasActiveRuns: false, refresh: () => {} }),
}))

import { SessionList } from './SessionList'
// The real hook, by its own path: `@/hooks` (the index) is mocked above, this
// module is not. It is what `MainLayout` mounts in the application.
import { useCrudEventRefresh } from '@/hooks/useCrudEventRefresh'

const iso = (msAgo: number) => new Date(Date.now() - msAgo).toISOString()

function session(id: string, title: string, extra: Partial<ChatSession> = {}): ChatSession {
  return {
    id,
    title,
    cwd: '/Users/alice/app',
    model: 'claude-opus-4-5-20251101',
    created_at: iso(3_600_000),
    updated_at: iso(60_000),
    message_count: 4,
    preview: `preview of ${title}`,
    workspace_slug: 'main-ws',
    ...extra,
  }
}

const PAGE_ONE = [session('s-1', 'First conversation'), session('s-2', 'Second conversation')]

/** The conversation an MCP client opens while the list is on screen. */
const FROM_MCP = session('s-mcp', 'Opened from MCP', {
  created_at: iso(1_000),
  updated_at: iso(1_000),
  message_count: 1,
  preview: 'Bonjour depuis MCP',
})

/** What the server would list right now: mutated by the test as "the MCP call happened". */
let serverRows: ChatSession[] = PAGE_ONE

/** `MainLayout`'s one job here: mount the CRUD → atom bridge beside the list. */
function CrudBridge() {
  useCrudEventRefresh()
  return null
}

function withStore(store = createStore()) {
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(Provider, { store }, children)
  return { store, wrapper }
}

/** Exactly the frame `/ws/events` carries for a session nobody in this browser opened. */
function emitCreatedFromMcp() {
  const event: CrudEvent = {
    entity_type: 'chat_session',
    action: 'created',
    entity_id: FROM_MCP.id,
    payload: { cwd: FROM_MCP.cwd, spawned_by: null },
    timestamp: new Date().toISOString(),
  }
  for (const fn of hoisted.busHandlers) fn(event)
}

function row(title: RegExp | string): HTMLElement {
  const found = screen.getAllByRole('button', { name: title }).find((el) => el.tagName === 'DIV')
  if (!found) throw new Error(`no session row for ${String(title)}`)
  return found
}

/** Listing calls that paint the list (the plan/RFC filter options load with `limit: 100`). */
function listCalls(): { limit: number; offset: number; workspace_slug?: string }[] {
  return hoisted.listSessions.mock.calls
    .map((c) => c[0] as { limit: number; offset: number; workspace_slug?: string })
    .filter((params) => params && params.limit !== 100)
}

beforeAll(() => {
  class IO {
    observe() {}
    disconnect() {}
    unobserve() {}
  }
  vi.stubGlobal('IntersectionObserver', IO)
})

beforeEach(() => {
  vi.clearAllMocks()
  hoisted.busHandlers.clear()
  hoisted.missed.clear()
  hoisted.connectCalls = 0
  serverRows = PAGE_ONE
  hoisted.listSessions.mockImplementation(async () => ({ items: serverRows, has_more: false }))
  hoisted.listProjects.mockResolvedValue([])
  hoisted.searchMessages.mockResolvedValue([])
  hoisted.getLiveActivity.mockResolvedValue({ generated_at: iso(0), sessions: {} })
})

describe('a conversation created from MCP reaches the list without a refresh', () => {
  it('created → refresh atom → reconcile: the row appears, no spinner, no remount', async () => {
    const { store, wrapper } = withStore()
    render(
      <>
        <CrudBridge />
        <SessionList activeSessionId={null} onSelect={vi.fn()} onClose={vi.fn()} embedded />
      </>,
      { wrapper },
    )
    await screen.findByText('First conversation')
    expect(screen.queryByText('Opened from MCP')).not.toBeInTheDocument()
    const before = row(/First conversation/)
    // Initial authentication also reconciles writes between the first GET and subscription.
    const connected = store.get(chatSessionRefreshAtom)
    expect(connected).toBe(1)
    const paintsBefore = listCalls().length

    // The MCP call happened: the server now lists the new conversation first,
    // and `/ws/events` says so. Nothing in this browser sent anything.
    serverRows = [FROM_MCP, ...PAGE_ONE]
    emitCreatedFromMcp()

    // The bridge debounces (500 ms) then bumps the atom the list listens to.
    await waitFor(() => expect(store.get(chatSessionRefreshAtom)).toBe(connected + 1))

    // The list re-reads in place and the new row is on screen.
    await screen.findByText('Opened from MCP')
    expect(listCalls().length).toBe(paintsBefore + 1)

    // Never a spinner: the existing rows stayed mounted — same DOM node.
    expect(screen.queryByText('Loading...')).not.toBeInTheDocument()
    expect(row(/First conversation/)).toBe(before)
    expect(document.contains(before)).toBe(true)

    // The reconcile asked the same scope the user is looking at.
    const last = listCalls()[listCalls().length - 1]
    expect(last.offset).toBe(0)
    expect(last.workspace_slug).toBe('main-ws')
  })

  it('a created event for a session the server does NOT list leaves the list unchanged (and says nothing)', async () => {
    // This is the consumption side only: when the reconcile does not return
    // the session (whatever the server's reason — scoping, access), the list
    // shows nothing new and nothing breaks. Whether the server SHOULD return
    // it is not provable with a mock.
    const { store, wrapper } = withStore()
    render(
      <>
        <CrudBridge />
        <SessionList activeSessionId={null} onSelect={vi.fn()} onClose={vi.fn()} embedded />
      </>,
      { wrapper },
    )
    await screen.findByText('First conversation')
    // Initial authentication also reconciles writes between the first GET and subscription.
    const connected = store.get(chatSessionRefreshAtom)
    expect(connected).toBe(1)
    const paintsBefore = listCalls().length

    emitCreatedFromMcp() // serverRows unchanged: the server did not list it

    await waitFor(() => expect(store.get(chatSessionRefreshAtom)).toBe(connected + 1))
    await waitFor(() => expect(listCalls().length).toBe(paintsBefore + 1))
    expect(screen.queryByText('Opened from MCP')).not.toBeInTheDocument()
    expect(screen.queryByText('Loading...')).not.toBeInTheDocument()
    expect(screen.getByText('First conversation')).toBeInTheDocument()
  })

  it('repairs a lost creation and a lost deletion on the same connection', async () => {
    const { store, wrapper } = withStore()
    const { unmount } = render(
      <>
        <CrudBridge />
        <SessionList activeSessionId={null} onSelect={vi.fn()} onClose={vi.fn()} embedded />
      </>,
      { wrapper },
    )
    await screen.findByText('First conversation')
    const before = row(/First conversation/)
    const connected = store.get(chatSessionRefreshAtom)
    expect(hoisted.missed.size).toBe(1)
    const miss = () => act(() => { for (const fn of hoisted.missed) fn(476) })
    serverRows = [FROM_MCP, ...PAGE_ONE]
    miss()
    await screen.findByText('Opened from MCP')
    serverRows = PAGE_ONE
    miss()
    await waitFor(() => expect(screen.queryByText('Opened from MCP')).not.toBeInTheDocument())
    expect(store.get(chatSessionRefreshAtom)).toBe(connected + 2)
    expect(row(/First conversation/)).toBe(before)
    unmount()
    expect(hoisted.missed.size).toBe(0)
  })
})
