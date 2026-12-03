import { useCallback, useEffect, useRef, useState } from 'react'
import { providersApi } from '@/services/providers'
import { wizardErrorMessage } from '@/constants/providerWizard'
import { useT } from '@/i18n'
import type { ProviderModel } from '@/types/provider'

/**
 * Model catalog of saved instances (`GET /chat/providers/{id}/models`), cached
 * for 30 seconds (module memory, never storage). A process provider can return
 * only its configured default while discovery starts up, so even a successful
 * non-empty response must expire. Empty lists are not cached. "Refresh" bypasses
 * the cache; only the newest request may write it.
 */
const CATALOG_TTL_MS = 30_000
const cache = new Map<string, { models: ProviderModel[]; readAt: number }>()
// Keep the newest promise even after settlement: readers of a superseded request
// must receive its successor's result (or error), including an empty catalog.
const requests = new Map<string, { promise: Promise<ProviderModel[]>; pending: boolean }>()

/** Normalize an answer that may be `[{id,…}]` or `{ models: [...] }`. */
function toModels(raw: unknown): ProviderModel[] {
  const list = Array.isArray(raw)
    ? raw
    : Array.isArray((raw as { models?: unknown })?.models)
      ? (raw as { models: unknown[] }).models
      : []
  return list.flatMap((m) => {
    if (typeof m === 'string') return [{ id: m }]
    if (m && typeof m === 'object' && typeof (m as { id?: unknown }).id === 'string')
      return [m as ProviderModel]
    return []
  })
}

export function loadModelCatalog(providerId: string, force = false): Promise<ProviderModel[]> {
  const current = requests.get(providerId)
  if (!force && current?.pending) return current.promise
  const cached = cache.get(providerId)
  if (!force && cached && Date.now() - cached.readAt < CATALOG_TTL_MS) return Promise.resolve(cached.models)
  const p: Promise<ProviderModel[]> = Promise.resolve()
    .then(() => providersApi.models(providerId))
    .then((raw) => {
      const newest = requests.get(providerId)
      if (newest && newest.promise !== p) return newest.promise
      const models = toModels(raw)
      // A late response (including one started before sign-out/clear) cannot
      // replace a newer catalog, or erase the newer request's in-flight slot.
      if (newest?.promise === p) {
        if (models.length) cache.set(providerId, { models, readAt: Date.now() })
        else cache.delete(providerId)
      }
      return models
    }, (error: unknown) => {
      const newest = requests.get(providerId)
      if (newest && newest.promise !== p) return newest.promise
      throw error
    })
    .finally(() => {
      const newest = requests.get(providerId)
      if (newest?.promise === p) newest.pending = false
    })
  requests.set(providerId, { promise: p, pending: true })
  return p
}

/** Forget every cached catalog (tests, sign-out). */
export function clearModelCatalogCache(): void {
  cache.clear()
  requests.clear()
}

export interface ModelCatalog {
  models: ProviderModel[] | null
  loading: boolean
  error: string | null
  refresh: () => void
}

/** Catalog of one saved instance; `enabled: false` loads nothing (on demand). */
export function useModelCatalog(
  providerId: string | null | undefined,
  enabled = true
): ModelCatalog {
  const { t } = useT()
  const cached = providerId ? (cache.get(providerId)?.models ?? null) : null
  const latestRequest = useRef<object | null>(null)
  const [state, setState] = useState<{
    id: string | null
    models: ProviderModel[] | null
    loading: boolean
    error: string | null
  }>({
    id: providerId ?? null,
    models: cached,
    loading: false,
    error: null,
  })

  useEffect(() => {
    if (!providerId || !enabled) return
    const request = {}
    latestRequest.current = request
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loading flag of an external fetch
    setState((s) => ({
      id: providerId,
      models: s.id === providerId ? s.models : (cache.get(providerId)?.models ?? null),
      loading: true,
      error: null,
    }))
    loadModelCatalog(providerId)
      .then((models) => request === latestRequest.current && setState({ id: providerId, models, loading: false, error: null }))
      .catch(
        (err) =>
          request === latestRequest.current &&
          setState((s) => ({
            ...s,
            id: providerId,
            loading: false,
            error: wizardErrorMessage(err, t),
          }))
      )
    return () => {
      latestRequest.current = null
    }
  }, [providerId, enabled, t])

  const refresh = useCallback(() => {
    if (!providerId || !enabled) return
    const request = {}
    latestRequest.current = request
    setState((s) => ({ ...s, id: providerId, loading: true, error: null }))
    loadModelCatalog(providerId, true)
      .then((models) => request === latestRequest.current && setState({ id: providerId, models, loading: false, error: null }))
      .catch((err) =>
        request === latestRequest.current && setState((s) => ({ ...s, id: providerId, loading: false, error: wizardErrorMessage(err, t) }))
      )
  }, [providerId, enabled, t])

  const sameId = state.id === (providerId ?? null)
  return {
    models: sameId ? state.models : cached,
    loading: enabled && sameId && state.loading,
    error: sameId ? state.error : null,
    refresh,
  }
}
