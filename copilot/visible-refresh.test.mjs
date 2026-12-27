import { createVisibleRefresh } from './visible-refresh.mjs';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

it('refreshes on a timer only while a panel is visible, and at once when one comes back', () => {
  const refresh = vi.fn();
  const panels = createVisibleRefresh({ refresh, intervalMs: 5_000 });
  const callsAfter = (ms) => {
    refresh.mockClear();
    vi.advanceTimersByTime(ms);
    return refresh.mock.calls.length;
  };

  panels.setVisible('a', false);
  expect(panels.isVisible()).toBe(false);
  expect(callsAfter(60_000)).toBe(0);

  panels.setVisible('a', true);
  expect(refresh).toHaveBeenCalledTimes(1);
  panels.setVisible('a', true);
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(callsAfter(15_000)).toBe(3);

  panels.setVisible('b', true);
  panels.setVisible('a', false);
  expect(panels.isVisible()).toBe(true);
  expect(callsAfter(10_000)).toBe(2);

  panels.setVisible('b', false);
  expect(panels.isVisible()).toBe(false);
  expect(callsAfter(60_000)).toBe(0);
  panels.setVisible('a', true);
  expect(refresh).toHaveBeenCalledTimes(1);
});
