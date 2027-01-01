// Runs the real card code (launching, replying, tracking, reconciling, the
// notify tool) against a simulated Host, through random sequences of what users,
// agents, processes, and the Host can do, and checks after every step that the
// promises made to the user still hold:
//
//   1. Work sent from an item shows on it for as long as it's going.
//   2. It never vanishes silently: it ends in something new waiting for the user,
//      or on what's already waiting there, unless the user stopped it or closed
//      its chat.
//   3. A card never says work has ended while it hasn't.
//   4. An unanswered notification goes away only because the user or the agent
//      dealt with it, or its item or chat closed. An answered one does go away.
//      One noggin posted itself can also give way to new work there.
//   5. A chat has one card per item.
//   6. Once everything has stopped, nothing still looks busy.
//   7. What a card says the chat last said is what it said about that request,
//      and progress on one request doesn't show on another's card.
//
// The Host's behaviour here matches what live probes and real event logs show.
//
// A failure prints the shortest sequence that still fails. To look harder:
//   CARD_SIM_RUNS=20000 npx vitest run ../copilot/card-simulation.test.mjs

import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { verbs } from '../engine/noggin-api.mjs';
import { openMemoryNoggin } from '../engine/providers/memory.mjs';
import { TOOLS } from '../mcp/tools.mjs';
import { createMemoryNotificationStore, reconcileStaleItemNotifications } from '../settings/src/notifications.ts';
import { toStatusCards } from '../ui/src/NogginNotificationsProvider';
import { createChatArchiver } from './chat-archiver.mjs';
import { createNotificationActions } from './notification-actions.mjs';
import { createNotificationReconciler } from './notification-reconciler.mjs';
import { createRequestTracker } from './request-tracker.mjs';
import { launchWithRunningCard } from './running-card.mjs';
import { bridgesOver } from './test-bridges.mjs';

const RUNS = Number(process.env.CARD_SIM_RUNS ?? 400);
const STEPS = 60;
// Few enough that they keep running into each other.
const MAX_CHATS = 3;
const FIRST_SEED = Number(process.env.CARD_SIM_SEED ?? 1);

const notify = TOOLS.find((t) => t.name === 'noggin_notify');
const settled = () => new Promise((resolve) => setImmediate(resolve));

function random(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (t ^ (t >>> 14)) >>> 0;
  };
}

const SKIPPED = Symbol('nothing to do that to');
const isRunning = (n) => n.kind === 'running';
const isWaiting = (n) => !isRunning(n);
const version = (n) => `${n.id}@${n.updatedAt}`;

