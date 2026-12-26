import type { PaginatedResponse } from '@/types'
import { transientReadFailure } from './readRetry'

type Window<T> = Pick<PaginatedResponse<T>, 'items' | 'total' | 'revision'>

/**
 * Assemble an offset window privately. Never append a suffix from another
 * projection, even if a concurrent delete + insert leaves the total unchanged.
 * Legacy stores (no revision) get a full scan on extension, with weaker checks.
 */
export async function snapshotWindow<T>(
  wanted: number,
  fetch: (offset: number, limit: number) => Promise<PaginatedResponse<T>>,
  key: (item: T) => string,
  current: () => boolean,
  prefix?: Window<T>,
): Promise<Window<T> | undefined> {
  let delay = 50
  while (current()) {
    const previous = prefix?.revision ? prefix : undefined
    prefix = undefined // conflict or transient error: restart at zero
    const items = previous ? [...previous.items] : []
    const ids = new Set(items.map(key))
    let state = previous
    try {
      while (current()) {
        const offset = items.length
        const limit = Math.min(100, wanted - offset)
        const page = await fetch(offset, limit)
        if (!current()) return
        if (state && (state.revision !== page.revision || state.total !== page.total)) break
        if (page.offset !== offset || page.items.length !== Math.min(limit, page.total - offset)) break
        for (const item of page.items) {
          ids.add(key(item))
          items.push(item)
        }
        if (ids.size !== items.length) break
        state = { items, total: page.total, revision: page.revision }
        if (items.length >= Math.min(wanted, page.total)) return state
      }
    } catch (error) {
      if (!transientReadFailure(error)) throw error
    }
    if (!current()) return
    await new Promise(resolve => setTimeout(resolve, delay))
    delay = Math.min(3000, delay * 2)
  }
}
