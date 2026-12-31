import { useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from 'react';
import type { Motion } from '../animations';
import { Moments, type Scene } from './moments';
import { isLightPage } from './page';
import { canDrawEffects, Stage, warmUpEffects } from './stage';

/** Attributes that say what a row or card on the page stands for. */
const WATCHED = ['data-attention-by', 'data-row-id', 'data-item-key', 'data-notification-id'];

/** What to call just before the user adds or drops an item, to show where it came from. */
export interface UserNotes {
  /** They typed it into this field. */
  typedIn(input: HTMLInputElement | HTMLTextAreaElement | null): void;
  /** They typed the title of the item with this key into this field. */
  titled(input: HTMLInputElement | null, key: string): void;
  /** They add a blank one from the item with this key. */
  from(key: string): void;
  /** They dropped the item with this key in another place. */
  dropping(key: string): void;
}

/**
 * Draws the user's chosen effect over the list, in `layerRef`, whenever something
 * in it comes from or goes somewhere.
 */
export function useMoments(
  root: HTMLElement | null,
  layerRef: RefObject<HTMLElement | null>,
  motion: Motion,
  scene: Scene,
): UserNotes {
  const momentsRef = useRef<Moments | null>(null);
  const stageRef = useRef<Stage | null>(null);
  const motionRef = useRef(motion);
  motionRef.current = motion;
  const { noggin } = scene;
  const { effect } = motion;
  const isDrawn = effect !== null;

  useLayoutEffect(() => {
    const layer = layerRef.current;
    if (!root || !layer || !isDrawn) return undefined;
    const stage = new Stage(layer, () => isLightPage(root), motionRef.current.effect ?? 'neuron');
    const moments = new Moments(root, layer, stage, () => !canDrawEffects() || motionRef.current.isStill());
    stageRef.current = stage;
    momentsRef.current = moments;
    const changes = noggin.onDidChange((event) => moments.changed(event));
    const observer = new MutationObserver((records) => {
      if (records.some((r) => !layer.contains(r.target))) moments.queue();
    });
    observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: WATCHED });
    // What the user does can change the list without changing the noggin.
    root.addEventListener('pointerdown', moments.remember, true);
    root.addEventListener('keydown', moments.remember, true);
    root.addEventListener('input', moments.typing, true);
    return () => {
      changes.dispose();
      observer.disconnect();
      root.removeEventListener('pointerdown', moments.remember, true);
      root.removeEventListener('keydown', moments.remember, true);
      root.removeEventListener('input', moments.typing, true);
      moments.dispose();
      stage.finish();
      stageRef.current = null;
      momentsRef.current = null;
    };
  }, [root, layerRef, noggin, isDrawn]);

  useLayoutEffect(() => {
    if (stageRef.current && effect) stageRef.current.effect = effect;
    momentsRef.current?.update(scene);
  });

  useEffect(() => {
    if (!isDrawn || motionRef.current.isStill()) return undefined;
    if (typeof requestIdleCallback !== 'function') return undefined;
    const id = requestIdleCallback(warmUpEffects, { timeout: 5000 });
    return () => cancelIdleCallback(id);
  }, [isDrawn]);

  return useMemo(() => ({
    typedIn: (input) => { if (input) momentsRef.current?.addingTyped(input); },
    titled: (input, key) => {
      // Renaming an item that already has a title isn't adding one.
      if (input?.defaultValue === '') momentsRef.current?.addingTyped(input, key);
    },
    from: (key) => momentsRef.current?.addingFrom(key),
    dropping: (key) => momentsRef.current?.dropping(key),
  }), []);
}