async function createWorld() {
  const noggin = await openMemoryNoggin();
  const items = [];
  for (const title of ['One', 'Two']) items.push((await noggin.add({ by: 'user', title })).targetKey);
  const store = createMemoryNotificationStore();
  const chats = [];
  const launches = [];
  const replies = [];
  const requests = [];
  const answered = new Set();
  const allowed = { clearedBy: null, items: new Set() };
  const reconcilers = [];
  const polls = [];
  let counter = 0;
  let justIdle = null;
  let justLooked = false;
  let lastBlip = null;
  let complaint = null;

  // ── The Host ───────────────────────────────────────────────────────
  // A chat with a message still to pick up can look idle for a while first.
  const looksBusy = (chat) => chat.works.length > 0 || (chat.queue.length > 0 && Date.now() >= chat.quietUntil);
  const statusOf = (chat) => [
    chat.inputNeeded && !chat.statusLags ? 'inputNeeded' : (looksBusy(chat) ? 'inProgress' : 'idle'),
    ...(chat.archived ? ['archived'] : []),
  ].join(',');
  const hostView = (blip) => chats.map((c) => {
    // Between two of its messages, a chat can look idle for a moment.
    const status = c === blip ? 'idle' : statusOf(c);
    return { hostChatId: c.id, harness: 'copilot', openLink: c.link, status, busy: status.includes('inProgress'), isArchived: c.archived };
  });
  const deliver = (chat, content) => {
    if (chat.queue.length === 0) chat.quietUntil = Date.now() + (counter % 4) * 20_000;
    chat.queue.push({ content });
  };
  const emit = (chat, type, data = {}) => { if (chat.tracker) void chat.tracker.handle({ type, data }); };

  function startTracker(chat) {
    chat.tracker = createRequestTracker({
      getStore: () => store,
      getChat: () => chat.identity(),
      logWarning: (message) => { throw new Error(message); },
    });
    // As the extension does, for a message that arrived before it was listening.
    void chat.tracker.resume(chat.log.at(-1) ?? {});
  }

  function createChat(prompt, { slowExtension }) {
    const id = `c${chats.length + 1}`;
    const chat = {
      id,
      link: `agent-host-session://s?chat=${id}`,
      queue: [{ content: prompt }],
      quietUntil: Date.now() + (counter % 4) * 20_000,
      // Everything in progress: `{ request, said, tasks }`. `turn` is the one the agent is on.
      works: [],
      turn: null,
      inputNeeded: false,
      statusLags: false,
      archived: false,
      resolved: false,
      tracker: null,
      log: [],
      identity: () => ({
        collaboratorId: `agent:copilot/${chat.resolved ? id : `conv-${id}`}`,
        conversationId: id,
        ...(chat.resolved ? { sessionLink: chat.link, isNestedSession: true } : { provisional: true }),
      }),
    };
    chats.push(chat);
    if (!slowExtension) startTracker(chat);
    return chat;
  }

  // The extension learns which Host Chat it's in, and fixes up what it posted before.
  async function resolveIdentity(chat) {
    if (chat.resolved) return;
    chat.resolved = true;
    await store.patchIdentity({
      matchCollaboratorIds: [`agent:copilot/conv-${chat.id}`, `agent:copilot/${chat.id}`],
      collaboratorId: `agent:copilot/${chat.id}`,
      sessionLink: chat.link,
      isNestedSession: true,
    });
    await chat.tracker?.identified();
  }

  function startNext(chat) {
    if (chat.archived || chat.turn || chat.queue.length === 0) return false;
    const message = chat.queue.shift();
    const request = requests.find((r) => r.state === 'sent' && isOwn(r, message.content));
    if (request) Object.assign(request, { state: 'active', chat });
    // `seenBy`: the extension process that was there from the start, if any.
    chat.turn = { request, tasks: new Set(), said: [], seenBy: chat.tracker };
    if (request) request.work = chat.turn;
    chat.works.push(chat.turn);
    chat.log.push({ prompt: message.content });
    emit(chat, 'user.message', { content: message.content, delivery: 'idle' });
    emit(chat, 'assistant.turn_start');
    return true;
  }

  // Nothing is left running, so everything in progress is over.
  function idle(chat, { aborted = false } = {}) {
    // Nobody can tell a stop from an ending once the chat's extension has gone.
    for (const work of chat.works) {
      if (work.request) Object.assign(work.request, { state: 'done', stopped: aborted && work === chat.turn && Boolean(chat.tracker), stopKnown: isAttributable(work, chat) });
    }
    Object.assign(chat, { works: [], turn: null, inputNeeded: false });
    emit(chat, 'session.idle', aborted ? { aborted } : {});
    if (chat.tracker) justIdle = chat;
  }

  function endTurn(chat) {
    chat.turn = null;
    emit(chat, 'assistant.idle');
    if (chat.works.every((w) => w.tasks.size === 0)) idle(chat);
  }

  const say = (chat, text) => {
    chat.log.at(-1).reply = text;
    chat.turn.said.push(text);
    emit(chat, 'assistant.message', { content: text });
  };

  // ── The process showing the canvas ─────────────────────────────────
  let canvas;
  const hostTools = async ({ name, arguments: args }) => {
    const chat = chats.find((c) => c.link === (args.session ?? args.chat));
    const attempt = { name, chat, args };
    const outcome = new Promise((resolve, reject) => { Object.assign(attempt, { resolve, reject }); });
    replies.push(attempt);
    return outcome;
  };
  const startCanvas = () => {
    const sending = new Set();
    const bridges = bridgesOver({ rpc: { tools: { execute: hostTools } } });
    // The old process took what it was sending with it. The Host may still finish that.
    for (const l of launches) if (!l.over) l.request.orphaned = true;
    canvas = {
      sending,
      reconciler: createNotificationReconciler({
        getStore: () => store,
        isSending: (id) => sending.has(id),
        readRequest: (id, isMatch) => chats.find((c) => c.id === id).log.findLast((entry) => isMatch(entry.prompt)) ?? {},
      }),
      actions: createNotificationActions({
        getStore: () => store,
        ...bridges,
        getSelf: () => ({ collaboratorId: 'agent:copilot/canvas' }),
        openNoggin: async () => noggin,
        getPerson: async () => ({ id: 'person:email/me@example.com' }),
        archiveChat: createChatArchiver({
          id: 'canvas',
          vscode: bridges.vscode,
          onArchived: async ({ collaboratorId }) => {
            await verbs.archiveCollaborator(noggin, { id: collaboratorId, archived: true });
            await store.dismiss({ collaboratorId });
          },
        }).archive,
        sending,
      }),
    };
    store.onDidChange(canvas.actions.remember);
    reconcilers.splice(0, reconcilers.length, canvas.reconciler);
  };
  startCanvas();

  const callNotify = async (chat, input) => {
    await resolveIdentity(chat);
    const { collaboratorId } = chat.identity();
    return notify.handler(input, noggin, collaboratorId, undefined, `Chat ${chat.id}`, {
      notifications: store,
      declareRunning: (declared) => chat.tracker.declare(declared),
      onPosted: (result) => chat.tracker?.posted(result),
    }, { sessionLink: chat.link, isNestedSession: true });
  };
  // Which request a wake-up was for is lost with the extension that saw the work start.
  // Then the chat may report twice, but never too little.
  const isAttributable = (work, chat) => chat.tracker && work.seenBy === chat.tracker;
  const posted = (chat, itemKey) => {
    // Work cut off earlier is the same card to a chat that carries on with it.
    for (const r of requests) if (r.chat === chat && r.state === 'lost' && r.itemKey === itemKey) r.posted = true;
    if (chat.turn?.request && (!chat.turn.request.itemKey || chat.turn.request.itemKey === itemKey)) Object.assign(chat.turn.request, { posted: true, postedKnown: isAttributable(chat.turn, chat) });
  };
  const itemsChanged = async (key) => {
    allowed.items.add(key);
    await reconcileStaleItemNotifications(store, noggin.location, noggin.items, { justClosedKeys: new Set([key]) });
  };

  const working = () => chats.filter((c) => c.turn && !c.archived);
  const pick = (list, n) => list[n % list.length];

  // ── Everything that can happen ─────────────────────────────────────
  const steps = {
    // User
    launch(a) {
      if (chats.filter((c) => !c.archived).length + launches.filter((l) => !l.chat && !l.over).length >= MAX_CHATS) return false;
      const itemKey = pick(items, a);
      const marker = `nr-${String(counter += 1).padStart(6, '0')}`;
      const request = { marker, itemKey, state: 'launching' };
      requests.push(request);
      const launch = { request };
      launch.done = launchWithRunningCard({
        getStore: () => store,
        nogginUri: noggin.location,
        itemKey,
        skillName: 'plan',
        request: marker,
        sending: canvas.sending,
        launch: () => new Promise((resolve, reject) => { Object.assign(launch, { resolve, reject }); }),
        identify: (chat) => ({ collaboratorId: `agent:copilot/${chat.id}`, sessionLink: chat.link, isNestedSession: true }),
        logWarning: (message) => { throw new Error(message); },
      }).catch(() => {});
      launches.push(launch);
    },
    reply(a, b) {
      const cards = store.list().filter((n) => isWaiting(n) && n.allowReply);
      if (cards.length === 0) return false;
      const card = pick(cards, a);
      const attempt = canvas.actions.act({ id: card.id, seq: card.seq, action: 'reply', replyText: `answer ${counter += 1}`, answering: card.summary });
      attempt.catch(() => {});
      return { answering: card };
    },
    act(a, b) {
      const cards = store.list().filter(isWaiting);
      if (cards.length === 0) return false;
      const card = pick(cards, a);
      const action = pick(['dismiss', 'close_item', 'archive_session', 'close_and_archive'], b);
      // Closing the item as well replaces the card with one about archiving, if that fails.
      if (action === 'dismiss' || action === 'close_and_archive') answered.add(version(card));
      if (action.startsWith('close') && card.itemKey) allowed.items.add(card.itemKey);
      const attempt = canvas.actions.act({ id: card.id, seq: card.seq, action });
      attempt.then(() => { if (action.startsWith('close') && card.itemKey) return itemsChanged(card.itemKey); }).catch(() => {});
      return { answering: card };
    },
    hide(a) {
      const cards = store.list().filter((n) => isRunning(n) && !n.run?.hidden);
      if (cards.length === 0) return false;
      return canvas.actions.act({ id: pick(cards, a).id, action: 'dismiss' });
    },
    type(a) {
      const open = chats.filter((c) => !c.archived);
      if (open.length === 0) return false;
      deliver(pick(open, a), 'something typed');
    },
    steer(a) {
      const busy = working();
      if (busy.length === 0) return false;
      emit(pick(busy, a), 'user.message', { content: 'and this too', delivery: 'steering' });
    },
    stop(a) {
      const busy = working();
      if (busy.length === 0) return false;
      idle(pick(busy, a), { aborted: true });
    },
    archive(a) {
      const open = chats.filter((c) => !c.archived);
      if (open.length === 0) return false;
      pick(open, a).archived = true;
    },
    async closeItem(a) {
      const key = pick(items, a);
      await verbs.done(noggin, { key, by: 'user' });
      await itemsChanged(key);
    },

    // Host
    launchCreates(a, b) {
      const ready = launches.filter((l) => l.resolve && !l.chat && !l.over);
      if (ready.length === 0) return false;
      const launch = pick(ready, a);
      launch.request.state = 'sent';
      launch.chat = createChat(`Execute the skill (${launch.request.marker})`, { slowExtension: b % 3 === 0 });
      launch.request.chat = launch.chat;
      if (b % 2) startNext(launch.chat);
    },
    launchReturns(a) {
      const ready = launches.filter((l) => l.chat && !l.over);
      if (ready.length === 0) return false;
      const launch = pick(ready, a);
      launch.over = true;
      if (!launch.request.orphaned) launch.resolve(launch.chat);
    },
    launchFails(a) {
      const ready = launches.filter((l) => l.resolve && !l.chat && !l.over);
      if (ready.length === 0) return false;
      const launch = pick(ready, a);
      Object.assign(launch, { over: true });
      launch.request.state = launch.request.orphaned ? 'lost' : 'undelivered';
      if (!launch.request.orphaned) launch.reject(new Error('no chat for you'));
    },
    toolDelivers(a) {
      const ready = replies.filter((r) => !r.delivered && !r.over);
      if (ready.length === 0) return false;
      const attempt = pick(ready, a);
      attempt.delivered = true;
      if (attempt.name === 'archive_chat') { attempt.chat.archived = true; return; }
      const card = store.list().find((n) => isRunning(n) && n.run.request === attempt.args.message);
      requests.push({ marker: attempt.args.message, itemKey: card?.itemKey, state: 'sent', chat: attempt.chat });
      deliver(attempt.chat, attempt.args.message);
    },
    toolReturns(a) {
      const ready = replies.filter((r) => r.delivered && !r.over);
      if (ready.length === 0) return false;
      const attempt = pick(ready, a);
      attempt.over = true;
      attempt.resolve({ resultType: 'success' });
    },
    toolFails(a, b) {
      const ready = replies.filter((r) => !r.delivered && !r.over);
      if (ready.length === 0) return false;
      const attempt = pick(ready, a);
      attempt.over = true;
      if (b % 2) attempt.resolve({ resultType: 'failure', error: 'nope' });
      else attempt.reject(new Error('connection lost'));
    },
    // The Host took the message, but whoever sent it never hears so.
    toolBreaks(a) {
      const ready = replies.filter((r) => r.delivered && !r.over && r.name === 'send_message');
      if (ready.length === 0) return false;
      const attempt = pick(ready, a);
      attempt.over = true;
      const request = requests.find((r) => r.marker === attempt.args.message);
      if (request) request.orphaned = true;
      // The user hears it failed, unless the chat is already on it. So the question stays.
      if (!request?.claimed) attempt.answering = null;
      attempt.reject(new Error('connection lost'));
    },
    next(a) {
      const ready = chats.filter((c) => !c.archived && !c.turn && c.queue.length > 0);
      return ready.length === 0 ? false : void startNext(pick(ready, a));
    },
    poll(a, b) {
      const blip = a % 5 === 0 ? lastBlip === null && pick(chats, a) : null;
      lastBlip = blip || null;
      polls.push({ at: Date.now(), view: hostView(blip), by: canvas });
      // Sometimes other things happen before the Host's answer is back.
      if (b % 3 === 0) return;
      if (polls.length === 1) justLooked = !blip;
      return steps.pollReturns();
    },
    pollReturns() {
      const poll = polls.shift();
      if (!poll || poll.by !== canvas) return false;
      return canvas.reconciler.reconcileWithHostChats(poll.view, { polledAt: poll.at });
    },

    // Agent
    say(a) { const busy = working(); if (!busy.length) return false; say(pick(busy, a), `said ${counter += 1}`); },
    async post(a, b) {
      const busy = working().filter((c) => c.tracker);
      if (!busy.length) return false;
      const chat = pick(busy, a);
      const itemKey = b % 4 === 0 ? undefined : (b % 4 === 1 ? pick(items, b >> 2) : chat.turn.request?.itemKey ?? pick(items, b >> 2));
      const replaced = store.list().filter((n) => isWaiting(n) && n.itemKey === itemKey && chatOf(n) === chat);
      replaced.forEach((n) => answered.add(version(n)));
      posted(chat, itemKey);
      await callNotify(chat, { itemKey, summary: `question ${counter += 1}` });
    },
    async declare(a, b) {
      const busy = working().filter((c) => c.tracker);
      if (!busy.length) return false;
      const chat = pick(busy, a);
      const summary = `phase ${counter += 1}`;
      await callNotify(chat, { itemKey: pick(items, b), running: true, summary });
      const other = store.list().find((n) => n.summary === summary && n.run?.request && !isOwn(chat.turn.request ?? {}, n.run.request));
      if (other && isAttributable(chat.turn, chat) && requestOf(other)?.work?.seenBy === chat.tracker) complaint = `progress shows on another request's card (${other.run.request})`;
      // A restarted extension can't tell whose card that was, so it's this work's from now on.
      else if (other && requestOf(other)) requestOf(other).adopted = true;
    },
    async clear(a, b) {
      const busy = working().filter((c) => c.tracker);
      if (!busy.length) return false;
      const chat = pick(busy, a);
      const itemKey = pick(items, b);
      store.list().filter((n) => isWaiting(n) && n.itemKey === itemKey && chatOf(n) === chat).forEach((n) => answered.add(version(n)));
      await callNotify(chat, { itemKey, dismiss: true });
    },
    background(a, b) {
      const busy = working();
      if (!busy.length) return false;
      const chat = pick(busy, a);
      const id = `task-${counter += 1}`;
      const kind = b % 2 ? { shellId: id } : { agentId: id };
      chat.turn.tasks.add(kind);
      if (kind.shellId) emit(chat, 'tool.execution_complete', { result: { structuredContent: kind } });
      else if (chat.tracker) void chat.tracker.handle({ type: 'subagent.started', data: {}, agentId: id });
    },
    // The user moves on while the agent waits for something, all in one chat.
    overlap(a, b) {
      const ready = working().filter((c) => !c.inputNeeded);
      if (!ready.length) return false;
      const chat = pick(ready, a);
      steps.background(working().indexOf(chat), b);
      endTurn(chat);
      chat.queue.unshift({ content: 'something else typed' });
      startNext(chat);
    },
    // Background work finishes. Between turns, that wakes the agent for the request that started it.
    wake(a) {
      const all = chats.filter((c) => !c.archived).flatMap((chat) => chat.works.flatMap((work) => [...work.tasks].map((kind) => ({ chat, work, kind }))));
      if (!all.length) return false;
      const { chat, work, kind } = pick(all, a);
      work.tasks.delete(kind);
      emit(chat, 'system.notification', { kind });
      if (chat.turn) return;
      chat.turn = work;
      emit(chat, 'assistant.turn_start');
    },
    ask(a, b) { const busy = working().filter((c) => !c.inputNeeded); if (!busy.length) return false; Object.assign(pick(busy, a), { inputNeeded: true, statusLags: b % 2 === 0 }); },
    lagEnds(a) { const c = chats.filter((x) => x.statusLags); if (!c.length) return false; pick(c, a).statusLags = false; },
    answer(a) { const c = working().filter((x) => x.inputNeeded); if (!c.length) return false; Object.assign(pick(c, a), { inputNeeded: false, statusLags: false }); },
    noise(a) { const c = chats.filter((x) => x.tracker); if (!c.length) return false; emit(pick(c, a), 'session.error', { errorType: 'notification', message: 'Another extension broke' }); },
    error(a, b) {
      const busy = working();
      if (!busy.length) return false;
      const c = pick(busy, a);
      emit(c, 'session.error', { errorType: 'query', message: 'The model is gone' });
      if (b % 2) { c.turn.failed = true; endTurn(c); } else say(c, `recovered ${counter += 1}`);
    },
    finish(a) { const ready = working().filter((c) => !c.inputNeeded); if (!ready.length) return false; endTurn(pick(ready, a)); },

    // Processes
    resolve(a) { const c = chats.filter((x) => x.tracker && !x.resolved); if (!c.length) return false; return resolveIdentity(pick(c, a)); },
    extensionDies(a) { const c = chats.filter((x) => x.tracker); if (!c.length) return false; pick(c, a).tracker = null; },
    extensionStarts(a, b) { const c = chats.filter((x) => !x.tracker && !x.archived); if (!c.length) return false; const chat = pick(c, a); startTracker(chat); if (b % 2 && chat.turn && chat.works.length === 1 && !chat.turn.said.length) emit(chat, 'user.message', { content: chat.log.at(-1).prompt, delivery: 'idle' }); },
    // VS Code closes: whatever the chat was doing and had queued is lost, with no event.
    chatDies(a) {
      const c = chats.filter((x) => !x.archived);
      if (!c.length) return false;
      const chat = pick(c, a);
      for (const r of requests) if (r.chat === chat && (r.state === 'active' || r.state === 'sent')) r.state = 'lost';
      Object.assign(chat, { tracker: null, works: [], turn: null, queue: [], inputNeeded: false });
    },
    canvasRestarts() { startCanvas(); },
    time(a) { vi.setSystemTime(Date.now() + [50, 1000, 5000, 130_000][a % 4]); },
  };

  // ── The promises ───────────────────────────────────────────────────
  const isOwn = (r, message) => message === r.marker || message.includes(`(${r.marker})`);
  const requestOf = (card) => requests.find((r) => r.marker === card.run?.request);
  const chatOf = (n) => chats.find((c) => n.sessionLink === c.link || n.collaboratorId === `agent:copilot/conv-${c.id}` || n.collaboratorId === `agent:copilot/${c.id}`);
  const inFlight = (r) => ['launching', 'sent', 'active'].includes(r.state) && !r.chat?.archived;
  // Whatever launched it has gone, and the chat hasn't been able to take over: nobody knows.
  const isUnknowable = (r) => r.orphaned && !r.claimed;

  function check(before, after) {
    if (complaint) return complaint;
    const now = new Map(after.map((n) => [n.id, n]));
    for (const n of before) {
      const still = now.get(n.id);
      if (isWaiting(n) && (!still || version(still) !== version(n))) {
        const ok = answered.has(version(n)) || chatOf(n)?.archived || (n.itemKey && allowed.items.has(n.itemKey))
          || (n.automatic && after.some((x) => (x.automatic || (isRunning(x) && x.run.phase !== 'starting')) && x.itemKey === n.itemKey && chatOf(x) === chatOf(n)));
        if (!ok) return `an unanswered notification went away: "${n.summary}"`;
      }
      if (isRunning(n) && !still && (n.run?.origin ?? 'item') === 'item') {
        const r = requestOf(n);
        if (!r || r.state === 'undelivered' || r.stopped || chatOf(n)?.archived || r.chat?.archived) continue;
        if (isUnknowable(r)) continue;
        if (r.adopted && !inFlight(r)) continue;
        if (inFlight(r)) return `a card went away while its work was still ${r.state} (${r.marker})`;
        const waiting = after.some((x) => isWaiting(x) && x.itemKey === n.itemKey && x.collaboratorId === n.collaboratorId && (x.ended || x.updatedAt > n.createdAt));
        // The user is already closing this chat.
        if (replies.some((x) => x.name === 'archive_chat' && x.chat === r.chat && !x.over)) continue;
        // The chat has another request on this item to get to, which will end in something.
        if (requests.some((x) => x !== r && x.chat === r.chat && x.itemKey === r.itemKey && inFlight(x))) continue;
        if (after.some((x) => isRunning(x) && x.itemKey === n.itemKey && chatOf(x) === r.chat)) continue;
        if (!r.posted && !waiting) return `work vanished without a word (${r.marker}, ${r.state})`;
      }
    }
    for (const { ended: n } of after) {
      if (!n || before.some((x) => x.ended?.id === n.id)) continue;
      const r = requestOf(n);
      if (r && isUnknowable(r)) continue;
      if (r && inFlight(r)) return `a card says "${n.summary}" while the work is still ${r.state} (${r.marker})`;
      if (r?.state === 'undelivered') return `a failure the user was already told about came back as a card (${r.marker})`;
      if (r?.stopped && r.stopKnown) return `work the user stopped came back as "${n.summary}"`;
      const { work } = r ?? {};
      // The chat's own extension saw all of it, so it knows its last words. Otherwise
      // they come from the log, which can't say which request a wake-up was for.
      const sawItAll = work?.seenBy && work.seenBy === r.chat.tracker;
      const last = work?.said.at(-1);
      if (work && !r.adopted && !work.failed && r.state === 'done' && (sawItAll ? n.body !== last : n.body !== undefined && !r.chat.log.some((entry) => isOwn(r, entry.prompt) && entry.reply === n.body) && !work.said.includes(n.body))) {
        return `the card repeats something else: "${n.body}", not "${last}" (${r.marker})`;
      }
      // A single request, in a chat that has taken it on, has an answer that can always be found.
      if (work && r.claimed && r.state === 'done' && !work.failed && last !== undefined && n.body === undefined && r.chat.log.length === 1) return `the card lost what the chat said: "${last}" (${r.marker})`;
      if (r?.posted && r.postedKnown) return `"${n.summary}" after the chat had posted (${r.marker})`;
    }
    for (const r of requests) {
      const card = after.find((n) => isRunning(n) && n.run?.request === r.marker);
      if (card && card.run.phase !== 'starting') r.claimed = true;
      if (r.state !== 'active' || r.chat.archived || isUnknowable(r)) continue;
      if (!card) return `working, but nothing shows it (${r.marker})`;
      if (r.work.seenBy && r.work.seenBy === r.chat.tracker && card.run.phase === 'starting') return `working, but still shown as starting (${r.marker})`;
    }
    if (justIdle) {
      const stale = after.find((n) => isRunning(n) && n.run?.phase !== 'starting' && chatOf(n) === justIdle);
      if (stale) return `the chat has stopped, but still looks busy: ${JSON.stringify(stale.run)}`;
    }
    if (justLooked) {
      for (const c of chats.filter((x) => !x.archived)) {
        const isBlocked = statusOf(c).includes('inputNeeded');
        const wrong = after.find((n) => isRunning(n) && n.sessionLink === c.link && n.run.phase !== 'starting' && c.works.length > 0 && (n.run.phase === 'blocked') !== isBlocked);
        if (wrong) return isBlocked ? 'the chat is waiting for the user, but nothing says so' : 'still says the chat is waiting for the user';
      }
    }
    // A chat that has posted as itself knows who it is, so its cards belong together.
    const whose = (c) => { const chat = requestOf(c)?.chat; return chat?.resolved && chat.tracker && c.run?.phase !== 'starting' ? chat.identity().collaboratorId : c.collaboratorId; };
    const keys = toStatusCards(after).map((c) => `${whose(c)}|${c.itemKey}`);
    if (new Set(keys).size !== keys.length) return `two cards for one chat on one item: ${keys}`;
    return null;
  }

  async function run(name, a, b) {
    vi.setSystemTime(Date.now() + 1);
    justIdle = null;
    justLooked = false;
    const before = store.list();
    const result = steps[name](a, b);
    if (result === false) return SKIPPED;
    const note = result && typeof result.then !== 'function' ? result : null;
    if (note?.answering) {
      const { answering } = note;
      const attemptIndex = replies.length;
      await settled();
      const attempt = replies[attemptIndex];
      if (attempt) attempt.answering = version(answering);
    }
    if (result && typeof result.then === 'function') await result;
    for (const r of replies) if (r.delivered && r.answering) answered.add(r.answering);
    await settled();
    return check(before, store.list());
  }

  async function quiesce() {
    const problems = [];
    const step = async (...args) => { const p = await run(...args); if (p && p !== SKIPPED) problems.push(p); };
    // Everything in flight completes; the agent just stops, posting nothing.
    for (let i = 0; i < 40 && problems.length === 0; i += 1) {
      await step('toolDelivers', 0, 0); await step('toolReturns', 0, 0); await step('launchCreates', 0, 1); await step('launchReturns', 0, 0);
      await step('resolve', 0, 0); await step('answer', 0, 0); await step('lagEnds', 0, 0); await step('wake', 0, 0); await step('next', 0, 0); await step('finish', 0, 0);
    }
    for (let i = 0; i < 40 && problems.length === 0; i += 1) {
      await step('time', i < 6 ? 3 : 2, 0);
      polls.length = 0;
      await step('poll', 0, 1);
    }
    if (problems.length) return problems[0];
    const running = store.list().filter(isRunning);
    if (running.length) return `still looks busy after everything stopped: ${JSON.stringify(running.map((n) => ({ summary: n.summary, run: n.run, who: n.collaboratorId })))}`;
    for (const r of replies) {
      if (!r.delivered || !r.answering) continue;
      if (store.list().some((n) => version(n) === r.answering)) return `an answered notification is still up: ${r.answering}`;
    }
    return null;
  }

  return { run, quiesce, names: Object.keys(steps), dispose: () => noggin.dispose() };
}

