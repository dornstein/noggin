// Test helper: build a fully-mocked NogginActions object so
// component tests can assert on individual action calls without
// having to construct a real noggin or wire vi.fn() bindings for
// every method by hand.

import { vi, type Mock } from 'vitest';
import type { NogginActions } from '../../actions';
import type { Noggin } from '@noggin/engine';

type MockedActions = {
  [K in Exclude<keyof NogginActions, 'noggin' | 'copiedReference'>]: Mock;
} & { noggin: Noggin };

/**
 * Stub noggin satisfying just enough of the `Noggin` interface for
 * the read paths that `buildTreeMenuEntries` exercises when a row's
 * Radix ContextMenu mounts (`findByKey`, `pathOf`, `items`).
 * Returns empty / null for everything; menu builds fall through to
 * the "item not found" branch and return [].
 */
function stubNoggin(): Noggin {
  return {
    items: [],
    onDidChange: () => ({ dispose: () => {} }),
    findByKey: () => null,
    pathOf: () => null,
    tryResolvePath: () => null,
    childrenOf: () => [],
  } as unknown as Noggin;
}

export function mockActions(
  overrides: Partial<NogginActions> = {},
): NogginActions & MockedActions {
  let copiedKey: string | null = null;
  const base = {
    noggin: stubNoggin(),
    copiedReference: { get: () => copiedKey, set: (k: string | null) => { copiedKey = k; } },
    rename:           vi.fn().mockResolvedValue({ key: 'k', title: '' }),
    setDescription:   vi.fn().mockResolvedValue({ key: 'k', description: '' }),
    toggleDone:       vi.fn().mockResolvedValue({ key: 'k', nowDone: false }),
    markDone:         vi.fn().mockResolvedValue({ key: 'k', nowDone: true }),
    setStatus:        vi.fn().mockResolvedValue({ key: 'k', status: 'in_progress' }),
    setPaused:        vi.fn().mockResolvedValue({ key: 'k', paused: true }),
    setArchived:      vi.fn().mockResolvedValue({ key: 'k', archived: true }),
    addPrerequisite:  vi.fn().mockResolvedValue({ key: 'k', prerequisiteKey: 'p' }),
    removePrerequisite: vi.fn().mockResolvedValue({ key: 'k', prerequisiteKey: 'p' }),
    addAttachment:    vi.fn().mockResolvedValue({ key: 'k', targets: [] }),
    addAttachments:   vi.fn().mockResolvedValue({ key: 'k', targets: [] }),
    removeAttachment: vi.fn().mockResolvedValue({ key: 'k', targets: [] }),
    delete:           vi.fn().mockResolvedValue({ deletedKey: 'k', fallbackFocusKey: null }),
    appendNote:       vi.fn().mockResolvedValue({ key: 'k' }),
    addSiblingAfter:  vi.fn().mockResolvedValue({ newKey: null }),
    addSiblingBefore: vi.fn().mockResolvedValue({ newKey: null }),
    addChild:         vi.fn().mockResolvedValue({ newKey: null }),
    addFirstSibling:  vi.fn().mockResolvedValue({ newKey: null }),
    addLastSibling:   vi.fn().mockResolvedValue({ newKey: null }),
    quickAdd:         vi.fn().mockResolvedValue({ newKey: null }),
    moveUp:           vi.fn().mockResolvedValue({ movedKey: null }),
    moveDown:         vi.fn().mockResolvedValue({ movedKey: null }),
    moveToFirst:      vi.fn().mockResolvedValue({ movedKey: null }),
    moveToLast:       vi.fn().mockResolvedValue({ movedKey: null }),
    demote:           vi.fn().mockResolvedValue({ movedKey: null }),
    promote:          vi.fn().mockResolvedValue({ movedKey: null }),
    move:             vi.fn().mockResolvedValue({ movedKey: null }),
    link:             vi.fn().mockResolvedValue({ linkKey: null }),
  } as unknown as NogginActions & MockedActions;
  return Object.assign(base, overrides) as NogginActions & MockedActions;
}
