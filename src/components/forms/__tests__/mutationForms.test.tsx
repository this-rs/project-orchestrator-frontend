import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { CreateConstraintForm } from '../CreateConstraintForm'
import { EditTaskForm } from '../EditTaskForm'
import type { CreateConstraintFormData } from '../CreateConstraintForm'
import type { EditTaskFormData } from '../EditTaskForm'

function ConstraintHarness({ submit }: { submit: (data: CreateConstraintFormData) => Promise<void> }) {
  const form = CreateConstraintForm({ onSubmit: submit })
  return <>{form.fields}<button onClick={() => void form.submit()}>submit</button>
    <button onClick={() => form.reset({ id: 'c', description: 'saved', constraint_type: 'testing', enforced_by: 'cargo test' })}>edit</button></>
}
const initial = { title: 'test', description: 'keep', priority: 5, tags: ['old'] }
function TaskHarness({ submit }: { submit: (data: EditTaskFormData) => Promise<void> }) {
  const form = EditTaskForm({ initialValues: initial, onSubmit: submit })
  return <>{form.fields}<button onClick={() => void form.submit()}>submit</button></>
}

describe('form submissions preserve the intention to clear', () => {
  it('sends an enforceable constraint and can clear it when editing', async () => {
    const submit = vi.fn().mockResolvedValue(undefined)
    render(<ConstraintHarness submit={submit} />)
    fireEvent.change(screen.getByLabelText('Description'), { target: { value: 'test every field' } })
    fireEvent.change(screen.getByLabelText('Enforced by'), { target: { value: '  cargo test  ' } })
    fireEvent.click(screen.getByText('submit'))
    await waitFor(() => expect(submit).toHaveBeenLastCalledWith({
      constraint_type: 'other', description: 'test every field', enforced_by: 'cargo test',
    }))
    fireEvent.click(screen.getByText('edit'))
    fireEvent.change(screen.getByLabelText('Enforced by'), { target: { value: '' } })
    fireEvent.click(screen.getByText('submit'))
    await waitFor(() => expect(submit).toHaveBeenLastCalledWith({
      constraint_type: 'testing', description: 'saved', enforced_by: '',
    }))
  })
  it('sends [] rather than undefined after removing the last tag', async () => {
    const submit = vi.fn().mockResolvedValue(undefined)
    render(<TaskHarness submit={submit} />)
    fireEvent.change(screen.getByLabelText('Tags'), { target: { value: '' } })
    fireEvent.click(screen.getByText('submit'))
    await waitFor(() => expect(submit).toHaveBeenCalledWith(expect.objectContaining({ tags: [] })))
  })
})
