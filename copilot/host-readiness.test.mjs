import { createHostReadiness } from './host-readiness.mjs';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

/** A Host that starts answering `readyAfterMs` from now, looked up the way the extension does. */
function start(readyAfterMs) {
  const startedAt = Date.now();
  const seen = { lookups: 0, answeredAt: null, reportedAt: [] };
  const lookUp = () => {
    seen.lookups += 1;
    const at = Date.now() - startedAt;
    if (at >= readyAfterMs) {
      seen.answeredAt ??= at;
      readiness.answered();
    } else if (readiness.failed()) {
      seen.reportedAt.push(at);
    }
  };
  const readiness = createHostReadiness({ retry: lookUp });
  lookUp();
  return { seen, lookUp, readiness };
}

it.each([
  ['a new chat', 300, 500],
  ['a full restart', 8_600, 3_000],
])('finds out soon after the Host is ready, without reporting anything: %s', (_, readyAfterMs, withinMs) => {
  const { seen } = start(readyAfterMs);
  vi.advanceTimersByTime(120_000);
  expect(seen.answeredAt - readyAfterMs).toBeLessThanOrEqual(withinMs);
  expect(seen.reportedAt).toEqual([]);
  const { lookups } = seen;
  vi.advanceTimersByTime(120_000);
  expect(seen.lookups).toBe(lookups);
});

it('reports a Host that never answers, then stops asking on its own', () => {
  const { seen } = start(Infinity);
  vi.advanceTimersByTime(29_000);
  expect(seen.reportedAt).toEqual([]);
  vi.advanceTimersByTime(120_000);
  expect(seen.reportedAt).toHaveLength(1);
  expect(seen.reportedAt[0]).toBeLessThanOrEqual(33_000);
  expect(vi.getTimerCount()).toBe(0);
});

it('adds no extra retries when something else looks it up too', () => {
  const { lookUp } = start(Infinity);
  lookUp();
  lookUp();
  expect(vi.getTimerCount()).toBe(1);
});

it('drops the retry that was due once another lookup is answered', () => {
  const { seen, lookUp } = start(200);
  vi.advanceTimersByTime(300);
  lookUp();
  expect(vi.getTimerCount()).toBe(0);
  vi.advanceTimersByTime(60_000);
  expect(seen.lookups).toBe(2);
});

it('reports a failure at once after the Host has answered', () => {
  const { readiness } = start(0);
  expect(readiness.failed()).toBe(true);
  expect(vi.getTimerCount()).toBe(0);
});
