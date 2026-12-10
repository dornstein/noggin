import { describe, it, expect, vi } from 'vitest';
import {
  createNogginStackStore,
  displayLocationLabel,
  fileUriToFsPath,
  isUriInWorkspace,
  relativePathInWorkspace,
  rewriteGithubBlobUrl,
  slugifyNogginFilename,
  touchRecentUri,
} from '../nogginStackStore';

describe('createNogginStackStore', () => {
  it('opens new panes at the top, preserves position on re-open, and respects autoCollapse', () => {
    const saved: Array<readonly string[]> = [];
    const store = createNogginStackStore({
      initial: { panes: [{ uri: 'file:///C:/repos/noggin/.noggin.yaml', expanded: true, weight: 1 }] },
      onStateChange: (snap) => saved.push(snap.panes.map((p) => p.uri)),
    });

    store.open('file:///C:/Users/me/.noggin.yaml', { autoCollapse: true });
    expect(store.panes.map((p) => [p.uri, p.expanded])).toEqual([
      ['file:///C:/Users/me/.noggin.yaml', true],
      ['file:///C:/repos/noggin/.noggin.yaml', false],
    ]);

    // Re-opening an already-open pane expands it IN PLACE without moving it to the top.
    store.open('file:///c:/repos/noggin/.noggin.yaml', { autoCollapse: false });
    expect(store.panes.map((p) => [p.uri, p.expanded])).toEqual([
      ['file:///C:/Users/me/.noggin.yaml', true],
      ['file:///C:/repos/noggin/.noggin.yaml', true],
    ]);
    expect(store.focusedUri).toBe('file:///C:/repos/noggin/.noggin.yaml');
    expect(saved.length).toBe(2);
  });

  it('closes a pane with one-step undo restoring original index and weight', () => {
    const store = createNogginStackStore({
      initial: {
        panes: [
          { uri: 'file:///a.yaml', expanded: true, weight: 1 },
          { uri: 'file:///b.yaml', expanded: true, weight: 1.75 },
          { uri: 'file:///c.yaml', expanded: false, weight: 1 },
        ],
      },
    });

    store.close('file:///b.yaml');
    expect(store.panes.map((p) => p.uri)).toEqual(['file:///a.yaml', 'file:///c.yaml']);
    expect(store.lastClosed?.uri).toBe('file:///b.yaml');

    expect(store.undoClose()).toBe('file:///b.yaml');
    expect(store.panes.map((p) => [p.uri, p.weight])).toEqual([
      ['file:///a.yaml', 1],
      ['file:///b.yaml', 1.75],
      ['file:///c.yaml', 1],
    ]);
    expect(store.lastClosed).toBeNull();
  });

  it('moves panes, adjusts splitter weights, resets weights, and closes others', () => {
    const onChange = vi.fn();
    const store = createNogginStackStore({
      initial: {
        panes: [
          { uri: 'file:///a.yaml', expanded: true, weight: 1 },
          { uri: 'file:///b.yaml', expanded: true, weight: 1 },
          { uri: 'file:///c.yaml', expanded: false, weight: 1 },
        ],
      },
    });
    const sub = store.onDidChange(onChange);
    store.move('file:///b.yaml', -1);
    expect(store.panes.map((p) => p.uri)).toEqual(['file:///b.yaml', 'file:///a.yaml', 'file:///c.yaml']);

    store.setWeights('file:///b.yaml', 'file:///a.yaml', 1.4, 0.6);
    expect(store.panes[0]!.weight).toBe(1.4);
    expect(store.panes[1]!.weight).toBe(0.6);

    store.resetWeights('file:///b.yaml', 'file:///a.yaml');
    expect(store.panes[0]!.weight).toBe(1);
    expect(store.panes[1]!.weight).toBe(1);

    store.closeOthers('file:///c.yaml');
    expect(store.panes).toEqual([{ uri: 'file:///c.yaml', expanded: true, weight: 1 }]);
    expect(onChange).toHaveBeenCalled();
    sub.dispose();
  });
});

describe('workspace & URI helpers', () => {
  it('checks workspace containment with path-boundary and Windows case-insensitivity', () => {
    const ws = 'C:\\repos\\noggin';
    expect(isUriInWorkspace('file:///c:/repos/noggin/.noggin.yaml', ws)).toBe(true);
    expect(relativePathInWorkspace('file:///C:/repos/noggin/packages/auth/.noggin.yaml', ws))
      .toBe('.\\packages\\auth\\.noggin.yaml');
    // Sibling prefix `noggin-extra` must NOT match `noggin`.
    expect(isUriInWorkspace('file:///C:/repos/noggin-extra/.noggin.yaml', ws)).toBe(false);
    expect(isUriInWorkspace('https://example.com/noggin.yaml', ws)).toBe(false);

    // POSIX paths stay case-sensitive with `/` separators.
    expect(relativePathInWorkspace('file:///home/me/proj/sub/.noggin.yaml', '/home/me/proj'))
      .toBe('./sub/.noggin.yaml');
    expect(isUriInWorkspace('file:///home/me/proj-2/.noggin.yaml', '/home/me/proj')).toBe(false);
  });

  it('rewrites GitHub blob URLs to raw.githubusercontent.com', () => {
    expect(rewriteGithubBlobUrl('https://github.com/dornstein/noggin/blob/main/examples/sample.yaml')).toEqual({
      resolved: 'https://raw.githubusercontent.com/dornstein/noggin/main/examples/sample.yaml',
      rewritten: true,
    });
    expect(rewriteGithubBlobUrl('https://raw.githubusercontent.com/dornstein/noggin/main/sample.yaml')).toEqual({
      resolved: 'https://raw.githubusercontent.com/dornstein/noggin/main/sample.yaml',
      rewritten: false,
    });
  });

  it('deduplicates and caps shared recents, formats paths, and slugifies filenames', () => {
    expect(touchRecentUri(['file:///C:/a.yaml', 'file:///C:/b.yaml'], 'file:///c:/b.yaml', 2)).toEqual([
      'file:///c:/b.yaml',
      'file:///C:/a.yaml',
    ]);
    expect(fileUriToFsPath('file:///C:/repos/My%20App/.noggin.yaml')).toBe('C:\\repos\\My App\\.noggin.yaml');
    expect(displayLocationLabel('https://example.com/a.yaml')).toBe('https://example.com/a.yaml');
    expect(slugifyNogginFilename('Auth Broker Rollout!')).toBe('auth-broker-rollout.noggin.yaml');
    expect(slugifyNogginFilename('   ')).toBe('.noggin.yaml');
  });
});
