import { describe, it, expect, vi } from 'vitest'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { classifyDegradations } from '@/constants/engine'
import { EngineBanner } from './EngineBanner'

/** The DeepSeek session of 09/10/2026: engine gaps, images refused by the model, context window probed. */
const DEEPSEEK_DEGRADED = ['message_queue', 'auto_continue', 'nats', 'enrichment', 'images']
const DEEPSEEK_CAPS = { images: false, images_source: 'probed', tools: true, resume: true, context_window: { value: 131072, source: 'probed' } }

describe('classifyDegradations', () => {
  it('sorts the DeepSeek list into engine gaps and one model limit', () => {
    expect(classifyDegradations(DEEPSEEK_DEGRADED, DEEPSEEK_CAPS)).toEqual([
      { id: 'message_queue', cause: 'harness' },
      { id: 'auto_continue', cause: 'harness' },
      { id: 'nats', cause: 'harness' },
      { id: 'enrichment', cause: 'harness' },
      { id: 'images', cause: 'model' },
    ])
  })

  it('hooks and unknown ids are engine gaps', () => {
    expect(classifyDegradations(['hooks', 'brand_new_thing'], null).map((d) => d.cause)).toEqual(['harness', 'harness'])
  })

  it('a capability the model declares present is the engine’s gap, never the model’s', () => {
    expect(classifyDegradations(['images'], { images: true })).toEqual([{ id: 'images_adapter', cause: 'harness' }])
  })

  it('an unknown context window is "not probed yet", a known one says nothing', () => {
    expect(classifyDegradations(['nats'], { context_window: null })).toContainEqual({ id: 'context_window', cause: 'unprobed' })
    expect(classifyDegradations(['nats'], { context_window: { value: 200000, source: 'probed' } })).toEqual([
      { id: 'nats', cause: 'harness' },
    ])
    // Not declared at all: nothing said, nothing shown.
    expect(classifyDegradations(['nats'], {})).toEqual([{ id: 'nats', cause: 'harness' }])
  })

  it('present capabilities yield nothing: no "cannot call tools" or "no long context" for a model that has them', () => {
    const items = classifyDegradations([], { images: true, tools: true, resume: true, context_window: { value: 1, source: 'reported' } })
    expect(items).toEqual([])
  })

  it('nexus_tools is an installation problem, never an engine gap nor a model limit', () => {
    expect(classifyDegradations(['message_queue', 'nexus_tools'], { tools: true })).toEqual([
      // First: the one thing the operator can fix right now.
      { id: 'nexus_tools', cause: 'installation' },
      { id: 'message_queue', cause: 'harness' },
    ])
  })

  it('declared limits are listed even when the engine did not name them', () => {
    expect(classifyDegradations(['nats'], { tools: false })).toContainEqual({ id: 'tools', cause: 'model' })
  })
})

