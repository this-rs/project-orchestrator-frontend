import { describe, it, expect } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { Provider, createStore } from 'jotai'
import { MemoryRouter } from 'react-router-dom'
import type { ReactNode } from 'react'
import { EntityRenderer } from '../EntityRenderer'
import { CodeRenderer, hasCodeView } from '../CodeRenderer'

function mount(node: ReactNode) {
  return render(
    <Provider store={createStore()}>
      <MemoryRouter>{node}</MemoryRouter>
    </Provider>,
  )
}

const tasks = Array.from({ length: 6 }, (_, i) => ({
  task: { id: `task-${i}`, title: i === 5 ? '' : `Task ${i}`, description: `desc ${i}`, status: i % 2 ? 'completed' : 'pending' },
}))

describe('EntityRenderer', () => {
  it('renders nothing for a non-object result', () => {
    const { container } = mount(<EntityRenderer action="get_plan" parsed="text" />)
    expect(container.innerHTML).toBe('')
  })

  it('renders a plan with its tasks and constraints', () => {
    mount(
      <EntityRenderer
        action="get_plan"
        parsed={{
          plan: { id: 'plan-1', title: 'Big plan', status: 'in_progress', priority: 5, description: 'Plan body', project_id: 'proj-1', created_at: '2026-01-01T00:00:00Z' },
          tasks,
          constraints: [{ description: 'c1' }, { description: 'c2' }, { description: 'c3' }, {}],
        }}
      />,
    )
    expect(screen.getByText('Big plan')).toBeTruthy()
    expect(screen.getByText('Plan body')).toBeTruthy()
    expect(screen.getByText('Task 0')).toBeTruthy()
    expect(screen.getByText('c1')).toBeTruthy()
  })

  it('renders a task with criteria, steps and decisions', () => {
    mount(
      <EntityRenderer
        action="get_task"
        parsed={{
          task: { id: 'task-1', title: 'A task', description: 'Task body', status: 'blocked', priority: 2, plan_id: 'plan-1', tags: ['x'] },
          acceptance_criteria: ['a', 'b', 'c', 'd', 'e'],
          steps: [
            { id: 's1', description: 'step one', status: 'completed' },
            { id: 's2', description: 'step two', status: 'in_progress' },
            { id: 's3', description: 'step three', status: 'skipped' },
            { id: 's4', description: 'step four' },
          ],
          decisions: [{ description: 'choose', chosen_option: 'A' }, { description: 'other' }],
        }}
      />,
    )
    expect(screen.getByText('A task')).toBeTruthy()
    expect(screen.getByText('step two')).toBeTruthy()
    expect(screen.getByText('→ A')).toBeTruthy()
  })

  it('renders a task without title by its description', () => {
    mount(<EntityRenderer action="get_task" parsed={{ id: 't', description: 'only a description' }} />)
    expect(screen.getByText('only a description')).toBeTruthy()
  })

  it('renders project, note, milestone, release and step cards', () => {
    mount(
      <>
        <EntityRenderer action="get_project" parsed={{ slug: 'proj', name: 'Project X', description: 'about', root_path: '/src', last_synced: '2026-01-01T00:00:00Z' }} />
        <EntityRenderer action="get_note" parsed={{ id: 'n1', note_type: 'gotcha', importance: 'high', status: 'active', content: 'note text', tags: ['t'], project_id: 'p' }} />
        <EntityRenderer action="get_milestone" parsed={{ id: 'm1', title: 'Milestone', status: 'open', description: 'ms', target_date: '2026-05-01T00:00:00Z', project_id: 'p', tasks }} />
        <EntityRenderer action="get_release" parsed={{ id: 'r1', version: 'v1.2', title: 'Release', status: 'planned', description: 'rel', target_date: '2026-06-01', project_id: 'p' }} />
        <EntityRenderer action="get_step" parsed={{ id: 'st1', description: 'do it', task_id: 'task-77', verification: 'check it' }} />
      </>,
    )
    expect(screen.getByText('Project X')).toBeTruthy()
    expect(screen.getByText('note text')).toBeTruthy()
    expect(screen.getByText('Milestone')).toBeTruthy()
    expect(screen.getByText('v1.2')).toBeTruthy()
    expect(screen.getByText('check it')).toBeTruthy()
  })

  it('renders generic cards, with ids, objects and a field overflow', () => {
    mount(
      <EntityRenderer
        action="get_decision"
        parsed={{ id: 'd1', title: 'T', status: 'accepted', task_id: 'task-1', meta: { a: 1 }, f1: 1, f2: 2, f3: 3, f4: 4, f5: 5, empty: '' }}
      />,
    )
    expect(screen.getByText('T')).toBeTruthy()
    expect(screen.getByText(/more field/i)).toBeTruthy()
  })

  it('renders a created entity with its card, and a created step', () => {
    mount(
      <>
        <EntityRenderer action="create_plan" parsed={{ id: 'plan-9', title: 'Fresh plan' }} />
        <EntityRenderer action="create_step" parsed={{ id: 'st9', description: 'new step' }} />
      </>,
    )
    expect(screen.getByText('Fresh plan')).toBeTruthy()
    expect(screen.getByText('new step')).toBeTruthy()
  })

  it('confirms updates, deletions and links, with the best navigation target', () => {
    mount(
      <>
        <EntityRenderer action="update_task" parsed={{ updated: true }} toolInput={{ task_id: 'task-1', status: 'completed' }} />
        <EntityRenderer action="delete_note" parsed={{ deleted: true }} toolInput={{ note_id: 'note-1' }} />
        <EntityRenderer action="add_step" parsed={{ added: true }} toolInput={{ task_id: 'task-2' }} />
        <EntityRenderer action="add_decision" parsed={{ added: true }} toolInput={{ task_id: 'task-3' }} />
        <EntityRenderer action="add_constraint" parsed={{ added: true }} toolInput={{ plan_id: 'plan-3' }} />
        <EntityRenderer action="link_commit_to_task" parsed={{ added: true }} toolInput={{ task_id: 'task-4' }} />
        <EntityRenderer action="link_commit_to_plan" parsed={{ added: true }} toolInput={{ plan_id: 'plan-4' }} />
        <EntityRenderer action="update_workspace" parsed={{ updated: true }} toolInput={{ slug: 'ws' }} />
        <EntityRenderer action="update_release" parsed={{ updated: true }} toolInput={{ release_id: 'r' }} />
        <EntityRenderer action="update_milestone" parsed={{ updated: true }} toolInput={{ milestone_id: 'm' }} />
        <EntityRenderer action="update_project" parsed={{ updated: true }} toolInput={{ id: 'p' }} />
        <EntityRenderer action="remove_thing" parsed={{ updated: true }} toolInput={{ plan_id: 'x' }} />
        <EntityRenderer action="unlink_note" parsed={{ updated: true }} />
      </>,
    )
    expect(screen.getAllByText(/parent task/i).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/parent plan/i).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/linked task/i).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/linked plan/i).length).toBeGreaterThan(0)
  })

  it('confirms a richer update and a deletion with a title', () => {
    mount(
      <>
        <EntityRenderer action="update_plan" parsed={{ id: 'plan-1', title: 'Renamed', status: 'approved' }} />
        <EntityRenderer action="delete_release" parsed={{ version: 'v0' }} toolInput={{ release_id: 'rel-1' }} />
        <EntityRenderer action="create_commit" parsed={{ sha: 'abc' }} toolInput={{ plan_id: 'plan-2' }} />
      </>,
    )
    expect(screen.getByText('Renamed')).toBeTruthy()
    expect(screen.getByText('v0')).toBeTruthy()
  })
})

