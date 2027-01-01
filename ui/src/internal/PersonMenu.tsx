// The menu for choosing who to work as in a noggin. Shared by the global
// palette and the offer to put a name to old changes.

import { useEffect, useId, useRef, useState, type ReactElement } from 'react';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import * as Popover from '@radix-ui/react-popover';
import { emailPersonId, parsePersonId } from '@noggin/engine';
import { collaboratorDisplayName, collaboratorIcon } from '../activity';
import { Icon } from '../Icon';
import { useFindPeople, usePersonChoice, type AccountSource, type OwnPerson } from '../NogginIdentityProvider';
import { WorkIndicator } from '../WorkIndicator';
import { nogginSpot, startWork, useWork } from '../work.js';

const GROUPS: readonly { kind: string; heading: string; source?: AccountSource }[] = [
  { kind: 'email', heading: 'Git', source: 'git' },
  { kind: 'github', heading: 'GitHub', source: 'github' },
  { kind: 'entra', heading: 'Microsoft Entra', source: 'entra' },
  { kind: 'local', heading: 'This computer' },
];

/** What an account is called: its email address or login. */
export const accountLabel = (person: OwnPerson): string => person.label ?? collaboratorDisplayName(person.id);

const lookupSpot = (location: string, source: AccountSource) => nogginSpot(location, `find-${source}`);

function Group({ location, heading, source, people, folderEmail }: {
  location: string;
  heading: string;
  source?: AccountSource;
  people: readonly OwnPerson[];
  folderEmail?: string;
}) {
  const spots = source ? [lookupSpot(location, source)] : [];
  const isLooking = useWork(spots).length > 0;
  if (people.length === 0 && !isLooking) return null;
  return (
    <DropdownMenu.Group>
      <DropdownMenu.Label className="ctx-header noggin-person-group">
        {heading}
        <WorkIndicator spots={spots} passive />
      </DropdownMenu.Label>
      {people.map((person) => (
        <DropdownMenu.RadioItem key={person.id} className="ctx-item ctx-item-toggle" value={person.id}>
          <span className="ctx-icon"><span className="ctx-icon-tick" /></span>
          <span className="noggin-person-account">
            {accountLabel(person)}
            {person.id === folderEmail && <>{' '}<span className="noggin-person-hint">· this folder's email</span></>}
          </span>
        </DropdownMenu.RadioItem>
      ))}
    </DropdownMenu.Group>
  );
}

function OtherEmail({ onUse }: { onUse: (id: string) => void }) {
  const inputId = useId();
  const [draft, setDraft] = useState('');
  const id = emailPersonId(draft);
  return (
    <form
      className="noggin-properties-field"
      onSubmit={(event) => {
        event.preventDefault();
        event.stopPropagation();
        if (id) onUse(id);
      }}
    >
      <label htmlFor={inputId} className="noggin-properties-label">Email</label>
      <div className="noggin-person-email-row">
        <input
          id={inputId}
          type="text"
          inputMode="email"
          autoComplete="email"
          spellCheck={false}
          className="noggin-properties-input"
          placeholder="name@example.com"
          value={draft}
          onChange={(event) => setDraft(event.currentTarget.value)}
        />
        <button type="submit" className="noggin-dialog-btn primary small" disabled={!id}>Use</button>
      </div>
    </form>
  );
}

/** The person's initials as a button that opens the menu, for apps without the global palette. */
export function PersonButton({ location }: { location: string }) {
  const canFind = useFindPeople() !== null;
  const { current, spot } = usePersonChoice(location);
  if (!canFind || !current) return null;
  const label = `Work in this noggin as ${accountLabel(current)}`;
  return (
    <PersonMenu location={location}>
      <button type="button" className="noggin-stack-pane-tool" aria-label={label} title={label}>
        <WorkIndicator spots={[spot]} passive>
          <Icon name={collaboratorIcon(current.id, undefined, current.name || current.label)} />
        </WorkIndicator>
      </button>
    </PersonMenu>
  );
}

export interface PersonMenuProps {
  readonly location: string;
  /** The button that opens it. */
  readonly children: ReactElement;
  readonly side?: 'right' | 'bottom';
  readonly onOpenChange?: (open: boolean) => void;
}

export function PersonMenu({ location, children, side = 'bottom', onOpenChange }: PersonMenuProps) {
  const find = useFindPeople();
  const { current, people, choose } = usePersonChoice(location);
  const [open, setOpen] = useState<'menu' | 'email' | null>(null);
  const [folderEmail, setFolderEmail] = useState<string>();
  const goingToEmail = useRef(false);
  const trigger = useRef<HTMLButtonElement>(null);

  const show = (next: 'menu' | 'email' | null) => {
    setOpen(next);
    onOpenChange?.(next !== null);
  };

  // What's already known shows at once; each place adds what it finds.
  useEffect(() => {
    if (open !== 'menu' || !find) return;
    for (const { source } of GROUPS) {
      if (!source) continue;
      startWork(
        { spot: lookupSpot(location, source), doing: 'Looking for your accounts' },
        (signal) => find(location, source, { signal }),
      ).then((found) => { if (source === 'git') setFolderEmail(found[0]?.id); }, () => {});
    }
  }, [open, find, location]);

  return (
    <Popover.Root open={open === 'email'} onOpenChange={(next) => { if (!next) show(null); }}>
      <DropdownMenu.Root open={open === 'menu'} onOpenChange={(next) => show(next ? 'menu' : goingToEmail.current ? 'email' : null)}>
        <Popover.Anchor asChild>
          <DropdownMenu.Trigger asChild ref={trigger}>{children}</DropdownMenu.Trigger>
        </Popover.Anchor>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            className="ctx-menu noggin-person-menu"
            side={side}
            align={side === 'right' ? 'end' : 'start'}
            sideOffset={side === 'right' ? 8 : 4}
            collisionPadding={8}
            onKeyDown={(event) => { event.stopPropagation(); }}
            onCloseAutoFocus={(event) => {
              if (goingToEmail.current) event.preventDefault();
              goingToEmail.current = false;
            }}
          >
            <DropdownMenu.Label className="noggin-person-menu-title">Work in this noggin as</DropdownMenu.Label>
            <DropdownMenu.RadioGroup
              value={current?.id ?? ''}
              onValueChange={(id) => {
                const person = people.find((other) => other.id === id);
                if (person && id !== current?.id) choose(person);
              }}
            >
              {GROUPS.map(({ kind, heading, source }) => (
                <Group
                  key={kind}
                  location={location}
                  heading={heading}
                  source={source}
                  people={people.filter((person) => parsePersonId(person.id)?.kind === kind)}
                  folderEmail={folderEmail}
                />
              ))}
            </DropdownMenu.RadioGroup>
            <DropdownMenu.Separator className="ctx-sep" />
            <DropdownMenu.Item className="ctx-item" onSelect={() => { goingToEmail.current = true; }}>
              <span className="ctx-icon"><Icon name="add" /></span>
              Use another email…
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      <Popover.Portal>
        <Popover.Content
          className="noggin-properties-popover"
          side={side}
          align={side === 'right' ? 'end' : 'start'}
          sideOffset={8}
          collisionPadding={8}
          onKeyDown={(event) => { event.stopPropagation(); }}
          onCloseAutoFocus={() => {
            if (document.activeElement === document.body) trigger.current?.focus();
          }}
        >
          <OtherEmail
            onUse={(id) => {
              choose(people.find((person) => person.id === id)
                ?? { id, label: parsePersonId(id)!.value, ...(current?.name ? { name: current.name } : {}) });
              show(null);
            }}
          />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
