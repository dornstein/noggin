// CLI error catalog.
//
// Maps engine error `code` + `data` payloads to CLI-flavored user-facing
// messages, including the `--flag` vocabulary the CLI exposes. Engine
// errors are intentionally vocabulary-neutral (see `engine/noggin-api.mjs`);
// every host that renders an error to a user has its own catalog like
// this one.
//
// If `code` is unknown to this catalog, callers fall back to the
// engine's `message` field (which is the short, host-neutral fact).

/**
 * @typedef {Object} CliErrorContext
 * @property {string} [verb]    — CLI verb that was running (e.g. `'delete'`).
 * @property {string} code      — engine error code.
 * @property {string} message   — engine fallback message.
 * @property {Record<string, unknown>} [data] — engine structured payload.
 */

/**
 * Render an engine error code + data into a CLI-style message.
 * Returns the string to print on stderr (without the `noggin: ` prefix
 * — the caller adds that).
 *
 * @param {CliErrorContext} ctx
 * @returns {string}
 */
export function cliErrorMessage(ctx) {
  const { code, data = {}, message } = ctx;
  const verb = (data && data.verb) || ctx.verb || '';
  const v = verb ? `${verb}: ` : '';

  switch (code) {
    case 'no-location':
      return `${v}location required`;

    case 'no-provider':
      if (data.scheme) {
        return `${v}no provider registered for scheme '${data.scheme}://'`;
      }
      return `${v}no default provider registered; cannot open '${data.location ?? ''}'`;

    case 'path-not-found':
      return `${v}${data.detail || message}`;

    case 'item-not-found':
    case 'invalid-key':
      return `${v}${message}`;

    case 'key-required':
    case 'path-required':
      return `${v}path required (an outline number like 1.2, or an item key)`;

    case 'cycle':
      if (data.prerequisite) {
        if (data.path && data.prerequisitePath) {
          return `${v}cannot add ${data.prerequisitePath} as a prerequisite of ${data.path}: ` +
            `${data.path === data.prerequisitePath ? 'an item cannot be its own prerequisite' : `${data.prerequisitePath} already waits on ${data.path}`}`;
        }
        return `${v}prerequisites cannot form a loop`;
      }
      if (data.placementKind === 'into') {
        if (data.title) {
          return `${v}cannot move ${data.path} into itself or its subtree (would create a cycle)`;
        }
      }
      // Distinguish the three flavors via the engine's message, which is
      // already short and code-derived.
      return `${v}${message}`;

    case 'placement-missing':
      return `${v}choose exactly one of --before, --after, or --into`;

    case 'placement-invalid':
      return `${v}unknown placement kind '${data.kind}'`;

    case 'title-required':
      return `${v}title required`;

    case 'invalid-title':
      return `${v}title must be one line`;

    case 'text-required':
      return `${v}text required`;

    case 'nothing-to-edit':
      return `${v}nothing to edit; pass at least one of --done, --open, --draft, --status, --pause, --resume, --archive, --unarchive, --title, --description, --add-prerequisite, --remove-prerequisite, --add-attachment, --remove-attachment`;

    case 'option-misused':
      // Several variants share the same code; engine message distinguishes.
      if (/force/.test(message)) {
        return `${v}--force only applies when closing (--done) or archiving (--archive)`;
      }
      if (/close-all/.test(message)) {
        return `${v}--close-all only applies when closing (with --done)`;
      }
      if (/subtree/.test(message)) {
        return `${v}--subtree only applies when archiving or unarchiving (--archive / --unarchive)`;
      }
      if (data.option === 'paused') {
        return data.path
          ? `${v}${data.path} is done and can't be paused; reopen it first (--open)`
          : `${v}--pause can't be combined with closing`;
      }
      return `${v}${message}`;

    case 'has-descendants':
      return `${v}${data.path} has ${data.descendantCount} descendant(s); ` +
        `pass --recursive to delete the whole subtree`;

    case 'open-descendants':
      if (!data.path) {
        return `${v}${JSON.stringify(data.title ?? '')} cannot be created as done while it has ${data.openCount} open descendant(s)`;
      }
      return `${v}${data.path} has ${data.openCount} open descendant(s); ` +
        `pass --close-all to close them too, or --force to close ${data.title} anyway`;

    case 'unarchived-descendants':
      return `${v}${data.path} has ${data.unarchivedCount} unarchived descendant(s); ` +
        `pass --subtree to archive them too, or --force to archive ${data.title} anyway`;

    case 'open-prerequisites': {
      const list = (data.prerequisites ?? []).map((p) => (p.path ? `${p.path} ${p.title}` : p.title)).join(', ');
      if (!data.path) {
        return `${v}${JSON.stringify(data.title ?? '')} cannot be created as done while waiting on ${data.openCount} open prerequisite(s): ${list}`;
      }
      return `${v}${data.path} is waiting on ${data.openCount} open prerequisite(s): ${list}; ` +
        `pass --force to close it anyway`;
    }

    case 'invalid-note':
    case 'invalid-op':
    case 'invalid-document':
    case 'unsupported-schema':
      return `${v}${message}`;

    case 'source-required':
    case 'dest-required':
      return `${v}${message}`;

    case 'by-required':
      return `${v}${message}; pass --by <who> or set NOGGIN_BY`;

    case 'io':
      return `${v}${message}`;

    case 'lock-timeout':
      return `${v}${message}`;

    default:
      return `${v}${message}`;
  }
}
