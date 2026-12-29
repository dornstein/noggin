// VS Code gives a panel the keyboard when it opens. When nobody asked for the
// panel, the user may be typing somewhere else, so this gives it back.

/** A click also gives the page focus, just before the page sees the click. */
const CLICK_MS = 50;

/**
 * For the next `forMs`, call `giveBack` whenever the page gets the keyboard
 * without a click, and ignore what's typed until it's done.
 *
 * @returns Stops it.
 */
export function returnKeyboard(giveBack: () => Promise<void>, forMs: number): () => void {
  let isReturning = false;
  let settling: ReturnType<typeof setTimeout> | undefined;

  const onFocus = () => {
    isReturning = true;
    clearTimeout(settling);
    settling = setTimeout(() => {
      giveBack().then(() => { isReturning = false; }, stop);
    }, CLICK_MS);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (!isReturning) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  const ending = setTimeout(stop, forMs);

  function stop() {
    isReturning = false;
    clearTimeout(settling);
    clearTimeout(ending);
    window.removeEventListener('focus', onFocus);
    window.removeEventListener('pointerdown', stop, true);
    window.removeEventListener('keydown', onKeyDown, true);
  }

  window.addEventListener('focus', onFocus);
  window.addEventListener('pointerdown', stop, true);
  window.addEventListener('keydown', onKeyDown, true);
  if (document.hasFocus()) onFocus();
  return stop;
}
