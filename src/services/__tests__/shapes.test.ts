/**
 * What these calls send is what the server takes, and what they give is what the screens read.
 *
 * The answers below are those of the server (`GET /tasks/{id}`, `/plans/{id}`, `/tasks/{id}/blockers`,
 * `/notes/needs-review`), and the bodies those of its requests (`AddDependenciesRequest { depends_on }`,
 * `LinkCommitRequest { commit_hash }`): any other name is refused with 422.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { get, post } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }))
vi.mock('../api', () => ({ api: { get, post }, buildQuery: () => '' }))

import { notesApi } from '../notes'
import { plansApi } from '../plans'
import { tasksApi } from '../tasks'

const task = { id: 't1', title: 'Lock', status: 'pending', description: 'one writer' }

beforeEach(() => {
  get.mockReset()
  post.mockReset().mockResolvedValue(undefined)
})

describe('what is sent', () => {
  it('names a dependency and a commit as the server does', async () => {
    await tasksApi.addDependencies('t1', ['t0'])
    expect(post).toHaveBeenLastCalledWith('/tasks/t1/dependencies', { depends_on: ['t0'] })
    await tasksApi.linkCommit('t1', 'abc1234')
    expect(post).toHaveBeenLastCalledWith('/tasks/t1/commits', { commit_hash: 'abc1234' })
    await plansApi.linkCommit('p1', 'abc1234')
    expect(post).toHaveBeenLastCalledWith('/plans/p1/commits', { commit_hash: 'abc1234' })
  })
})

describe('what is read', () => {
  it('a task has its title and its status, with its steps beside', async () => {
    get.mockResolvedValue({ task, steps: [{ id: 's1' }], decisions: [], depends_on: ['t0'], modifies_files: [] })
    const read = await tasksApi.get('t1')
    expect(read).toMatchObject({ ...task, task, steps: [{ id: 's1' }] })
  })

  it('a plan has its project, and its tasks their id', async () => {
    const plan = { id: 'p1', title: 'Locks', project_id: 'one' }
    get.mockResolvedValue({ plan, tasks: [{ task, steps: [], decisions: [{ id: 'd1' }] }], constraints: [] })
    const read = await plansApi.get('p1')
    expect(read).toMatchObject({ ...plan, plan, constraints: [] })
    expect(read.tasks[0]).toMatchObject({ id: 't1', task, decisions: [{ id: 'd1' }] })
  })

  it.each([
    ['what a task waits for', () => tasksApi.getBlockers('t1')],
    ['what waits for it', () => tasksApi.getBlocking('t1')],
    ['the notes to read again', () => notesApi.getNeedsReview()],
    ['the notes of a thing', () => notesApi.getEntityNotes('task', 't1')],
  ])('%s: the array of the server is a list', async (_, read) => {
    get.mockResolvedValue([{ id: 'a' }, { id: 'b' }])
    expect(await read()).toEqual({ items: [{ id: 'a' }, { id: 'b' }], total: 2 })
    get.mockResolvedValue([])
    expect(await read()).toEqual({ items: [], total: 0 })
  })
})
