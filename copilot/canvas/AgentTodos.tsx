// The agent's own todo list — the Copilot runtime's per-session SQL todos
// that the model keeps with its `sql` tool — shown read-only below the
// noggin. Deliberately separate from @noggin/ui: these are the model's
// short-lived working steps for one chat session, not noggin items. Fed
// by the canvas server's `todos/events` stream (see ../agent-todos.mjs).

import { useEffect, useMemo, useState, type ReactElement } from 'react';

import { Splitter } from '@noggin/ui';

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

// `ready` and `waiting` split the runtime's `pending` by whether every
// prerequisite is done.
type Shown = 'done' | 'in_progress' | 'blocked' | 'ready' | 'waiting' | 'unknown';

const GLYPHS: Record<Shown, string> = {
  done: '✓',
  in_progress: '◐',
  blocked: '⊘',
  ready: '○',
  waiting: '◌',
  unknown: '?',
};

const LABELS: Record<Shown, string> = {
  done: 'Done',
  in_progress: 'In progress',
  blocked: 'Blocked',
  ready: 'Ready',
  waiting: 'Waiting',
  unknown: 'Unknown status',
};

interface Row {
  id: string;
  title: string;
  shown: Shown;
  tooltip: string;
}

function useAgentTodos(): Snapshot | null {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  useEffect(() => {
    const source = new EventSource('todos/events');
    source.onmessage = (event) => {
      try { setSnapshot(JSON.parse(event.data) as Snapshot); } catch { /* skip a malformed frame */ }
    };
    return () => source.close();
  }, []);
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
      case 'blocked':
        shown = todo.status;
        break;
      case 'pending':
        shown = after.every((dep) => statusById.get(dep) === 'done') ? 'ready' : 'waiting';
        break;
      default:
        shown = 'unknown';
    }
    const tooltip = [
      `${LABELS[shown]} · ${id}`,
      todo.description?.trim(),
      after.length ? `After: ${after.join(', ')}` : undefined,
    ].filter(Boolean).join('\n\n');
    return { id, title: todo.title?.trim() || id, shown, tooltip };
  });
}

const MIN_HEIGHT = 60;
const DEFAULT_HEIGHT = 180;

// Hidden entirely when the runtime has no todo API.
export function AgentTodosPanel(): ReactElement | null {
  const snapshot = useAgentTodos();
  const [open, setOpen] = useState(true);
  const [height, setHeight] = useState(DEFAULT_HEIGHT);
  const rows = useMemo(
    () => (snapshot && 'todos' in snapshot ? toRows(snapshot.todos, snapshot.dependencies) : null),
    [snapshot],
  );
  const doneCount = rows?.filter((r) => r.shown === 'done').length ?? 0;

  if (snapshot && 'unsupported' in snapshot) return null;

  return (
    <>
      {open && (
        <Splitter
          orientation="horizontal"
          onResize={(d) => setHeight((h) => Math.max(MIN_HEIGHT, h - d))}
          onReset={() => setHeight(DEFAULT_HEIGHT)}
        />
      )}
      <section
        className="agent-todos"
        aria-label="Agent todos"
        style={open ? { flex: `0 0 ${height}px` } : undefined}
      >
        <button type="button" className="agent-todos-header" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
          <span className="agent-todos-chevron" aria-hidden="true">{open ? '▾' : '▸'}</span>
          <span className="agent-todos-heading">Agent todos</span>
          {rows && rows.length > 0 && (
            <span className="agent-todos-count" aria-label={`${doneCount} of ${rows.length} done`}>
              {doneCount}/{rows.length}
            </span>
          )}
        </button>
        {open && (
          snapshot && 'error' in snapshot ? (
            <div className="agent-todos-error" role="alert">{snapshot.error}</div>
          ) : rows && rows.length === 0 ? (
            <div className="agent-todos-empty">None</div>
          ) : rows ? (
            <ol className="agent-todos-list">
              {rows.map((row) => (
                <li key={row.id} className={`agent-todo agent-todo-${row.shown}`} title={row.tooltip}>
                  <span className="agent-todo-glyph" role="img" aria-label={LABELS[row.shown]}>{GLYPHS[row.shown]}</span>
                  <span className="agent-todo-title">{row.title}</span>
                </li>
              ))}
            </ol>
          ) : null
        )}
      </section>
    </>
  );
}
