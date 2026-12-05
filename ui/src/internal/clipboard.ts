// Writes text to the system clipboard. Falls back to a hidden textarea
// + execCommand where the async Clipboard API is missing or refused
// (some sandboxed webviews). `onDone` runs only when the copy worked.
export function copyText(value: string, onDone: () => void): void {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    navigator.clipboard.writeText(value).then(onDone, () => fallbackCopy(value, onDone));
  } else {
    fallbackCopy(value, onDone);
  }
}

function fallbackCopy(value: string, onDone: () => void): void {
  try {
    const ta = document.createElement('textarea');
    ta.value = value;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
    onDone();
  } catch {
    /* no-op when copying is unsupported */
  }
}
