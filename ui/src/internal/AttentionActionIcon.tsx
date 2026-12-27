// Pure-CSS animated action icons (Option C) for compact collaborator
// attention chips: an asymmetrically blinking eye for `read` and a
// scribbling pencil + hairline for `write`. Staggered per collaborator via
// a deterministic negative CSS delay so multiple chips never animate in
// lockstep. CollaboratorChip omits it once presence is idle/inactive. Pauses
// via CSS during chip flight and prefers-reduced-motion.

import type { CSSProperties } from 'react';
import { cn } from '../cn';
import type { RowActivityKind } from '../activity';

const EDIT_PATH = 'M13.23 1h-1.46L3.52 9.25l-.16.22L1 13.59 2.41 15l4.12-2.36.22-.16L15 4.23V2.77L13.23 1zM2.41 13.59l1.51-3 1.45 1.45-2.96 1.55zm3.83-2.06L4.47 9.76l8-8 1.77 1.77-8 8z';

function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function staggerDelaySeconds(by: string, kind: RowActivityKind): string {
  const cycleTenths = kind === 'read' ? 78 : 32;
  const offsetTenths = hashString(`${kind}:${by}`) % cycleTenths;
  return `${-(offsetTenths / 10).toFixed(1)}s`;
}

export function AttentionActionIcon({
  kind,
  by,
}: {
  kind: RowActivityKind;
  by: string;
}) {
  const delayStyle = {
    '--noggin-action-delay': staggerDelaySeconds(by, kind),
  } as CSSProperties;

  return (
    <span
      className={cn(
        'noggin-collaborator-action-icon',
        `noggin-collaborator-action-icon--${kind}`,
      )}
      data-action-icon={kind}
      aria-hidden="true"
    >
      {kind === 'read' ? (
        <svg viewBox="0 0 16 16" className="noggin-action-svg">
          <g className="noggin-action-eye-group" style={delayStyle}>
            <circle
              cx="8"
              cy="8.6"
              r="2.05"
              fill="none"
              stroke="currentColor"
              className="noggin-action-eye-iris noggin-action-eye-stroke"
              style={delayStyle}
            />
            <path
              d="M1.75 8.8C3.2 2.6 12.8 2.6 14.25 8.8"
              fill="none"
              stroke="currentColor"
              strokeLinecap="round"
              className="noggin-action-eye-stroke"
            />
          </g>
        </svg>
      ) : (
        <svg viewBox="-1 -1 18 18" className="noggin-action-svg">
          <line
            x1="1.6"
            y1="15.1"
            x2="9.4"
            y2="15.1"
            stroke="currentColor"
            strokeWidth="1.25"
            strokeLinecap="round"
            className="noggin-action-pen-line"
            style={delayStyle}
          />
          <g className="noggin-action-pen-body" style={delayStyle}>
            <g transform="translate(0.2, -0.3) scale(0.93)">
              <path d={EDIT_PATH} fill="currentColor" />
            </g>
          </g>
        </svg>
      )}
    </span>
  );
}
