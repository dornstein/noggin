// Concise per-verb docs for the playground CLI sidebar.
//
// Each entry mirrors what `noggin help` shows, distilled into a
// short pane: one-liner, syntax, optional flag list, optional notes,
// and ready-to-run examples that click-fill the prompt.

export const VERBS = [
  {
    name: 'add',
    summary: 'add an item',
    syntax: 'add <title> [--before|--after|--into <path>]',
    description:
      'Create a new item. By default it goes at the end of the top level; placement flags pick a different spot. Paths are outline numbers like 1.2, or item keys.',
    flags: [
      { flag: '--before <path>', desc: 'insert as previous sibling of <path>' },
      { flag: '--after <path>',  desc: 'insert as next sibling of <path>' },
      { flag: '--into <path>',   desc: 'append as last child of <path>' },
    ],
    examples: [
      'add "ship v1"',
      'add "write tests" --into 1',
      'add "next milestone" --after 1',
    ],
  },
  {
    name: 'move',
    summary: 'relocate an item',
    syntax: 'move <path> (--before|--after|--into <path>)',
    description:
      'Relocate an existing item. The placement flag is required — pick a destination relative to another item.',
    flags: [
      { flag: '--before <path>', desc: 'move before <path>' },
      { flag: '--after <path>',  desc: 'move after <path>' },
      { flag: '--into <path>',   desc: 'move under <path>' },
    ],
    examples: ['move 1.2 --after 1.1', 'move 3 --into 1'],
  },
  {
    name: 'done',
    summary: 'close an item',
    syntax: 'done <path> [--force|--close-all]',
    description:
      'Mark an item done. Idempotent. By default it refuses to close an item with open children.',
    flags: [
      { flag: '--close-all', desc: 'close any open descendants first' },
      { flag: '--force',     desc: 'close the target anyway, leaving kids open' },
    ],
    examples: ['done 1.2', 'done 1 --close-all'],
  },
  {
    name: 'edit',
    summary: 'rename / change status / pause',
    syntax: 'edit <path> [--done|--open|--status S] [--pause|--resume] [--title T] [--force|--close-all]',
    description:
      'Rename an item, change its status (pending, in-progress, done), or pause and resume it. Idempotent. Each status or pause change leaves a short note (started, reopened, paused, …); reopening keeps the historical close note.',
    flags: [
      { flag: '--status S', desc: 'pending, in-progress, or done' },
      { flag: '--done',  desc: 'mark done (= --status done)' },
      { flag: '--open',  desc: 'reopen (= --status pending)' },
      { flag: '--pause', desc: 'set aside, keeping the status' },
      { flag: '--resume', desc: 'lift a pause' },
      { flag: '--title T', desc: 'rename' },
    ],
    examples: [
      'edit 1 --title "new title"',
      'edit 1.2 --status in-progress',
      'edit 1.2 --pause',
      'edit 1 --done',
      'edit 1.2 --open',
    ],
  },
  {
    name: 'show',
    summary: 'print the tree',
    syntax: 'show [<path>] [--no-children|--with-descendants] [--with-siblings] [--with-all] [--with-notes]',
    description:
      'Print the whole tree, or with a path, that item in context (its ancestors, their children, and its own children). Flags expand or shrink what you see.',
    flags: [
      { flag: '--no-children',      desc: 'just the target row' },
      { flag: '--with-descendants', desc: 'expand the subtree recursively' },
      { flag: '--with-siblings',    desc: 'include siblings of each ancestor' },
      { flag: '--with-all',         desc: 'siblings + descendants' },
      { flag: '--with-notes',       desc: 'include note bodies' },
    ],
    examples: ['show', 'show 1 --with-all', 'show 1 --with-notes'],
  },
  {
    name: 'note',
    summary: 'append a note',
    syntax: 'note <path> <text…>',
    description:
      'Append a timestamped note to an item. Notes are append-only — anything worth saying about an item goes in a note.',
    examples: ['note 1 "kicked off design"', 'note 1.2 "review with team"'],
  },
  {
    name: 'delete',
    summary: 'remove an item',
    syntax: 'delete <path> [--recursive]',
    description:
      'Remove an item. Refuses if it has children unless you pass --recursive.',
    flags: [{ flag: '--recursive', desc: 'also remove the subtree' }],
    examples: ['delete 3', 'delete 2 --recursive'],
  },
  {
    name: 'link',
    summary: 'show an item in a second place',
    syntax: 'link <path> [--before|--after|--into <path>]',
    description:
      'Show an existing item in a second place (the same item, not a copy). Goes at the end of the top level by default. Remove it with delete on the link.',
    flags: [
      { flag: '--before <path>', desc: 'place the link before <path>' },
      { flag: '--after <path>',  desc: 'place the link after <path>' },
      { flag: '--into <path>',   desc: 'place the link under <path>' },
    ],
    examples: ['link 1.2 --into 2'],
  },
  {
    name: 'where',
    summary: 'show resolved noggin',
    syntax: 'where',
    description:
      'Print which noggin would be used and why. In the playground this is always the in-browser localStorage store.',
    examples: ['where'],
  },
  {
    name: 'providers',
    summary: 'list providers',
    syntax: 'providers',
    description: 'List the providers registered with this CLI build.',
    examples: ['providers'],
  },
  {
    name: 'help',
    summary: 'all verbs + flags',
    syntax: 'help',
    description: 'Print the full verb list and common flags.',
    examples: ['help'],
  },
];
