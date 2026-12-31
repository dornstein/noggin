import type { Painter } from './painter';
import type { Box, Color, Point } from './math';

/** Something leaving: what's in `box` draws together at `x`. */
export interface LeaveFrame {
  /** Seconds since it began. */
  u: number;
  box: Box;
  x: number;
  y?: number;
  color: Color;
  r?: number;
  dur: number;
  seed: number;
}

/** Something on its way from `from` to `to`, where it opens out into `box`. */
export interface ArriveFrame {
  /** Seconds since it began. */
  u: number;
  from: Point;
  to: Point;
  /** The two points that bend its path. */
  via: readonly [Point, Point];
  box: Box;
  /** What it comes out of, when it isn't already on its way. */
  src?: Box;
  color: Color;
  r?: number;
  fly: number;
  start?: number;
  /** Seconds it takes to clear once it has landed, after `hold`. */
  clear?: number;
  hold?: number;
  seed: number;
  spread?: number;
  splash?: boolean;
  /** It reaches its target from the right, round the outside of the list. */
  side?: 'far' | 'near';
}

/** Something that becomes something else where it is, from one end of `box` to the other. */
export interface ReplaceFrame {
  /** Seconds since it began. */
  u: number;
  box: Box;
  color: Color;
  r?: number;
  dur: number;
  seed: number;
}

/** What has been uncovered or is still covered, from `L` to `R`. */
export interface Span {
  L: number;
  R: number;
}

/**
 * One way for something to get from one place to another. Each part draws one
 * frame, given only the time, so a frame can be skipped or drawn twice.
 */
export interface Effect {
  /** Stretches the time in the air. */
  pace: number;
  leave: (p: Painter, frame: LeaveFrame) => Span;
  /** `v` is the seconds since it landed, negative until then. */
  arrive: (p: Painter, frame: ArriveFrame) => Span & { v: number };
  /** Returns how far along it is: what's before that has been replaced, and the rest hasn't yet. */
  replace: (p: Painter, frame: ReplaceFrame) => number;
}