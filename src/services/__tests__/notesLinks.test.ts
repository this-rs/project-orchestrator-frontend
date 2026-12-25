/**
 * Detaching a note from what it is about: the entity is one segment of the path, and that of a file has slashes.
 */
import { describe, it, expect, vi } from 'vitest'

const del = vi.fn()
vi.mock('../api', async (orig) => ({
  ...(await orig<typeof import('../api')>()),
  api: { delete: (...a: unknown[]) => del(...a) },
}))

import { notesApi } from '../notes'

describe('notesApi.unlinkFromEntity', () => {
  it('names a file in one segment of the path', async () => {
    await notesApi.unlinkFromEntity('note-1', 'file', 'src/lib.rs')
    expect(del).toHaveBeenCalledWith('/notes/note-1/links/file/src%2Flib.rs')
  })
})
