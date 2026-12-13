// Water-filling layout solver for the toolbar's collaborator chip strip.
//
// Keeps collaborator labels readable as width narrows:
//   1. All chips show labels, with short names taking only their natural width
//      and longer names sharing the remaining width via a uniform max-width cap
//      down to `minReadableLabel`.
//   2. If all labels won't fit above `minReadableLabel`, and at least one
//      collaborator is selected as an active filter, unselected chips switch
//      to icon-only while selected chips keep their labels (water-filled).
//   3. Otherwise, all chips switch to icon-only.

export interface CollaboratorChipInput {
  readonly id: string;
  /** Natural untruncated pixel width of the chip's display name. */
  readonly naturalLabelWidth: number;
  /** Whether this collaborator is currently selected as an active filter. */
  readonly selected: boolean;
  /** Optional extra inline width for trailing badges (e.g. workflow spinner/unread dot). */
  readonly extraChrome?: number;
}

export interface CollaboratorOverflowReserve {
  /** Pixel width of the full `+N inactive` pill (plus leading gap when inline chips exist). */
  readonly labeled: number;
  /** Pixel width of the compact `+N` pill used in icon-only mode (plus leading gap). */
  readonly compact: number;
}

export interface CollaboratorLayoutMetrics {
  /** Fixed non-label width of a labeled compact chip (avatar + gap + padding + border). */
  readonly labeledChrome: number;
  /** Width of an icon-only compact chip. */
  readonly iconOnlyWidth: number;
  /** Horizontal gap between adjacent chips. */
  readonly chipGap: number;
  /** Minimum readable pixel width for a truncated label before dropping labels. */
  readonly minReadableLabel: number;
  /** Optional width reserved for the trailing `+N inactive` / `+N` overflow button. */
  readonly overflowReserve?: CollaboratorOverflowReserve;
}

export const DEFAULT_TAB_METRICS: CollaboratorLayoutMetrics = {
  // Compact chip: 13px avatar + 4px gap + 10px padding + 2px border + 2px rounding buffer.
  labeledChrome: 31,
  iconOnlyWidth: 20,
  chipGap: 4,
  // ~6 characters at 10px compact chip font.
  minReadableLabel: 36,
};

export type CollaboratorLabelMode = 'all' | 'selected' | 'none';

export interface CollaboratorLayoutResult {
  readonly mode: CollaboratorLabelMode;
  /**
   * Maximum pixel width to apply to visible `.noggin-collaborator-name` spans,
   * or `null` when every visible label fits untruncated.
   */
  readonly maxLabelWidth: number | null;
  /** True when the chosen mode fits within `availableWidth`. */
  readonly fits: boolean;
}

/**
 * Water-filling cap for a set of natural label widths within `budget` pixels.
 * Returns `Infinity` when every label fits untruncated, `0` when `budget <= 0`,
 * or the largest integer pixel cap `C` such that `sum(min(w_i, C)) <= budget`.
 */
export function waterFillLabelCap(widths: readonly number[], budget: number): number {
  const count = widths.length;
  if (count === 0) return Infinity;
  if (budget <= 0) return 0;

  let total = 0;
  for (const w of widths) total += w;
  if (total <= budget) return Infinity;

  const sorted = [...widths].sort((a, b) => a - b);
  let remainingBudget = budget;
  for (let i = 0; i < count; i++) {
    const remainingCount = count - i;
    const fairShare = remainingBudget / remainingCount;
    const w = sorted[i]!;
    if (w <= fairShare) {
      remainingBudget -= w;
    } else {
      return Math.floor(fairShare);
    }
  }
  return Infinity;
}

function labelsReadable(widths: readonly number[], budget: number, minReadableLabel: number): {
  readable: boolean;
  maxLabelWidth: number | null;
} {
  const cap = waterFillLabelCap(widths, budget);
  if (!Number.isFinite(cap)) {
    return { readable: true, maxLabelWidth: null };
  }
  if (cap >= minReadableLabel) {
    return { readable: true, maxLabelWidth: cap };
  }
  return { readable: false, maxLabelWidth: null };
}

