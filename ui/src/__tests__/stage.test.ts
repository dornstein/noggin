// Only the user turns the drawn animations off: not a slow computer, and not something that went wrong once.

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { canDrawEffects, Stage } from '../internal/effects/stage';

const painter = vi.hoisted(() => {
  vi.stubGlobal('WebGL2RenderingContext', class {});
  return { starts: true, draws: true, frames: 0 };
});

vi.mock('../internal/effects/painter', () => ({
  Painter: class {
    canvas = document.createElement('canvas');
    isLost = false;
    fade = 1;
    constructor() { if (!painter.starts) throw new Error('no context'); }
    begin() { if (!painter.draws) throw new Error('lost its place'); }
    end() { painter.frames++; }
    rest() {}
    destroy() {}
  },
}));
vi.mock('../internal/effects/neuron', () => ({ neuron: { gather: () => ({ L: 0, R: 0 }) } }));

let frame: FrameRequestCallback | null = null;
let now = 0;

function play(frames: number, gap = 16): { drawn: number; ended: number } {
  const stage = new Stage(document.createElement('div'), () => true, 'neuron');
  const end = vi.fn();
  const before = painter.frames;
  stage.play({ about: 'a', color: [0, 0, 0], r: 4, end, leave: { box: () => ({ x0: 0, y0: 0, x1: 9, y1: 9 }), x: () => 0, dur: 60 } });
  for (let i = 0; i < frames && frame; i++) {
    const next: FrameRequestCallback = frame;
    frame = null;
    next(now += gap);
  }
  const result = { drawn: painter.frames - before, ended: end.mock.calls.length };
  stage.finish();
  return result;
}

beforeEach(() => {
  frame = null;
  vi.stubGlobal('requestAnimationFrame', (next: FrameRequestCallback) => { frame = next; return 1; });
  vi.stubGlobal('cancelAnimationFrame', () => { frame = null; });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { vi.restoreAllMocks(); });

it('keeps drawing on a slow computer', () => {
  expect(play(120, 200)).toEqual({ drawn: 120, ended: 0 });
  expect(canDrawEffects()).toBe(true);
});

it('draws the next one after one goes wrong', () => {
  painter.draws = false;
  expect(play(5)).toEqual({ drawn: 0, ended: 1 });
  painter.draws = true;
  expect(play(5)).toEqual({ drawn: 5, ended: 0 });
});

it('draws again as soon as the computer lets it', () => {
  painter.draws = false;
  play(1); // Leaves nothing to draw with.
  painter.draws = true;
  painter.starts = false;
  expect(play(5)).toEqual({ drawn: 0, ended: 1 });
  expect(canDrawEffects()).toBe(false);
  painter.starts = true;
  expect(canDrawEffects()).toBe(true);
  expect(play(5)).toEqual({ drawn: 5, ended: 0 });
});
