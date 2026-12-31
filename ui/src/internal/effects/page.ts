import type { Span } from './effect';
import { clamp, type Box, type Color } from './math';
import { atPace } from '../pace';

let dab: CanvasRenderingContext2D | null | undefined;
const colors = new Map<string, Color>();

/** Any color CSS can name, as light. Null when it can't be read, or is see-through. */
export function parseColor(css: string): Color | null {
  const known = colors.get(css);
  if (known) return known;
  if (!css) return null;
  if (dab === undefined) {
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    dab = canvas.getContext('2d', { willReadFrequently: true });
  }
  if (!dab) return null;
  dab.clearRect(0, 0, 1, 1);
  dab.fillStyle = '#0000';
  dab.fillStyle = css;
  dab.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = dab.getImageData(0, 0, 1, 1).data;
  if (!a) return null;
  const color: Color = [r! / 255, g! / 255, b! / 255];
  colors.set(css, color);
  return color;
}

/** What a color written with `var()` or `color-mix()` comes to inside `host`. */
export function resolveColor(host: HTMLElement, css: string): Color | null {
  if (!css) return null;
  const probe = document.createElement('span');
  probe.style.color = css;
  host.append(probe);
  const color = parseColor(getComputedStyle(probe).color);
  probe.remove();
  return color;
}

/** Whether the page around `el` is light. */
export function isLightPage(el: HTMLElement): boolean {
  let color = resolveColor(el, getComputedStyle(el).getPropertyValue('--noggin-canvas-bg').trim());
  for (let at: HTMLElement | null = el; at && !color; at = at.parentElement) {
    color = parseColor(getComputedStyle(at).backgroundColor);
  }
  return color ? color[0] * 0.3 + color[1] * 0.59 + color[2] * 0.11 > 0.5 : false;
}

/** Finds an element again only when the one it had has left the page. */
export function keepFinding(find: () => HTMLElement | null): () => HTMLElement | null {
  let el: HTMLElement | null = null;
  return () => {
    if (!el?.isConnected) el = find();
    return el;
  };
}

/** Shows only the part of `el` that's between the span's two edges. */
export function showBetween(el: HTMLElement, box: Box, span: Span): void {
  if (span.L <= box.x0 + 0.5 && span.R >= box.x1 - 0.5) {
    el.style.clipPath = '';
    return;
  }
  const width = box.x1 - box.x0;
  const left = clamp(span.L - box.x0, 0, width);
  const right = clamp(box.x1 - span.R, 0, width);
  el.style.clipPath = left + right >= width ? 'inset(0 0 0 100%)' : `inset(-6px ${right}px -6px ${left}px)`;
}

export function react(el: HTMLElement, how: 'spring' | 'swell' | 'tint'): Animation | undefined {
  if (how === 'spring') {
    return el.animate?.(
      [{ transform: 'scale(0.3)' }, { transform: 'scale(1)' }],
      { duration: 320, easing: 'cubic-bezier(0.34, 1.56, 0.64, 1)' },
    );
  }
  if (how === 'swell') {
    return el.animate?.(
      [{ transform: 'scale(1)' }, { transform: 'scale(1.14)', offset: 0.35 }, { transform: 'scale(1)' }],
      { duration: 300, easing: 'ease-out' },
    );
  }
  return el.animate?.(
    [{ backgroundColor: 'color-mix(in srgb, var(--noggin-accent-fg, #2482ed) 16%, transparent)' }, {}],
    { duration: atPace(420), easing: 'ease-out' },
  );
}

/** A copy of something that has left the page, where it was. */
export function leaveGhost(layer: HTMLElement, el: HTMLElement, box: Box): HTMLElement {
  const ghost = el.cloneNode(true) as HTMLElement;
  for (const node of [ghost, ...ghost.querySelectorAll<HTMLElement>('*')]) {
    for (const name of NAMES_IT) node.removeAttribute(name);
    // Other code asks whether the user is renaming by looking for one of these.
    if (node.classList.contains('noggin-row-rename')) node.classList.replace('noggin-row-rename', 'noggin-effect-renamed');
  }
  place(ghost, box);
  layer.append(ghost);
  return ghost;
}

/** A copy of a field with what the user typed into it, to stay until that's an item. */
export function leaveField(layer: HTMLElement, field: HTMLElement, box: Box, font: string): HTMLElement {
  const ghost = leaveGhost(layer, field, box);
  ghost.style.font = font;
  return ghost;
}

/** A copy of words typed into a field that has since been cleared. */
export function leaveWords(layer: HTMLElement, text: string, font: string, box: Box): HTMLElement {
  const ghost = document.createElement('div');
  ghost.textContent = text;
  ghost.style.font = font;
  ghost.style.lineHeight = `${box.y1 - box.y0}px`;
  ghost.style.whiteSpace = 'nowrap';
  ghost.style.overflow = 'hidden';
  place(ghost, box);
  layer.append(ghost);
  return ghost;
}

export function place(ghost: HTMLElement, box: Box): void {
  ghost.classList.add('noggin-effect-ghost');
  ghost.inert = true;
  ghost.style.left = `${box.x0}px`;
  ghost.style.top = `${box.y0}px`;
  ghost.style.width = `${box.x1 - box.x0}px`;
  ghost.style.height = `${box.y1 - box.y0}px`;
  ghost.style.transform = 'none';
}

/** Attributes other code finds things by. A copy mustn't be found. */
const NAMES_IT = [
  'id', 'tabindex', 'data-row-id', 'data-item-key', 'data-attention-by', 'data-attention-row', 'data-notification-id',
  'data-notification-by', 'data-collaborator-tab-id', 'data-collaborator-overflow', 'data-state-filter', 'data-flying',
  'data-effect-wait', 'data-effect-plain', 'data-effect-landed',
];

/** What a journey has done to the page, so all of it can be undone. */
export class Masks {
  private readonly marked = new Map<HTMLElement, Set<string>>();
  private readonly clipped = new Set<HTMLElement>();
  private readonly ghosts: HTMLElement[] = [];

  /** True when this changed anything. */
  mark(el: HTMLElement, name: string, on: boolean): boolean {
    const had = el.hasAttribute(name);
    if (had === on) return false;
    if (on) {
      el.setAttribute(name, '');
      this.marked.set(el, (this.marked.get(el) ?? new Set()).add(name));
    } else {
      el.removeAttribute(name);
    }
    return true;
  }

  clip(el: HTMLElement, box: Box, span: Span): void {
    this.clipped.add(el);
    showBetween(el, box, span);
  }

  keep(ghost: HTMLElement): HTMLElement {
    this.ghosts.push(ghost);
    return ghost;
  }

  readonly clear = (): void => {
    for (const [el, names] of this.marked) for (const name of names) el.removeAttribute(name);
    for (const el of this.clipped) el.style.clipPath = '';
    for (const ghost of this.ghosts) ghost.remove();
  };
}
