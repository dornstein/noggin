---
title: Contributors
slug: "contributors/"
---

# For contributors

Working on noggin? Start here.

## Where things live

- [CONTRIBUTING.md](https://github.com/dornstein/noggin/blob/main/CONTRIBUTING.md)
  — overall workflow: clone, install, branch, release.
- [`.github/copilot-instructions.md`](https://github.com/dornstein/noggin/blob/main/.github/copilot-instructions.md)
  — architecture in one paragraph, the conventions used everywhere
  in the repo, and the rules AI assistants are asked to follow.

## In this section

- [Testing strategy](./testing/) — four tiers, what each catches,
  where each lives, how to add one.
- [Sync coverage matrix](./sync-coverage/) — every
  (provider × topology) cell mapped to the test that pins it.
  Where to look when cross-instance sync regresses.
- [Animation types](./animation-types/) — the six ways noggin shows
  what just changed, how to choose one, and what plays for each case.

More guides will land here as the project grows. The principle is:
anything contributors need that isn't on the user-facing pages goes
in this section.