// Commoner things more often, so runs get somewhere before they fall apart.
const WEIGHTS = {
  launch: 5, launchCreates: 6, launchReturns: 5, reply: 6, toolDelivers: 6, toolReturns: 6, next: 8, finish: 7, post: 5, poll: 6, pollReturns: 6, time: 5, say: 4, resolve: 3, overlap: 3, wake: 4, ask: 3,
};

/** Plays `sequence`, or makes one up with `next` as it goes. */
async function play(sequence, next) {
  vi.setSystemTime(1_800_000_000_000);
  const world = await createWorld();
  const played = [];
  try {
    const bag = world.names.flatMap((name) => Array(WEIGHTS[name] ?? 2).fill(name));
    for (let i = 0; next ? played.length < STEPS && i < STEPS * 20 : i < sequence.length; i += 1) {
      const step = next ? [bag[next() % bag.length], next() % 97, next() % 89] : sequence[i];
      const problem = await world.run(...step);
      if (problem === SKIPPED) continue;
      played.push(step);
      if (problem) return { problem, played };
    }
    const problem = await world.quiesce();
    return problem ? { problem, played } : null;
  } finally {
    await world.dispose();
  }
}

const kindOf = (failure) => failure?.problem.replace(/\(.*\)|".*"|:[\s\S]*$/g, '').trim();

async function shrink(failure) {
  let best = failure;
  for (let size = Math.ceil(best.played.length / 2); size >= 1; size = size === 1 ? 0 : Math.ceil(size / 2)) {
    for (let i = 0; i + size <= best.played.length;) {
      const again = await play([...best.played.slice(0, i), ...best.played.slice(i + size)]);
      if (kindOf(again) === kindOf(failure)) best = again;
      else i += size;
    }
  }
  return best;
}

beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }));
afterEach(() => vi.useRealTimers());

it(`keeps its promises through ${RUNS} random sequences`, async () => {
  const failures = new Map();
  for (let seed = FIRST_SEED; seed < FIRST_SEED + RUNS; seed += 1) {
    const failure = await play(null, random(seed));
    if (!failure) continue;
    const seen = failures.get(kindOf(failure));
    if (seen) { seen.count += 1; continue; }
    const small = await shrink(failure);
    failures.set(kindOf(failure), { count: 1, seed, problem: small.problem, steps: small.played.map((s) => s.join(' ')) });
  }
  expect([...failures.values()]).toEqual([]);
}, 60_000 + RUNS * 200);
