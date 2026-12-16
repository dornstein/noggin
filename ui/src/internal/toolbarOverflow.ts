// Unified dynamic overflow packer for Tab 3 (horizontal) and the narrow
// side rail (vertical). Both orientations share one priority order and one
// greedy fit rule: show as many tools directly as fit inside the budget, and
// place everything that doesn't fit into the `⋯` overflow menu.

export type BuiltinToolbarToolId =
  | 'skills'
  | 'view'
  | 'search'
  | 'titlePrefix'
  | 'instructions'
  | 'expandAll'
  | 'collapseAll'
  | 'wordWrap'
  | 'foldNow'
  | 'autoFold';

export type ToolbarToolId = BuiltinToolbarToolId | `pane:${string}`;

/**
 * Unified built-in tool priority and visual order (highest -> lowest).
 * Pane actions (`pane:*`) follow right behind `autoFold` in the exact same
 * dynamic promote/demote list — nothing is forced into `⋯`.
 */
export const TOOLBAR_TOOL_PRIORITY: readonly BuiltinToolbarToolId[] = [
  'skills',
  'view',
  'search',
  'titlePrefix',
  'instructions',
  'expandAll',
  'collapseAll',
  'wordWrap',
  'foldNow',
  'autoFold',
];

// Fallback split used only before the container's primary axis has been measured
// (budget <= 0, e.g. first paint or headless jsdom without layout).
const UNMEASURED_CORE_IDS: ReadonlySet<string> = new Set([
  'skills',
  'view',
  'search',
  'titlePrefix',
  'instructions',
]);

export interface ToolbarToolSlot {
  readonly id: ToolbarToolId;
  /** Size along the primary axis in px (width when horizontal, height when vertical). */
  readonly size: number;
  /** Optional semantic group id; a visual separator renders between adjacent tools with different groups. */
  readonly group?: number;
}

export interface PartitionToolbarToolsOptions {
  /** Primary-axis gap between adjacent toolbar buttons (px). */
  readonly gap: number;
  /** Total container padding + border along the primary axis (px). */
  readonly padding: number;
  /** Primary-axis size of the `⋯` overflow trigger button (px). */
  readonly overflowSize: number;
  /** Extra primary-axis size consumed by a separator between two distinct groups (px, including its extra gap). */
  readonly separatorSize?: number;
  /** True when always-in-overflow entries (pane actions) require showing `⋯` even if all tools fit. */
  readonly alwaysShowOverflow: boolean;
}

export interface PartitionToolbarToolsResult {
  readonly visible: readonly ToolbarToolId[];
  readonly overflow: readonly ToolbarToolId[];
  readonly showOverflowButton: boolean;
}

/**
 * Partition `tools` (already filtered to applicable tools in priority order)
 * into `visible` (shown on the bar/rail) and `overflow` (placed in `⋯`).
 */
export function partitionToolbarTools(
  tools: readonly ToolbarToolSlot[],
  budget: number,
  opts: PartitionToolbarToolsOptions,
): PartitionToolbarToolsResult {
  if (tools.length === 0) {
    return { visible: [], overflow: [], showOverflowButton: opts.alwaysShowOverflow };
  }

  if (budget <= 0) {
    const visible: ToolbarToolId[] = [];
    const overflow: ToolbarToolId[] = [];
    for (const tool of tools) {
      if (UNMEASURED_CORE_IDS.has(tool.id)) visible.push(tool.id);
      else overflow.push(tool.id);
    }
    return {
      visible,
      overflow,
      showOverflowButton: opts.alwaysShowOverflow || overflow.length > 0,
    };
  }

  const sepSize = opts.separatorSize ?? 0;
  const hasSepBetween = (a: ToolbarToolSlot | undefined, b: ToolbarToolSlot): boolean =>
    sepSize > 0 && a !== undefined && a.group !== undefined && b.group !== undefined && a.group !== b.group;

  const allCount = tools.length + (opts.alwaysShowOverflow ? 1 : 0);
  let toolsSum = 0;
  let allSepSum = 0;
  for (let i = 0; i < tools.length; i++) {
    toolsSum += tools[i]!.size;
    if (i > 0 && hasSepBetween(tools[i - 1], tools[i]!)) allSepSum += sepSize;
  }
  const allNeeded = opts.padding
    + toolsSum
    + allSepSum
    + (opts.alwaysShowOverflow ? opts.overflowSize : 0)
    + Math.max(0, allCount - 1) * opts.gap;

  if (allNeeded <= budget) {
    return {
      visible: tools.map((t) => t.id),
      overflow: [],
      showOverflowButton: opts.alwaysShowOverflow,
    };
  }

  // At least one tool must overflow, so reserve the `⋯` button first and pack
  // tools greedily in priority order while they fit ahead of `⋯`.
  const availableForTools = budget - opts.padding - opts.overflowSize;
  const visible: ToolbarToolId[] = [];
  const overflow: ToolbarToolId[] = [];
  let used = 0;
  let prevVisibleSlot: ToolbarToolSlot | undefined;
  let overflowing = false;

  for (const tool of tools) {
    if (overflowing) {
      overflow.push(tool.id);
      continue;
    }
    const between = visible.length > 0
      ? opts.gap + (hasSepBetween(prevVisibleSlot, tool) ? sepSize : 0)
      : 0;
    const nextUsed = used + between + tool.size;
    // Account for the gap between the last visible tool and the `⋯` trigger.
    if (nextUsed + opts.gap <= availableForTools) {
      visible.push(tool.id);
      used = nextUsed;
      prevVisibleSlot = tool;
    } else {
      overflowing = true;
      overflow.push(tool.id);
    }
  }

  return {
    visible,
    overflow,
    showOverflowButton: true,
  };
}