/**
 * Solve the best collaborator label mode and per-label max-width for a given
 * list inner width (`availableWidth`).
 */
export function solveCollaboratorLayout(
  chips: readonly CollaboratorChipInput[],
  availableWidth: number,
  metrics: CollaboratorLayoutMetrics = DEFAULT_TAB_METRICS,
): CollaboratorLayoutResult {
  const n = chips.length;
  const labeledOverflow = metrics.overflowReserve?.labeled ?? 0;
  const compactOverflow = metrics.overflowReserve?.compact ?? 0;

  if (n === 0) {
    if (labeledOverflow <= availableWidth) {
      return { mode: 'all', maxLabelWidth: null, fits: true };
    }
    if (compactOverflow <= availableWidth) {
      return { mode: 'none', maxLabelWidth: null, fits: true };
    }
    return { mode: 'none', maxLabelWidth: null, fits: false };
  }

  const gaps = Math.max(0, n - 1) * metrics.chipGap;
  const extraSum = chips.reduce((sum, c) => sum + (c.extraChrome ?? 0), 0);

  // 1. Try showing all collaborator labels (water-filled down to minReadableLabel).
  const allBudget = availableWidth - labeledOverflow - n * metrics.labeledChrome - extraSum - gaps;
  const allResult = labelsReadable(
    chips.map((c) => c.naturalLabelWidth),
    allBudget,
    metrics.minReadableLabel,
  );
  if (allResult.readable) {
    return { mode: 'all', maxLabelWidth: allResult.maxLabelWidth, fits: true };
  }

  // 2. If any collaborators are selected as filters, try keeping only their labels visible.
  const selected = chips.filter((c) => c.selected);
  if (selected.length > 0 && selected.length < n) {
    const unselectedCount = n - selected.length;
    const selectedBudget = availableWidth
      - labeledOverflow
      - unselectedCount * metrics.iconOnlyWidth
      - selected.length * metrics.labeledChrome
      - extraSum
      - gaps;
    const selectedResult = labelsReadable(
      selected.map((c) => c.naturalLabelWidth),
      selectedBudget,
      metrics.minReadableLabel,
    );
    if (selectedResult.readable) {
      return { mode: 'selected', maxLabelWidth: selectedResult.maxLabelWidth, fits: true };
    }
  }

  // 3. Fall back to icons-only for all chips.
  const iconsNeeded = compactOverflow + n * metrics.iconOnlyWidth + extraSum + gaps;
  return {
    mode: 'none',
    maxLabelWidth: null,
    fits: iconsNeeded <= availableWidth,
  };
}

export interface ToolbarTierChoice<T extends string> {
  readonly tier: T;
  readonly layout: CollaboratorLayoutResult;
}

/**
 * Choose the optimal `(tier, collaboratorLayout)` pair across `candidateTiers`
 * (ordered widest → narrowest), prioritizing collaborator label readability
 * before compacting static chrome, and avoiding unnecessary chrome compaction
 * when even the narrowest tier cannot keep labels readable.
 */
export function chooseToolbarTierAndLayout<T extends string>(
  chips: readonly CollaboratorChipInput[],
  candidateTiers: readonly T[],
  availableForTier: (tier: T) => number,
  metrics: CollaboratorLayoutMetrics = DEFAULT_TAB_METRICS,
): ToolbarTierChoice<T> {
  const evaluated = candidateTiers.map((tier) => ({
    tier,
    layout: solveCollaboratorLayout(chips, availableForTier(tier), metrics),
  }));

  // 1. Widest tier where all collaborator labels remain readable.
  const allHit = evaluated.find((e) => e.layout.mode === 'all' && e.layout.fits);
  if (allHit) return allHit;

  // 2. Widest tier where selected collaborator labels remain readable.
  const selectedHit = evaluated.find((e) => e.layout.mode === 'selected' && e.layout.fits);
  if (selectedHit) return selectedHit;

  // 3. Widest tier where icon-only chips fit without overflowing.
  const iconsHit = evaluated.find((e) => e.layout.fits);
  if (iconsHit) return iconsHit;

  // 4. Narrowest available tier as last resort.
  return evaluated[evaluated.length - 1]!;
}