describe('EngineBanner', () => {
  it('shows nothing when the engine lists no missing feature', () => {
    render(<EngineBanner degraded={[]} declared={{ images: false }} />)
    expect(screen.queryByTestId('engine-banner')).toBeNull()
  })

  it('DeepSeek: engine gaps are said to be ours, images the model’s, and nothing else', () => {
    render(<EngineBanner degraded={DEEPSEEK_DEGRADED} declared={DEEPSEEK_CAPS} />)
    const banner = screen.getByTestId('engine-banner')
    expect(banner.getAttribute('role')).toBe('note')

    const harness = screen.getByTestId('engine-banner-harness')
    expect(harness.textContent).toMatch(/Not yet carried by the Project Orchestrator agent engine/)
    expect(harness.textContent).toMatch(/not a limit of the model/)
    expect(harness.textContent).toMatch(/refused instead of queued/)
    expect(harness.textContent).toMatch(/Auto-continue/)
    expect(harness.textContent).toMatch(/NATS/)
    expect(harness.textContent).toMatch(/enrichment/i)
    expect(harness.textContent).not.toMatch(/image/i)

    const model = screen.getByTestId('engine-banner-model')
    expect(model.textContent).toMatch(/Limits of this model or provider/)
    expect(within(model).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['This model does not accept images'])

    // Probed context window, tools present, resume present: none of it is mentioned.
    expect(screen.queryByTestId('engine-banner-unprobed')).toBeNull()
    expect(banner.textContent).not.toMatch(/cannot call tools|resume|context/i)
  })

  it('an unknown context window reads "not probed yet", not "no long context"', () => {
    render(<EngineBanner degraded={['nats']} declared={{ context_window: null }} />)
    const unprobed = screen.getByTestId('engine-banner-unprobed')
    expect(unprobed.textContent).toMatch(/Not measured yet/)
    expect(unprobed.textContent).toMatch(/not probed yet: this does not mean the model lacks a long context/)
  })

  it('each cause is named in words with its own heading, never by colour alone', () => {
    render(<EngineBanner degraded={['hooks', 'images']} declared={{ images: false, images_source: 'configured', context_window: null }} />)
    for (const cause of ['harness', 'model', 'unprobed']) {
      const section = screen.getByTestId(`engine-banner-${cause}`)
      expect(section.getAttribute('aria-label')).toBeTruthy()
      expect(section.textContent).toContain(section.getAttribute('aria-label')!)
    }
  })

  it('keeps an unknown id visible, as an engine gap', () => {
    render(<EngineBanner degraded={['hooks', 'brand_new_thing']} />)
    const harness = screen.getByTestId('engine-banner-harness')
    expect(harness.textContent).toMatch(/Synchronous per-tool hooks are unavailable/)
    expect(harness.textContent).toMatch(/brand new thing: not available yet/)
  })

  it('nexus_tools: tells what to install, under its own installation heading, not "work in progress on our side"', () => {
    render(<EngineBanner degraded={['message_queue', 'nexus_tools']} declared={{ tools: true }} />)
    const installation = screen.getByTestId('engine-banner-installation')
    // Named in words (heading + aria-label), not by colour alone.
    expect(installation.getAttribute('aria-label')).toBe('Missing from this installation')
    expect(installation.textContent).toContain('Missing from this installation')
    const items = within(installation).getAllByRole('listitem')
    expect(items).toHaveLength(1)
    expect(items[0].getAttribute('data-feature')).toBe('nexus_tools')
    expect(items[0].textContent).toMatch(/nexus-tools executable/)
    expect(items[0].textContent).toMatch(/NEXUS_TOOLS_PATH/)
    expect(items[0].textContent).toMatch(/Bash, Read, Edit and WebFetch/)

    const harness = screen.getByTestId('engine-banner-harness')
    expect(harness.textContent).not.toMatch(/nexus/i)
    expect(screen.getByTestId('engine-banner').textContent).not.toMatch(/nexus tools: not available yet/)
  })

  it('resume_after_restart: an installation fact (transcripts inside a git work tree), with what to change', () => {
    expect(classifyDegradations(['resume_after_restart'], { tools: true, resume: true })).toEqual([
      { id: 'resume_after_restart', cause: 'installation' },
    ])
    render(<EngineBanner degraded={['resume_after_restart']} declared={{ tools: true, resume: true }} />)
    const installation = screen.getByTestId('engine-banner-installation')
    const items = within(installation).getAllByRole('listitem')
    expect(items).toHaveLength(1)
    expect(items[0].getAttribute('data-feature')).toBe('resume_after_restart')
    expect(items[0].textContent).toMatch(/does not resume after a server restart/)
    expect(items[0].textContent).toMatch(/git repository/)
    expect(screen.queryByTestId('engine-banner-harness')).toBeNull()
  })
})

/** An ACP agent (backend #725): no sub-agents of its own, and child sessions run for the native harness only. */
const ACP_CAPS = { images: true, tools: true, resume: true, per_session_mcp: true, context_window: { value: 200000, source: 'reported' } }
/** A native session on an endpoint that reports no window (backend #725, `fake_openai`). */
const NATIVE_NO_WINDOW_CAPS = { images: true, tools: true, resume: true, per_session_mcp: true, compaction_signal: true, context_window: null }

