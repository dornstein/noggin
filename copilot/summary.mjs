// The chat summary line (engine/SKILL.md, "Reporting in chat") for the
// noggin changes a turn made through the extension's tools. The extension
// diffs a snapshot taken before each call against one taken after, so the
// line lists what the calls did rather than what the model remembers doing.
// Free of the Copilot SDK so it can be tested directly.

import { isLink, pathOf, STATE_MARKS } from '../engine/noggin-api.mjs';

const EM_SPACE = '\u2003';

// Chat renders `$…$` as math, so a state mark can carry its UI color.
const STATE_COLORS = {
  archived: 'gray',
  done: 'seagreen',
  in_progress: 'dodgerblue',
  paused: 'darkgoldenrod',
  draft: 'lightseagreen',
  waiting: 'mediumpurple',
  ready: 'gray',
};

// An item that changed more than once shows only its most significant change.
const RANK = { deleted: 6, added: 5, state: 4, moved: 3, renamed: 2, description: 2, prerequisites: 2, attachments: 2, note: 1 };

function stateOf(entry, waiting) {
  if (entry.archived) return 'archived';
  if (entry.status === 'done') return 'done';
  if (entry.paused) return 'paused';
  if (entry.status === 'in_progress') return 'in_progress';
  if (entry.status === 'draft') return 'draft';
  return waiting ? 'waiting' : 'ready';
}

/** What the summary line needs from each of `noggin`'s entries. */
export function snapshot(noggin) {
  const byKey = new Map(noggin.items.map((e) => [e.key, e]));
  const entries = new Map();
  for (const e of noggin.items) {
    const path = pathOf(noggin, e) ?? '';
    const position = path ? path.slice(path.lastIndexOf('.') + 1) : '';
    if (isLink(e)) {
      entries.set(e.key, {
        key: e.key,
        link: true,
        linkTo: e.linkTo,
        parentKey: e.parentKey ?? null,
        path,
        position,
        title: byKey.get(e.linkTo)?.title ?? '',
      });
      continue;
    }
    const after = e.after ?? [];
    const attachments = (e.attachments ?? []).map((a) => `${a.target}\0${a.label ?? ''}`).join('\n');
    const waiting = after.some((k) => { const p = byKey.get(k); return !!p && p.status !== 'done'; });
    entries.set(e.key, {
      key: e.key,
      link: false,
      parentKey: e.parentKey ?? null,
      path,
      position,
      title: e.title ?? '',
      description: e.description ?? '',
      status: e.status,
      paused: e.paused === true,
      archived: e.archived === true,
      after: after.join(' '),
      attachments,
      notes: Array.isArray(e.history)
        ? e.history.filter((h) => h.kind === 'note').length
        : (e.notes?.length ?? 0),
      state: stateOf(e, waiting),
    });
  }
  return { location: noggin.location, entries };
}

/**
 * Build an `onTransaction` observer that captures the exact locked
 * pre-transaction and post-transaction snapshots for a single tool call,
 * excluding concurrent writes from other sessions.
 */
export function captureTransaction(location) {
  let before;
  let after;
  return {
    onTransaction: (tx) => {
      before = snapshot({ location, items: tx.before.items });
      after = snapshot({ location, items: tx.after.items });
    },
    get before() { return before; },
    get after() { return after; },
  };
}

const changeOf = (location, entry, kind, extra = {}) => ({
  id: `${location} ${entry.key}`,
  location,
  key: entry.key,
  link: entry.link,
  path: entry.path ?? '',
  position: entry.position ?? '',
  title: entry.title,
  kind,
  ...extra,
});

function changeBetween(b, a, movedKey) {
  if (!a.link) {
    if (a.status !== b.status || a.paused !== b.paused || a.archived !== b.archived || (a.after !== b.after && a.state !== b.state)) {
      return ['state', { state: a.state }];
    }
  }
  if (a.parentKey !== b.parentKey || a.key === movedKey) return ['moved'];
  if (a.link) return null;
  if (a.title !== b.title) return ['renamed'];
  if (a.description !== b.description) return ['description'];
  if (a.after !== b.after) return ['prerequisites'];
  if (a.attachments !== b.attachments) return ['attachments'];
  if (a.notes > b.notes) return ['note'];
  return null;
}

/**
 * The changes between two snapshots of one noggin. `movedKey` names the
 * entry a move put somewhere, which a move within its parent doesn't
 * otherwise show.
 */
export function changesBetween(before, after, { movedKey } = {}) {
  const changes = [];
  for (const [key, a] of after.entries) {
    const b = before.entries.get(key);
    if (!b) { changes.push(changeOf(after.location, a, 'added')); continue; }
    const found = changeBetween(b, a, movedKey);
    if (found) changes.push(changeOf(after.location, a, found[0], found[1]));
  }
  for (const [key, b] of before.entries) {
    if (after.entries.has(key)) continue;
    // Deleting an item takes its links with it; the item's entry says enough.
    if (b.link && !after.entries.has(b.linkTo)) continue;
    changes.push(changeOf(before.location, b, 'deleted'));
  }
  return changes;
}

