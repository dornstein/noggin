// On a collaborator's card: what its session made or looked at, as links.
// Each type has its own line.

import type { CollaboratorAttachment } from '@noggin/settings';
import { useAttachmentOpener } from '../collaboratorPresence';
import { Icon } from '../Icon';
import { attachmentSpot } from '../work.js';
import { WorkIndicator } from '../WorkIndicator';
import { formatAttachmentDisplay, isHttpUrl } from './attachments';
import { useOpenAttachment } from './nogginWork';

/** In the order they're listed. */
const TYPES: readonly (readonly [kind: CollaboratorAttachment['kind'], icon: string])[] = [
  ['pull_request', 'git-pull-request'],
  ['issue', 'issues'],
  ['commit', 'git-commit'],
  ['page', 'globe'],
  ['file', 'file'],
  ['other', 'link'],
];
/** Where the address of each type has its number or hash, on GitHub, GitLab, and Azure DevOps. */
const NUMBER_IN_ADDRESS: Partial<Record<CollaboratorAttachment['kind'], RegExp>> = {
  pull_request: /\/(?:pull|pullrequest|merge_requests)\/(\d+)(?=$|[/?#])/i,
  issue: /\/(?:issues|_workitems\/edit)\/(\d+)(?=$|[/?#])/i,
  commit: /\/commit\/([\da-f]{7,64})(?=$|[/?#])/i,
};

const isBareCommit = ({ kind, target }: CollaboratorAttachment) => kind === 'commit' && /^[\da-f]+$/i.test(target);

function nameOf(entry: CollaboratorAttachment): string {
  if (isBareCommit(entry)) return entry.label ?? entry.target.slice(0, 7);
  const { kind, primary } = formatAttachmentDisplay(entry);
  // A file goes by its file name, as in VS Code. Its label is in the tooltip.
  return entry.kind === 'file' && kind === 'file' ? formatAttachmentDisplay({ target: entry.target }).primary : primary;
}

/** Its number or short hash, unless its name already says it. */
function numberOf(entry: CollaboratorAttachment, name: string): string | undefined {
  const found = isBareCommit(entry) ? entry.target : NUMBER_IN_ADDRESS[entry.kind]?.exec(entry.target)?.[1];
  if (!found) return undefined;
  const number = entry.kind === 'commit' ? found.slice(0, 7) : found;
  if (new RegExp(`(?<!\\d)${number}(?!\\d)`, 'i').test(name)) return undefined;
  return entry.kind === 'commit' ? number : `#${number}`;
}

function Pill({ entry, icon, onOpen }: { entry: CollaboratorAttachment; icon: string; onOpen?: () => void }) {
  const name = nameOf(entry);
  const number = numberOf(entry, name);
  const mark = <Icon name={icon} className="noggin-collab-card-attachment-icon" />;
  const text = (
    <>
      <span className="noggin-collab-card-attachment-name">{name}</span>
      {entry.role === 'reference' && <Icon name="eye" title="Read" className="noggin-collab-card-attachment-read" />}
      {number && <span className="noggin-collab-card-attachment-number">{number}</span>}
    </>
  );
  const { tooltip } = formatAttachmentDisplay(entry);
  if (!onOpen) return <span className="noggin-collab-card-attachment" title={tooltip}>{mark}{text}</span>;
  return (
    <button type="button" className="noggin-collab-card-attachment" title={tooltip} onClick={onOpen}>
      <WorkIndicator spots={[attachmentSpot(entry.target)]}>{mark}</WorkIndicator>
      {text}
    </button>
  );
}

export function CollaboratorAttachments({ attachments }: { attachments: readonly CollaboratorAttachment[] | undefined }) {
  const openInHost = useOpenAttachment(useAttachmentOpener());
  if (!attachments?.length) return null;

  const openerOf = (entry: CollaboratorAttachment) => {
    const { target, label } = entry;
    if (isBareCommit(entry)) return undefined;
    if (openInHost) return () => openInHost({ target, ...(label ? { label } : {}) });
    return isHttpUrl(target) ? () => { window.open(target, '_blank', 'noopener,noreferrer'); } : undefined;
  };

  return (
    <div className="noggin-collab-card-attachments" role="group" aria-label="Attachments">
      {TYPES.map(([kind, icon]) => {
        const entries = attachments.filter((entry) => entry.kind === kind);
        return entries.length > 0 && (
          <ul key={kind}>
            {entries.map((entry, i) => (
              <li key={i}><Pill entry={entry} icon={icon} onOpen={openerOf(entry)} /></li>
            ))}
          </ul>
        );
      })}
    </div>
  );
}
