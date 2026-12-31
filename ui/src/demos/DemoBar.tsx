// The bar demos are played from: pick one, run it, stop it, start over.

import { useEffect, useState, useSyncExternalStore, type ReactElement } from 'react';
import { Icon } from '../Icon';
import { WorkButton } from '../WorkIndicator';
import { copyText } from '../internal/clipboard.js';
import { goSlowly } from '../internal/pace.js';
import { DropdownActionsMenu } from '../internal/TreeContextMenuView';
import type { TreeContextMenuEntry } from '../types';
import { useIsWaiting } from '../work.js';
import { DEMO_SPOT, DemoPlayer, RUN, START_OVER, type Demo } from './framework.js';

/** @public Props for {@link DemoBar}. */
export interface DemoBarProps<App> {
  /** The demos to choose from. Those in the same group go next to each other. */
  demos: readonly Demo<App>[];
  /** What demos can see, do, and ask for here. */
  app: App;
}

/**
 * @public
 * A bar for playing demos. Demos can follow one another; what they changed is
 * put back when the user starts over, or once the bar is gone.
 */
export function DemoBar<App>({ demos, app }: DemoBarProps<App>): ReactElement | null {
  const [player] = useState(() => new DemoPlayer<App>());
  useEffect(() => () => player.close(), [player]);
  const { reason, canStartOver } = useSyncExternalStore(player.subscribe, player.getState);
  const running = useIsWaiting(DEMO_SPOT, RUN);
  const [chosenId, setChosenId] = useState(demos[0]?.id);
  const chosen = demos.find(({ id }) => id === chosenId) ?? demos[0];
  const [copiedId, setCopiedId] = useState<string | null>(null);
  useEffect(() => {
    if (copiedId === null) return;
    const timer = window.setTimeout(() => setCopiedId(null), 1800);
    return () => window.clearTimeout(timer);
  }, [copiedId]);
  const [isSlow, setIsSlow] = useState(false);
  useEffect(() => {
    goSlowly(isSlow);
    return () => goSlowly(false);
  }, [isSlow]);
  if (!chosen) return null;
  const copied = copiedId === chosen.id;

  const choose = (id: string) => {
    setChosenId(id);
    player.clear();
  };
  const at = demos.indexOf(chosen);
  const goTo = (label: string, icon: string, to: Demo<App> | undefined) => (
    <button
      type="button"
      className="noggin-dialog-btn small"
      aria-label={label}
      title={to ? `${label}: ${to.label}` : label}
      disabled={running || !to}
      onClick={() => to && choose(to.id)}
    >
      <Icon name={icon} />
    </button>
  );
  const buildEntries = () => demos.flatMap(({ id, label, group }, i): TreeContextMenuEntry[] => [
    ...(group === demos[i - 1]?.group ? [] : [{ kind: 'header' as const, key: `group:${group}`, label: group }]),
    { kind: 'radio', key: id, label, description: id, groupKey: 'demo', value: id, groupValue: chosen.id, onSelectValue: choose },
  ]);

  return (
    <section className="noggin-demo-bar" aria-label="Demos">
      <div className="noggin-demo-controls">
        <DropdownActionsMenu
          buildEntries={buildEntries}
          side="top"
          align="start"
          closeOnSelect
          trigger={(
            <button type="button" className="noggin-demo-choice" disabled={running} title={chosen.label} aria-label={`Demo: ${chosen.label}`}>
              <span>{chosen.label}</span>
              <Icon name="chevron-down" />
            </button>
          )}
        />
        {goTo('Previous demo', 'chevron-left', demos[at - 1])}
        {goTo('Next demo', 'chevron-right', demos[at + 1])}
        <button
          type="button"
          className="noggin-dialog-btn small"
          aria-label="Copy reference"
          title={copied ? 'Copied' : 'Copy reference, to mention this demo in chat'}
          onClick={() => copyText(`demo "${chosen.label}" (${chosen.id})`, () => setCopiedId(chosen.id))}
        >
          <Icon name={copied ? 'check' : 'copy'} />
        </button>
        <button
          type="button"
          className="noggin-dialog-btn small"
          aria-pressed={isSlow}
          title="Run every animation at half speed"
          onClick={() => setIsSlow(!isSlow)}
        >
          Slow
        </button>
        {running ? (
          <button type="button" className="noggin-dialog-btn small" onClick={() => player.stop()}>
            <Icon name="debug-stop" />
            Stop
          </button>
        ) : (
          <WorkButton
            spot={DEMO_SPOT}
            name={RUN}
            className="noggin-dialog-btn small primary"
            icon={<Icon name="play" />}
            onClick={() => player.run(chosen, app)}
          >
            Run
          </WorkButton>
        )}
        <WorkButton
          spot={DEMO_SPOT}
          name={START_OVER}
          className="noggin-dialog-btn small"
          icon={<Icon name="debug-restart" />}
          disabled={!canStartOver}
          title="Put back everything the demos changed"
          onClick={() => player.startOver()}
        >
          Start over
        </WorkButton>
      </div>
      <p className={reason ? 'noggin-demo-reason' : 'noggin-demo-description'} role="status">
        {reason ?? chosen.description}
      </p>
    </section>
  );
}
