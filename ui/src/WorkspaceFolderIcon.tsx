// WorkspaceFolderIcon — solid workspace-accent folder with an amber
// chain-link badge carved out of the upper-right corner. Used across
// the UI to signify the folder connected to Noggin.

import type { CSSProperties, ReactElement } from 'react';
import { cn } from './cn';

const FOLDER_BODY_D =
  'M 3.8 4.8 L 7.6 4.8 Q 8.6 4.8 9.2 5.6 L 9.6 6.4 Q 8.4 13.6 14.4 14.6 Q 17.8 15.0 20.4 12.8 L 20.4 18.8 A 2.2 2.2 0 0 1 18.2 21.0 L 3.8 21.0 A 2.2 2.2 0 0 1 1.6 18.8 L 1.6 7.0 A 2.2 2.2 0 0 1 3.8 4.8 Z';

const LINK_PATHS = [
  'M -1.5 -2.7 L -3.8 -2.7 A 2.7 2.7 0 0 0 -3.8 2.7 L -1.5 2.7',
  'M 1.5 -2.7 L 3.8 -2.7 A 2.7 2.7 0 0 1 3.8 2.7 L 1.5 2.7',
  'M -2.5 0 L 2.5 0',
] as const;

/** @public Props for {@link WorkspaceFolderIcon}. */
export interface WorkspaceFolderIconProps {
  /** Pixel or CSS size for both width and height (defaults to `1em`). */
  readonly size?: number | string;
  readonly className?: string;
  readonly title?: string;
  readonly style?: CSSProperties;
}

/** @public Connected-workspace folder icon (solid blue folder + amber chain link). */
export function WorkspaceFolderIcon({
  size = '1em',
  className,
  title,
  style,
}: WorkspaceFolderIconProps): ReactElement {
  return (
    <svg
      className={cn('noggin-workspace-folder-icon', className)}
      viewBox="0 0 24 24"
      width={size}
      height={size}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={!title}
      style={style}
    >
      {title && <title>{title}</title>}
      <path d={FOLDER_BODY_D} fill="var(--noggin-workspace-accent, #0969da)" />
      <g
        transform="translate(16.6 6.6) rotate(-45)"
        fill="none"
        stroke="var(--noggin-workspace-link-accent, #d47300)"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        {LINK_PATHS.map((d) => (
          <path key={d} d={d} />
        ))}
      </g>
    </svg>
  );
}
