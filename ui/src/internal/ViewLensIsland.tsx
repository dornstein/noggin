// Left floating pill palette displaying all 5 Noggin views for 1-click
// switching. At rest it is a sleek 30px icon pill; on hover or keyboard focus
// the palette itself expands smoothly rightward over the noggin content to
// reveal each view's title and short description without shifting layout.

import { useEffect, useRef, type KeyboardEvent } from 'react';
import { Icon } from '../Icon';
import { cn } from '../cn';
import type { TreeView, ViewOption } from './TreeToolbar';
import { useHoverExpandPalette } from './useHoverExpandPalette';

export interface ViewLensIslandProps {
  /** Currently active view. */
  readonly view: TreeView;
  /** Switch to a new view. */
  readonly onViewChange: (view: TreeView) => void;
  /** Canonical view definitions in display order. */
  readonly options: readonly ViewOption[];
  /** Notifies the parent when the hover/focus palette expands or collapses. */
  readonly onExpandedChange?: (expanded: boolean) => void;
}

export function ViewLensIsland({
  view,
  onViewChange,
  options,
  onExpandedChange,
}: ViewLensIslandProps) {
  const { expanded, collapseNow, containerProps } = useHoverExpandPalette();
  const buttonRefs = useRef<Map<TreeView, HTMLButtonElement>>(new Map());

  useEffect(() => {
    onExpandedChange?.(expanded);
  }, [expanded, onExpandedChange]);

  const handleRadioKeyDown = (event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) => {
    let nextIndex: number | null = null;
    if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
      nextIndex = (currentIndex + 1) % options.length;
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
      nextIndex = (currentIndex - 1 + options.length) % options.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = options.length - 1;
    } else if (event.key === 'Escape' && expanded) {
      event.preventDefault();
      collapseNow();
      event.currentTarget.blur();
      return;
    }
    if (nextIndex === null) return;
    event.preventDefault();
    const target = options[nextIndex]!;
    onViewChange(target.value);
    buttonRefs.current.get(target.value)?.focus();
  };

  return (
    <div
      className={cn(
        'noggin-island',
        'noggin-island--vertical',
        'noggin-palette',
        'noggin-palette--left',
        'noggin-view-island',
        expanded && 'is-expanded',
      )}
      data-expanded={expanded ? 'true' : undefined}
      role="radiogroup"
      aria-label="Views"
      aria-orientation="vertical"
      {...containerProps}
    >
      {options.map((option, idx) => {
        const isActive = option.value === view;
        return (
          <button
            key={option.value}
            ref={(el) => {
              if (el) buttonRefs.current.set(option.value, el);
              else buttonRefs.current.delete(option.value);
            }}
            type="button"
            role="radio"
            tabIndex={isActive ? 0 : -1}
            aria-checked={isActive}
            aria-label={option.label}
            className={cn(
              'noggin-view-island-row',
              isActive && 'is-active',
            )}
            data-view-option={option.value}
            onClick={(event) => {
              onViewChange(option.value);
              if (event.detail > 0) event.currentTarget.blur();
            }}
            onKeyDown={(event) => handleRadioKeyDown(event, idx)}
          >
            <span className="noggin-palette-icon" aria-hidden="true">
              <Icon name={option.icon} />
            </span>
            <span className="noggin-view-island-text">
              <span className="noggin-view-island-text-inner">
                <span className="noggin-view-island-label">{option.label}</span>
                <span className="noggin-view-island-desc">{option.description}</span>
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
