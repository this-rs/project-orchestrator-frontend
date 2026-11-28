import { api, buildQuery, ApiError } from './api'
import { getApiBase, isNativeLocal } from './env'
import { transportFetch } from './nativeTransport'
import { getValidToken } from './authManager'
import { tr } from '@/i18n/lazy'
import type {
  DocumentChunkListResponse,
  DocumentDetail,
  DocumentListResponse,
} from '@/types'

interface ListDocumentsParams {
  project_id?: string
  session_id?: string
  limit?: number
  offset?: number
}

export interface UploadOptions {
  /** Attach the document to a project node in the graph. */
  projectId?: string
  /** Attach the document to the chat session it was dropped into. */
  sessionId?: string
  /**
   * Called with 0..100 as the bytes leave the browser.
   *
   * Reaching 100 means the body is sent, NOT that the document exists: the
   * server still has to extract, chunk and embed it. The attachment only
   * becomes usable when `upload` resolves.
   */
  onProgress?: (percent: number) => void
  signal?: AbortSignal
}

/**
 * Upload one file, reporting progress.
 *
 * Deliberately NOT built on `api.post`: `fetch` has no upload-progress event
 * (the streaming request body that would give one is not supported in Safari
 * and needs HTTP/2), and a progress bar that only ever shows 0% then 100% is
 * worse than none on a 30 MB PDF. `XMLHttpRequest` is the only portable way to
 * observe bytes leaving, so this one call drops down to it and reproduces what
 * `request()` does around it: API base, bearer token, cookie credentials, and
 * `ApiError(status, body)` on failure.
 *
 * The status code is preserved verbatim rather than flattened into a generic
 * message — 413, 415 and 422 mean three different things to the person who
 * just dropped a file, and `describeUploadFailure` in
 * `components/chat/attachmentState.ts` turns each into its own sentence.
 */
/**
 * Ceiling on one upload, from the first byte sent to the response.
 *
 * `XMLHttpRequest` has no timeout by default: when a proxy or the server
 * accepts the body and never answers, the attachment stays on "100%" forever
 * and, with a send held behind it, so does the message. A bounded wait turns
 * that into an error on the chip, which is removable and retryable.
 */
export const UPLOAD_TIMEOUT_MS = 180_000

