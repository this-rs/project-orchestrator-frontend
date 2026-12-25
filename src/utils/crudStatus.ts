import type { CrudEvent } from '@/types'

/**
 * The status that an event says an entity has now, if it says one: a `status_changed` says it as `new_status`, beside the
 * one it had; an `updated` says what was asked, `status` among the rest.
 */
export function statusNow(event: CrudEvent): string | undefined {
  const said = event.payload?.[event.action === 'status_changed' ? 'new_status' : 'status']
  return typeof said === 'string' ? said : undefined
}
