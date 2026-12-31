// A noggin for demos to play on, so they never touch the user's.

import { useSyncExternalStore, type ReactNode } from 'react';
import type { HistoryEntry, Item, Noggin, NogginDocument } from '@noggin/engine';
import { NogginNotificationsProvider, type NogginNotificationActionRequest } from '../../NogginNotificationsProvider';
import type { LiveCollaboratorPresenceMap } from '../../activity';
import { CollaboratorPresenceProvider } from '../../collaboratorPresence';
import { atPace } from '../../internal/pace.js';
import { NogginSettingsProvider } from '../../settings';
import type { DemoApp } from '../app.js';
import type { Stage } from '../framework.js';
import { Cards } from './cards.js';
import { QUIET_CHAT, strangerTo } from './chats.js';
import { find, rowsInView } from './screen.js';
import { passingSettings, type PassingSettings } from './settings.js';
import { Watched } from './watched.js';

export interface Sample {
  readonly noggin: Noggin;
  /** Its location. */
  readonly uri: string;
  readonly cards: Cards;
  /** What its chats are doing right now, besides what they changed. */
  readonly live: Watched<LiveCollaboratorPresenceMap>;
  readonly settings: PassingSettings;
}

/** Longer than animations hold still after they're turned on, and time to look around. */
const SETTLE_MS = 1600;
/** About what these take for real. */
const SEND_MS = 700;
const START_CHAT_MS = 1200;

let current: Sample | null = null;

/**
 * Gets a demo ready on the sample noggin: the one already on screen, or a new
 * one. What `prepare` changes isn't animated, so it doesn't look like part of
 * the demo.
 */
export async function onSample<Ready>(stage: Stage<DemoApp>, prepare: (sample: Sample) => Promise<Ready>): Promise<Ready> {
  const sample = current && stage.app.noggin() === current.noggin ? current : await show(stage);
  let ready: Ready;
  sample.settings.override('ui.animations', 'off');
  try {
    await find(stage, () => rowsInView()[0], 'any items on the screen');
    ready = await prepare(sample);
    await stage.wait(150);
  } finally {
    sample.settings.clear('ui.animations');
  }
  await stage.wait(SETTLE_MS);
  return ready;
}

async function show({ app, stopped, undo }: Stage<DemoApp>): Promise<Sample> {
  const yours = app.noggin();
  const uri = `memory://website-launch-${crypto.randomUUID()}`;
  const noggin = await app.openNoggin(uri, {
    initialDocument: websiteLaunch(yours?.collaborators.find(({ id }) => id === 'user')?.name),
  });
  if (stopped.aborted) {
    await noggin.dispose();
    throw stopped.reason;
  }
  const cards = new Cards();
  const live = new Watched<LiveCollaboratorPresenceMap>(new Map());
  const settings = passingSettings(app.settings, noggin.location ?? uri, yours?.location ?? undefined);

  // What choosing something on a card does, as if there were real chats.
  const onAction = async ({ notification, action, replyText }: NogginNotificationActionRequest) => {
    if (action === 'reply') {
      const { nogginUri, itemKey, collaboratorId, collaboratorName } = notification;
      cards.add({
        kind: 'running',
        nogginUri,
        ...(itemKey ? { itemKey } : {}),
        collaboratorId,
        ...(collaboratorName ? { collaboratorName } : {}),
        summary: `You: ${replyText}`,
        run: { origin: 'item', phase: 'starting' },
      });
      await later(SEND_MS);
    }
    cards.remove(notification.id);
  };

  function Around({ children }: { children?: ReactNode }) {
    const notifications = useSyncExternalStore(cards.subscribe, cards.get);
    const presence = useSyncExternalStore(live.subscribe, live.get);
    return (
      <NogginSettingsProvider store={settings}>
        <CollaboratorPresenceProvider presence={presence}>
          <NogginNotificationsProvider
            notifications={notifications}
            onAction={onAction}
            canReply
          >
            {children}
          </NogginNotificationsProvider>
        </CollaboratorPresenceProvider>
      </NogginSettingsProvider>
    );
  }

  const sample: Sample = { noggin, uri: noggin.location ?? uri, cards, live, settings };
  const goBack = app.showForNow(noggin, {
    around: Around,
    onRunSkill(skillName, itemKey) {
      const { id, name } = strangerTo(noggin);
      cards.add({
        kind: 'running',
        nogginUri: sample.uri,
        ...(itemKey ? { itemKey } : {}),
        collaboratorId: id,
        collaboratorName: name,
        skillName,
        summary: '',
        run: { origin: 'item', phase: 'starting' },
      });
    },
    async onStartNewSession(itemKey) {
      const { id, name } = strangerTo(noggin);
      await later(START_CHAT_MS);
      if (current === sample) await noggin.note({ key: itemKey, text: 'Reading up on this', by: id, byName: name });
    },
  });
  current = sample;
  undo(() => {
    goBack();
    if (current === sample) current = null;
  });
  return sample;
}

