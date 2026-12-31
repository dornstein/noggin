import type { Effect } from './effect';
import { bezier, clamp, hump, inOut, lerp, outBack, outCubic, rnd, seg, smooth, type Box, type Point } from './math';
import type { LiquidShape, Painter } from './painter';

type Shape3 = [number, number, number];
type Shape5 = [number, number, number, number, number];

/** Liquid rolls over `box` from one end to the other. What it covers has been replaced when it's gone. */
export function roll(
  p: Painter, u: number, box: Box, dur: number,
  look: (x: number, y: number, size: number) => Pick<LiquidShape, 'color' | 't' | 'drops' | 'nuclei' | 'cell'>,
): number {
  const q = seg(u, 0, dur);
  const x = lerp(box.x0, box.x1, lerp(q, inOut(q), 0.5));
  const half = (box.y1 - box.y0) / 2;
  const y = (box.y0 + box.y1) / 2;
  const size = Math.min(34, (box.x1 - box.x0) * 0.6) * Math.sqrt(hump(q));
  if (size > 0.5) {
    p.liquid({
      ...look(x, y, size),
      boxes: [[x, y, size, half + 1, 1]],
      reveal: 0, origin: [x, y], span: size, band: 110,
      round: Math.min(12, half),
      wobble: 1.2,
      edge: clamp(half, 8, 20),
    });
  }
  return x;
}

/** A drop falls, splashes, spreads into the shape of what it became, and thins out to show it. */
export const droplet: Effect = {
  pace: 1,

  arrive(p, { u, from, to, via, box, src, color, r = 12, fly, start = 0.1, clear = 0.42, hold = 0.1, seed, splash = true, spread = 0.34 }) {
    const v = u - fly;
    if (u < 0) return { v, L: to[0], R: to[0] };
    const end = hold + clear;
    const drops: Shape3[] = [];
    const boxes: Shape5[] = [];
    const at = (k: number) => bezier(from, via[0], via[1], to, k);
    const along = (x: number) => {
      const q = seg(x, start, fly);
      return q * 0.35 + q * q * 0.65;
    };
    const grown = src ? outBack(seg(u, 0, 0.18), 2.2) : 1;
    const gone = seg(v, 0, 0.12);
    if (gone < 1) {
      // The head, and a tail of smaller drops that keeps close behind it.
      let k = along(u);
      let last = at(k);
      const size = r * grown * (1 - gone);
      drops.push([last[0], last[1], size]);
      for (let i = 1; i < 8; i++) {
        const back = along(u - i * 0.013);
        const q = at(back);
        const distance = Math.hypot(q[0] - last[0], q[1] - last[1]);
        const most = size * (0.62 - i * 0.02);
        k = lerp(k, back, distance > most ? most / distance : 1);
        last = at(k);
        drops.push([last[0], last[1], size * (1 - i * 0.115)]);
      }
    }
    if (src && u < 0.4) {
      boxes.push([(src.x0 + src.x1) / 2, (src.y0 + src.y1) / 2, (src.x1 - src.x0) / 2, (src.y1 - src.y0) / 2, hump(u / 0.4) * 0.97]);
      const q = at(0.05);
      drops.push([q[0], q[1], r * 0.75 * hump(u / 0.3)]);
    }
    let L = to[0];
    let R = to[0];
    let reveal = 0;
    if (v >= 0) {
      const q = outCubic(seg(v, 0, spread));
      const half = (box.y1 - box.y0) / 2;
      const middle = (box.y0 + box.y1) / 2;
      L = lerp(to[0] - r, box.x0, q);
      R = lerp(to[0] + r, box.x1, q);
      const tall = lerp(Math.min(r, half), half, outBack(seg(v, 0, spread * 1.05), 1.4)) + 3.2 * Math.exp(-v * 9) * Math.cos(v * 24) * q;
      reveal = smooth(seg(v, hold, end));
      if (v < end) boxes.push([(L + R) / 2, lerp(to[1], middle, outCubic(seg(v, 0, 0.2))), (R - L) / 2, tall, 1]);
      if (splash && v < 0.36) {
        for (let i = 0; i < 7; i++) {
          const a = -Math.PI * (0.1 + 0.8 * rnd(i + seed * 9));
          const speed = 90 + 130 * rnd(i * 3 + seed);
          drops.push([
            to[0] + Math.cos(a) * speed * v * 1.5,
            to[1] - 6 + Math.sin(a) * speed * v + 420 * v * v,
            (2.2 + 2.4 * rnd(i * 7 + seed)) * (1 - (v / 0.36) ** 2),
          ]);
        }
      }
    }
    if (v < end) {
      p.liquid({
        boxes, drops, color, reveal,
        t: u + seed,
        origin: to,
        span: Math.max(to[0] - box.x0, box.x1 - to[0]) || 40,
        band: Math.min(110, (box.x1 - box.x0) * 0.6 + 30),
        round: Math.min(12, (box.y1 - box.y0) / 2),
        wobble: v > 0 ? 1.7 * Math.exp(-v * 8) : 0,
        edge: clamp((box.y1 - box.y0) / 2, 8, 20),
      });
    }
    return { v, L, R };
  },

  leave(p, { u, box, x, y, color, r = 12, dur, seed }) {
    if (u < 0) return { L: box.x0, R: box.x1 };
    const e = inOut(seg(u, dur * 0.25, dur));
    const half = (box.y1 - box.y0) / 2;
    const middle = (box.y0 + box.y1) / 2;
    const L = lerp(box.x0, x - r, e);
    const R = lerp(box.x1, x + r, e);
    if (u >= dur) return { L: x, R: x };
    const origin: Point = [x, middle];
    p.liquid({
      boxes: [[(L + R) / 2, lerp(middle, y ?? middle, e), (R - L) / 2, lerp(half, r, smooth(e)), 1]],
      drops: [],
      color, origin,
      t: u + seed,
      reveal: 1 - smooth(seg(u, 0, dur * 0.42)),
      span: Math.max(x - box.x0, box.x1 - x),
      band: 110,
      round: lerp(6, r, e),
      wobble: 1.2 * hump(e),
      edge: clamp(half, 8, 20),
    });
    return { L, R };
  },

  replace(p, { u, box, color, r = 12, dur, seed }) {
    return roll(p, u, box, dur, (x, y, size) => ({ color, t: u + seed, drops: [[x + size, y, r * 0.7 * Math.min(1, size / 20)]] }));
  },
};