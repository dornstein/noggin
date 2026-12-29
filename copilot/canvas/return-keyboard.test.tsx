import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent } from '@testing-library/react';

import { returnKeyboard } from './return-keyboard';

const FOR_MS = 5_000;
let stop: () => void;
let typed: string[];
const onKeyDown = (e: KeyboardEvent) => typed.push(e.key);
const type = (key: string) => fireEvent.keyDown(document.body, { key });

beforeEach(() => {
  vi.useFakeTimers();
  typed = [];
  document.addEventListener('keydown', onKeyDown);
});

afterEach(() => {
  stop();
  document.removeEventListener('keydown', onKeyDown);
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('returnKeyboard', () => {
  it('gives the keyboard back when the page gets it, and ignores keys until then', async () => {
    let finish = () => {};
    const giveBack = vi.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
    stop = returnKeyboard(giveBack, FOR_MS);
    expect(giveBack).not.toHaveBeenCalled();
    fireEvent.focus(window);
    type('1');
    await vi.advanceTimersByTimeAsync(100);
    type('2');
    expect(giveBack).toHaveBeenCalledTimes(1);
    finish();
    await vi.advanceTimersByTimeAsync(0);
    type('3');
    expect(typed).toEqual(['3']);
  });

  it('gives it back when the page had it before this started', async () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    const giveBack = vi.fn(async () => {});
    stop = returnKeyboard(giveBack, FOR_MS);
    await vi.advanceTimersByTimeAsync(100);
    expect(giveBack).toHaveBeenCalledTimes(1);
  });

  it('leaves the keyboard alone after a click', async () => {
    const giveBack = vi.fn(async () => {});
    stop = returnKeyboard(giveBack, FOR_MS);
    fireEvent.focus(window);
    fireEvent.pointerDown(document.body);
    type('1');
    await vi.advanceTimersByTimeAsync(100);
    fireEvent.focus(window);
    await vi.advanceTimersByTimeAsync(100);
    expect(giveBack).not.toHaveBeenCalled();
    expect(typed).toEqual(['1']);
  });

  it('stops when time is up, even if giving it back never finishes', async () => {
    const giveBack = vi.fn(() => new Promise<void>(() => {}));
    stop = returnKeyboard(giveBack, FOR_MS);
    fireEvent.focus(window);
    await vi.advanceTimersByTimeAsync(FOR_MS);
    type('1');
    fireEvent.focus(window);
    await vi.advanceTimersByTimeAsync(100);
    expect(giveBack).toHaveBeenCalledTimes(1);
    expect(typed).toEqual(['1']);
  });

  it("stops when it can't be given back", async () => {
    const giveBack = vi.fn(async () => { throw new Error('no such command'); });
    stop = returnKeyboard(giveBack, FOR_MS);
    fireEvent.focus(window);
    await vi.advanceTimersByTimeAsync(100);
    type('1');
    expect(typed).toEqual(['1']);
  });
});
