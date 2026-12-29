// Writes text to the system clipboard. Falls back to a hidden textarea
// + execCommand where the async Clipboard API is missing or refused
// (some sandboxed webviews). `onDone` runs only when the copy worked.
export function copyText(value: string, onDone: () => void): void {
  void writeClipboardText(value).then(onDone, () => {});
}

export async function writeClipboardText(value: string, signal?: AbortSignal): Promise<void> {
  signal?.throwIfAborted();
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(value);
      return;
    } catch (error) {
      signal?.throwIfAborted();
      if (typeof document.execCommand !== 'function') throw error;
    }
  }
  fallbackCopy(value);
}

function fallbackCopy(value: string): void {
  const focused = document.activeElement;
  const ta = document.createElement('textarea');
  ta.value = value;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  // Keep the textarea inside a modal's focus trap when copying from one.
  (focused?.closest('[role="dialog"]') ?? document.body).appendChild(ta);
  try {
    ta.focus({ preventScroll: true });
    ta.select();
    if (!document.execCommand?.('copy')) throw new Error('The clipboard is unavailable.');
  } finally {
    ta.remove();
    if (focused instanceof HTMLElement) focused.focus();
  }
}
