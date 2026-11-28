# Desktop transport (PO #1343)

The Tauri app has two ways to reach its engine. `src/services/nativeTransport.ts` is the only module that knows the IPC contract.

| Situation | Transport | URLs |
|---|---|---|
| Browser (web) | `fetch` + native `WebSocket`, same origin | relative (`/api`, `/ws/...`) |
| Desktop, HTTP listener OFF (default) **or** ON on another address | Tauri commands + channel (**IPC**) | routes only (`/api`, `/auth`, `/ws/...`) |
| Desktop on an older host, or connected to an HTTP engine | `fetch` + `tauri-plugin-websocket` | `http://localhost:{port}`, `ws://127.0.0.1:{port}` |

The host decides at boot: `po_transport()` → `{ mode: "ipc" | "http", http: { enabled, host, port } }`. A missing command or any error means `http`. The exposure switch only controls the *external* listener; the local WebView stays on IPC either way.

```mermaid
flowchart LR
  UI[api.ts / auth.ts / env.ts] --> TF{transportFetch}
  TF -- ipc --> REQ[po_request] --> HOST[(engine router + cookie jar)]
  TF -- http/web --> F[fetch]
  EB[eventBus / chatWebSocket] --> CW{createWebSocket}
  CW -- ipc --> WS[po_ws_open + Channel] --> HOST
  CW -- tauri http --> PL[plugin-websocket]
  CW -- web --> NW[WebSocket]
```

## Contract (frontend side)

- `po_request({ method, path, headers: [[k,v]], bodyB64? })` → `{ status, headers, body_b64 }`. `path` includes the query. The page never sends or reads `Cookie` / `Set-Cookie`: the host keeps the HttpOnly refresh cookie. Bearer tokens travel in `Authorization`. An IPC failure rejects as `TypeError` so the startup retries still work.
- `po_ws_open({ path, onEvent: Channel })` → id; `po_ws_send({ id, data })`; `po_ws_close({ id, code?, reason? })`. Events: `open | text | binary | close | error`.
- Setup: `read_config` / `generate_config` carry `httpEnabled` (default `false`) and `httpHost` (default `127.0.0.1`, IPv4/IPv6 literal); the port stays `serverPort`. The host validates again and answers `Err(string)`, shown as is.

## Known limits

- Uploads over IPC have no byte-level progress (0 → 100).
- OIDC needs an HTTP redirect target: with the listener OFF, `getOAuthOrigin()` is `null`. Password and no-auth modes work unchanged.
- The architecture diagram index lives in the backend repo (`docs/diagrams/INDEX.yml`); it needs a matching entry there.
