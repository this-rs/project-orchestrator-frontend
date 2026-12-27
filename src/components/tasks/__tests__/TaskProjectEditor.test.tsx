import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { TaskProjectEditor } from '../TaskProjectEditor'

const { read, set, clear } = vi.hoisted(() => ({ read: vi.fn(), set: vi.fn(), clear: vi.fn() }))
vi.mock('@/services/tasks', () => ({
  tasksApi: { getExecutionProject: read, setExecutionProject: set, clearExecutionProject: clear },
}))

const projects = [
  { id: 'a', name: 'This', slug: 'this' },
  { id: 'b', name: 'Obrain', slug: 'obrain' },
]
const inherited = { project_id: null, effective_project_id: 'a', projects }
const assigned = { project_id: 'b', effective_project_id: 'b', projects }

beforeEach(() => {
  read.mockReset().mockResolvedValue(inherited)
  set.mockReset().mockResolvedValue(undefined)
  clear.mockReset().mockResolvedValue(undefined)
})

describe('TaskProjectEditor', () => {
  it('only writes an explicit choice on save, then independently re-reads it', async () => {
    const saved = vi.fn()
    read.mockResolvedValueOnce(inherited).mockResolvedValueOnce(assigned)
    render(<TaskProjectEditor taskId="task" revision="1" disabled={false} onSaved={saved} />)
    const input = await screen.findByLabelText('Execution project')
    fireEvent.change(input, { target: { value: 'b' } })
    expect(set).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText('Save execution project'))
    await waitFor(() => expect(saved).toHaveBeenCalledTimes(1))
    expect(set).toHaveBeenCalledWith('task', 'b')
    expect(read).toHaveBeenCalledTimes(2)
    expect(clear).not.toHaveBeenCalled()
  })

  it('uses DELETE only when explicitly inheriting instead of sending an empty UUID', async () => {
    read.mockResolvedValueOnce(assigned).mockResolvedValueOnce(inherited)
    const saved = vi.fn()
    render(<TaskProjectEditor taskId="task" revision="1" disabled={false} onSaved={saved} />)
    fireEvent.change(await screen.findByLabelText('Execution project'), { target: { value: '' } })
    fireEvent.click(screen.getByText('Save execution project'))
    await waitFor(() => expect(saved).toHaveBeenCalledTimes(1))
    expect(clear).toHaveBeenCalledWith('task')
    expect(set).not.toHaveBeenCalled()
  })

  it('never signals success for an acknowledged no-op', async () => {
    const saved = vi.fn()
    render(<TaskProjectEditor taskId="task" revision="1" disabled={false} onSaved={saved} />)
    fireEvent.change(await screen.findByLabelText('Execution project'), { target: { value: 'b' } })
    fireEvent.click(screen.getByText('Save execution project'))
    expect((await screen.findByRole('alert')).textContent).toContain('The saved execution project did not match the choice')
    expect(saved).not.toHaveBeenCalled()
  })

  it('shows a rejected write without hiding the persisted choice', async () => {
    const saved = vi.fn()
    set.mockRejectedValueOnce(Error('outside plan'))
    render(<TaskProjectEditor taskId="task" revision="1" disabled={false} onSaved={saved} />)
    fireEvent.change(await screen.findByLabelText('Execution project'), { target: { value: 'b' } })
    fireEvent.click(screen.getByText('Save execution project'))
    expect((await screen.findByRole('alert')).textContent).toContain('outside plan')
    expect(saved).not.toHaveBeenCalled()
  })

  it('blocks changes to running tasks', async () => {
    render(<TaskProjectEditor taskId="task" revision="1" disabled onSaved={vi.fn()} />)
    expect((await screen.findByLabelText('Execution project') as HTMLSelectElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: 'Save execution project' }) as HTMLButtonElement).disabled).toBe(true)
    expect(set).not.toHaveBeenCalled()
  })

  it('keeps an invalid explicit target visible for repair', async () => {
    read.mockResolvedValueOnce({ project_id: 'missing', effective_project_id: null, projects })
    render(<TaskProjectEditor taskId="task" revision="1" disabled={false} onSaved={vi.fn()} />)
    const input = await screen.findByLabelText('Execution project')
    expect((input as HTMLSelectElement).value).toBe('missing')
    expect(screen.getAllByText('No valid execution project').length).toBeGreaterThan(0)
  })

  it('reports an unreadable execution project without offering a write', async () => {
    read.mockRejectedValueOnce(Error('unavailable'))
    render(<TaskProjectEditor taskId="task" revision="1" disabled={false} onSaved={vi.fn()} />)
    expect((await screen.findByRole('alert')).textContent).toContain('unavailable')
    expect(screen.queryByText('Save execution project')).toBeNull()
  })
})
