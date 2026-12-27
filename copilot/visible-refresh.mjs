// Refreshes what noggin shows from the Host, but only while someone can see it:
// at once when a panel comes into view, then on a timer until none is.

/**
 * @param {{ refresh: () => void, intervalMs: number }} deps
 */
export function createVisibleRefresh({ refresh, intervalMs }) {
  const visiblePanels = new Set();
  let timer;
  return {
    isVisible: () => visiblePanels.size > 0,
    /** @param {string} panelId @param {boolean} visible */
    setVisible(panelId, visible) {
      if (visible) visiblePanels.add(panelId);
      else visiblePanels.delete(panelId);
      if (visiblePanels.size === 0) {
        clearInterval(timer);
        timer = undefined;
      } else if (!timer) {
        refresh();
        timer = setInterval(refresh, intervalMs);
        timer.unref?.();
      }
    },
  };
}
