export type Point = [number, number];
export type Color = readonly [number, number, number];

export interface Box {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
}

export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** How far `t` is from `a` to `b`, from 0 to 1. */
export const seg = (t: number, a: number, b: number) => clamp((t - a) / (b - a));
export const smooth = (x: number) => x * x * (3 - 2 * x);
export const outCubic = (x: number) => 1 - (1 - x) ** 3;
export const inOut = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);
export const outBack = (x: number, s = 1.7) => 1 + (s + 1) * (x - 1) ** 3 + s * (x - 1) ** 2;
/** Up from 0 to 1 and back. */
export const hump = (x: number) => Math.sin(Math.PI * clamp(x));

/** The same number between 0 and 1 for the same `n`. */
export const rnd = (n: number) => {
  const x = Math.sin(n * 127.1 + 11.7) * 43758.5453;
  return x - Math.floor(x);
};

/** Smooth noise between -1 and 1. */
export const noise = (x: number, s = 0) => {
  const i = Math.floor(x);
  return lerp(rnd(i * 1.31 + s * 17.3), rnd((i + 1) * 1.31 + s * 17.3), smooth(x - i)) * 2 - 1;
};

export const bezier = (a: Point, b: Point, c: Point, d: Point, t: number): Point => {
  const u = 1 - t;
  const at = (i: 0 | 1) => u * u * u * a[i] + 3 * u * u * t * b[i] + 3 * u * t * t * c[i] + t * t * t * d[i];
  return [at(0), at(1)];
};

export const add = (p: Point, d: Point, k = 1): Point => [p[0] + d[0] * k, p[1] + d[1] * k];
export const direction = (angle: number): Point => [Math.cos(angle), Math.sin(angle)];
export const bend = (a: Point, b: Point, c: Point, n = 7): Point[] =>
  Array.from({ length: n + 1 }, (_, i) => bezier(a, b, b, c, i / n));

export function curveLength(a: Point, b: Point, c: Point, d: Point): number {
  let total = 0;
  let last = a;
  for (let i = 1; i <= 24; i++) {
    const p = bezier(a, b, c, d, i / 24);
    total += Math.hypot(p[0] - last[0], p[1] - last[1]);
    last = p;
  }
  return total;
}