describe('EngineBanner — degraded features of backend #725', () => {
  it('subagents has its own sentence: activity not shown, no child-session fallback', () => {
    render(<EngineBanner degraded={['subagents']} declared={ACP_CAPS} />)
    const harness = screen.getByTestId('engine-banner-harness')
    const items = within(harness).getAllByRole('listitem')
    expect(items).toHaveLength(1)
    expect(items[0].getAttribute('data-feature')).toBe('subagents')
    expect(items[0].textContent).toBe('Sub-agent activity is not shown, and the host offers no child-session fallback')
    expect(screen.getByTestId('engine-banner').textContent).not.toMatch(/subagents: not available yet|has no sub-agents/)
  })

  it('compaction with an unknown context window is a model/endpoint fact, not an engine gap', () => {
    expect(classifyDegradations(['compaction'], NATIVE_NO_WINDOW_CAPS)).toEqual([
      { id: 'compaction', cause: 'unprobed' },
      { id: 'context_window', cause: 'unprobed' },
    ])
    render(<EngineBanner degraded={['compaction']} declared={NATIVE_NO_WINDOW_CAPS} />)
    expect(screen.queryByTestId('engine-banner-harness')).toBeNull()
    const unprobed = screen.getByTestId('engine-banner-unprobed')
    const compaction = within(unprobed)
      .getAllByRole('listitem')
      .find((li) => li.getAttribute('data-feature') === 'compaction')
    expect(compaction?.textContent).toBe("The model's context window is unknown, so no automatic compaction happens")
    expect(screen.getByTestId('engine-banner').textContent).not.toMatch(/not done for you yet/)
  })

  it('compaction with a known window and a compaction signal stays an engine gap', () => {
    expect(
      classifyDegradations(['compaction'], { ...NATIVE_NO_WINDOW_CAPS, context_window: { value: 128000, source: 'probed' } }),
    ).toEqual([{ id: 'compaction', cause: 'harness' }])
  })

  it('compaction without a compaction signal stays the provider’s limit, whatever the window', () => {
    expect(classifyDegradations(['compaction'], { ...NATIVE_NO_WINDOW_CAPS, compaction_signal: false })).toContainEqual({
      id: 'compaction',
      cause: 'model',
    })
  })
})

describe('EngineBanner — collapse control', () => {
  it('offers "Collapse into an icon" only when it can be collapsed', () => {
    const { unmount } = render(<EngineBanner degraded={['nats']} declared={null} />)
    expect(screen.queryByRole('button', { name: 'Collapse into an icon' })).toBeNull()
    unmount()
    const onCollapse = vi.fn()
    render(<EngineBanner degraded={['nats']} declared={null} onCollapse={onCollapse} />)
    fireEvent.click(screen.getByRole('button', { name: 'Collapse into an icon' }))
    expect(onCollapse).toHaveBeenCalledOnce()
  })
})

// ---------------------------------------------------------------------------
// Who refuses the images (measured 04/12/2026, a Codex session on a GPT model)
// ---------------------------------------------------------------------------
//
// A Codex/ACP session said "the active model does not take images" while the model
// accepts them: those adapters hard-code `images: false` (nexus `providers/codex/mod.rs`,
// `providers/acp/mod.rs`) and refuse the turn before any request. The panel called it
// a limit of the model — under a note reading "as the provider declares them", which
// the provider never did.

