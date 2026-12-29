# noggin desktop

Windows-first desktop app for noggin. Electron + Vite + React.

The engine runs in the **main process** behind a transport-agnostic
`noggin-rpc` server; the renderer drives it via `RemoteNoggin`
(`@noggin/rpc`), which optimistically-applies each verb against
a local memory noggin so the UI re-renders without round-trip
latency.

## Structure

```
desktop/
├── package.json
├── electron.vite.config.ts          # main + preload + renderer bundling
├── electron-builder.yml             # packaging + auto-update config
├── tsconfig.json
├── tsconfig.node.json
├── vitest.config.ts
├── src/
│   ├── main/
│   │   ├── index.ts                 # Electron entry; window, native menu, updates,
│   │   │                            #   and the answers to the window's own requests
│   │   ├── engine.ts                # createNogginRpcServer per BrowserWindow
│   │   ├── open-attachment.ts       # open a link or file in its own app
│   │   └── provider-flows-electron.ts # the open and save dialogs
│   ├── preload/
│   │   └── index.ts                 # contextBridge: nogginRpcIpc, dnd
│   └── renderer/
│       ├── index.html
│       └── src/
│           ├── main.tsx
│           ├── App.tsx              # @noggin/ui composition; verbs call noggin.X()
│           ├── desktop-requests.ts  # everything this window asks main for
│           ├── rpc-client.ts        # the one RpcClient, over window.nogginRpcIpc
│           ├── TitleBar.tsx         # app menu + update indicator
│           └── styles.css
└── test/                            # vitest, plus e2e/ (Playwright)
```

The engine is consumed as a workspace dependency (`@noggin/engine`,
wired via `file:../engine` in package.json). No vendored source.

## Architecture

```
┌─────────────── main process ───────────────┐    ┌───────── renderer ────────┐
│                                            │    │                           │
│  Noggin (file:// or memory://)             │    │  RemoteNoggin             │
│   │                                        │    │   ├─ local memory noggin  │
│  createNogginRpcServer                     │    │   ├─ predict / rebase     │
│   ├─ engine providers (file, memory)       │    │   └─ verbs → RpcClient    │
│   ├─ ProviderFlows  ── pickToOpen, create  │    │                           │
│   ├─ settings                              │    │  @noggin/ui (NogginTree,  │
│   └─ requests       ── DesktopRequests     │    │   NogginDetails, …)       │
│   │                                        │    │   │                       │
│  ElectronIpcMainTransport ─◀───────────────┼────┤  ElectronIpcRendererTrans │
│                                            │    │                           │
└──────────────────────── 'noggin-rpc' ──────┘    └───────────────────────────┘
```

The window asks the main process for everything over one channel,
`'noggin-rpc'`: verbs, settings, provider flows, and this app's own
requests (attachments, updates, About, feedback). Updates from main come
back the same way. The protocol is transport-agnostic and could ride
postMessage or a socket equally well.

`BrowserWindow.webPreferences` runs under standard Electron defaults:

```js
{ contextIsolation: true, nodeIntegration: false, sandbox: true }
```

The renderer has no `require`, no `process`, no direct `electron`
import. Two narrowed bridges are published from preload via
`contextBridge.exposeInMainWorld`:

| Surface              | Purpose                                                       |
| -------------------- | ------------------------------------------------------------- |
| `window.nogginRpcIpc`| Narrowed `IpcRendererLike` bound to `'noggin-rpc'`            |
| `window.dnd`         | A dropped file's path, which Electron only offers here        |

## Dev workflow

```bash
cd desktop
npm install
npm run dev        # syncs skill bundle, starts electron-vite in dev mode
```

The dev server hot-reloads the renderer; main and preload restart the
Electron process automatically when they change.

## Build + package

```bash
npm run build      # type-check + bundle main/preload/renderer to out/
npm run package    # build + electron-builder --dir (no installer)
npm run release    # build + electron-builder (.exe NSIS installer in release/)
```

## Test

```bash
npm test           # vitest run
```

- [`test/end-to-end.test.ts`](test/end-to-end.test.ts) stands up a
  full noggin-rpc server + `RemoteNoggin` over a memory transport
  pair and exercises the verb path the desktop renderer takes in
  production. The other suites each cover one module.
- `npm run test:e2e` builds the app and drives the real window with
  Playwright ([`test/e2e/`](test/e2e)).

## Auto-update

Wired end-to-end. Every push to `main` that trips the release gate in
[`.github/workflows/release.yml`](../.github/workflows/release.yml)
produces a Windows NSIS installer plus a `latest.yml` update feed and
attaches both to the matching GitHub Release. In packaged builds
`src/main/index.ts` calls `autoUpdater.checkForUpdatesAndNotify()`
after window creation, so the app pulls newer releases silently on the
next launch and prompts the user to restart when one is staged.

- **Provider** — GitHub Releases (`publish:` in
  [`electron-builder.yml`](electron-builder.yml)). The `owner`/`repo`
  fields are read at package time and baked into `app-update.yml`.
- **Feed URL** — implicit; electron-updater derives it from the
  provider config and the current app version.
- **Dev builds** — `app.isPackaged` is false, so the update check is
  skipped. Running `electron-vite dev` never talks to GitHub.
- **Signing** — not wired yet. SmartScreen will flag the first install
  as "Unknown publisher"; auto-updates still work because
  electron-updater verifies the download's SHA-512 against
  `latest.yml`, not against a code-signing cert.

To sign in the future, add a Windows code-signing certificate to the
release environment (`CSC_LINK` + `CSC_KEY_PASSWORD`, or an Azure Key
Vault + `azuresigntool`) and electron-builder will pick it up
automatically.

## Adding a request

For anything besides noggins and settings that the window needs from
main:

1. Add it to `DesktopRequests` (or, for something main sends unasked,
   `DesktopUpdates`) in
   [`src/renderer/src/desktop-requests.ts`](src/renderer/src/desktop-requests.ts).
2. Answer it in `windowRequests` in
   [`src/main/index.ts`](src/main/index.ts). Throw to report a failure,
   and pass the `signal` on to anything that can be canceled.
3. Call it from the renderer with `getDesktopClient().request(...)`.

Don't add another IPC channel or preload bridge.

## Why Electron and not Tauri

The engine is already a Node package. Tauri's WebView2 + Rust shell
would force the API into a sidecar process (stdio + JSON-RPC) or an
FFI binding to be usable from the UI. With Electron the main process
*is* a Node process, so the engine is a normal import. We pay ~80 MB
of disk and ~150 MB of RAM for that simplicity; the trade matches the
brief ("super lightweight" is relative — even Electron beats a
typical browser tab).

If lightweight becomes a hard constraint, the path is Tauri + the
shipped `noggin-mcp.bundle.mjs` as a sidecar (stdio JSON-RPC), and
the renderer's `RemoteNoggin` would just point at a different
transport. The noggin-rpc protocol is exactly what makes that swap
straightforward.