const later = (ms: number) => new Promise((resolve) => { setTimeout(resolve, atPace(ms)); });

function websiteLaunch(yourName?: string): NogginDocument {
  const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
  const createdAt = minutesAgo(24 * 60);
  const item = (key: string, parentKey: string | null, title: string, more: Partial<Item> = {}): Item =>
    ({ key, parentKey, title, status: 'pending', createdAt, history: [], ...more });
  type Change = HistoryEntry extends infer Entry ? Entry extends HistoryEntry ? Omit<Entry, 'timestamp' | 'by'> : never : never;
  const changed = (by: string, minutes: number, change: Change): Partial<Item> => {
    const at = minutesAgo(minutes);
    return { lastChangedBy: by, lastChangedAt: at, history: [{ ...change, timestamp: at, by } as HistoryEntry] };
  };
  const started = { status: 'in_progress' } as const;
  const done = { status: 'done' } as const;
  const [checkout, search, notes] = ['agent:copilot/demo-checkout', 'agent:copilot/demo-search', 'agent:copilot/demo-notes'] as const;
  return {
    schemaVersion: 1,
    title: 'Website launch',
    collaborators: [
      { id: 'user', ...(yourName ? { name: yourName } : {}), color: null },
      { id: checkout, name: 'Checkout flow', color: 0 },
      { id: search, name: 'Search quality', color: 2 },
      { id: notes, name: 'Release notes', color: 4 },
      { id: QUIET_CHAT, name: 'Photo reviews', color: 1 },
    ],
    items: [
      item('checkout', null, 'Checkout redesign', started),
      item('address', 'checkout', 'Build the new address form', { ...started, ...changed(checkout, 2, { kind: 'status', from: 'pending', to: 'in_progress' }) }),
      item('cards', 'checkout', 'Migrate saved cards'),
      item('announce', 'checkout', 'Announce it', { after: ['address'], ...changed('user', 4, { kind: 'prerequisites', added: ['address'] }) }),
      item('audit', 'checkout', 'Old address form audit', done),
      item('search', null, 'Search', started),
      item('rank', 'search', 'Rank recent orders higher'),
      item('typos', 'search', 'Typos in product names', { ...done, ...changed(search, 7, { kind: 'status', from: 'in_progress', to: 'done' }) }),
      item('index', 'search', 'Try the new index', { after: ['address'] }),
      item('launch', null, 'Launch week'),
      item('notes', 'launch', 'Write the release notes'),
      item('room', 'launch', 'Book the demo room', done),
      item('walkthrough', 'launch', 'Record a walkthrough'),
      item('later', null, 'After launch'),
      item('gift-cards', 'later', 'Gift cards'),
      item('wish-lists', 'later', 'Wish lists'),
      item('reviews', 'later', 'Photos in reviews', { ...started, ...changed(QUIET_CHAT, 45, { kind: 'status', from: 'pending', to: 'in_progress' }) }),
      item('languages', 'later', 'More languages'),
    ],
  };
}
