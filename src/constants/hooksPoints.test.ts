import { describe, expect, it } from 'vitest'
import { classifyDegradations, degradationMessage, engineGaps, HOOK_POINTS_ENTRY, type DeclaredCapabilities } from './engine'

/** A Codex/ACP-like snapshot: no loop hook, three lifecycle points declared. */
const codexLike: DeclaredCapabilities = {
  hooks: 'none',
  hook_points: {
    session_start: true,
    user_prompt_submit: true,
    before_stop: false,
    before_subagent_stop: false,
    notification: true,
  },
}

describe('the per-point hook line', () => {
  it('names the points applied and the ones never ported', () => {
    const items = classifyDegradations(['hooks', 'hooks_fallback'], codexLike)
    const entry = items.find((item) => item.id === HOOK_POINTS_ENTRY)
    expect(entry).toEqual({
      id: HOOK_POINTS_ENTRY,
      cause: 'harness',
      points: {
        served: 'session_start, user_prompt_submit, notification',
        missing: 'before_tool, after_tool, before_compaction, before_stop, before_subagent_stop',
      },
    })
    const message = degradationMessage(entry!)
    expect(message.key).toBe('session.harness.hook_points')
    expect(message.vars).toEqual({
      served: 'session_start, user_prompt_submit, notification',
      missing: 'before_tool, after_tool, before_compaction, before_stop, before_subagent_stop',
    })
  })

  it('derives the three loop points from hooks, never from hook_points', () => {
    const entry = classifyDegradations(['hooks'], { ...codexLike, hooks: 'in_protocol' }).find(
      (item) => item.id === HOOK_POINTS_ENTRY,
    )
    expect(entry?.points).toEqual({
      served: 'before_tool, after_tool, before_compaction, session_start, user_prompt_submit, notification',
      missing: 'before_stop, before_subagent_stop',
    })
  })

  it('invents no line when the engine declares no hook_points (the old global meaning)', () => {
    expect(
      classifyDegradations(['hooks'], { hooks: 'none' }).some((item) => item.id === HOOK_POINTS_ENTRY),
    ).toBe(false)
    // And nothing when the engine names no missing feature: the banner itself stays closed.
    expect(engineGaps([], codexLike)).toEqual([])
  })
})
