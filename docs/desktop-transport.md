# Desktop transport (PO #1343)

The desktop WebView chooses its transport when the frontend starts.

| Situation | Transport | URLs |
|---|---|---|
| Browser | Same-origin `fetch` and browser `WebSocket` | `/api`, `/auth`, `/ws/...` |
| Native desktop bundle | Tauri commands and channel (IPC) | `/api`, `/auth`, `/ws/...` |
| Legacy desktop bundle | `fetch` and `tauri-plugin-websocket` | `http://localhost:{port}`, `ws://127.0.0.1:{port}` |
| HTTP(S) page inside Tauri, including a legacy OIDC callback | Same-origin `fetch` and browser `WebSocket` | The document's scheme, host, and port |

The native host sets `window.__PO_NATIVE_TRANSPORT__` to `true` on the bundled app origin (`tauri://localhost` or `http(s)://tauri.localhost`). With that marker, the frontend reads the engine and listener state through `po_transport()`. A failed handshake stays in IPC mode and records the error. A legacy bundle reads its port with `get_server_port`. The exposure switch starts or stops the HTTP listener for other clients while the bundle keeps its IPC session.

```mermaid
flowchart LR
  UI[api.ts / auth.ts / env.ts] --> TF{transportFetch}
  TF -- ipc --> REQ[po_request] --> HOST[(engine router + cookie jar)]
  TF -- http/web --> F[fetch]
  EB[eventBus / chatWebSocket] --> CW{createWebSocket}
  CW -- ipc --> WS[po_ws_open + Channel] --> HOST
  CW -- legacy bundle --> PL[plugin-websocket]
  CW -- HTTP page --> NW[WebSocket]
```

## Contract (frontend side)

- `po_transport()` returns `{ transport: "ipc", engine, engineError?, http: { enabled, bindAddr, port, listening, error? } }`.
- `po_request({ request: { method, path, headers?, body?, bodyBase64? } })` returns `{ status, headers, body?, bodyBase64? }`. `path` includes the query. The host manages the HttpOnly refresh cookie. Bearer tokens travel in `Authorization`. An engine startup failure rejects as `TypeError` for the startup retry loop.
- `po_ws_open({ path, onEvent: Channel })` → id; `po_ws_send({ id, data })`; `po_ws_close({ id, code?, reason? })`. Events: `open | text | binary | close | error`.
- `read_config` and `generate_config` carry `httpEnabled` (default `false`) and `httpBindAddr` (default `127.0.0.1`, IPv4 or IPv6 literal). `serverPort` supplies the port. `set_http_exposure({ enabled, bindAddr })` applies the choice and returns the actual listener state.
- The native download fetches the original through IPC and opens a host save dialog with `po_save_original`.
- A provider with a supported native OIDC scheme can complete sign-in through the system browser, PKCE, and the application's native return. A legacy HTTP callback needs an active HTTP listener. Its page uses its own origin for the callback, session, and streams.
- The setup wizard uses the selected HTTP address for its default legacy OIDC callback. A configured `server.public_url` remains the default public callback. To use a separate local address with that public URL, register the local callback with the provider and list its origin in `auth.additional_origins`.
- The setup shortcut for an external Claude Code client uses IPv4 loopback. PO agents launched by the native desktop use their private MCP channel.

## Known limits

- Uploads over IPC have no byte-level progress (0 → 100).
- The paired backend diagram is `docs/diagrams/po-desktop-native-transport.mmd` in Project Orchestrator.