describe('CodeRenderer', () => {
  it('renders nothing for an unknown action', () => {
    const { container } = mount(<CodeRenderer action="nope" parsed={{}} />)
    expect(container.innerHTML).toBe('')
  })

  // The parsed values below are what the API answers, field for field: `docs/api/reference.md` of the backend.
  it('renders the results of every search and copies a path', () => {
    Object.assign(navigator, { clipboard: { writeText: () => Promise.resolve() } })
    const document = (path: string) => ({
      id: path, path, language: 'rust', symbols: ['run'], docstrings: `Says ${path}`, signatures: [], imports: [], project_id: 'p', project_slug: 'app',
    })
    mount(
      <>
        <CodeRenderer action="search_code" parsed={{ hits: [], ranked: { items: [] } }} />
        <CodeRenderer action="search_code" parsed={{ hits: [{ document: document('src/a.rs'), score: 0.9 }], ranked: { items: [] } }} />
        <CodeRenderer action="search_project_code" parsed={[document('src/b.rs')]} />
        <CodeRenderer
          action="find_similar_code"
          parsed={[{ path: 'src/c.rs', line_start: 0, line_end: 0, snippet: 'Looks like it', similarity: 0.4 }]}
        />
      </>,
    )
    for (const path of ['src/a.rs', 'src/b.rs', 'src/c.rs']) expect(screen.getByText(path)).toBeTruthy()
    expect(screen.getAllByText('No results')).toHaveLength(1)
    fireEvent.click(screen.getAllByTitle(/copy/i)[0])
  })

  it('renders file symbols', () => {
    mount(
      <>
        <CodeRenderer action="get_file_symbols" parsed={{ path: 'src/e.rs', language: 'rust', functions: [], structs: [], traits: [], enums: [], imports: [] }} />
        <CodeRenderer
          action="get_file_symbols"
          parsed={{
            path: 'src/a.rs',
            language: 'rust',
            functions: [{ name: 'main', signature: 'fn main()', line: 3, is_async: false, is_public: false, complexity: 1, docstring: null }],
            structs: [{ name: 'Thing', line: 9, is_public: true, docstring: null }],
            traits: ['Store'],
            enums: ['Level'],
            imports: ['std::io'],
          }}
        />
      </>,
    )
    for (const name of ['main', 'Thing', 'Store', 'Level', 'No symbols found']) expect(screen.getByText(name)).toBeTruthy()
  })

  it('renders references grouped by file', () => {
    const reference = (line: number, context: string, reference_type: string) => ({ file_path: 'src/x.rs', line, context, reference_type })
    mount(
      <>
        <CodeRenderer action="find_references" parsed={{ references: [], ranked: { items: [] } }} />
        <CodeRenderer
          action="find_references"
          parsed={{ references: [reference(4, 'called from run', 'call'), reference(9, 'imported via crate::x', 'import')], ranked: { items: [] } }}
        />
      </>,
    )
    expect(screen.getByText('called from run')).toBeTruthy()
    expect(screen.getByText(':9')).toBeTruthy()
  })

  it('renders a call graph, the nearest calls with their file, and its empty state', () => {
    const none = { name: 'alone', file_path: 'src/z.rs', line: 1, defined_in: [], depth: 2, callers: [], callees: [] }
    mount(
      <>
        <CodeRenderer
          action="get_call_graph"
          parsed={{
            ...none,
            callers: ['near', 'far'],
            callees: ['called'],
            caller_details: [{ name: 'near', file_path: 'src/b.rs', confidence: 0.9, reason: 'import-resolved' }],
          }}
        />
        <CodeRenderer action="get_call_graph" parsed={none} />
      </>,
    )
    for (const name of ['near', 'b.rs', 'far', 'called', 'No call graph data']) expect(screen.getByText(name)).toBeTruthy()
  })

  it('renders an impact analysis, the weight of a node and the architecture', () => {
    mount(
      <>
        <CodeRenderer
          action="analyze_impact"
          parsed={{
            target: 'src/core.rs',
            directly_affected: ['src/d.rs'],
            transitively_affected: ['src/d.rs', 'src/e.rs'],
            test_files_affected: [],
            caller_count: 3,
            risk_level: 'high',
            suggestion: 'Look at two files',
          }}
        />
        <CodeRenderer action="get_node_importance" parsed={{ node: 'src/hub.rs', node_type: 'file', risk_level: 'critical', summary: 'Everything goes through it' }} />
        <CodeRenderer
          action="get_architecture"
          parsed={{
            total_files: 12,
            languages: [{ language: 'rust', file_count: 10, function_count: 40, struct_count: 5 }],
            modules: [],
            key_files: [{ path: 'src/a.rs', imports: 1, dependents: 3 }, { path: 'src/b.rs', imports: 0, dependents: 8 }],
            orphan_files: [],
          }}
        />
      </>,
    )
    for (const says of ['src/core.rs', 'src/d.rs', 'src/e.rs', 'Look at two files', 'src/hub.rs', 'Everything goes through it', 'rust: 10', '8']) {
      expect(screen.getByText(says)).toBeTruthy()
    }
  })

  it('renders symbol lists and file dependencies', () => {
    mount(
      <>
        <CodeRenderer
          action="find_trait_implementations"
          parsed={{ trait_name: 'Store', is_external: false, source: null, implementors: [{ type_name: 'Memory', file_path: 'src/m.rs', line: 4 }] }}
        />
        <CodeRenderer
          action="find_type_traits"
          parsed={{ type_name: 'Foo', traits: [{ name: 'Display', full_path: null, file_path: '', is_external: true, source: 'std' }] }}
        />
        <CodeRenderer
          action="get_impl_blocks"
          parsed={{ type_name: 'Foo', impl_blocks: [{ file_path: 'src/f.rs', line_start: 1, line_end: 9, trait_name: null, methods: ['open', 'close'] }] }}
        />
        <CodeRenderer action="get_impl_blocks" parsed={{ type_name: 'Bar', impl_blocks: [] }} />
        <CodeRenderer
          action="get_file_dependencies"
          parsed={{ imports: [{ path: 'src/i.rs', language: 'rust' }], imported_by: [{ path: 'src/j.rs', language: 'rust' }], impact_radius: ['src/j.rs'] }}
        />
      </>,
    )
    for (const says of ['Memory', 'Display', 'open, close', 'No impl blocks found', 'src/i.rs', 'src/j.rs']) expect(screen.getByText(says)).toBeTruthy()
  })

  it('has no view for the reports on the code: they are shown as they are', () => {
    expect(['get_code_communities', 'get_code_health', 'plan_implementation'].some(hasCodeView)).toBe(false)
    expect(['search_code', 'get_file_dependencies'].every(hasCodeView)).toBe(true)
  })
})
