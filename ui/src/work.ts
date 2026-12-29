// Waiting and failing, in one place.
//
// Anything the user starts that can take time or fail goes through
// `startWork`, which keeps track of it by the spot it was started from.
// Whatever draws that spot (see WorkIndicator.tsx) shows a ring while it
// waits, with a way to cancel, and an error with a way to try again when it
// fails.
//
// What the app keeps up to date by itself shows in one other spot, and only
// while it's slow or failing: see `setBackgroundWait`.

import { useSyncExternalStore } from 'react';
import type { Entry, Noggin } from '@noggin/engine';
import { errorText } from './errors.js';

/** @public What's being done, and where on screen it shows. */
export interface WorkSpec {
  /** Where it shows. For an item, {@link itemSpot}. */
  readonly spot: string;
  /** What it's doing, like "Starting session". The popup says "Starting session…" and "Starting session failed". */
  readonly doing: string;
  /**
   * Tells apart the different things one spot can be doing. Starting it again
   * clears its last failure. A click that's still waiting isn't started twice.
   */
  readonly name?: string;
  /** Who may finish it anyway after it's canceled, like "VS Code". */
  readonly mayFinish?: string;
  /**
   * An edit to a noggin. Those show on screen right away, so the ring only
   * appears once saving is slow, and every one of them is carried out.
   */
  readonly edit?: boolean;
}

/** @public What a handler is given when its work can be canceled. */
export interface WorkOptions {
  /** Aborted when the user cancels. Pass it on to whatever does the work. */
  readonly signal: AbortSignal;
}

/** @public Work that's waiting or that failed. */
export interface Work extends WorkSpec {
  readonly id: number;
  readonly phase: 'waiting' | 'canceling' | 'failed';
  /** Why it failed. */
  readonly error?: string;
}

/** @public One or more {@link WorkSpec.name}s, for a button that shows only its own work on a spot it shares. */
export type WorkNames = string | readonly string[];

let announcer: HTMLElement | undefined;

/** Says what failed out loud, once, however many places show it. */
function announce(text: string): void {
  if (typeof document === 'undefined') return;
  if (!announcer?.isConnected) {
    announcer = document.createElement('div');
    announcer.className = 'noggin-sr-only';
    announcer.setAttribute('role', 'alert');
    announcer.setAttribute('aria-live', 'assertive'); // Dialogs hide everything else from screen readers.
    document.body.append(announcer);
  }
  announcer.textContent = text;
}

/** How long to wait before showing the ring, so quick work doesn't flicker. */
const CLICK_DELAY_MS = 150;
const EDIT_DELAY_MS = 1000;

interface Running {
  work: Work;
  shown: boolean;
  timer?: ReturnType<typeof setTimeout>;
  controller: AbortController;
  readonly promise: Promise<unknown>;
  readonly begin: () => void;
}

const all = new Map<number, Running>();
const listeners = new Set<() => void>();
let lastId = 0;

function notify(): void {
  for (const listener of [...listeners]) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function remove(running: Running): void {
  clearTimeout(running.timer);
  all.delete(running.work.id);
  notify();
}

const isNamed = (work: Work, names: WorkNames | undefined) => (
  names === undefined || (work.name !== undefined && [names].flat().includes(work.name))
);

const sameName = (spec: WorkSpec) => [...all.values()].filter(({ work }) => (
  spec.name !== undefined && work.spot === spec.spot && work.name === spec.name
));

/**
 * @public
 * Do something the user asked for, showing on its spot that it's waiting or
 * that it failed. The promise resolves once it's done, which may be after the
 * user tries again. It never rejects: if they cancel it or give up on it, it
 * just never settles, and whatever was to follow doesn't happen.
 */
export function startWork<T>(spec: WorkSpec, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  for (const earlier of sameName(spec)) {
    if (earlier.work.phase === 'failed') dismissWork(earlier.work.id);
    else if (!spec.edit) return earlier.promise as Promise<T>;
  }

  const id = ++lastId;
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => { resolve = res; });

  const begin = () => {
    const controller = new AbortController();
    running.controller = controller;
    running.work = { ...spec, id, phase: 'waiting' };
    if (!running.shown) {
      running.timer = setTimeout(() => { running.shown = true; notify(); }, spec.edit ? EDIT_DELAY_MS : CLICK_DELAY_MS);
    }
    const fail = (err: unknown) => {
      if (controller.signal.aborted) {
        remove(running);
        return;
      }
      clearTimeout(running.timer);
      running.shown = true;
      running.work = { ...spec, id, phase: 'failed', error: errorText(err) };
      announce(`${spec.doing} failed. ${running.work.error}`);
      notify();
    };
    let result: Promise<T>;
    try {
      result = Promise.resolve(run(controller.signal));
    } catch (err) {
      fail(err);
      return;
    }
    result.then((value) => { remove(running); resolve(value); }, fail);
  };
  const running: Running = {
    work: { ...spec, id, phase: 'waiting' },
    shown: false,
    controller: new AbortController(),
    promise,
    begin,
  };
  all.set(id, running);
  begin();
  notify();
  return promise;
}

/** @public Ask for work to stop. It stays on its spot until it really has, and counts as done if it finishes anyway. */
export function cancelWork(id: number): void {
  const running = all.get(id);
  if (running?.work.phase !== 'waiting') return;
  running.work = { ...running.work, phase: 'canceling' };
  notify();
  running.controller.abort();
}

