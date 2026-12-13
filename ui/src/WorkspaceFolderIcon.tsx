// WorkspaceFolderIcon — circled plug connector icon matching the connected
// session badge in CollaboratorAvatar. Used across the UI to signify the
// folder/workspace connected to Noggin.

import type { CSSProperties, ReactElement } from 'react';
import { cn } from './cn';

const PLUG_PATH_D =
  'M 9.8 6.4 V 9.4 M 14.2 6.4 V 9.4 M 8 9.4 H 16 V 11.6 A 4 4 0 0 1 8 11.6 Z M 12 15.6 V 18.2';

/** @public Props for {@link WorkspaceFolderIcon}. */
export interface WorkspaceFolderIconProps {
  /** Pixel or CSS size for both width and height (defaults to `1em`). */
  readonly size?: number | string;
  readonly className?: string;
  readonly title?: string;
  readonly style?: CSSProperties;
}

/** @public Connected-workspace icon (blue circled plug matching the session connector badge). */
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
      <circle
        cx="12"
        cy="12"
        r="9.75"
        fill="color-mix(in srgb, var(--noggin-focus-ring, #0969da) 10%, transparent)"
        stroke="var(--noggin-focus-ring, #0969da)"
        strokeWidth="2"
      />
      <path
        d={PLUG_PATH_D}
        fill="none"
        stroke="var(--noggin-focus-ring, #0969da)"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
