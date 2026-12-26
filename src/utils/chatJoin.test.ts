import { describe, expect, it } from 'vitest'
import { ShownHistory } from './chatJoin'

const T = 1_760_000_000
const text = (content: string, at: number, more: object = {}) => ({ type: 'assistant_text', content, seq: 0, created_at: T + at, ...more })
const part = (words: string, at: number, more: object = {}) => ({ type: 'stream_delta', text: words, seq: 0, created_at: T + at, ...more })
/** As the history has it. */
const kept = (event: object, id: string) => ({ ...event, id, seq: 7 })

/** Of the events that come, those that are left to draw. */
function left<T extends object>(history: object[], coming: T[], older = false): T[] {
  const shown = new ShownHistory()
  shown.load(history, older)
  return coming.filter((event) => !shown.has(event))
}

describe('ShownHistory', () => {
  it('has the text that was kept, with its fragments, and nothing after it', () => {
    const next = [part('An', 5), part('d', 5.1), text('And', 5.2)]
    const coming = [part('On', 1), part('e', 1.1), text('One', 1.2), ...next]
    expect(left([kept(text('One', 1.19), 'r1')], coming)).toEqual(next)
  })

  it('has the first fragments of a text that takes long to say', () => {
    expect(left([kept(text('One, then two', 90), 'r1')], [part('One', 30), part(', then', 60), part(' two', 89)])).toEqual([])
  })

  it('takes the same words at another moment for another event', () => {
    const coming = [text('Done.', 60)]
    expect(left([kept(text('Done.', 1), 'r1')], coming)).toEqual(coming)
  })

  it('lets one event of the history answer for one event only', () => {
    const coming = [text('Done.', 1), text('Done.', 1.5)]
    expect(left([kept(text('Done.', 1), 'r1')], coming)).toEqual([coming[1]])
  })

  it('keeps apart what an agent says from what the agent that it started says', () => {
    const child = { parent_tool_use_id: 'toolu_1' }
    const coming = [part('One', 1, child), part('One', 1), text('One', 1.2), text('One', 1.3, child)]
    expect(left([kept(text('hello', 0), 'r1'), kept(text('One', 1.2), 'r2')], coming)).toEqual([coming[0], coming[3]])
  })

  it('has all that is older than the window, a tool call included: it is on a page before it', () => {
    const coming = [{ type: 'tool_use', id: 'toolu_1', created_at: T + 1 }, text('One', 2), text('Two', 9)]
    expect(left([kept(text('later', 5), 'r9')], coming, true)).toEqual([coming[2]])
    // Nothing comes before the first page: what looks older was stamped by another clock.
    expect(left([kept(text('later', 5), 'r9')], coming, false)).toEqual(coming)
  })

  it('leaves to its id what has one, and what does not say when it was told', () => {
    const coming = [
      { type: 'tool_use', id: 'toolu_1', created_at: T + 1 },
      { type: 'assistant_text', content: 'One', seq: 0 },
      { type: 'stream_delta', text: 'One' },
    ]
    expect(left([coming[0], kept(text('One', 1), 'r1')], coming)).toEqual(coming)
  })

  it('has what the next pages show, and forgets the window that it replaces', () => {
    const shown = new ShownHistory()
    shown.load([kept(text('One', 1), 'r1')], true)
    shown.add([kept(text('Two', 5), 'r2')])
    expect([text('One', 1), text('Two', 5)].map((event) => shown.has(event))).toEqual([true, true])
    shown.load([], false)
    expect(shown.has(text('Two', 5))).toBe(false)
  })
})
