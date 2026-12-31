import { roll } from './droplet';
import type { Effect } from './effect';
import {
  add, bend, bezier, clamp, direction, hump, inOut, lerp, noise, outBack, outCubic, rnd, seg, smooth, type Point,
} from './math';

type Shape3 = [number, number, number];
type Shape5 = [number, number, number, number, number];

/** A see-through living cell with a nucleus. Its short arms trail behind it as it swims. */
export const cell: Effect = {
  pace: 1.2,

  arrive(p, { u, from, to, via, box, src, color, r = 12, fly: time, start = 0.08, clear: clearing = 0.42, hold: holding = 0.1, seed, spread = 0.36 }) {
    const fly = time * cell.pace;
    const hold = holding + 0.12;
    const end = hold + clearing + 0.1;
    const v = u - fly;
    if (u < 0) return { v, L: to[0], R: to[0] };
    const K = r / 12;
    const size = r * 1.12;
    const along = (x: number) => {
      const q = seg(x, start, fly);
      return lerp(q * 0.3 + q * q * 0.7, inOut(q), 0.45);
    };
    const at = (x: number) => bezier(from, via[0], via[1], to, along(x));
    const grown = src ? outBack(seg(u, 0, 0.2), 1.9) : 1;
    const gone = seg(v, 0, 0.14);
    const here = at(u);
    const before = at(u - 0.016);
    const speed = Math.hypot(here[0] - before[0], here[1] - before[1]);
    const heading = direction(Math.atan2(here[1] - before[1], here[0] - before[0]));
    const drag = (q: Point, k: number): Point => add(q, heading, -k);
    const sway = (i: number, k: number) => noise(u * 3.2 + k * 1.4, i * 3 + seed);

    const arms = (1 - gone) * seg(u, 0.03, 0.2);
    if (arms > 0) {
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * 6.283 + seed + u * 0.8;
        const d = direction(a);
        const l = (15 + 13 * rnd(i * 5 + seed)) * K * arms * grown;
        const pull = Math.min(1.5, speed / 5) * l * 0.75;
        const root = add(here, d, size * 0.98 * grown);
        const middle = drag([root[0] + d[0] * l * 0.6 + sway(i, 0) * 3 * K, root[1] + d[1] * l * 0.6 + sway(i, 1) * 3 * K], pull * 0.35);
        const tip = drag([middle[0] + d[0] * l * 0.4 + sway(i, 2) * 6 * K, middle[1] + d[1] * l * 0.4 + sway(i, 3) * 6 * K], pull);
        const fork = drag(add(middle, direction(a + (i % 2 ? 1 : -1) * 0.75), l * 0.42), pull * 0.6);
        p.strand(bend(root, middle, tip), (k) => (3.1 - 2.6 * Math.sqrt(k)) * K * arms, (k) => 0.1 + 0.3 * k, color, 0.95);
        p.strand([middle, fork], (k) => (1.35 - 0.9 * k) * K * arms, (k) => 0.15 + 0.3 * k, color, 0.95);
        p.dot(tip, 1.05 * K * arms, 0.7, color);
        p.dot(fork, 0.95 * K * arms, 0.6, color);
      }
    }

    const drops: Shape3[] = [];
    const boxes: Shape5[] = [];
    const nuclei: Shape3[] = [];
    if (gone < 1) {
      const k = (1 - gone) * grown;
      const stretch = Math.min(0.55, speed / 20);
      drops.push([here[0], here[1], size * k * (1 - 0.08 * stretch)]);
      for (let i = 1; i < 5; i++) {
        const q = drag(here, size * stretch * i * 0.62);
        drops.push([q[0], q[1], size * k * (1 - 0.13 * i * (0.4 + stretch))]);
      }
    }
    if (src && u < 0.46) {
      const k = hump(u / 0.46);
      const c: Point = [(src.x0 + src.x1) / 2, (src.y0 + src.y1) / 2];
      boxes.push([c[0], c[1], (src.x1 - src.x0) / 2 + 1.5, (src.y1 - src.y0) / 2 + 1.5, k]);
      const q = at(start + 0.09);
      drops.push([q[0], q[1], r * 0.8 * hump(u / 0.34)]);
      const split = seg(u, 0.03, start + 0.06);
      nuclei.push([lerp(c[0], here[0], split), lerp(c[1], here[1], split), r * 0.42 * k]);
    }
    let L = to[0];
    let R = to[0];
    let reveal = 0;
    const middle = (box.y0 + box.y1) / 2;
    const half = (box.y1 - box.y0) / 2;
    if (v >= 0) {
      const q = outCubic(seg(v, 0, spread));
      L = lerp(to[0] - r, box.x0, q);
      R = lerp(to[0] + r, box.x1, q);
      reveal = smooth(seg(v, hold, end));
      const tall = lerp(Math.min(r, half), half, outBack(seg(v, 0, spread), 1.5)) + 3 * Math.exp(-v * 8) * Math.cos(v * 22) * q;
      if (v < end) boxes.push([(L + R) / 2, lerp(to[1], middle, outCubic(seg(v, 0, 0.2))), (R - L) / 2, tall, 1]);
    }
    nuclei.unshift([
      lerp(here[0], to[0], gone), lerp(here[1], middle, gone), r * 0.5 * grown * (1 - smooth(seg(v, hold * 0.6, end * 0.85))),
    ]);
    p.flushFibres();
    if (v < end) {
      p.liquid({
        boxes, drops, nuclei, color, reveal,
        cell: true,
        melt: 20 * K,
        t: u + seed,
        origin: to,
        span: Math.max(to[0] - box.x0, box.x1 - to[0]) || 40,
        band: Math.min(110, (box.x1 - box.x0) * 0.6 + 30),
        round: Math.min(12, half),
        wobble: v > 0 ? 1.5 * Math.exp(-v * 7) : 0.35 * K,
        edge: clamp(half, 8, 20) * Math.max(1, K * 0.8),
      });
    }
    return { v, L, R };
  },

  leave(p, { u, box, x, y, color, r = 12, dur, seed }) {
    if (u < 0) return { L: box.x0, R: box.x1 };
    if (u >= dur) return { L: x, R: x };
    const e = inOut(seg(u, dur * 0.25, dur));
    const half = (box.y1 - box.y0) / 2;
    const middle = (box.y0 + box.y1) / 2;
    const L = lerp(box.x0, x - r, e);
    const R = lerp(box.x1, x + r, e);
    const height = lerp(middle, y ?? middle, e);
    p.liquid({
      boxes: [[(L + R) / 2, height, (R - L) / 2, lerp(half, r * 1.12, smooth(e)), 1]],
      drops: [],
      nuclei: [[x, height, r * 0.5 * outBack(seg(u, 0, dur * 0.7), 2)]],
      cell: true,
      color,
      t: u + seed,
      reveal: 1 - smooth(seg(u, 0, dur * 0.42)),
      origin: [x, middle],
      span: Math.max(x - box.x0, box.x1 - x),
      band: 110,
      round: lerp(6, r, e),
      wobble: 1.4 * hump(e),
      edge: clamp(half, 8, 20),
    });
    return { L, R };
  },

  replace(p, { u, box, color, r = 12, dur, seed }) {
    return roll(p, u, box, dur, (x, y, size) => ({ color, t: u + seed, cell: true, drops: [], nuclei: [[x, y, r * 0.5 * Math.min(1, size / 20)]] }));
  },
};