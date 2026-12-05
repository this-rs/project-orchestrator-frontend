import { useEffect } from 'react'
import { useAtomValue, useStore } from 'jotai'
import { authTokenAtom } from '@/atoms/auth'
import { chatDraftPreviewScopeAtom, chatDraftEffectiveCapabilitiesStateAtom } from '@/atoms/providers'
import { chatApi } from '@/services/chat'
import { getAuthMode } from '@/services/auth'
import { isHumanPreviewToken, normalizeEffectiveCapabilities } from '@/utils/effectiveCapabilities'

export const DRAFT_PREVIEW_DEBOUNCE_MS = 250
const PREVIEW_TIMEOUT_MS = 10_000

/** Draft-only, non-reserving cached facts. Sending a turn always revalidates the route. */
export function useDraftCapabilitiesPreview(): void {
  const scope = useAtomValue(chatDraftPreviewScopeAtom)
  const store = useStore()
  useEffect(() => {
    if (!scope) return
    let alive = true
    const controller = new AbortController()
    let timeout: ReturnType<typeof setTimeout> | undefined
    const current = () => alive && !controller.signal.aborted && store.get(chatDraftPreviewScopeAtom) === scope &&
      isHumanPreviewToken(store.get(authTokenAtom), scope.userId)
    const timer = setTimeout(() => {
      if (!current()) return
      timeout = setTimeout(() => {
        if (current()) store.set(chatDraftEffectiveCapabilitiesStateAtom, { scope, capabilities: null })
        controller.abort()
      }, PREVIEW_TIMEOUT_MS)
      Promise.resolve().then(() => chatApi.previewEffectiveCapabilities(scope.request,
        (token) => current() && getAuthMode() === 'required' && isHumanPreviewToken(token, scope.userId), controller.signal))
        .then((capabilities) => {
          if (current()) store.set(chatDraftEffectiveCapabilitiesStateAtom, { scope, capabilities: normalizeEffectiveCapabilities(capabilities) })
        })
        .catch(() => {
          if (current()) store.set(chatDraftEffectiveCapabilitiesStateAtom, { scope, capabilities: null })
        })
        .finally(() => { clearTimeout(timeout) })
    }, DRAFT_PREVIEW_DEBOUNCE_MS)
    return () => { alive = false; clearTimeout(timer); clearTimeout(timeout); controller.abort() }
  }, [scope, store])
}
