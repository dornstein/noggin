// The canvas's colored-titles toggle, a tool in the noggin pane's header
// next to the Theme menu. It saves the global `tree.stateColoredTitles`
// setting, which NogginTree reads.

import type { ReactElement } from 'react';

import { Icon, useSetting } from '@noggin/ui';

export function StateColorsToggle(): ReactElement {
  const [on, setOn] = useSetting('tree.stateColoredTitles');
  return (
    <button
      type="button"
      className="canvas-pane-tool"
      aria-label="Color titles by state"
      aria-pressed={on}
      title="Color titles by state"
      onClick={() => setOn(!on)}
    >
      <Icon name="symbol-color" />
    </button>
  );
}
