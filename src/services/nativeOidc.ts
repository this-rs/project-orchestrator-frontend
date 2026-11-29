import type { NativeOidcBeginResponse } from '@/types'

/** Listen before opening the system browser. The engine validates the full return URL. */
export async function waitForNativeOidcReturn(
  attempt: NativeOidcBeginResponse,
  signal: AbortSignal,
): Promise<string> {
  const [{ listen }, { invoke }] = await Promise.all([
    import('@tauri-apps/api/event'),
    import('@tauri-apps/api/core'),
  ])
  signal.throwIfAborted()

  return new Promise((resolve, reject) => {
    let unlisten: (() => void) | undefined
    let settled = false
    const finish = (result: { url: string } | { error: unknown }) => {
      if (settled) return
      settled = true
      signal.removeEventListener('abort', onAbort)
      clearTimeout(deadline)
      unlisten?.()
      if ('url' in result) resolve(result.url)
      else reject(result.error)
    }
    const onAbort = () => finish({ error: signal.reason })
    const deadline = setTimeout(
      () => finish({ error: new Error('Native sign-in transaction expired') }),
      attempt.expires_in * 1000,
    )
    signal.addEventListener('abort', onAbort, { once: true })

    void listen<{ url: string }>('po://oidc-callback', ({ payload }) => {
      if (typeof payload?.url !== 'string') return
      try {
        const states = new URL(payload.url).searchParams.getAll('state')
        if (states.length === 1 && states[0] === attempt.state) finish({ url: payload.url })
      } catch {
        // Ignore a malformed or unrelated event without displaying its contents.
      }
    }, { target: 'main' })
      .then((stop) => {
        if (settled) {
          stop()
          return
        }
        unlisten = stop
        return invoke('open_url', { url: attempt.auth_url })
      })
      .catch((error: unknown) => finish({ error }))
  })
}
