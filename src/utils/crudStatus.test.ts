import { describe, expect, it } from 'vitest'
import type { CrudEvent } from '@/types'
import { statusNow } from './crudStatus'

const step = (action: CrudEvent['action'], payload: Record<string, unknown>): CrudEvent => ({
  entity_type: 'step',
  action,
  entity_id: 'step-1',
  payload,
  timestamp: '2026-12-25T00:00:00Z',
})

describe('statusNow', () => {
  it('reads the status that a step has reached, as a run or a person announces it', () => {
    const crossed = { old_status: 'pending', new_status: 'in_progress', task_id: 'task-1' }
    expect(statusNow(step('status_changed', crossed))).toBe('in_progress')
  })

  it('reads the status that an update asked for', () => {
    expect(statusNow(step('updated', { status: 'completed' }))).toBe('completed')
  })

  it('says nothing when the event does not', () => {
    expect(statusNow(step('updated', { description: 'read' }))).toBeUndefined()
    expect(statusNow({ ...step('deleted', {}), payload: undefined as never })).toBeUndefined()
  })
})
