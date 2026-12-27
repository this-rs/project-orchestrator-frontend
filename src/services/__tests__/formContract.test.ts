import { beforeEach, describe, expect, it, vi } from 'vitest'
import cases from '../__fixtures__/form-contract/cases.json'
import type { ConstraintType, NoteType } from '@/types'

const { get, post, patch, put, del } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), put: vi.fn(), del: vi.fn() }))
vi.mock('../api', () => ({ api: { get, post, patch, put, delete: del }, buildQuery: () => '' }))

import { plansApi } from '../plans'
import { tasksApi } from '../tasks'
import { notesApi } from '../notes'
import { commitsApi } from '../commits'
import { projectsApi } from '../projects'
import { workspacesApi } from '../workspaces'
vi.mock('@/refs/slugRegistry', () => ({ rememberSlugs: vi.fn() }))

// Capture the JSON on the wire, not undefined keys in a mock object.
function wire(mock: typeof post) {
  return JSON.parse(JSON.stringify(mock.mock.lastCall?.[1]))
}
beforeEach(() => {
  get.mockReset()
  put.mockReset().mockResolvedValue(undefined)
  del.mockReset().mockResolvedValue(undefined)
  post.mockReset().mockResolvedValue({})
  patch.mockReset().mockResolvedValue(undefined)
})
describe('React form wire equals the Rust fixture', () => {
  it('sets, reads and explicitly clears task execution project', async () => {
    const target = { project_id: 'p2', effective_project_id: 'p2', projects: [{ id: 'p2', name: 'Obrain', slug: 'obrain' }] }
    get.mockResolvedValue(target)
    expect(await tasksApi.getExecutionProject('t')).toEqual(target)
    expect(get).toHaveBeenLastCalledWith('/tasks/t/execution-project')
    await tasksApi.setExecutionProject('t', 'p2')
    expect(put).toHaveBeenLastCalledWith('/tasks/t/execution-project', { project_id: 'p2' })
    await tasksApi.clearExecutionProject('t')
    expect(del).toHaveBeenLastCalledWith('/tasks/t/execution-project')
  })
  it('creates and edits the actual constraint field, including explicit clear', async () => {
    await plansApi.addConstraint('p', { ...cases.constraint, constraint_type: cases.constraint.constraint_type as ConstraintType })
    expect(post.mock.lastCall?.[0]).toBe('/plans/p/constraints')
    expect(wire(post)).toEqual(cases.constraint)
    await plansApi.updateConstraint('c', cases.constraint_clear)
    expect(patch.mock.lastCall?.[0]).toBe('/constraints/c')
    expect(wire(patch)).toEqual(cases.constraint_clear)
  })
  it('preserves empty tags but does not touch missing fields', async () => {
    await tasksApi.update('t', cases.task_tags_clear)
    expect(wire(patch)).toEqual(cases.task_tags_clear)
    await tasksApi.update('t', { title: 'other' })
    expect(wire(patch)).toEqual({ title: 'other' })
  })
  it('translates React null to the explicit clear token of the server', async () => {
    await tasksApi.update('t', { model_alias: null })
    expect(wire(patch)).toEqual(cases.model_alias_clear)
    await tasksApi.update('t', { model_alias: 'fast' })
    expect(wire(patch)).toEqual({ model_alias: 'fast' })
  })
  it('normalizes task dependencies and refuses an ambiguous pair', async () => {
    await plansApi.createTask('p', { description: 'after', dependencies: ['t0'] })
    expect(wire(post)).toEqual({ description: 'after', depends_on: ['t0'] })
    await plansApi.createTask('p', { description: 'after', depends_on: ['t1'] })
    expect(wire(post)).toEqual({ description: 'after', depends_on: ['t1'] })
    expect(() => plansApi.createTask('p', { description: 'ambiguous', depends_on: [], dependencies: [] })).toThrow()
  })
  it('global note omits the project instead of posting an invalid UUID', async () => {
    await notesApi.create({ ...cases.note_global, note_type: cases.note_global.note_type as NoteType, project_id: '' })
    expect(wire(post)).toEqual(cases.note_global)
  })
  it('superseding a global note also omits a blank project', async () => {
    await notesApi.supersede('n', { ...cases.note_global, project_id: '' })
    expect(wire(post)).toEqual(cases.note_global)
  })
  it('reads all plan memberships, adds explicitly and only clears through the separate operation', async () => {
    const projects = [
      { id: 'a', slug: 'this', name: 'this' },
      { id: 'b', slug: 'obrain', name: 'obrain' },
    ]
    get.mockResolvedValueOnce(projects)
    expect(await plansApi.listProjects('p')).toEqual(projects)
    expect(get).toHaveBeenCalledWith('/plans/p/project')
    await plansApi.linkToProject('p', 'b')
    expect(put).toHaveBeenCalledWith('/plans/p/project', { project_id: 'b' })
    expect(del).not.toHaveBeenCalled()
    await plansApi.unlinkFromProject('p')
    expect(del).toHaveBeenCalledWith('/plans/p/project')
  })
  it('paginates the project chooser, including a project outside the first page', async () => {
    get.mockResolvedValueOnce({ items: [{ id: 'a' }], total: 2 })
    get.mockResolvedValueOnce({ items: [{ id: 'b' }], total: 2 })
    expect(await projectsApi.listAll()).toEqual([{ id: 'a' }, { id: 'b' }])
    expect(get).toHaveBeenCalledTimes(2)
  })
  it('converts the project date-only input to midnight UTC', async () => {
    await projectsApi.createMilestone('p', { title: 'm', target_date: '2027-01-27' })
    expect(wire(post)).toEqual({ title: 'm', target_date: '2027-01-27T00:00:00Z' })
    await projectsApi.updateMilestone('m', { target_date: '2027-01-28' })
    expect(wire(patch)).toEqual({ target_date: '2027-01-28T00:00:00Z' })
  })
  it('does not silently lose a workspace milestone date', async () => {
    await workspacesApi.createMilestone('w', { title: 'm', target_date: '2027-01-27' })
    expect(wire(post)).toEqual({ title: 'm', target_date: '2027-01-27T00:00:00Z' })
    await workspacesApi.updateMilestone('m', { target_date: '2027-01-28' })
    expect(wire(patch)).toEqual({ target_date: '2027-01-28T00:00:00Z' })
  })
  it('converts release dates while preserving an existing RFC3339 instant', async () => {
    await projectsApi.createRelease('p', { version: 'v1', target_date: '2027-01-27' })
    expect(wire(post)).toEqual({ version: 'v1', target_date: '2027-01-27T00:00:00Z' })
    await projectsApi.updateRelease('r', { target_date: '2027-01-27T12:15:00+01:00' })
    expect(wire(patch)).toEqual({ target_date: '2027-01-27T12:15:00+01:00' })
  })
  it('registers a commit with hash and reads the returned hash as sha', async () => {
    post.mockResolvedValueOnce({ ...cases.commit, timestamp: '2026-12-26T00:00:00Z' })
    const { hash, ...data } = cases.commit
    const saved = await commitsApi.create({ ...data, sha: hash })
    expect(wire(post)).toEqual(cases.commit)
    expect(saved.sha).toBe(hash)
  })
})
