// The app's shared banner, for what no button or item can show.

import type { ReactElement, ReactNode } from 'react';

import { Icon } from './Icon';
import { cn } from './cn';

export interface NogginBannerProps {
  /** Visual and semantic tone. Defaults to `'error'`. */
  tone?: 'error' | 'warning';
  /** Message content (remains selectable; clicking the text does not dismiss). */
  children: ReactNode;
  /** Optional inline action button(s), such as Reload. */
  action?: ReactNode;
  /** When provided, renders an explicit dismiss (`×`) button. */
  onDismiss?: () => void;
  /** Accessible label and tooltip for the dismiss button. Defaults to `'Dismiss'`. */
  dismissLabel?: string;
  className?: string;
}

export function NogginBanner({
  tone = 'error',
  children,
  action,
  onDismiss,
  dismissLabel = 'Dismiss',
  className,
}: NogginBannerProps): ReactElement {
  return (
    <div
      className={cn(
        'noggin-banner',
        `noggin-banner--${tone}`,
        className,
      )}
      role={tone === 'warning' ? 'status' : 'alert'}
    >
      <Icon
        name={tone === 'warning' ? 'warning' : 'error'}
        className="noggin-banner-icon"
      />
      <span className="noggin-banner-message">{children}</span>
      {action && <span className="noggin-banner-actions">{action}</span>}
      {onDismiss && (
        <button
          type="button"
          className="noggin-banner-dismiss"
          onClick={onDismiss}
          aria-label={dismissLabel}
          title={dismissLabel}
        >
          <Icon name="close" />
        </button>
      )}
    </div>
  );
}
