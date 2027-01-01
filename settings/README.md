# @noggin/settings

Machine-wide settings for noggin hosts. Every host on the machine (the
Copilot canvas, the desktop app) reads and writes the same settings
file, so a change made in one shows up in the others.

## Where settings live

One JSON file: `~/.noggin/settings.json`, or `$NOGGIN_HOME/settings.json`
when `NOGGIN_HOME` is set. Nothing is stored in noggin files themselves,
so a noggin committed to a repo never carries anyone's preferences.

```json
{
  "format": "noggin-settings",
  "version": 1,
  "global": { "theme": "dark" },
  "noggins": {
    "file:///c:/work/.noggin.yaml": { "item.titlePrefix": "none" }
  }
}
```

(No per-noggin settings are declared yet; the `noggins` entry shows
the shape they'll take.)

Writes go to a temp file that is renamed over the target. Values for
settings this version doesn't know are kept as-is. A file with another
`format` or `version` is reported as `corrupt-settings` and never
overwritten.

## Declaring a setting

Every setting is listed in [`src/definitions.ts`](src/definitions.ts).
A setting that isn't listed can't be read or written. Each one has a
fixed kind:

- `global` — one value for the machine.
- `noggin` — one value per noggin, keyed by the noggin's location
  (normalized: file paths become `file://` URLs with a lowercase drive
  letter).

There's no override chain: a setting is always one kind or the other.

```ts
'item.titlePrefix': {
  id: 'item.titlePrefix',
  kind: 'noggin',
  type: 'string',           // 'boolean' | 'number' | 'string' | 'string[]' | 'person[]'
  default: 'path',
  description: 'What each tree row shows before its title: \'none\', \'position\', \'path\', or \'key\'.',
},
```

## Entry points

| Import | Runs in | What it gives you |
| --- | --- | --- |
| `@noggin/settings` | anywhere | `SETTINGS`, the `SettingsStore` contract, validation helpers, `NogginSettingsError`. |
| `@noggin/settings/file` | Node | `openFileSettingsStore(opts?)` — the shared settings file. Polls the file to pick up other processes' writes. |
| `@noggin/settings/state-db` | Node | `openStateDb(opts?)` — what every noggin process on this machine shares besides settings: cards, the noggin each chat has open, chats waiting to be archived, and what each collaborator is doing (last activity, item it's reading, folder, and branch). One SQLite file, `~/.noggin/state.db`. |
| `@noggin/settings/browser` | browsers | `createBrowserSettingsStore(opts?)` — the same document in `localStorage` (key `noggin.settings`), for hosts with no Node side. |

A webview or renderer that talks to a Node host over noggin-rpc uses
`createRemoteSettings(client)` from `@noggin/rpc` instead; the host
passes its file store to `createNogginRpcServer({ settings })`. React
components read settings through `useSetting` from `@noggin/ui`.

```ts
import { openFileSettingsStore } from '@noggin/settings/file';

const settings = openFileSettingsStore({ onError: (e) => console.warn(e.message) });
settings.get('item.titlePrefix', nogginUri);          // 'path' until set
await settings.set('item.titlePrefix', 'none', nogginUri);
settings.onDidChange(({ id, value }) => { /* any process's change */ });
settings.dispose();
```

## Tests

```sh
npm install
npm run typecheck
npm test
```
