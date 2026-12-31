// How fast everything that moves goes. Only the demo bar slows it down.

const SLOW = 0.5;

let rate = 1;
let raf = 0;

/** 1, or less while things go slowly. */
export const pace = (): number => rate;

/** How long something that should take `ms` takes at the pace things are going. */
export const atPace = (ms: number): number => ms / rate;

function setRates(from: number, to: number): void {
  for (const animation of document.getAnimations?.() ?? []) {
    if (animation.playbackRate === from) animation.playbackRate = to;
  }
}

/** Runs everything at half speed, or at full speed again. */
export function goSlowly(isSlow: boolean): void {
  if (isSlow === (rate === SLOW)) return;
  rate = isSlow ? SLOW : 1;
  cancelAnimationFrame(raf);
  if (!isSlow) {
    setRates(SLOW, 1);
    return;
  }
  // Nothing tells us when an animation starts, so look before each frame.
  const slowDown = () => {
    setRates(1, SLOW);
    raf = requestAnimationFrame(slowDown);
  };
  slowDown();
}