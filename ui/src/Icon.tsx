// Icon wrapper. Renders custom inline SVGs for icons without a Codicon
// equivalent (`stream`, `description`) or whose Codicon is too busy at small
// sizes (`note`), and falls back to the Codicon font loaded once in styles.css.
// `initials:PS` draws a person's initials in a circle.

import type { CSSProperties } from 'react';

export function Icon({
  name,
  className,
  title,
  style,
}: {
  name: string;
  className?: string;
  title?: string;
  style?: CSSProperties;
}) {
  if (name === 'stream') {
    return (
      <span
        className={`codicon noggin-icon-svg noggin-icon-stream${className ? ' ' + className : ''}`}
        title={title}
        aria-hidden={!title}
        style={style}
      >
        <svg
          viewBox="0 0 16 16"
          width="1em"
          height="1em"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.55"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <path d="M2 5.7 C4.4 3.2 6.4 3.2 8.4 5.7 S12 8.2 14 5.7" />
          <path d="M2 10.6 C4.4 8.1 6.4 8.1 8.4 10.6 S12 13.1 14 10.6" />
        </svg>
      </span>
    );
  }
  if (name === 'description') {
    return (
      <span
        className={`codicon noggin-icon-svg${className ? ' ' + className : ''}`}
        title={title}
        aria-hidden={!title}
        style={style}
      >
        <svg
          viewBox="0 0 16 16"
          width="1em"
          height="1em"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinecap="round"
          aria-hidden="true"
        >
          <path d="M2.5 4h11M2.5 8h11M2.5 12h6.5" />
        </svg>
      </span>
    );
  }
  if (name === 'note') {
    return (
      <span
        className={`codicon noggin-icon-svg${className ? ' ' + className : ''}`}
        title={title}
        aria-hidden={!title}
        style={style}
      >
        <svg
          viewBox="0 0 16 16"
          width="1em"
          height="1em"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M2.5 2.5h11v7l-4 4h-7z" />
          <path d="M13.5 9.5h-4v4" />
        </svg>
      </span>
    );
  }
  if (name.startsWith('initials:')) {
    return (
      <span
        className={`codicon noggin-initials${className ? ' ' + className : ''}`}
        title={title}
        aria-hidden={!title}
        style={style}
      >
        <span>{name.slice('initials:'.length)}</span>
      </span>
    );
  }
  return (
    <i
      className={`codicon codicon-${name}${className ? ' ' + className : ''}`}
      title={title}
      aria-hidden={!title}
      style={style}
    />
  );
}
