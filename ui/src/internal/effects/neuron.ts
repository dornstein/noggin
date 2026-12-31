import type { Effect } from './effect';
import {
  add, bend, bezier, clamp, curveLength, direction, hump, inOut, lerp, noise, outBack, outCubic, rnd, seg, smooth, type Point,
} from './math';

/** A nerve grows from one thing to another, takes hold, and fires. */
export const neuron: Effect = {
  pace: 1.22,

  arrive(p, { u, from: start, to: target, via: bends, box, src, color, r = 12, fly: time, seed, spread = 0.36, side }) {
    const fly = time * neuron.pace;
    const v = u - fly;
    if (u < 0) return { v, L: target[0], R: target[0] };
    const K = r / 12;
    const midY = (box.y0 + box.y1) / 2;
    let from = start;
    let to = target;
    let via = bends;
    if (src && side !== 'far' && Math.abs(to[1] - from[1]) > 18) from = [from[0], to[1] > from[1] ? src.y1 - 1 : src.y0 + 1];
    // It takes hold of an edge of its target, never the words in the middle.
    const above = via[1][1] < midY;
    if (side) {
      const far = Math.abs(midY - from[1]);
      const out = side === 'far' ? via[0][0] : Math.max(from[0] + 6, box.x1 + 34);
      to = [box.x1, midY];
      via = [[out, from[1] + (side === 'far' ? 4 : far * 0.6)], [Math.max(out, box.x1 + 34), midY - Math.min(6, far * 0.1)]];
    } else {
      to = [target[0], above ? box.y0 + 1 : box.y1 - 1];
    }
    const grow = fly - 0.13;
    const headAt = (x: number) => 1 - (1 - clamp(x / grow)) ** 1.9;
    const bornAt = (s: number) => grow * (1 - (1 - s) ** (1 / 1.9));
    const length = curveLength(from, via[0], via[1], to);
    const sway = clamp(length / 160, 0.25, 1);
    const along = (s: number): Point => {
      const a = bezier(from, via[0], via[1], to, s);
      const b = bezier(from, via[0], via[1], to, Math.min(1, s + 0.01));
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const w = (noise(s * 3.4 + u * 1.3, seed) * 11 + noise(s * 9 - u * 2, seed + 3) * 3.2) * K * sway * Math.sin(Math.PI * clamp(s));
      return [a[0] - ((b[1] - a[1]) / l) * w, a[1] + ((b[0] - a[0]) / l) * w];
    };
    const headingAt = (s: number) => {
      const a = along(Math.max(0, s - 0.03));
      const b = along(s);
      return Math.atan2(b[1] - a[1], b[0] - a[0]);
    };
    const head = headAt(u);
    const tail = inOut(seg(v, 0.3, 0.72));
    // Three spikes in a row: a nerve never fires just once.
    const width = clamp((30 * K) / length, 0.04, 0.3);
    const spikes = ([[0, 1], [0.13, 0.8], [0.27, 0.55]] as const).map(([d, a]) => [((u - (fly - 0.17) - d) / 0.17) * (1 + width), a] as const);
    const energy = (s: number) => Math.min(1.2, spikes.reduce(
      (sum, [at, a]) => sum + (at < -0.2 || at > 1.6 ? 0 : a * Math.exp(-(((s - at) / width) ** 2))), 0,
    ) + 0.1);
    const thin = 1 - 0.4 * seg(v, 0.2, 0.7);

    // Its cell body: the chat or item it starts from.
    if (src) {
      const live = outCubic(seg(u, 0, 0.2)) * (1 - smooth(seg(v, 0.12, 0.6)));
      const cx = (src.x0 + src.x1) / 2;
      const cy = (src.y0 + src.y1) / 2;
      const hw = (src.x1 - src.x0) / 2;
      const hh = (src.y1 - src.y0) / 2;
      p.charge(src, src.x0, src.x1, color, { fill: 0.32 * live + 0.5 * energy(0.02) * live, line: live, round: hh });
      for (let i = 0; i < 7; i++) {
        const a = 0.12 + (i / 6) * 2.9 + (rnd(i + seed) - 0.5) * 0.3;
        const d = direction(a);
        const root: Point = [cx + Math.sign(d[0]) * Math.min(hw - hh * 0.4, Math.abs(d[0]) * hw * 1.05), cy + d[1] * hh * 0.98];
        const l = (13 + 17 * rnd(i * 3 + seed)) * (side === 'far' ? 0.5 : 1) * K * live * outBack(seg(u, 0.01 * i, 0.22 + 0.01 * i), 1.6);
        const w = noise(u * 2.4, i + seed) * 0.5;
        const middle = add(root, direction(a + w * 0.4), l * 0.55);
        p.strand(bend(root, middle, add(middle, direction(a + w + 0.35), l * 0.5), 5), (k) => (1.9 - 1.5 * k) * K * live, () => energy(0) * 0.5, color);
        p.strand([middle, add(middle, direction(a + w - 0.45), l * 0.38)], (k) => (1.0 - 0.6 * k) * K * live, () => energy(0) * 0.4, color);
      }
    } else {
      const k = (1 - smooth(seg(v, -0.05, 0.3))) * outBack(seg(u, -0.05, 0.12), 2);
      p.dot(along(0), r * 0.62 * k, 0.25 + energy(0), color);
      p.dot(along(0), r * 0.24 * k, 1, color);
    }

    // The axon, thick where it leaves the cell, with twigs that feel around as it goes by.
    const at = (k: number) => lerp(Math.min(tail, head), head, k);
    if (tail < 1) {
      const points = Array.from({ length: 47 }, (_, i) => along(at(i / 46)));
      const radius = (s: number) => K * thin * (1.25 + 1.3 * (1 - s) + 3.4 * Math.exp(-s / 0.045) * (1 - tail) + 1.5 * energy(s));
      p.strand(points, (k) => radius(at(k)) * (tail > 0 ? 0.35 + 0.65 * seg(k, 0, 0.2) : 1), (k) => energy(at(k)), color);
    }
    for (let i = 0; i < 6; i++) {
      const s = 0.15 + 0.125 * i;
      const g = outCubic(clamp((u - bornAt(s)) / 0.2)) * (1 - smooth(seg(v, 0.02 + i * 0.03, 0.34 + i * 0.03))) * (1 - seg(tail, s - 0.2, s));
      if (g <= 0) continue;
      const root = along(s);
      const turn = i % 2 ? 1 : -1;
      const a = headingAt(s) + turn * (0.95 + 0.4 * noise(u * 3, i + seed));
      const l = (15 + 15 * rnd(i * 5 + seed)) * K * g * sway;
      const middle = add(root, direction(a), l * 0.6);
      const tip = add(middle, direction(a - turn * 0.5), l * 0.55);
      p.strand(bend(root, middle, tip, 5), (k) => (1.35 - 0.95 * k) * K, (k) => energy(s) * (1 - k) * 0.9, color);
      p.strand([middle, add(middle, direction(a + turn * 0.55), l * 0.42)], (k) => (0.85 - 0.5 * k) * K, () => energy(s) * 0.3, color);
      p.dot(tip, 1.25 * K * g, energy(s) * 0.5, color);
    }

    // The searching tip.
    const cone = (1 - seg(u, grow - 0.05, grow + 0.05)) * seg(u, 0.02, 0.1);
    if (cone > 0) {
      const tip = along(head);
      const heading = headingAt(head);
      p.dot(tip, 2.9 * K * cone, 0.7, color);
      for (let i = 0; i < 7; i++) {
        const a = heading + (i - 3) * 0.42 + noise(u * 11, i + seed * 2) * 0.5;
        const l = (9 + 13 * (0.5 + 0.5 * noise(u * 9, i * 3 + seed))) * K * cone;
        const middle = add(tip, direction(a), l * 0.55);
        p.strand([tip, middle, add(middle, direction(a + noise(u * 13, i + 40) * 0.8), l * 0.5)],
          (k) => (1.1 - 0.75 * k) * K, (k) => 0.55 * (1 - k * 0.6), color);
      }
    }

    // It takes hold: small branches, each ending in a bulb pressed against what it found.
    const holding = 1 - inOut(seg(v, 0.5, 0.82));
    const root = along(clamp(1 - (30 * K) / length, 0.45, 0.9));
    const wide = Math.min((box.x1 - box.x0) / 2 - 3, 92 * Math.min(K, 1.7));
    const branches = side ? 5 : wide > 40 ? 7 : 4;
    for (let i = 0; i < branches; i++) {
      const g = outCubic(seg(u, grow - 0.09 + i * 0.008, fly + 0.03)) * holding;
      if (g <= 0) continue;
      const f = ((i / (branches - 1)) * 2 - 1) * (0.86 + 0.14 * rnd(i + seed));
      const end: Point = side
        ? [box.x1 + 1.5 + 5 * Math.abs(f) ** 2, midY + f * 17]
        : [
            clamp(to[0] + f * wide + 6 * noise(i * 3.1, seed), box.x0 + 4, box.x1 - 4),
            above ? box.y0 + 2 + 3 * rnd(i + seed) : box.y1 - 2 - 3 * rnd(i + seed),
          ];
      const middle: Point = side
        ? [lerp(root[0], end[0], 0.45), lerp(root[1], end[1], 0.75)]
        : [lerp(root[0], end[0], 0.42) + 6 * noise(u * 2, i), lerp(root[1], end[1], 0.16) + noise(u * 1.7, i + 8) * 5];
      const line = Array.from({ length: 10 }, (_, j) => bezier(root, middle, middle, end, (j / 9) * g));
      p.strand(line, (k) => (1.5 - 0.7 * k) * K * (0.4 + 0.6 * holding), (k) => energy(0.88 + 0.12 * k), color);
      const bulb = line[line.length - 1]!;
      const fire = energy(1);
      p.dot(bulb, (2.5 + 1.4 * fire) * K * clamp(g * 1.4), 0.35 + fire, color);
      if (v <= 0 || v >= 0.5) continue;
      for (let j = 0; j < 5; j++) {
        const z = seg(v, j * 0.02, 0.3 + j * 0.04);
        if (z <= 0 || z >= 1) continue;
        const reach = 3 + (side ? 34 : 17) * rnd(j + i * 5);
        p.light(
          bulb[0] + (side ? -reach : noise(j * 7.7, i + seed) * 20) * outCubic(z) * K,
          bulb[1] + (side ? -f * 8 * z : (above ? 1 : -1) * reach * outCubic(z) * K),
          3.6 * K, j % 3 ? color : p.hot(color), 0.95 * (1 - z),
        );
      }
    }

    // What it touched shows itself outwards from there.
    const q = outCubic(seg(v, 0, spread));
    const L = lerp(to[0], box.x0, q);
    const R = lerp(to[0], box.x1, q);
    if (v >= 0 && v < 1) {
      p.charge(box, L, R, color, {
        fill: 0.5 * (1 - smooth(seg(v, 0.05, 0.6))), line: 0.95 * (1 - smooth(seg(v, 0.2, 0.9))), front: 1 - seg(q, 0.72, 1), t: u,
      });
    }
    p.flushFibres();
    p.flash(to, v, color, 0.55 * K);
    return { v, L, R };
  },

  leave(p, { u, box, x, y, color, r = 12, dur, seed }) {
    if (u < 0) return { L: box.x0, R: box.x1 };
    if (u >= dur) return { L: x, R: x };
    const e = inOut(seg(u, dur * 0.2, dur));
    const L = lerp(box.x0, x, e);
    const R = lerp(box.x1, x, e);
    p.charge(box, L, R, color, {
      fill: 0.45 * seg(u, 0, dur * 0.3), line: 0.9 * seg(u, 0, dur * 0.25), front: hump(seg(u, dur * 0.12, dur * 1.08)), t: u,
    });
    const K = r / 12;
    const middle = (box.y0 + box.y1) / 2;
    const heart: Point = [x, lerp(middle, y ?? middle, inOut(seg(u, dur * 0.25, dur)))];
    const g = outCubic(seg(u, 0, dur * 0.45));
    for (const [edge, way] of [[L, -1], [R, 1]] as const) {
      if (Math.abs(edge - x) <= 4) continue;
      for (const [i, height] of [box.y0, box.y1].entries()) {
        const tip: Point = [lerp(x, edge, g), height];
        const bent: Point = [x + way * Math.min(12, Math.abs(tip[0] - x) * 0.4), height + (i ? 1.5 : -1.5) * noise(u * 5, i + way + seed)];
        p.strand(bend(heart, bent, tip, 9), (k) => (1.9 - 1.3 * k) * K, (k) => 0.25 + 0.6 * hump(k - u / dur + 0.5), color);
        p.dot(tip, 2 * K, 0.6, color);
      }
    }
    p.dot(heart, r * 0.62 * outBack(seg(u, dur * 0.3, dur), 1.6), 0.5, color);
    p.dot(heart, r * 0.24 * seg(u, dur * 0.4, dur), 1, color);
    p.flushFibres();
    return { L, R };
  },

  replace(p, { u, box, color, r = 12, dur, seed }) {
    const K = r / 12;
    const q = inOut(seg(u, 0, dur));
    const x = lerp(box.x0, box.x1, q);
    const middle = (box.y0 + box.y1) / 2;
    const half = (box.y1 - box.y0) / 2;
    const live = 1 - smooth(seg(u, dur - 0.1, dur + 0.3));
    p.charge(box, box.x0, x, color, { fill: 0.24 * live, line: 0.9 * live, front: 1 - seg(q, 0.8, 1), t: u });
    // It feels its way over what's still to be replaced.
    const reach = seg(u, 0, 0.1) * (1 - seg(u, dur - 0.12, dur + 0.04));
    for (let i = 0; i < 7; i++) {
      const f = i / 3 - 1;
      const root: Point = [x, middle + f * half * 0.85];
      const a = f * 0.8 + noise(u * 9, i + seed) * 0.55;
      const l = (16 + 20 * (0.5 + 0.5 * noise(u * 7, i * 3 + seed))) * K * reach;
      const bent = add(root, direction(a), l * 0.55);
      const tip = add(bent, direction(a + noise(u * 11, i + 40) * 0.8), l * 0.5);
      p.strand(bend(root, bent, tip, 5), (k) => (1.7 - 1.2 * k) * K * reach, (k) => 0.8 * (1 - k * 0.5), color);
      p.dot(tip, 1.4 * K * reach, 0.7, color);
    }
    p.flushFibres();
    p.light(x, middle, 20 * K, p.hot(color), 0.5 * reach);
    return x;
  },
};