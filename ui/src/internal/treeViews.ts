/** The orientation summary, outline, state groups, recent changes (Pulse), or read-only document. */
export type TreeView = 'orient' | 'natural' | 'flow' | 'timeline' | 'markdown';

/** Metadata describing one selectable view in the tree toolbar / Views island. */
export interface ViewOption {
  readonly value: TreeView;
  readonly label: string;
  readonly icon: string;
  readonly title: string;
  readonly description: string;
  readonly supportsStateFilter: boolean;
}

export const VIEW_OPTIONS: ReadonlyArray<ViewOption> = [
  { value: 'orient',   label: 'Orient',   icon: 'stream',    title: 'Quick orientation summary',          description: 'Summary of active, next, and paused work', supportsStateFilter: false },
  { value: 'natural',  label: 'Natural',  icon: 'list-tree', title: "Show the item's place in the tree",  description: 'Items in tree hierarchy',                  supportsStateFilter: true },
  { value: 'flow',     label: 'Flow',     icon: 'layers',    title: 'Group items by state',               description: 'Group items by state',                     supportsStateFilter: true },
  { value: 'timeline', label: 'Pulse',    icon: 'pulse',     title: 'Show recent changes',                description: 'Recent activity and changes',              supportsStateFilter: false },
  { value: 'markdown', label: 'Markdown', icon: 'markdown',  title: 'Read the entire noggin as a document', description: 'Read-only document view',                supportsStateFilter: true },
];

/** Whether `view` shows the right-edge state visibility rail and honors `tree.hiddenStates`. */
export function viewSupportsStateFilter(view: TreeView): boolean {
  return (VIEW_OPTIONS.find((option) => option.value === view) ?? VIEW_OPTIONS[0]!).supportsStateFilter;
}

/** Maps a stored setting value to a view, falling back to `natural`. */
export function toTreeView(value: string): TreeView {
  return value === 'orient' || value === 'flow' || value === 'timeline' || value === 'markdown' ? value : 'natural';
}
