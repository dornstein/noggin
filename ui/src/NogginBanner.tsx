// Shared dismissible error/warning banner used by hosts (Copilot canvas,
// Desktop app) and inline card notices (such as Attachments drop warnings).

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
  /** Compact spacing for inline notices inside cards. */
  compact?: boolean;
  className?: string;
}

export function NogginBanner({
  tone = 'error',
  children,
  action,
  onDismiss,
  dismissLabel = 'Dismiss',
  compact = false,
  className,
}: NogginBannerProps): ReactElement {
  return (
    <div
      className={cn(
        'noggin-banner',
        `noggin-banner--${tone}`,
        compact && 'noggin-banner--compact',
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
