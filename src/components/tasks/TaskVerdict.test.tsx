import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'

const submit = vi.fn()
const target = vi.fn()
vi.mock('@/services/tasks', () => ({
  tasksApi: { getExecutionProject: (id: string) => target(id) },
}))
vi.mock('@/services/feedback', () => ({
  feedbackApi: { submit: (...a: unknown[]) => submit(...a) },
}))

import { TaskVerdict } from './TaskVerdict'

beforeEach(() => {
  submit.mockReset()
  target.mockReset().mockResolvedValue({ project_id: null, effective_project_id: null, projects: [] })
})

describe('TaskVerdict', () => {
  it('enregistre un verdict positif pour la tâche', async () => {
    submit.mockResolvedValue({ id: 'f1' })
    render(<TaskVerdict taskId="t1" />)

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Delivered' }))
    })

    expect(submit).toHaveBeenCalledTimes(1)
    expect(submit).toHaveBeenCalledWith({
      target_type: 'task',
      target_id: 't1',
      score: 1,
    })
  })

  it('enregistre un refus avec un score négatif et porte le projet', async () => {
    submit.mockResolvedValue({ id: 'f2' })
    target.mockResolvedValue({ project_id: 'p1', effective_project_id: 'p1', projects: [{ id: 'p2' }, { id: 'p1' }] })
    render(<TaskVerdict taskId="t1" />)

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Not delivered' }))
    })

    expect(submit).toHaveBeenCalledWith({
      target_type: 'task',
      target_id: 't1',
      score: -1,
      project_id: 'p1',
    })
  })

  it('uses the inherited execution project when no override is set', async () => {
    target.mockResolvedValue({ project_id: null, effective_project_id: 'p2', projects: [{ id: 'p2' }] })
    render(<TaskVerdict taskId="t1" />)
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Delivered' }))
    })
    expect(target).toHaveBeenCalledWith('t1')
    expect(submit).toHaveBeenCalledWith(expect.objectContaining({ project_id: 'p2' }))
  })

  it.each([
    { project_id: 'gone', effective_project_id: null, projects: [] },
    { project_id: 'gone', effective_project_id: 'p2', projects: [{ id: 'p2' }] },
    { project_id: null, effective_project_id: 'gone', projects: [{ id: 'p2' }] },
    { project_id: null, effective_project_id: null, projects: [{ id: 'p2' }] },
  ])('does not silently attribute a verdict to another project or global scope %o', async state => {
    target.mockResolvedValue(state)
    render(<TaskVerdict taskId="t1" />)
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Delivered' }))
    })
    expect(submit).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toBeTruthy()
  })

  it('shows a lookup failure and does not send a verdict', async () => {
    target.mockRejectedValueOnce(new Error('unavailable'))
    render(<TaskVerdict taskId="t1" />)
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Delivered' }))
    })
    expect(submit).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toBeTruthy()
  })
})
