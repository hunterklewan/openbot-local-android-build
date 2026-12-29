# OpenBot v0.97.0 original AgentDock Android asset

This harness builds the upstream **unmodified AgentDock** from public OpenBot source revision
`e848bffcb353eb56b72a88acd79bd9b37378c5ec`, https://github.com/openbot-hub/openbot.
It imports the actual AgentDock component, original AgentDock motion/shelf/chat modules via upstream imports,
original desktop stylesheet and `StaticI18nProvider`, and the pinned upstream Solid/Vite dependencies.
No old Android imitation was relabeled as the official dock.

## Build

On an isolated workspace with Node 24 and upstream pinned Bun 1.4.2:

```sh
git init upstream
git -C upstream remote add origin https://github.com/openbot-hub/openbot.git
GIT_LFS_SKIP_SMUDGE=1 git -C upstream fetch --depth=1 origin e848bffcb353eb56b72a88acd79bd9b37378c5ec
GIT_LFS_SKIP_SMUDGE=1 git -C upstream checkout --detach FETCH_HEAD
bash build-official-dock.sh upstream /path/to/generated/android/app/src/main/assets/openbot-dock
node --experimental-strip-types protocol-fixture.mjs
node smoke-chromium.mjs upstream /path/to/generated/android/app/src/main/assets/openbot-dock/index.html
```

Install dependencies using the exact upstream frozen Bun lockfile with lifecycle scripts ignored. The official tracked source must remain unchanged. Only new files under `.openbot-dock-harness` are introduced in the public checkout. Output is **one inline HTML asset** (`file:///android_asset/openbot-dock/index.html`) plus upstream LICENSE/NOTICE and pinned revision text. A single inline ES module + CSS preserves upstream import.meta URLs without external module/file-URL dependencies. Vite inlines static image/font assets; CSP hashes JS, blocks external connections/images/frames and permits local embedded data/blob assets. No private INF source or user account data is copied into the built file. The upstream license is **PolyForm Noncommercial**, not an OSI open-source license; retain license and notice, honor its noncommercial terms.

The initial actual Vite build succeeded locally using the public lockfile. Output is approximately 47.85MB uncompressed HTML (combined JS/CSS gzip approximately 13.85MB). The initial IIFE compile failed actual Chromium boot with invalid import.meta asset base URLs, so the harness uses an inline ES module to preserve import.meta.url; static asset references are transformed to absolute data WebP URLs. Actual Chromium 158 file:// smoke passed original rail, opening and adding seats, overlay isolation, explicit in-app composer with one-time receipt, and no remote requests/page errors. Native Android/WebView performance and visual parity require testing; the exact upstream motion is being used, not independently claimed as rendered on a real phone.

## Host bridge

The host opens only the bundled asset URL. Disable all non-local navigation, new windows, remote subresources and arbitrary JS bridges. Expose either `window.ReactNativeWebView.postMessage` (inside the app) or `window.OpenBotNativeDock.postMessage` (native overlay). Only send JSON through the narrow event schema below. Never inject a bearer/API key, credentials, raw provider/account settings, file paths, private logs, customer profile metadata or arbitrary tool calls. The actual authenticated backend is outside the WebView.

- On `{"type":"ready"}`, host evaluates `window.OpenBotDockHost.applySnapshot(snapshot)` with a JSON-serialized, bounded payload. Do not concatenate strings into executable JS. Snapshot:
  - `mode:"in-app" | "overlay"` (one mode per WebView instance), `connected:boolean`, `observedAtMs:number` (actual authoritative observation Unix milliseconds), `side:"left" | "right"`, `colorScheme:"dark" | "light"`.
  - `agents:[{id,name,state,avatarSeed?,avatarHue?,avatarColor?,unread?,wait?}]`, `channels:[{id,name,state,memberAgentIds?,unread?,wait?}]`; IDs must be safe opaque host-scoped identifiers that can resolve only in the authorized roster. Avatar images aren't loaded from network. Supply aliases for overlay if name disclosure was not chosen.
  - optional `seats:[{kind:"agent"|"channel",id}]` for initial pinned selection. Default seats come only from real provided agents/groups. Subsequent add/remove/reorder remain dock-local (never delete a real agent/session or move project files).
  - optional in-app-only `chats:[{kind,id,messages:[{id,author:"you"|"agent",body,time}],working,wait?}]`. Overlay mode ignores all chat text even if accidentally provided. Do not inject reasoning, hidden messages, permissions, tool inputs or unrelated conversations.
  - Snapshot becomes stale after 30 seconds or on disconnection; status renders unknown/connecting, not false working/idle. Future observations >5 seconds invalid.
- `setSide("left"|"right")` and `close()` allow trusted host layout controls.
- Outgoing events: `ready`, `seats` with selected seat refs, `openChanged` with seat or null, `openInMain` with seat, `hide`, `settings`, `shape` with advisory bounding rectangles or null, `drag` with upstream phase start/move/end. Native host validates seat IDs against actual roster and only opens known OpenBot screens. Never treat shape as permission to create full-screen touch-catching overlays; Android overlays are rectangular and transparent doesn't imply underlying touch-through.
- In-app-only `send` event is emitted from a recent trusted actual composer click/Enter, only for a fresh connected state, linked currently open known seat, and a plain-text prompt without attachments. The host must enforce the existing authenticated send policy, validate mode, current seat, unique request ID and explicit user action. Return once via `window.OpenBotDockHost.replySend(requestId,{messageId})` or `{error}`; the promise times out after 20s, reports uncertain state, and does not retry. Overlay never dispatches sends. No model/account switching, permissions approval, arbitrary URL launch or arbitrary code execution events.

## QA

The pure protocol fixture checks duplicate ID removal, actual project/roster seat validation, unknown/stale state, overlay chat exclusion, trusted composer gates and one-time receipts. The isolated Chromium browser smoke exercises actual compiled official seat rendering, open, add-menu, no overlay chat preview, in-app explicit composer send to a mock host, one-time receipt, and no external HTTP(S) requests. If a valid Chromium/Google Chrome executable exists, browser smoke must pass before marking runtime verified; verify Android separately. If unavailable (exit 77), label compile-only. No tests contact any actual INF/OpenBot session, send real prompts, or modify user device/account data.