function upload(file: File, options: UploadOptions = {}): Promise<DocumentDetail> {
  const { projectId, sessionId, onProgress, signal } = options

  return new Promise<DocumentDetail>((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('The operation was aborted.', 'AbortError'))
      return
    }

    // The token is fetched (and possibly refreshed) before opening the request,
    // exactly as `request()` does — an expired token on a 30 MB upload would
    // otherwise mean uploading the whole file to earn a 401.
    getValidToken()
      .then((token) => {
        if (signal?.aborted) {
          reject(new DOMException('The operation was aborted.', 'AbortError'))
          return
        }

        const form = new FormData()
        form.append('file', file, file.name)
        if (projectId) form.append('project_id', projectId)
        if (sessionId) form.append('session_id', sessionId)

        if (isNativeLocal()) {
          // No listener to XHR against: the multipart body crosses IPC in one call
          // (no byte-level progress; 0 → 100 on completion).
          const headers: Record<string, string> = {}
          if (token) headers['Authorization'] = `Bearer ${token}`
          // Same deadline as the XHR path: a stalled IPC call ends as a 408, not forever.
          const ctl = new AbortController()
          let timedOut = false
          const onUserAbort = () => ctl.abort()
          signal?.addEventListener('abort', onUserAbort)
          const timer = setTimeout(() => { timedOut = true; ctl.abort() }, UPLOAD_TIMEOUT_MS)
          const finish = () => { clearTimeout(timer); signal?.removeEventListener('abort', onUserAbort) }
          transportFetch(`${getApiBase()}/documents`, { method: 'POST', body: form, headers, signal: ctl.signal })
            .then(async (res) => {
              finish()
              const text = await res.text()
              if (!res.ok) throw new ApiError(res.status, text || `HTTP ${res.status}`)
              try {
                onProgress?.(100)
                resolve(JSON.parse(text) as DocumentDetail)
              } catch {
                throw new ApiError(res.status, tr('app.upload.malformed'))
              }
            })
            .catch((err) => {
              finish()
              if (timedOut) reject(new ApiError(408, tr('app.upload.timedOut')))
              else if (signal?.aborted) reject(new DOMException('The operation was aborted.', 'AbortError'))
              else if (err instanceof ApiError) reject(err)
              else reject(new ApiError(0, tr('app.upload.network')))
            })
          return
        }

        const xhr = new XMLHttpRequest()
        xhr.open('POST', `${getApiBase()}/documents`)
        // Send the HttpOnly refresh cookie, like `credentials: 'include'`.
        xhr.withCredentials = true
        xhr.timeout = UPLOAD_TIMEOUT_MS
        if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`)
        // No Content-Type header: the browser must set it itself so the
        // multipart boundary matches the body it generates.

        const onAbort = () => xhr.abort()
        signal?.addEventListener('abort', onAbort)
        const cleanup = () => signal?.removeEventListener('abort', onAbort)

        if (onProgress) {
          xhr.upload.onprogress = (e) => {
            if (!e.lengthComputable || e.total === 0) return
            onProgress(Math.round((e.loaded / e.total) * 100))
          }
        }

        xhr.onload = () => {
          cleanup()
          if (xhr.status >= 200 && xhr.status < 300) {
            try {
              resolve(JSON.parse(xhr.responseText) as DocumentDetail)
            } catch {
              reject(new ApiError(xhr.status, tr('app.upload.malformed')))
            }
            return
          }
          reject(new ApiError(xhr.status, xhr.responseText || `HTTP ${xhr.status}`))
        }

        xhr.onerror = () => {
          cleanup()
          // Status 0: the request never reached the server (offline, DNS,
          // CORS). Distinct from any HTTP status the server could return.
          reject(new ApiError(0, tr('app.upload.network')))
        }

        xhr.ontimeout = () => {
          cleanup()
          // 408 rather than 0: the request did reach the network, the answer
          // never came — a different advice from "check your connection".
          reject(new ApiError(408, tr('app.upload.timedOut')))
        }

        xhr.onabort = () => {
          cleanup()
          reject(new DOMException('The operation was aborted.', 'AbortError'))
        }

        xhr.send(form)
      })
      .catch(reject)
  })
}

export const documentsApi = {
  upload,

  list: (params: ListDocumentsParams = {}, signal?: AbortSignal) =>
    api.get<DocumentListResponse>(`/documents${buildQuery(params)}`, signal),

  get: (id: string, signal?: AbortSignal) =>
    api.get<DocumentDetail>(`/documents/${id}`, signal),

  /** Extracted text, chunk by chunk, with the byte interval each came from. */
  getChunks: (id: string, signal?: AbortSignal) =>
    api.get<DocumentChunkListResponse>(`/documents/${id}/chunks`, signal),

  remove: (id: string, signal?: AbortSignal) =>
    api.delete<void>(`/documents/${id}`, signal),

  /**
   * URL of the original file.
   *
   * A URL rather than a fetch: `<a href>` / `<img src>` is how the raw bytes
   * get used. Note it carries no bearer token, so it only works where the
   * cookie session does.
   */
  rawUrl: (id: string) => `${getApiBase()}/documents/${id}/raw`,

  /**
   * Open the original file in a new tab. Over IPC there is no URL a tab could
   * load, so the bytes are read first and handed over as an object URL.
   */
  openOriginal: async (id: string): Promise<void> => {
    if (!isNativeLocal()) {
      window.open(`${getApiBase()}/documents/${id}/raw`, '_blank', 'noopener')
      return
    }
    // The window is opened NOW, inside the click (before any await), so a popup
    // blocker lets it through; `noopener` is not used because it makes
    // window.open return null even on success. The opener link is cut by hand
    // before anything is loaded, and the window is closed if the bytes fail.
    const win = window.open('', '_blank')
    if (!win) throw new Error('the browser refused to open the original')
    try {
      win.opener = null
      const blob = await api.blob(`/documents/${id}/raw`)
      const url = URL.createObjectURL(blob)
      win.location.href = url
      setTimeout(() => URL.revokeObjectURL(url), 60_000)
    } catch (err) {
      win.close()
      throw err
    }
  },
}
