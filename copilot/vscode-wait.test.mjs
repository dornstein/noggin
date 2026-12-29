import { createVsCodeWait } from './vscode-wait.mjs';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

function start() {
  const wait = createVsCodeWait();
  const said = [];
  wait.subscribe((state) => said.push(state));
  return { wait, said };
}

it('says nothing while answers come quickly', () => {
  const { wait, said } = start();
  for (let i = 0; i < 5; i++) {
    wait.asked();
    vi.advanceTimersByTime(800);
    wait.answered();
    vi.advanceTimersByTime(5_000);
  }
  expect(said).toEqual([]);
  expect(wait.read()).toBeNull();
});

it('counts from the first question without an answer, through failures, until one is answered', () => {
  const { wait, said } = start();
  wait.asked();
  wait.answered();
  vi.advanceTimersByTime(5_000);
  wait.asked();
  wait.failed(new Error('busy'));
  vi.advanceTimersByTime(1_000);
  expect(said).toEqual([{ waitingMs: 1_000, ageMs: 6_000 }]);
  vi.advanceTimersByTime(4_000);
  wait.asked();
  vi.advanceTimersByTime(30_000);
  expect(wait.read()).toEqual({ waitingMs: 35_000, ageMs: 40_000 });
  wait.answered();
  expect(said).toHaveLength(2);
  expect(said[1]).toBeNull();
});

it("doesn't count the time when nobody was asking", () => {
  const { wait } = start();
  wait.asked();
  wait.failed(new Error('busy'));
  vi.advanceTimersByTime(600_000);
  expect(wait.read()).toBeNull();
  wait.asked();
  vi.advanceTimersByTime(2_000);
  expect(wait.read()).toEqual({ waitingMs: 2_000, ageMs: null });
});

it("doesn't wait where there's no VS Code, unless it answered before", () => {
  const missing = Object.assign(new Error('Unknown tool'), { code: 'unavailable' });
  const { wait, said } = start();
  wait.asked();
  wait.failed(missing);
  vi.advanceTimersByTime(5_000);
  expect(said).toEqual([]);

  wait.asked();
  wait.answered();
  wait.asked();
  wait.failed(missing);
  vi.advanceTimersByTime(5_000);
  expect(said).toEqual([{ waitingMs: 1_000, ageMs: 1_000 }]);
});

it('ignores what goes wrong after the answer', () => {
  const { wait, said } = start();
  wait.asked();
  wait.answered();
  wait.failed(new Error('something else'));
  vi.advanceTimersByTime(60_000);
  expect(said).toEqual([]);
});
