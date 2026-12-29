import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BackgroundIndicator, WorkButton, WorkIndicator } from '../WorkIndicator';
import { setBackgroundWait, startWork } from '../work';

/** Work the test finishes by hand. */
function byHand<T = void>() {
  const calls: { resolve: (value: T) => void; reject: (err: unknown) => void; signal: AbortSignal }[] = [];
  const run = (signal: AbortSignal) => new Promise<T>((resolve, reject) => { calls.push({ resolve, reject, signal }); });
  return { run, calls };
}

const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const press = (name: string) => act(async () => { fireEvent.click(screen.getByRole('button', { name })); });

describe('waiting and failing', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('shows a slow edit only after a second, and a quick one never', async () => {
    render(<WorkIndicator spots={['a']}>○</WorkIndicator>);
    const slow = byHand();
    await act(async () => { void startWork({ spot: 'a', doing: 'Renaming', edit: true }, slow.run); });
    await wait(900);
    expect(screen.getByText('○')).toBeInTheDocument();
    await wait(200);
    expect(screen.getByRole('button', { name: 'Renaming…' })).toBeInTheDocument();
    expect(screen.queryByText('○')).toBeNull();
    await act(async () => { slow.calls[0].resolve(); });
    expect(screen.getByText('○')).toBeInTheDocument();
  });

  it('cancels, stays until it has really stopped, and never says that failed', async () => {
    render(<WorkIndicator spots={['a']}>○</WorkIndicator>);
    const { run, calls } = byHand();
    const after = vi.fn();
    await act(async () => { void startWork({ spot: 'a', doing: 'Starting session', mayFinish: 'VS Code' }, run).then(after); });
    await wait(200);
    await press('Starting session…');
    expect(screen.getByText('If you cancel, VS Code may still finish it.')).toBeInTheDocument();
    await press('Cancel');
    expect(calls[0].signal.aborted).toBe(true);
    expect(screen.getByRole('button', { name: 'Canceling…' })).toBeInTheDocument();
    await act(async () => { calls[0].reject(new Error('canceled')); });
    expect(screen.getByText('○')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(after).not.toHaveBeenCalled();
  });

  it('says why it failed, and carries on where it left off once trying again works', async () => {
    render(<WorkIndicator spots={['a']} />);
    const { run, calls } = byHand<string>();
    const after = vi.fn();
    await act(async () => { void startWork({ spot: 'a', doing: 'Archiving' }, run).then(after); });
    await act(async () => { calls[0].reject(new Error('VS Code said no')); });
    expect(screen.getByRole('alert')).toHaveTextContent('Archiving failed. VS Code said no');
    await press('Archiving failed');
    expect(screen.getByText('VS Code said no')).toBeInTheDocument();
    await press('Try again');
    expect(calls).toHaveLength(2);
    await act(async () => { calls[1].resolve('done'); });
    expect(after).toHaveBeenCalledWith('done');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('keeps a failure until it is dismissed or the same thing is started again', async () => {
    render(<WorkIndicator spots={['a']} />);
    const fail = () => Promise.reject(new Error('no'));
    const spec = { spot: 'a', name: 'title', doing: 'Renaming', edit: true };
    await act(async () => { void startWork(spec, fail); });
    await wait(60_000);
    await press('Renaming failed');
    await press('Dismiss');
    expect(screen.queryByRole('button')).toBeNull();

    await act(async () => { void startWork(spec, fail); });
    expect(screen.getByRole('button', { name: 'Renaming failed' })).toBeInTheDocument();
    await act(async () => { void startWork(spec, async () => {}); });
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('does not start a click twice, on its button or from anywhere else', async () => {
    const { run, calls } = byHand();
    const start = vi.fn(() => { void startWork({ spot: 'a', name: 'open', doing: 'Opening' }, run); });
    render(<WorkButton spot="a" onClick={start}>Open</WorkButton>);
    await press('Open');
    await press('Open');
    expect(start).toHaveBeenCalledTimes(1);
    act(start);
    expect(calls).toHaveLength(1);
  });
});

describe('background work', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  const waitOnVsCode = (waitingMs: number, ageMs: number | null) => act(async () => {
    setBackgroundWait({ from: 'VS Code', what: 'Chat names and status', waitingMs, ageMs });
  });

  it('shows once it is slow, then what is out of date once no answer comes, and clears on an answer', async () => {
    render(<BackgroundIndicator />);
    await waitOnVsCode(1_000, 210_000);
    await wait(1_900);
    expect(screen.queryByTitle('Waiting for VS Code')).toBeNull();
    await wait(200);
    expect(screen.getByTitle('Waiting for VS Code')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();

    await wait(27_000);
    expect(screen.queryByTitle('Waiting for VS Code')).toBeNull();
    await press("VS Code isn't answering");
    expect(screen.getByRole('dialog')).toHaveTextContent('Chat names and status3m old');

    await act(async () => { setBackgroundWait(null); });
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
    await wait(60_000);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('shows at once in a panel opened during a long wait', async () => {
    render(<BackgroundIndicator />);
    await waitOnVsCode(45_000, null);
    await wait(0);
    await press("VS Code isn't answering");
    expect(screen.getByRole('dialog')).toHaveTextContent('not loaded yet');
  });
});