/** @public Do failed work again. */
export function retryWork(id: number): void {
  const running = all.get(id);
  if (running?.work.phase !== 'failed') return;
  running.begin();
  notify();
}

/** @public Clear failed work from its spot. */
export function dismissWork(id: number): void {
  const running = all.get(id);
  if (running?.work.phase === 'failed') remove(running);
}

/** @public Clear what failed on a spot once it no longer matters: the dialog was opened again, or the text was changed. */
export function clearFailed(spot: string, name?: WorkNames): void {
  for (const { work } of [...all.values()]) {
    if (work.spot === spot && isNamed(work, name)) dismissWork(work.id);
  }
}

/** @public The spot for work on an item: everywhere the item's state shows. */
export function itemSpot(key: string): string {
  return `item:${key}`;
}

/** @public The {@link WorkSpec.name} of starting a new session for an item. */
export const SESSION_WORK = 'session';

/** The spots a row shows: its own, and for a link, its item's. */
export function spotsOf(row: { readonly key: string; readonly linkTo?: string | { readonly key: string } | null }): string[] {
  const target = typeof row.linkTo === 'object' ? row.linkTo?.key : row.linkTo;
  return target ? [itemSpot(row.key), itemSpot(target)] : [itemSpot(row.key)];
}

/** The spot for something done to the item itself, from any row that shows it. */
export function spotForItem(noggin: Noggin, key: string): string {
  const entry: Entry | null | undefined = noggin.findByKey(key);
  return itemSpot(entry && 'linkTo' in entry && entry.linkTo ? entry.linkTo : key);
}

/** The spot for work on a collaborator: everywhere its icon shows. */
export function collaboratorSpot(id: string): string {
  return `collaborator:${id}`;
}

/** @public The spot for something done to a whole noggin, like its `title` or its `skills`. */
export function nogginSpot(location: string | null | undefined, what: string): string {
  return `noggin:${location ?? ''}:${what}`;
}

/** The spot for opening an attachment. */
export function attachmentSpot(target: string): string {
  return `attachment:${target}`;
}

/** The spot for adding to the end of a noggin. */
export function quickAddSpot(noggin: Noggin): string {
  return nogginSpot(noggin.location, 'quick-add');
}

const shownOn = (spots: readonly string[], name: WorkNames | undefined) => [...all.values()]
  .filter(({ work, shown }) => shown && spots.includes(work.spot) && isNamed(work, name))
  .map(({ work }) => work);

/** @public The work to show on these spots, or only what has one of these names. Re-renders only when that changes. */
export function useWork(spots: readonly string[], name?: WorkNames): readonly Work[] {
  useSyncExternalStore(
    subscribe,
    () => (all.size === 0 ? '' : shownOn(spots, name).map((work) => `${work.id}:${work.phase}`).join()),
    () => '',
  );
  return all.size === 0 ? [] : shownOn(spots, name);
}

/** @public True from the moment a click starts until it's over or has failed, even before its ring shows. Edits don't count. */
export function useIsWaiting(spot: string, name?: WorkNames): boolean {
  return useSyncExternalStore(
    subscribe,
    () => [...all.values()].some(({ work }) => (
      work.spot === spot && !work.edit && work.phase !== 'failed' && isNamed(work, name)
    )),
    () => false,
  );
}

/** @public Something the app keeps up to date by itself, that it's waiting on an answer for. */
export interface BackgroundWait {
  /** Who hasn't answered, like "VS Code". */
  readonly from: string;
  /** What may be out of date, like "Chat names and status". */
  readonly what: string;
  readonly waitingMs: number;
  /** How old what's on screen is. Null when it never loaded. */
  readonly ageMs: number | null;
}

/** A background wait that's gone on long enough to show. */
export interface ShownBackgroundWait {
  readonly from: string;
  readonly what: string;
  readonly isFailing: boolean;
  readonly updatedAt: number | null;
}

const BACKGROUND_SLOW_MS = 3_000;
const BACKGROUND_FAILING_MS = 30_000;

let backgroundWait: ShownBackgroundWait | null = null;
let backgroundTimers: ReturnType<typeof setTimeout>[] = [];

/**
 * @public
 * Say what the app is waiting on in the background, and null once it's
 * answered. It shows at the right end of the title row: turning arrows once
 * it's slow, then a warning once it looks like no answer is coming.
 */
export function setBackgroundWait(wait: BackgroundWait | null): void {
  for (const timer of backgroundTimers) clearTimeout(timer);
  backgroundTimers = [];
  const show = (next: ShownBackgroundWait | null) => {
    backgroundWait = next;
    notify();
  };
  if (!wait) {
    if (backgroundWait) show(null);
    return;
  }
  const { from, what, waitingMs, ageMs } = wait;
  const updatedAt = ageMs === null ? null : Date.now() - ageMs;
  backgroundTimers = [
    setTimeout(() => show({ from, what, updatedAt, isFailing: false }), BACKGROUND_SLOW_MS - waitingMs),
    setTimeout(() => show({ from, what, updatedAt, isFailing: true }), BACKGROUND_FAILING_MS - waitingMs),
  ];
}

/** The background wait to show, if any. */
export function useBackgroundWait(): ShownBackgroundWait | null {
  return useSyncExternalStore(subscribe, () => backgroundWait, () => null);
}

/** Forget everything, between tests. */
export function resetWorkForTests(): void {
  setBackgroundWait(null);
  for (const running of [...all.values()]) clearTimeout(running.timer);
  all.clear();
  announcer?.remove();
  notify();
}