let copies = 0;

/**
 * The changes one tool call made. `before` and `after` are snapshots of the
 * noggin the call opened; tools that don't open one (copy) or don't change
 * items (instructions) are described from their input and result.
 */
export function toolChanges(toolName, { input = {}, data, before, after } = {}) {
  if (toolName === 'noggin_title') {
    const title = typeof data?.title === 'string' ? data.title : '';
    return [{ id: `title ${input.noggin}`, kind: 'nogginTitle', title }];
  }
  if (toolName === 'noggin_instructions') {
    const scope = input.layer === 'user' ? 'user' : 'noggin';
    return [{ id: scope === 'user' ? '§ user' : `§ ${input.noggin}`, kind: 'instructions', scope }];
  }
  if (toolName === 'noggin_skill') {
    const scope = input.layer === 'user' ? 'user' : 'noggin';
    if (data?.saved) {
      return [{ id: `skill ${scope} ${data.saved.name}`, kind: 'skillSaved', title: data.saved.name, scope }];
    }
    if (data?.deleted) {
      return [{ id: `skill ${scope} ${data.deleted}`, kind: 'skillDeleted', title: data.deleted, scope }];
    }
    return [];
  }
  if (toolName === 'noggin_copy') {
    const count = Number(data?.copied ?? 0);
    return count > 0 ? [{ id: `copy ${++copies}`, kind: 'copied', count }] : [];
  }
  if (!before || !after) return [];
  return changesBetween(before, after, { movedKey: toolName === 'noggin_move' ? data?.targetKey : undefined });
}

/**
 * Fold `changes` into a turn's `changes` map (insertion-ordered, keyed by
 * change id): a later change replaces an earlier one unless it ranks lower,
 * and the title/path/position are always the latest.
 */
export function mergeChanges(map, changes) {
  for (const c of changes) {
    const prev = map.get(c.id);
    if (!prev || (RANK[c.kind] ?? 0) >= (RANK[prev.kind] ?? 0)) map.set(c.id, c);
    else {
      map.set(c.id, {
        ...prev,
        ...(c.title !== undefined ? { title: c.title } : {}),
        ...(c.path !== undefined ? { path: c.path } : {}),
        ...(c.position !== undefined ? { position: c.position } : {}),
      });
    }
  }
  return map;
}

/** `text` as a Markdown code span, whatever backticks it holds. */
function codeSpan(text) {
  const runs = text.match(/`+/g);
  if (!runs) return `\`${text}\``;
  const fence = '`'.repeat(Math.max(...runs.map((r) => r.length)) + 1);
  return `${fence} ${text} ${fence}`;
}

const stateMark = (state) => `$\\color{${STATE_COLORS[state]}}{\\text{${STATE_MARKS[state]}}}$`;

function normalizeTitlePrefix(value) {
  return value === 'none' || value === 'position' || value === 'path' || value === 'key' ? value : 'none';
}

function itemLabel(c, prefixMode) {
  const title = c.title || '';
  let prefix = '';
  if (prefixMode === 'path') prefix = c.path || '';
  else if (prefixMode === 'position') prefix = c.position || '';
  else if (prefixMode === 'key') prefix = c.key || '';
  if (prefix && title) return `${prefix} ${title}`;
  return title || prefix || c.key || '';
}

function entryText(c, resolvePrefix) {
  const prefixMode = normalizeTitlePrefix(resolvePrefix(c.location));
  const title = codeSpan(itemLabel(c, prefixMode));
  switch (c.kind) {
    case 'added': return `${c.link ? 'linked' : '+'} ${title}`;
    case 'deleted': return `${c.link ? 'unlinked' : '×'} ${title}`;
    case 'state': return `${stateMark(c.state)} ${title}`;
    case 'moved': return `→ ${title}`;
    case 'note': return `≡ ${title}`;
    case 'nogginTitle': return c.title ? `titled ${codeSpan(c.title)}` : 'cleared noggin title';
    case 'instructions': return `§ ${c.scope === 'user' ? 'all my noggins' : 'this noggin'}`;
    case 'skillSaved': return `✦ saved ${title} (${c.scope === 'user' ? 'all my noggins' : 'this noggin'})`;
    case 'skillDeleted': return `✦ deleted ${title} (${c.scope === 'user' ? 'all my noggins' : 'this noggin'})`;
    case 'copied': return `copied ${c.count} item${c.count === 1 ? '' : 's'}`;
    default: return `${c.kind} ${title}`;
  }
}

/** The summary line for `changes`, or '' when there are none. */
export function formatSummaryLine(changes, { prefix, prefixFor } = {}) {
  const resolvePrefix = typeof prefixFor === 'function'
    ? (loc) => (loc ? prefixFor(loc) : 'none')
    : () => prefix ?? 'none';
  const line = [...changes].map((c) => entryText(c, resolvePrefix)).join(EM_SPACE.repeat(2));
  // A line that starts with "+ " would render as a list item.
  return line.startsWith('+') ? `\\${line}` : line;
}
