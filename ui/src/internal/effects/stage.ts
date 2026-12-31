import type { AnimationStyle, EffectName } from '../animations';
import { pace } from '../pace';
import { cell } from './cell';
import { droplet } from './droplet';
import type { Effect, Span } from './effect';
import { bezier, clamp, lerp, seg, type Box, type Color, type Point } from './math';
import { neuron } from './neuron';
import { Painter } from './painter';

const EFFECTS: Record<EffectName, Effect> = { neuron, cell, droplet };

/** The effects are tuned for a list 1.4 times this size. */
const SCALE = 1.4;
const FADE = 0.18;
const SETTLE = 0.5;
const REPLACED = 0.35;
const MAX_JOURNEYS = 12;

/** Something drawing together before it goes. Everything is in CSS pixels, from the layer's top left. */
export interface Leave {
  /** Null once it's gone. */
  box: () => Box | null;
  /** Where it draws together. */
  x: (box: Box) => number;
  y?: (box: Box) => number;
  dur: number;
  /** Given what's still there. */
  show?: (span: Span) => void;
}

/** Something on its way, and what it opens out into. */
export interface Arrive {
  /** Where it starts, and what it comes out of. Leave this out to go on from where it drew together. */
  from?: () => { at: Point; source?: Box } | null;
  /** Null once there's nothing to arrive at. */
  box: () => Box | null;
  to: (box: Box) => Point;
  via: (from: Point, to: Point, box: Box) => [Point, Point];
  fly: number;
  start?: number;
  hold?: number;
  clear?: number;
  spread?: number;
  splash?: boolean;
  side?: 'far' | 'near';
  /** The size of a flash where it lands. */
  flash?: number;
  /** Given the seconds since it landed (negative until then) and what's been uncovered. */
  show?: (v: number, span: Span) => void;
}

/** Something that becomes something else where it is. */
export interface Replace {
  /** Null once it's gone. */
  box: () => Box | null;
  dur: number;
  /** Given how far along it is. */
  show: (x: number) => void;
}

/**
 * One animation being played. With both `leave` and `arrive`, it's a travel.
 * The types are defined in docs/site/pages/contributors/animation-types.md.
 */
export interface Journey {
  /** A second journey about the same thing takes over from the first. */
  about: string;
  color: Color;
  r: number;
  delay?: number;
  leave?: Leave;
  arrive?: Arrive;
  /** Instead of a journey: it stays where it is. */
  replace?: Replace;
  /** Always called, once: leave the page as if nothing had been animated. */
  end: () => void;
}

interface Playing extends Journey {
  startsAt: number;
  seed: number;
  settled: boolean;
  fadesAt: number | null;
  at?: Point;
  source?: Box;
  box?: Box;
  simpleEl?: HTMLDivElement;
}

const hasWebGL = typeof WebGL2RenderingContext !== 'undefined';
let hasFailed = false;
let spare: Painter | null = null;
let spareTimer: ReturnType<typeof setTimeout> | undefined;

/**
 * False only while this machine has no way to draw the effects. Never for being
 * slow, or for something that went wrong once: only the user turns them off.
 */
export function canDrawEffects(): boolean {
  if (hasFailed) warmUpEffects();
  return hasWebGL && !hasFailed;
}

function takePainter(): Painter | null {
  clearTimeout(spareTimer);
  const painter = spare;
  spare = null;
  if (painter && !painter.isLost) return painter;
  if (!hasWebGL) return null;
  try {
    const made = new Painter();
    hasFailed = false;
    return made;
  } catch {
    hasFailed = true;
    return null;
  }
}

function putBack(painter: Painter): void {
  painter.rest();
  if (painter.isLost || spare) {
    painter.destroy();
    return;
  }
  spare = painter;
  spareTimer = setTimeout(() => {
    spare?.destroy();
    spare = null;
  }, 60_000);
}

/** Compiles what the effects need, so the first one doesn't start with a hitch. */
export function warmUpEffects(): void {
  if (spare) return;
  const painter = takePainter();
  if (painter) putBack(painter);
}

const scaled = (b: Box): Box => ({ x0: b.x0 * SCALE, y0: b.y0 * SCALE, x1: b.x1 * SCALE, y1: b.y1 * SCALE });
const scaledPoint = (p: Point): Point => [p[0] * SCALE, p[1] * SCALE];
const unscaled = (s: Span): Span => ({ L: s.L / SCALE, R: s.R / SCALE });

