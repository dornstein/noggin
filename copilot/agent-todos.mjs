// The agent's own todo list: the Copilot runtime's per-session SQL `todos`
// and `todo_deps` tables, which the model maintains with its `sql` tool.
// noggin only reads it, for a separate panel on the canvas page — it is
// never written to the noggin. The runtime signals changes with
// `session.todos_changed` (no payload, not persisted), so every signal and
// every new subscriber triggers a fresh full read.

/**
 * @typedef {{ id?: string, title?: string, description?: string, status?: string, createdAt?: string }} AgentTodo
 * @typedef {{ todoId: string, dependsOn: string }} AgentTodoDependency
 * @typedef {{ todos: AgentTodo[], dependencies: AgentTodoDependency[] } | { error: string } | { unsupported: true }} AgentTodoSnapshot
 */

// JSON-RPC "method not found": a runtime without the (experimental) todo API.
const METHOD_NOT_FOUND = -32601;

/**
 * @param {() => Promise<{ rows?: AgentTodo[], dependencies?: AgentTodoDependency[] } | null>} read
 *   Reads the current todos (the runtime's `plan.readSqlTodosWithDependencies`);
 *   resolves `null` when this runtime has no todo API.
 */
export function createAgentTodoFeed(read) {
  /** @type {Set<(snapshot: AgentTodoSnapshot) => void>} */
  const listeners = new Set();
  /** @type {AgentTodoSnapshot | null} */
  let latest = null;
  let requested = 0;
  let delivered = 0;

  async function refresh() {
    const seq = ++requested;
    /** @type {AgentTodoSnapshot} */
    let snapshot;
    try {
      const result = await read();
      snapshot = result
        ? { todos: result.rows ?? [], dependencies: result.dependencies ?? [] }
        : { unsupported: true };
    } catch (error) {
      snapshot = error?.code === METHOD_NOT_FOUND
        ? { unsupported: true }
        : { error: String(error?.message ?? error) };
    }
    // Reads can finish out of order; never let an older one replace a newer one.
    if (seq < delivered) return;
    delivered = seq;
    latest = snapshot;
    for (const listener of [...listeners]) listener(snapshot);
  }

  return {
    refresh,
    /** @param {(snapshot: AgentTodoSnapshot) => void} listener @returns {() => void} unsubscribe */
    subscribe(listener) {
      listeners.add(listener);
      if (latest) listener(latest);
      void refresh();
      return () => { listeners.delete(listener); };
    },
  };
}
