import { describe, expect, it, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { EditWorkspaceForm } from '../EditWorkspaceForm'
import { editWorkspace } from '@/services/editWorkspace'

const before = { id: 'one', name: 'Before', slug: 'custom-url', description: 'keep',
  created_at: '2026-12-01T10:00:00Z', metadata: { unrelated: true } }
function Harness({ submit }: { submit: () => Promise<void> }) {
  const form = EditWorkspaceForm({ initialValues: before, onSubmit: submit })
  return <>{form.fields}<button onClick={() => void form.submit()}>submit</button></>
}
describe('workspace edits', () => {
  it('keeps a custom address on a name edit', async () => {
    const submit = vi.fn().mockResolvedValue(undefined)
    render(<Harness submit={submit} />)
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: ' After ' } })
    fireEvent.click(screen.getByText('submit'))
    await waitFor(() => expect(submit).toHaveBeenCalledWith({ name: 'After', slug: 'custom-url', description: 'keep' }))
  })
  it('keeps the form open on an invalid slug', () => {
    const submit = vi.fn().mockResolvedValue(undefined)
    render(<Harness submit={submit} />)
    for (const slug of ['a', 'Ab', 'a/b', '-ab', 'ab-', 'a'.repeat(65)]) {
      fireEvent.change(screen.getByLabelText('Slug'), { target: { value: slug } })
      fireEvent.click(screen.getByText('submit'))
      expect(submit).not.toHaveBeenCalled()
    }
  })
  it('targets the original slug, sends only changes, then reads by the new slug', async () => {
    const next = { ...before, description: '', slug: 'after' }
    const api = { update: vi.fn().mockResolvedValue(next), get: vi.fn().mockResolvedValue(next) }
    expect(await editWorkspace(api, before, before)).toBe(before)
    expect(api.update).not.toHaveBeenCalled()
    expect(await editWorkspace(api, before, next)).toBe(next)
    expect(api.update).toHaveBeenCalledExactlyOnceWith('custom-url', { description: '', slug: 'after' })
    expect(api.get).toHaveBeenCalledExactlyOnceWith('after')
  })
  it('refuses another workspace, stale values and failed reads without a second write', async () => {
    const next = { ...before, name: 'After' }
    for (const value of [before, { ...next, id: 'two' }, null]) {
      const api = { update: vi.fn().mockResolvedValue(next),
        get: value ? vi.fn().mockResolvedValue(value) : vi.fn().mockRejectedValue(new Error('offline')) }
      expect(await editWorkspace(api, before, next)).toBeNull()
      expect(api.update).toHaveBeenCalledExactlyOnceWith('custom-url', { name: 'After' })
    }
  })
})