/** Plays journeys in one layer. It draws only while something is moving. */
export class Stage {
  private playing: Playing[] = [];
  private painter: Painter | null = null;
  private raf = 0;
  private guard: ReturnType<typeof setInterval> | undefined;
  private framesMissed = 0;
  private time = 0;
  private last = 0;
  private seeds = 0;
  private day = false;
  private selected: AnimationStyle;
  private simple: boolean;

  constructor(
    private readonly layer: HTMLElement,
    private readonly isDay: () => boolean,
    effect: AnimationStyle,
  ) {
    this.selected = effect;
    this.simple = effect === 'simple' || !canDrawEffects();
  }

  get effect(): AnimationStyle {
    return this.selected;
  }

  set effect(effect: AnimationStyle) {
    this.selected = effect;
    this.simple = effect === 'simple' || !canDrawEffects();
    if (this.simple) this.playing.forEach((j) => this.addSimpleFlight(j));
    else this.playing.forEach((j) => this.removeSimpleFlight(j));
  }

  play(journey: Journey): void {
    for (const other of this.playing) if (other.about === journey.about) this.fade(other);
    if (document.hidden || this.playing.length >= MAX_JOURNEYS) {
      journey.end();
      return;
    }
    // Hide what's on its way before the page is painted with it already there.
    journey.arrive?.show?.(-Infinity, { L: 0, R: 0 });
    journey.replace?.show(-Infinity);
    const playing: Playing = {
      ...journey, startsAt: this.time + (journey.delay ?? 0), seed: (this.seeds++ * 7.3) % 100, settled: false, fadesAt: null,
    };
    if (this.simple) this.addSimpleFlight(playing);
    this.playing.push(playing);
    if (!this.raf) this.start();
  }

  /** Puts everything where it belongs, now. */
  finish(): void {
    const all = this.playing;
    this.playing = [];
    all.forEach((j) => {
      this.settle(j);
      this.removeSimpleFlight(j);
    });
    this.stop();
  }

  /** Lets go of the journeys about something, fading what's drawn. */
  release(about: string): void {
    for (const j of this.playing) if (j.about === about) this.fade(j);
  }

  /** Shows what's still arriving. The drawing goes on around it. */
  reveal(about: string): void {
    for (const j of this.playing) if (j.about === about) this.settle(j);
  }

  private start(): void {
    this.day = this.isDay();
    this.last = 0;
    this.framesMissed = 0;
    this.raf = requestAnimationFrame(this.frame);
    // A page that isn't being drawn gets no frames, and must not be left half hidden.
    this.guard = setInterval(() => {
      if (++this.framesMissed > 2) this.finish();
    }, 250);
    document.addEventListener('visibilitychange', this.onVisibility);
  }

  private stop(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    clearInterval(this.guard);
    document.removeEventListener('visibilitychange', this.onVisibility);
    if (this.painter) putBack(this.painter);
    this.painter = null;
  }

  private readonly onVisibility = () => {
    if (document.hidden) this.finish();
  };

  private readonly frame = (now: number) => {
    this.framesMissed = 0;
    const gap = this.last ? now - this.last : 0;
    this.last = now;
    this.time += (Math.min(gap, 64) / 1000) * pace();
    if (this.simple) {
      this.drawSimple();
      return;
    }
    this.painter ??= takePainter();
    const { painter, layer } = this;
    if (!painter || painter.isLost) {
      painter?.destroy();
      this.painter = null;
      this.simple = true;
      this.drawSimple();
      return;
    }
    try {
      painter.begin(layer.clientWidth, layer.clientHeight, SCALE, this.day);
      if (painter.canvas.parentElement !== layer) layer.append(painter.canvas);
      this.playing = this.playing.filter((j) => {
        const goesOn = this.draw(painter, j);
        if (!goesOn) this.settle(j);
        return goesOn;
      });
      painter.fade = 1;
      painter.end();
    } catch (error) {
      console.error('noggin: an animation failed', error);
      painter.destroy();
      this.painter = null;
      hasFailed = true;
      this.simple = true;
      this.drawSimple();
      return;
    }
    this.schedule();
  };

