/**
 * Joining a conversation's history with what comes live.
 *
 * The socket is open before the history is read, so that nothing is missed. What was said
 * in the meantime is then in both. The same goes for what is said while the user reads an
 * older page. A tool call has an id that tells it is the same one. A text has none, and
 * would be drawn a second time.
 */
import { getParentToolUseId, serverTimeOf } from '@/utils/chatAssembly'

/** An event is kept as it is told: its two times are the same moment, but for the way to the socket. */
const SAME_MOMENT_MS = 2_000

/** What the wire and the store write around an event, which is not what it says. */
const AROUND = new Set(['id', 'seq', 'created_at'])

type Said = { type?: string; content?: unknown; text?: unknown }

const timeOf = (event: Said) => Date.parse(serverTimeOf(event) ?? '')

function words(event: Said): string {
  const said = Object.entries(event).filter(([name]) => !AROUND.has(name))
  return JSON.stringify(said.sort(([a], [b]) => (a < b ? -1 : 1)))
}

/** What the history shows, and may still come live. */
export class ShownHistory {
  private kept: Array<{ event: Said; at: number }> = []
  private oldest = NaN

  /** Another window is shown: these raw events, the oldest first. `older` says whether a page comes before it. */
  load(events: ReadonlyArray<Said>, older: boolean) {
    this.kept = []
    this.oldest = older && events.length > 0 ? timeOf(events[0]) : NaN
    this.add(events)
  }

  /** The next page is shown below. */
  add(events: ReadonlyArray<Said>) {
    this.kept.push(...events.map((event) => ({ event, at: timeOf(event) })))
  }

  /**
   * Whether this live event is on screen already, or on an older page. The same words at
   * another moment are another event: nothing is hidden for looking like what was said
   * before. To be asked once of each event, in the order they come.
   */
  has(event: Said): boolean {
    const at = timeOf(event)
    // An older server does not say when: nothing tells it from another one.
    if (Number.isNaN(at)) return false
    if (at < this.oldest) return true
    this.kept = this.kept.filter((kept) => kept.at >= at - SAME_MOMENT_MS)
    if (event.type === 'stream_delta') return this.kept.some((kept) => isPart(event, kept.event))
    // It is recognised by its id where it is drawn.
    if ('id' in event) return false
    const same = this.kept.findIndex(
      (kept) => kept.event.type === event.type && kept.at <= at + SAME_MOMENT_MS && words(kept.event) === words(event),
    )
    // Each one answers for one event only.
    if (same >= 0) this.kept.splice(same, 1)
    return same >= 0
  }
}

/** A fragment is never kept, only the text that it is a part of. That one comes after it. */
function isPart(fragment: Said, whole: Said): boolean {
  return (
    whole.type === 'assistant_text' &&
    getParentToolUseId(whole) === getParentToolUseId(fragment) &&
    String(whole.content).includes(String(fragment.text))
  )
}
