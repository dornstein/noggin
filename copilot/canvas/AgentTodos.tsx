// The agent's own todo list — the Copilot runtime's per-session SQL todos
// that the model keeps with its `sql` tool — shown read-only below the
// noggin. Kept apart from the noggin tree: these are the model's
// short-lived working steps for one chat session, not noggin items. They
// share only the state glyphs. Fed by the canvas server's `todos/events`
// stream (see ../agent-todos.mjs).

import { useEffect, useMemo, useState, type ReactElement } from 'react';

import { Splitter, StateGlyph, STATE_NAME, cn, useSetting, type ItemState } from '@noggin/ui';

import { Pane } from './Pane';

interface AgentTodo {
  id?: string;
  title?: string;
  description?: string;
  status?: string;
  createdAt?: string;
}

interface AgentTodoDependency {
  todoId: string;
  dependsOn: string;
}

type Snapshot =
  | { todos: AgentTodo[]; dependencies: AgentTodoDependency[] }
  | { error: string }
  | { unsupported: true };

// Shown with the noggin's item states: `blocked` is Paused, and the
// runtime's `pending` splits into Ready and Waiting by whether every
// dependency is done.
type Shown = ItemState | 'unknown';

const SHOWN_ORDER: Shown[] = ['ready', 'in_progress', 'done', 'paused', 'waiting', 'unknown'];

function isShown(value: string): value is Shown {
  return (SHOWN_ORDER as string[]).includes(value);
}

const LABELS: Record<Shown, string> = { ...STATE_NAME, unknown: 'Unknown status' };

function Glyph({ shown }: { shown: Shown }) {
  return shown === 'unknown'
    ? <span aria-hidden="true">?</span>
    : <StateGlyph state={shown} />;
}

interface Row {
  id: string;
  title: string;
  description?: string;
  shown: Shown;
  tooltip: string;
}

function useAgentTodos(enabled: boolean): Snapshot | null {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  useEffect(() => {
    if (!enabled) {
      setSnapshot(null);
      return;
    }
    const source = new EventSource('todos/events');
    source.onmessage = (event) => {
      try { setSnapshot(JSON.parse(event.data) as Snapshot); } catch { /* skip a malformed frame */ }
    };
    return () => source.close();
  }, [enabled]);
  return snapshot;
}

function toRows(todos: AgentTodo[], dependencies: AgentTodoDependency[]): Row[] {
  const statusById = new Map(todos.map((t) => [t.id, t.status]));
  const prereqs = new Map<string, string[]>();
  for (const { todoId, dependsOn } of dependencies) {
    prereqs.set(todoId, [...(prereqs.get(todoId) ?? []), dependsOn]);
  }
  return todos.map((todo, index) => {
    const id = todo.id ?? `#${index}`;
    const after = prereqs.get(id) ?? [];
    let shown: Shown;
    switch (todo.status) {
      case 'done':
      case 'in_progress':
        shown = todo.status;
        break;
      case 'blocked':
        shown = 'paused';
        break;
      case 'pending':
        shown = after.every((dep) => statusById.get(dep) === 'done') ? 'ready' : 'waiting';
        break;
      default:
        shown = 'unknown';
    }
    const description = todo.description?.trim() || undefined;
    const tooltip = [
      `${LABELS[shown]} · ${id}`,
      description,
      after.length ? `After: ${after.join(', ')}` : undefined,
    ].filter(Boolean).join('\n\n');
    return { id, title: todo.title?.trim() || id, description, shown, tooltip };
  });
}

const MIN_HEIGHT = 60;
const DEFAULT_HEIGHT = 180;

// Hidden entirely when the runtime has no todo API. Collapse and filters
// are global settings, so they survive reloads.
export function AgentTodosPanel(): ReactElement | null {
  const [enabled] = useSetting('agentTodos.enabled');
  const snapshot = useAgentTodos(enabled);
  const [open, setOpen] = useSetting('agentTodos.open');
  const [height, setHeight] = useState(DEFAULT_HEIGHT);
  const [hiddenSetting, setHiddenSetting] = useSetting('agentTodos.hiddenStatuses');
  const hiddenStatuses = useMemo(() => new Set(hiddenSetting.filter(isShown)), [hiddenSetting]);
  const rows = useMemo(
    () => (snapshot && 'todos' in snapshot ? toRows(snapshot.todos, snapshot.dependencies) : null),
    [snapshot],
  );
  const doneCount = rows?.filter((r) => r.shown === 'done').length ?? 0;
  const visibleRows = rows?.filter((row) => !hiddenStatuses.has(row.shown));

  function toggleStatus(status: Shown): void {
    const next = new Set(hiddenStatuses);
    if (next.has(status)) next.delete(status);
    else next.add(status);
    setHiddenSetting(SHOWN_ORDER.filter((s) => next.has(s)));
  }

  if (!enabled || (snapshot && 'unsupported' in snapshot)) return null;

  return (
    <>
      {open && (
        <Splitter
          orientation="horizontal"
          onResize={(d) => setHeight((h) => Math.max(MIN_HEIGHT, h - d))}
          onReset={() => setHeight(DEFAULT_HEIGHT)}
        />
      )}
      <Pane
        className="agent-todos"
        label="Agent todos"
        badge={rows && rows.length > 0 && (
          <span className="agent-todos-count" aria-label={`${doneCount} of ${rows.length} done`}>
            {doneCount}/{rows.length}
          </span>
        )}
        tools={open && (
          <div role="group" aria-label="Filter out todo statuses">
            {SHOWN_ORDER.map((status) => (
              <button
                key={status}
                type="button"
                className={`canvas-pane-tool agent-todo-${status}`}
                aria-label={`Filter out ${LABELS[status].toLowerCase()} items`}
                aria-pressed={hiddenStatuses.has(status)}
                title={`Filter out ${LABELS[status].toLowerCase()} items`}
                onClick={() => toggleStatus(status)}
              >
                <span className={cn('agent-todo-glyph', 'noggin-state', status)} aria-hidden="true"><Glyph shown={status} /></span>
              </button>
            ))}
          </div>
        )}
        open={open}
        onOpenChange={setOpen}
        style={open ? { flexBasis: height } : undefined}
      >
        {snapshot && 'error' in snapshot ? (
          <div className="agent-todos-error" role="alert">{snapshot.error}</div>
        ) : rows && rows.length === 0 ? (
          <div className="agent-todos-empty">None</div>
        ) : visibleRows && visibleRows.length === 0 ? (
          <div className="agent-todos-empty">No matching todos</div>
        ) : visibleRows ? (
          <ol className="agent-todos-list">
            {visibleRows.map((row) => (
              <li key={row.id} className={`agent-todo agent-todo-${row.shown}`} title={row.tooltip}>
                <span className={cn('agent-todo-glyph', 'noggin-state', row.shown)} role="img" aria-label={LABELS[row.shown]}><Glyph shown={row.shown} /></span>
                <span className="agent-todo-text">
                  <span className="agent-todo-title">{row.title}</span>
                  {row.description && <span className="agent-todo-description">{row.description}</span>}
                </span>
              </li>
            ))}
          </ol>
        ) : null}
      </Pane>
    </>
  );
}
