# @noggin/identity

Finds the IDs a person can work under on this computer, and picks the one to
start with. The apps' backends and the CLI all use it, so a person is the same
in each.

```js
import { openFileSettingsStore } from '@noggin/settings/file';
import { createIdentity } from '@noggin/identity';

const identity = createIdentity({ choices: openFileSettingsStore() });
await identity.current(location);          // { id: 'person:email/priya@example.com', … }
await identity.find(location, 'github');   // [{ id: 'person:github/583231', label: 'octocat', … }]
```

## IDs

| ID | Where it comes from |
| --- | --- |
| `person:email/<address>` | `git config`, for the noggin's folder first, or typed by the person |
| `person:github/<number>` | `gh`. The number stays the same when a login changes. |
| `person:entra/<tenant>/<object ID>` | `az` |
| `person:local/<sign-in name>@<computer>` | This computer, when git has no email |

IDs are lowercase. Two IDs are two people to everyone else, even if one person
uses both.

## How it works

- **No sign-in, and no secrets.** It runs `git`, `gh`, and `az`, and reads what
  they print. They hold the passwords and tokens, and never hand them over. A tool
  that isn't installed or signed in means no IDs from it, not an error.
- **It isn't proof.** Anyone who can change a noggin can write any ID in it.
- **The choice is a setting.** `identity.mine` lists the person's IDs, and
  `identity.current` is the one for each noggin. The first time a noggin needs
  one, `current` picks the git email for its folder and saves it.
- **Commands run in the home folder**, never the noggin's, because Windows looks
  for programs in the current folder first.
