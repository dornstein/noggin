// Plays demos. This decides when a demo's code runs. What that code does is
// entirely the demo's business, so nothing here knows about items, chats,
// buttons, or animations. What several demos need goes in ./helpers.

import { atPace } from '../internal/pace.js';
import { clearFailed, startWork } from '../work.js';

/** @public What a demo is given to work with. */
export interface Stage<App> {
  /** Everything this window can see, do, or ask for. */
  readonly app: App;
  /** Aborted when the user stops the demo. Pass it to anything slow. */
  readonly stopped: AbortSignal;
  /** Pause for this long. Ends the demo here if the user stops it. */
  wait(ms: number): Promise<void>;
  /** How to put back something the demo changed, for when the user starts over. */
  undo(how: () => unknown): void;
  /** Ends the demo here because it can't be shown right now, and tells the user why. */
  cannotPlay(reason: string): never;
}

/** @public Something noggin can show by playing it. */
export interface Demo<App, Ready = unknown> {
  readonly id: string;
  /** What it shows, as the user would say it. */
  readonly label: string;
  /** One sentence on what to watch for. */
  readonly description: string;
  /** The heading it's listed under. */
  readonly group: string;
  /**
   * Get everything ready. When it's done, what the demo needs is true. What
   * was already true stays as it was, so demos can follow one another.
   */
  setup(stage: Stage<App>): Promise<Ready>;
  /** The part to watch, given what `setup` returned. */
  play(stage: Stage<App>, ready: Ready): Promise<void>;
}

/** The spot for running demos and starting over. */
export const DEMO_SPOT = 'demo';
export const RUN = 'run';
export const START_OVER = 'start-over';

export interface DemoPlayerState {
  /** Why the last demo couldn't be shown. */
  readonly reason: string | null;
  /** Whether there's anything to put back. */
  readonly canStartOver: boolean;
}

class CannotPlay extends Error {}

/**
 * Plays one demo at a time, and remembers how to put things back. Whether one
 * is running or failed is kept with the app's other work, on {@link DEMO_SPOT}.
 */
export class DemoPlayer<App> {
  private state: DemoPlayerState = { reason: null, canStartOver: false };
  private readonly listeners = new Set<() => void>();
  private readonly undos: (() => unknown)[] = [];
  private stopper = new AbortController();
  private running: Promise<unknown> = Promise.resolve();

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };

  readonly getState = (): DemoPlayerState => this.state;

  private update(reason: string | null): void {
    this.state = { reason, canStartOver: this.undos.length > 0 };
    for (const listener of [...this.listeners]) listener();
  }

  run(demo: Demo<App>, app: App): void {
    void startWork({ spot: DEMO_SPOT, name: RUN, doing: 'Running the demo' }, (canceled) => {
      const stopper = new AbortController();
      canceled.addEventListener('abort', () => stopper.abort());
      this.stopper = stopper;
      const run = this.playOnce(demo, app, stopper.signal);
      this.running = run.catch(() => {});
      return run;
    });
  }

  private async playOnce(demo: Demo<App>, app: App, stopped: AbortSignal): Promise<void> {
    this.update(null);
    let isPlaying = false;
    const stage: Stage<App> = {
      app,
      stopped,
      // Going slowly is for the part to watch, not for getting ready.
      wait: (ms) => pause(isPlaying ? atPace(ms) : ms, stopped),
      undo: (how) => {
        this.undos.push(how);
        this.update(this.state.reason);
      },
      cannotPlay: (reason) => { throw new CannotPlay(reason); },
    };
    try {
      const ready = await demo.setup(stage);
      isPlaying = true;
      if (!stopped.aborted) await demo.play(stage, ready);
    } catch (err) {
      if (stopped.aborted) return;
      if (!(err instanceof CannotPlay)) throw err;
      this.update(err.message);
    }
  }

  stop(): void {
    this.stopper.abort();
  }

  /** Forget how the last demo went: another was chosen. */
  clear(): void {
    clearFailed(DEMO_SPOT, RUN);
    if (this.state.reason !== null) this.update(null);
  }

  /** Puts everything back, newest first. What couldn't be put back is kept for the next try. */
  startOver(): void {
    this.clear();
    void startWork({ spot: DEMO_SPOT, name: START_OVER, doing: 'Starting over' }, async (canceled) => {
      const failed: { undo: () => unknown; err: unknown }[] = [];
      while (this.undos.length > 0 && !canceled.aborted) {
        const undo = this.undos.pop()!;
        try {
          await undo();
        } catch (err) {
          failed.unshift({ undo, err });
        }
      }
      this.undos.push(...failed.map(({ undo }) => undo));
      this.update(null);
      if (failed.length > 0) throw failed[0]!.err;
    });
  }

  /** The bar went away: stop, and once the demo has, put everything back. */
  close(): void {
    this.stop();
    void this.running.then(() => { if (this.undos.length > 0) this.startOver(); });
  }
}

function pause(ms: number, stopped: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const stop = () => {
      clearTimeout(timer);
      reject(stopped.reason);
    };
    const timer = setTimeout(() => {
      stopped.removeEventListener('abort', stop);
      resolve();
    }, ms);
    if (stopped.aborted) stop();
    else stopped.addEventListener('abort', stop, { once: true });
  });
}