describe('classifyDegradations — an adapter that refuses images itself', () => {
  it('Codex and ACP: the images are OUR gap, the model was never asked', () => {
    expect(classifyDegradations(['hooks', 'images'], { images: false }, 'codex')).toEqual([
      { id: 'hooks', cause: 'harness' },
      { id: 'images_adapter', cause: 'harness' },
    ])
    expect(classifyDegradations(['images'], { images: false }, 'acp')).toEqual([{ id: 'images_adapter', cause: 'harness' }])
  })

  it('a provider that was really asked keeps the model’s limit', () => {
    expect(classifyDegradations(['images'], { images: false, images_source: 'probed' }, 'openai_compatible')).toEqual([{ id: 'images', cause: 'model' }])
    // No provenance on an older backend: unknown is not a model refusal.
    expect(classifyDegradations(['images'], { images: false })).toEqual([{ id: 'images_unprobed', cause: 'unprobed' }])
    // An unknown kind is not a text-only wire: nothing is claimed of it.
    expect(classifyDegradations(['images'], { images: false }, 'some-new-kind')).toEqual([{ id: 'images_unprobed', cause: 'unprobed' }])
  })

  it('the model group never repeats the images once they are ours', () => {
    const items = classifyDegradations(['images'], { images: false, tools: true }, 'codex')
    expect(items.filter((i) => i.id === 'images')).toEqual([])
    expect(items.filter((i) => i.cause === 'model')).toEqual([])
  })
})

describe('EngineBanner — a Codex session and its images', () => {
  it('says "images are not passed to this provider yet", not "the model does not accept them"', () => {
    render(
      <EngineBanner
        degraded={['hooks', 'images']}
        declared={{ images: false, tools: true, resume: true, context_window: { value: 200000, source: 'configured' } }}
        kind="codex"
      />,
    )
    const harness = screen.getByTestId('engine-banner-harness')
    expect(harness.textContent).toMatch(/Images are not passed to this provider yet/)
    expect(harness.textContent).toMatch(/the model itself was never asked/)
    expect(harness.textContent).not.toMatch(/This model does not accept images/)
    expect(screen.queryByTestId('engine-banner-model')).toBeNull()
  })
})


describe('hooks fallback scope', () => {
  it('says the around-turn fallback runs, without promising per-tool synchronism', () => {
    render(<EngineBanner degraded={['hooks_fallback']} />)
    const banner = screen.getByTestId('engine-banner').textContent ?? ''
    expect(banner).toContain('PO runs skills at turn start and redirects after the turn')
    expect(banner).toContain('not synchronously around each tool')
    expect(banner).not.toContain('do not run yet')
  })
  it('does not infer an active fallback from hooks alone (runner or old server)', () => {
    render(<EngineBanner degraded={['hooks']} />)
    const banner = screen.getByTestId('engine-banner').textContent ?? ''
    expect(banner).toContain('may use a fallback around the turn')
    expect(banner).not.toContain('PO runs skills at turn start')
  })
})

describe('EngineBanner — per-point hook support', () => {
  it('renders the partial lifecycle support with interpolated point lists and no braces', () => {
    render(
      <EngineBanner
        degraded={['hooks', 'hooks_fallback']}
        declared={{
          hooks: 'none',
          hook_points: {
            session_start: true,
            user_prompt_submit: true,
            before_stop: false,
            before_subagent_stop: false,
            notification: true,
          },
        }}
      />,
    )

    const banner = screen.getByTestId('engine-banner')
    const points = banner.querySelector('[data-feature="hooks_points"]')
    expect(points?.textContent).toBe(
      'Hook points the engine applies: session_start, user_prompt_submit, notification; not ported: before_tool, after_tool, before_compaction, before_stop, before_subagent_stop',
    )
    expect(banner.textContent).not.toMatch(/[{}]/)
  })

  it('renders no banner when all eight hook points are served and the stale context gap is filtered', () => {
    const { container } = render(
      <EngineBanner
        degraded={['context_window']}
        declared={{
          hooks: 'in_protocol',
          hook_points: {
            session_start: true,
            user_prompt_submit: true,
            before_stop: true,
            before_subagent_stop: true,
            notification: true,
          },
          images: true,
          tools: true,
          resume: true,
          per_session_mcp: true,
          context_window: { value: 200000, source: 'reported' },
        }}
      />,
    )

    expect(screen.queryByTestId('engine-banner')).toBeNull()
    expect(container.innerHTML).toBe('')
  })
})
