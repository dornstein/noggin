// The bar above the tree that holds its view options. Internal to
// NogginTree. Radix Toolbar gives it one tab stop and arrow-key movement
// between its controls.

import * as Toolbar from '@radix-ui/react-toolbar';
import { Icon } from '../Icon';

export function TreeToolbar({
  showPaths,
  onShowPathsChange,
}: {
  showPaths: boolean;
  onShowPathsChange: (show: boolean) => void;
}) {
  return (
    <Toolbar.Root className="noggin-tree-toolbar" aria-label="View options">
      <Toolbar.ToggleGroup
        type="multiple"
        aria-label="Show"
        value={showPaths ? ['paths'] : []}
        onValueChange={(on) => onShowPathsChange(on.includes('paths'))}
      >
        <Toolbar.ToggleItem value="paths" className="noggin-tree-toolbar-toggle" title="Show IDs">
          <Icon name="list-ordered" />
          IDs
        </Toolbar.ToggleItem>
      </Toolbar.ToggleGroup>
    </Toolbar.Root>
  );
}
