/**
 * The tabs of the code page over what the API answers, field for field (`docs/api/reference.md` of the backend): the
 * service is the real one, only the transport is not.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import type { ReactNode } from 'react'

const { answers } = vi.hoisted(() => ({ answers: new Map<string, unknown>() }))
vi.mock('@/services/api', async (original) => {
  const get = vi.fn(async (path: string) => {
    const route = path.split('?')[0]
    if (!answers.has(route)) throw new Error(`nothing answers ${path}`)
    return answers.get(route)
  })
  return { ...(await original<object>()), api: { get, post: vi.fn() } }
})
vi.mock('@/hooks', () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn() }) }))

import { CodeArchitectureTab } from './CodeArchitectureTab'
import { CodeExplorerTab } from './CodeExplorerTab'
import { CodeHeritageTab } from './CodeHeritageTab'
import { CodeProcessesTab } from './CodeProcessesTab'

const onOpenFile = vi.fn()

async function search(tab: ReactNode, words: string) {
  render(tab)
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: words } })
  fireEvent.click(screen.getByRole('button', { name: 'Search' }))
}

describe('the code page, over what the API answers', () => {
  beforeEach(() => {
    answers.clear()
    onOpenFile.mockClear()
  })

  it('shows what a search finds', async () => {
    const document = { id: '1', path: '/app/src/lock.rs', language: 'rust', symbols: ['take'], docstrings: '', signatures: [], imports: [] }
    answers.set('/code/search', { hits: [{ document, score: 0.9 }], ranked: { items: [document], total_candidates: 1 } })
    await search(<CodeExplorerTab projectSlug="app" workspaceSlug="ws" onOpenFile={onOpenFile} />, 'take')
    expect(await screen.findByText('lock.rs')).toBeTruthy()
    expect(screen.getByText('1 symbol')).toBeTruthy()
  })

  it('shows how the code is laid out', async () => {
    answers.set('/code/architecture', {
      total_files: 3,
      languages: [{ language: 'rust', file_count: 3, function_count: 12, struct_count: 2 }],
      modules: [{ path: 'src/api', files: 2, functions: 9 }],
      key_files: [{ path: '/app/src/lib.rs', imports: 1, dependents: 2 }],
      orphan_files: [],
      total_orphan_files: 0,
    })
    render(<CodeArchitectureTab projectSlug="app" workspaceSlug="ws" onOpenFile={onOpenFile} />)
    expect(await screen.findByText('12 functions')).toBeTruthy()
    const modules = screen.getByRole('list', { name: 'Modules' })
    expect(within(modules).getByText('9 functions')).toBeTruthy()
  })

  it('shows what a class extends, what extends it, and who implements an interface', async () => {
    answers.set('/code/class-hierarchy', {
      type_name: 'Round',
      parents: [{ name: 'Shape', path: '/app/shapes.ts', depth: 1 }, { name: 'Drawn', path: '/app/drawn.ts', depth: 2 }],
      children: [{ name: 'Disc', path: '/app/disc.ts', depth: 1 }],
    })
    answers.set('/code/subclasses', { class_name: 'Round', subclasses: [{ name: 'Disc', path: '/app/disc.ts', depth: 1, direct: true }], total: 1 })
    answers.set('/code/interface-implementors', { interface_name: 'Round', implementors: [{ name: 'Wheel', path: '/app/wheel.ts' }], total: 1 })
    await search(<CodeHeritageTab />, 'Round')
    for (const says of ['Shape', '/app/drawn.ts', 'Disc', /depth.*2/i]) expect(await screen.findByText(says)).toBeTruthy()
    fireEvent.click(screen.getByRole('tab', { name: /subclass/i }))
    expect(await screen.findByText('/app/disc.ts')).toBeTruthy()
    fireEvent.click(screen.getByRole('tab', { name: /implement/i }))
    expect(await screen.findByText('/app/wheel.ts')).toBeTruthy()
  })

  it('shows where the code starts, and the steps of a process', async () => {
    const process = { id: 'p1', label: 'Take a lock', process_type: 'intra_community', entry_point: 'e', terminal: 'f' }
    answers.set('/code/entry-points', {
      entry_points: [{ id: '/app/main.rs:main:3', name: 'main', file_path: '/app/main.rs', in_degree: 0, out_degree: 7 }],
      total: 1,
    })
    answers.set('/code/processes', { processes: [{ ...process, step_count: 2 }], total: 1 })
    answers.set('/code/processes/detail', {
      ...process,
      steps: [
        { function_id: 'b', name: 'take', file_path: '/app/lock.rs', order: 1 },
        { function_id: 'a', name: 'main', file_path: '/app/main.rs', order: 0 },
      ],
    })
    render(<CodeProcessesTab projectSlug="app" onOpenFile={onOpenFile} />)
    const entries = await screen.findByRole('list', { name: 'Entry points' })
    expect(within(entries).getByText('7')).toBeTruthy()
    fireEvent.click(within(entries).getByRole('button', { name: 'main' }))
    expect(onOpenFile).toHaveBeenCalledWith('/app/main.rs')
    expect(screen.getByText('2 steps')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Take a lock/ }))
    const steps = await screen.findByRole('list', { name: 'Steps of Take a lock' })
    const [first, second] = within(steps).getAllByRole('listitem')
    expect(first.textContent).toContain('main')
    expect(second.textContent).toContain('take')
  })
})
