import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { Provider, createStore } from 'jotai'
import type { ReactNode } from 'react'
import { eventBusStatusAtom, noteRefreshAtom, planRefreshAtom, skillRefreshAtom } from '@/atoms'
import type { CrudEvent } from '@/types'

let missed: ((n: number) => void) | null = null
let handler: ((e: CrudEvent) => void) | null = null
vi.mock('../useEventBus', () => ({
  useEventBus: (cb: (e: CrudEvent) => void, onMissed: (n: number) => void) => {
    handler = cb
    missed = onMissed
  },
}))

import { useCrudEventRefresh } from '../useCrudEventRefresh'

describe('useCrudEventRefresh', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('bumps skillRefreshAtom on a skill CRUD event', () => {
    const store = createStore()
    const wrapper = ({ children }: { children: ReactNode }) => (
      <Provider store={store}>{children}</Provider>
    )
    renderHook(() => useCrudEventRefresh(), { wrapper })
    act(() => {
      handler!({
        entity_type: 'skill',
        action: 'updated',
        entity_id: 's1',
        payload: {},
        timestamp: '',
      })
      vi.advanceTimersByTime(600)
    })
    expect(store.get(skillRefreshAtom)).toBe(1)
  })

  it('invalidates all existing refresh counters after each missed frame', () => {
    const store = createStore()
    const wrapper = ({ children }: { children: ReactNode }) => <Provider store={store}>{children}</Provider>
    renderHook(() => useCrudEventRefresh(), { wrapper })
    const read = () => [planRefreshAtom, noteRefreshAtom, skillRefreshAtom].map((atom) => store.get(atom))
    act(() => missed!(476))
    expect(read()).toEqual([1, 1, 1])
    act(() => missed!(2))
    expect(read()).toEqual([2, 2, 2])
  })

  it('reads again on first connection and after a cut', () => {
    const store = createStore()
    const wrapper = ({ children }: { children: ReactNode }) => (
      <Provider store={store}>{children}</Provider>
    )
    renderHook(() => useCrudEventRefresh(), { wrapper })
    const read = () => [planRefreshAtom, noteRefreshAtom, skillRefreshAtom].map((atom) => store.get(atom))

    act(() => store.set(eventBusStatusAtom, 'connected'))
    expect(read()).toEqual([1, 1, 1])
    act(() => store.set(eventBusStatusAtom, 'reconnecting'))
    expect(read()).toEqual([1, 1, 1])
    act(() => store.set(eventBusStatusAtom, 'connected'))
    expect(read()).toEqual([2, 2, 2])
    act(() => store.set(eventBusStatusAtom, 'disconnected'))
    act(() => store.set(eventBusStatusAtom, 'connected'))
    expect(read()).toEqual([2, 2, 2])
  })
})
