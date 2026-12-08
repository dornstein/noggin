import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { NogginSettingsProvider, type SettingsStore } from '@noggin/ui';

import { AgentTodosPanel } from './AgentTodos';

let sendSnapshot: (snapshot: object) => void;

beforeEach(() => {
  vi.stubGlobal('EventSource', class {
    onmessage: ((event: { data: string }) => void) | null = null;
    constructor() {
      sendSnapshot = (snapshot) => this.onmessage?.({ data: JSON.stringify(snapshot) });
    }
    close() {}
  });
});

afterEach(() => vi.unstubAllGlobals());

const todos = [
  { id: 'ready', title: 'Ready task', status: 'pending' },
  { id: 'active', title: 'Active task', status: 'in_progress' },
  { id: 'done', title: 'Finished task', status: 'done' },
  { id: 'blocked', title: 'Blocked task', status: 'blocked' },
  { id: 'waiting', title: 'Waiting task', status: 'pending' },
  { id: 'unknown', title: 'Unknown task', status: 'unexpected' },
];
const dependencies = [{ todoId: 'waiting', dependsOn: 'active' }];

function showTodos() {
  render(<AgentTodosPanel />);
  act(() => sendSnapshot({ todos, dependencies }));
}

describe('Agent todo status filters', () => {
  it('independently hides and restores each displayed status using the row glyph', () => {
    showTodos();
    const buttons = within(screen.getByRole('group')).getAllByRole('button');
    const rows = screen.getAllByRole('listitem');
    expect(buttons).toHaveLength(rows.length);

    buttons.forEach((button, index) => {
      const glyph = (el: HTMLElement) => el.querySelector('.agent-todo-glyph')!.innerHTML;
      expect(glyph(button)).toBe(glyph(rows[index]));
      expect(button).toHaveAttribute('aria-pressed', 'false');
      fireEvent.click(button);
      expect(button).toHaveAttribute('aria-pressed', 'true');
      expect(screen.queryByText(todos[index].title)).not.toBeInTheDocument();
    });
    expect(screen.getByText('No matching todos')).toBeInTheDocument();
    expect(screen.getByLabelText('1 of 6 done')).toBeInTheDocument();

    fireEvent.click(buttons[0]);
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    expect(screen.getByText('Ready task')).toBeInTheDocument();
  });

  it('shows a blocked todo as paused', () => {
    showTodos();
    const row = screen.getByText('Blocked task').closest('li')!;
    expect(within(row).getByRole('img', { name: 'Paused' })).toBeInTheDocument();
  });

  it('hides controls when collapsed and retains filters across collapse and live updates', () => {
    showTodos();
    fireEvent.click(screen.getByRole('button', { name: 'Filter out done items' }));
    const collapse = screen.getByRole('button', { expanded: true });
    expect(collapse.querySelector('button')).toBeNull();
    fireEvent.click(collapse);
    expect(screen.queryByRole('group')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { expanded: false }));
    expect(screen.getByRole('button', { name: 'Filter out done items' })).toHaveAttribute('aria-pressed', 'true');
    act(() => sendSnapshot({
      todos: todos.map((todo) => todo.id === 'active' ? { ...todo, status: 'done' } : todo),
      dependencies,
    }));
    expect(screen.queryByText('Active task')).not.toBeInTheDocument();
    expect(screen.getByText('Waiting task').closest('li')).toHaveClass('agent-todo-ready');
    expect(screen.getAllByRole('listitem')).toHaveLength(4);
  });

  it('reads and saves its collapse and filters as settings', () => {
    const values = new Map<string, unknown>([
      ['agentTodos.enabled', true],
      ['agentTodos.open', true],
      ['agentTodos.hiddenStatuses', ['done']],
    ]);
    const listeners = new Set<(change: { id: string }) => void>();
    const store = {
      get: (id: string) => values.get(id),
      set: async (id: string, value: unknown) => {
        values.set(id, value);
        for (const listener of listeners) listener({ id });
      },
      onDidChange: (listener: (change: { id: string }) => void) => {
        listeners.add(listener);
        return { dispose: () => listeners.delete(listener) };
      },
    } as unknown as SettingsStore;

    render(<NogginSettingsProvider store={store}><AgentTodosPanel /></NogginSettingsProvider>);
    act(() => sendSnapshot({ todos, dependencies }));
    expect(screen.getByRole('button', { name: 'Filter out done items' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByText('Finished task')).not.toBeInTheDocument();

    act(() => { fireEvent.click(screen.getByRole('button', { name: 'Filter out ready items' })); });
    expect(values.get('agentTodos.hiddenStatuses')).toEqual(['ready', 'done']);

    act(() => { fireEvent.click(screen.getByRole('button', { expanded: true })); });
    expect(values.get('agentTodos.open')).toBe(false);
    expect(screen.getByRole('button', { expanded: false })).toBeInTheDocument();
  });
});
