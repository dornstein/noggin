// WorkspaceFolderIcon — solid workspace-accent folder with an amber
// chain-link badge carved out of the upper-right corner. Used across
// the UI to signify the folder connected to Noggin.

import type { CSSProperties, ReactElement } from 'react';
import { cn } from './cn';

const SVG_NS = 'http://www.w3.org/2000/svg';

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

/** Create a standalone DOM `<svg>` matching {@link WorkspaceFolderIcon} for imperative animations. */
export function createWorkspaceFolderIconElement(size = 12): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'noggin-workspace-folder-icon');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('aria-hidden', 'true');

  const body = document.createElementNS(SVG_NS, 'path');
  body.setAttribute('d', FOLDER_BODY_D);
  body.setAttribute('fill', 'var(--noggin-workspace-accent, #0969da)');
  svg.appendChild(body);

  const linkGroup = document.createElementNS(SVG_NS, 'g');
  linkGroup.setAttribute('transform', 'translate(16.6 6.6) rotate(-45)');
  linkGroup.setAttribute('fill', 'none');
  linkGroup.setAttribute('stroke', 'var(--noggin-workspace-link-accent, #d47300)');
  linkGroup.setAttribute('stroke-width', '2.2');
  linkGroup.setAttribute('stroke-linecap', 'round');
  linkGroup.setAttribute('stroke-linejoin', 'round');

  for (const d of LINK_PATHS) {
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', d);
    linkGroup.appendChild(p);
  }
  svg.appendChild(linkGroup);

  return svg;
}
