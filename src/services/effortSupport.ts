import { api, ApiError } from './api'

const NO_SESSION = '00000000-0000-0000-0000-000000000000'
const asked = new Map<string, Promise<boolean>>()

/**
 * Does this server have the effort route (`PUT /api/chat/sessions/{id}/effort`)?
 *
 * The server announces it nowhere, and the fields of the contract are absent until an engine
 * has run once: a freshly started server would look like an old one, and the first
 * conversation could not choose its effort. So the route's existence is read, without writing
 * anything: a GET on a path that only takes PUT answers 405, an unknown path 404 (or a page).
 * Asked once per server and account; an unclear answer is `false` and is asked again.
 */
export function effortRouteExists(scope: string): Promise<boolean> {
  const known = asked.get(scope)
  if (known) return known
  const request = api.get(`/chat/sessions/${NO_SESSION}/effort`).then(
    () => false,
    (err: unknown) => {
      const status = err instanceof ApiError ? err.status : null
      if (status !== 405 && status !== 404) asked.delete(scope)
      return status === 405
    },
  )
  asked.set(scope, request)
  return request
}
