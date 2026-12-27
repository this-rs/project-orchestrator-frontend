import type { Workspace } from '@/types'
import type { workspacesApi } from './workspaces'

type Edit = { name: string; slug: string; description: string }

// Return the original object for a no-op, or null if a committed change could not be verified.
// An unconfirmed PATCH must not be retried under the previous address.
export async function editWorkspace(
  api: Pick<typeof workspacesApi, 'update' | 'get'>,
  before: Workspace,
  fields: Edit,
): Promise<Workspace | null> {
  const change: Partial<Edit> = {}
  if (before.name !== fields.name) change.name = fields.name
  if (before.slug !== fields.slug) change.slug = fields.slug
  if ((before.description ?? '') !== fields.description) change.description = fields.description
  if (Object.keys(change).length === 0) return before
  const saved = await api.update(before.slug, change)
  const seen = await api.get(fields.slug).catch(() => null)
  if (!seen || !saved || !before.id || before.id !== saved.id || before.id !== seen.id ||
    seen.name !== fields.name || seen.slug !== fields.slug ||
    (seen.description ?? '') !== fields.description) return null
  return seen
}