  private drawSimple(): void {
    try {
      this.playing = this.playing.filter((j) => {
        this.addSimpleFlight(j);
        const goesOn = this.drawSimpleJourney(j);
        if (!goesOn) {
          this.settle(j);
          this.removeSimpleFlight(j);
        }
        return goesOn;
      });
    } catch (error) {
      console.error('noggin: a Simple animation failed', error);
      this.finish();
      return;
    }
    this.schedule();
  }

  private drawSimpleJourney(j: Playing): boolean {
    const u = this.time - j.startsAt;
    const fade = j.fadesAt === null ? 1 : 1 - (this.time - j.fadesAt) / FADE;
    if (fade <= 0) return false;
    if (u < 0) {
      if (!j.settled) j.replace?.show(-Infinity);
      this.moveSimpleFlight(j, null, 0, 0);
      return j.fadesAt === null;
    }

    const { leave, arrive, replace } = j;
    if (replace) {
      const box = replace.box();
      if (!box) return false;
      const progress = seg(u, 0, replace.dur);
      if (!j.settled) replace.show(lerp(box.x0, box.x1, progress));
      this.moveSimpleFlight(j, [(box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2], 0.7 + progress * 0.3, fade);
      if (u >= replace.dur) this.settle(j);
      return u < replace.dur + REPLACED;
    }

    const leaving = leave?.dur ?? 0;
    if (leave) {
      const box = leave.box() ?? j.source;
      if (!box) return false;
      j.source = box;
      const x = leave.x(box);
      const y = leave.y?.(box) ?? (box.y0 + box.y1) / 2;
      const progress = seg(u, 0, leaving);
      if (!j.settled) {
        leave.show?.({ L: lerp(box.x0, x, progress), R: lerp(box.x1, x, progress) });
      }
      if (u < leaving || !arrive) {
        this.moveSimpleFlight(j, [lerp((box.x0 + box.x1) / 2, x, progress), y], 1 - progress * 0.45, fade * (1 - progress * 0.25));
        if (u >= leaving) this.settle(j);
        return u < leaving + (arrive ? 0 : 0.25);
      }
      if (!j.settled) leave.show?.({ L: x, R: x });
      j.at = [x, y];
    }
    if (!arrive) return false;

    const box = arrive.box();
    if (box) j.box = box;
    else this.fade(j);
    if (!j.box) return false;
    let source: Box | undefined;
    if (arrive.from) {
      const from = arrive.from();
      if (from) {
        j.at = from.at;
        j.source = from.source;
      }
      source = j.source;
    }
    if (!j.at) return false;

    const to = arrive.to(j.box);
    const [a, b] = arrive.via(j.at, to, j.box);
    const elapsed = u - leaving;
    const progress = seg(elapsed, arrive.start ?? 0, arrive.fly);
    const point = bezier(j.at, a, b, to, progress);
    const span = { L: j.box.x0, R: lerp(j.box.x0, j.box.x1, progress) };
    if (!j.settled) arrive.show?.(elapsed - arrive.fly, span);
    this.moveSimpleFlight(j, point, 1, fade * (source ? 0.95 : 0.82));
    const v = elapsed - arrive.fly;
    if (!j.settled && v > SETTLE) this.settle(j);
    return v < Math.max(1, (arrive.hold ?? 0.1) + (arrive.clear ?? 0.42) + 0.3);
  }

  private addSimpleFlight(j: Playing): void {
    if (j.simpleEl || (!j.leave && !j.arrive)) return;
    const flight = document.createElement('div');
    const size = Math.max(7, Math.min(18, j.r * 1.5));
    const [r, g, b] = j.color.map((channel) => Math.round(channel * 255));
    flight.className = 'noggin-simple-flight';
    flight.style.position = 'absolute';
    flight.style.zIndex = '31';
    flight.style.width = `${size}px`;
    flight.style.height = `${size}px`;
    flight.style.borderRadius = '50%';
    flight.style.backgroundColor = `rgb(${r} ${g} ${b})`;
    flight.style.boxShadow = `0 0 0 4px rgb(${r} ${g} ${b} / 20%)`;
    flight.style.pointerEvents = 'none';
    flight.style.transformOrigin = 'center';
    flight.style.opacity = '0';
    this.layer.append(flight);
    j.simpleEl = flight;
  }

  private moveSimpleFlight(j: Playing, point: Point | null, scale: number, opacity: number): void {
    const flight = j.simpleEl;
    if (!flight) return;
    if (!point) {
      flight.style.opacity = '0';
      return;
    }
    const size = parseFloat(flight.style.width) || 0;
    flight.style.transform = `translate3d(${point[0] - size / 2}px, ${point[1] - size / 2}px, 0) scale(${scale})`;
    flight.style.opacity = `${clamp(opacity)}`;
  }

  private removeSimpleFlight(j: Playing): void {
    j.simpleEl?.remove();
    delete j.simpleEl;
  }

  private schedule(): void {
    if (this.playing.length) this.raf = requestAnimationFrame(this.frame);
    else this.stop();
  }

  private settle(j: Playing): void {
    if (j.settled) return;
    j.settled = true;
    j.end();
  }

  private fade(j: Playing): void {
    this.settle(j);
    j.fadesAt ??= this.time;
  }

  /** Draws one frame of a journey. False when it's over. */
  private draw(p: Painter, j: Playing): boolean {
    if (this.selected === 'simple') return false;
    const effect = EFFECTS[this.selected];
    const u = this.time - j.startsAt;
    p.fade = j.fadesAt === null ? 1 : 1 - (this.time - j.fadesAt) / FADE;
    if (p.fade <= 0) return false;
    const { leave, arrive, replace, color, seed } = j;
    if (u < 0) {
      // What it was stays where the row is, which may still be moving.
      if (!j.settled) replace?.show(-Infinity);
      return j.fadesAt === null;
    }
    const r = j.r * SCALE;
    if (replace) {
      const box = replace.box();
      if (!box) return false;
      const x = effect.replace(p, { u, box: scaled(box), color, r, dur: replace.dur, seed });
      if (!j.settled) replace.show(x / SCALE);
      if (u >= replace.dur) this.settle(j);
      return u < replace.dur + REPLACED;
    }
    const leaving = leave?.dur ?? 0;

    if (leave) {
      const box = leave.box() ?? j.source;
      if (!box) return false;
      j.source = box;
      const x = leave.x(box);
      const y = leave.y?.(box) ?? (box.y0 + box.y1) / 2;
      j.at = [x, y];
      if (u < leaving || !arrive) {
        // With nowhere to go, what's left just goes out.
        p.fade *= 1 - seg(u, leaving, leaving + 0.25);
        const span = effect.leave(p, {
          u: Math.min(u, leaving * 0.995), box: scaled(box), x: x * SCALE, y: y * SCALE, color, r, dur: leaving, seed,
        });
        if (!j.settled) leave.show?.(unscaled(span));
        if (u < leaving) return true;
        this.settle(j);
        return u < leaving + 0.25;
      }
      if (!j.settled) leave.show?.({ L: x, R: x });
    }
    if (!arrive) return false;

    const box = arrive.box();
    if (box) j.box = box;
    else this.fade(j);
    if (!j.box) return false;
    let source: Box | undefined;
    if (arrive.from) {
      const from = arrive.from();
      if (from) {
        j.at = from.at;
        j.source = from.source;
      }
      source = j.source;
    }
    if (!j.at) return false;
    const to = arrive.to(j.box);
    const [a, b] = arrive.via(j.at, to, j.box);
    const { v, L, R } = effect.arrive(p, {
      u: u - leaving,
      from: scaledPoint(j.at),
      to: scaledPoint(to),
      via: [scaledPoint(a), scaledPoint(b)],
      box: scaled(j.box),
      color, r, seed,
      fly: arrive.fly,
      ...(source ? { src: scaled(source) } : {}),
      ...(arrive.start !== undefined ? { start: arrive.start } : {}),
      ...(arrive.hold !== undefined ? { hold: arrive.hold } : {}),
      ...(arrive.clear !== undefined ? { clear: arrive.clear } : {}),
      ...(arrive.spread !== undefined ? { spread: arrive.spread } : {}),
      ...(arrive.splash !== undefined ? { splash: arrive.splash } : {}),
      ...(arrive.side ? { side: arrive.side } : {}),
    });
    if (arrive.flash) p.flash(scaledPoint(to), v, color, arrive.flash);
    if (!j.settled) arrive.show?.(v, unscaled({ L, R }));
    if (v > SETTLE) this.settle(j);
    return v < Math.max(1, (arrive.hold ?? 0.1) + (arrive.clear ?? 0.42) + 0.3);
  }
}
