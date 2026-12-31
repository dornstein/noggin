import { useMemo } from 'react';
import { useSetting } from '../settings';

/** The choices for the `ui.animations` setting, with what users see. */
export const ANIMATION_OPTIONS = [
  ['off', 'Off'],
  ['simple', 'Simple'],
  ['neuron', 'Neuron'],
  ['cell', 'Living cell'],
  ['droplet', 'Droplet'],
] as const;

export type Animations = (typeof ANIMATION_OPTIONS)[number][0];

/** The choices that are drawn over the page. */
export type EffectName = Exclude<Animations, 'off' | 'simple'>;

export function toAnimations(value: unknown): Animations {
  return ANIMATION_OPTIONS.find(([id]) => id === value)?.[0] ?? 'simple';
}

export interface Motion {
  /** Nothing should move. */
  isStill: () => boolean;
  /** The effect the user chose. Null for Simple and Off. */
  effect: EffectName | null;
}

/** What the user's settings, and their system, say about movement. */
export function useMotion(): Motion {
  const [animations] = useSetting('ui.animations');
  const [ignoreReducedMotion] = useSetting('ui.ignoreReducedMotion');
  return useMemo(() => {
    const chosen = toAnimations(animations);
    return {
      isStill: () => chosen === 'off' || (!ignoreReducedMotion
        && typeof window !== 'undefined'
        && (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false)),
      effect: chosen === 'off' || chosen === 'simple' ? null : chosen,
    };
  }, [animations, ignoreReducedMotion]);
}