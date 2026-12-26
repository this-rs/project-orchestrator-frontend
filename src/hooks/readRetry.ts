/** Retry read-only repairs after network failures or temporary API unavailability. */
export function transientReadFailure(error: unknown): boolean {
  const status = (error as { status?: number } | null)?.status
  return error instanceof TypeError || status === 429 || (typeof status === 'number' && status >= 500)
}
