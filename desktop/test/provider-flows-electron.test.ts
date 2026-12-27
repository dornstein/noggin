// Electron provider-flow tests (tier 1 · logic).
//
// pickToOpen / create must return a *canonical location* the engine's
// `noggin.open` can resolve — i.e. a `file://` URL with a scheme, not a
// bare OS path. (Returning a raw path was a latent contract bug.)

import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const { showOpenDialog, showSaveDialog } = vi.hoisted(() => ({
  showOpenDialog: vi.fn(),
  showSaveDialog: vi.fn(),
}));
vi.mock('electron', () => ({ dialog: { showOpenDialog, showSaveDialog } }));

import { openFileNoggin } from '@noggin/engine/providers/file';

import { createElectronProviderFlows } from '../src/main/provider-flows-electron';

// The impl only uses `window` as the dialog anchor; a stub is fine.
const flows = createElectronProviderFlows({} as never);
const OPEN_PATH = path.resolve('open-me.yaml');
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-flows-'));
const NEW_PATH = path.join(DIR, 'brand-new.yaml');
const read = (file: string) => fs.readFileSync(file, 'utf8');

beforeEach(() => {
  showOpenDialog.mockReset();
  showSaveDialog.mockReset();
  fs.rmSync(DIR, { recursive: true, force: true });
  fs.mkdirSync(DIR);
});

afterAll(() => fs.rmSync(DIR, { recursive: true, force: true }));

describe('electron provider flows', () => {
  it('pickToOpen returns a file:// URL, not a raw path', async () => {
    showOpenDialog.mockResolvedValue({ canceled: false, filePaths: [OPEN_PATH] });
    const loc = await flows.pickToOpen!('file://');
    expect(loc).toBe(pathToFileURL(OPEN_PATH).href);
    expect(loc!.startsWith('file://')).toBe(true);
    expect(loc).not.toBe(OPEN_PATH); // the bug: used to return the bare path
  });

  it('pickToOpen returns null when cancelled', async () => {
    showOpenDialog.mockResolvedValue({ canceled: true, filePaths: [] });
    expect(await flows.pickToOpen!('file://')).toBeNull();
  });

  it('create seeds an empty noggin and returns a file:// URL', async () => {
    showSaveDialog.mockResolvedValue({ canceled: false, filePath: NEW_PATH });
    const loc = await flows.create!('file://');
    expect(read(NEW_PATH)).toContain('schemaVersion');
    expect(loc).toBe(pathToFileURL(NEW_PATH).href);
  });

  it('create does not overwrite an existing file', async () => {
    showSaveDialog.mockResolvedValue({ canceled: false, filePath: NEW_PATH });
    fs.writeFileSync(NEW_PATH, 'already here');
    await flows.create!('file://');
    expect(read(NEW_PATH)).toBe('already here');
  });

  it('create writes optional title hint and honors defaultFilename', async () => {
    showSaveDialog.mockResolvedValue({ canceled: false, filePath: NEW_PATH });
    const loc = await flows.create!('file://', { title: 'My Plan', defaultFilename: 'my-plan.noggin.yaml' });
    expect(showSaveDialog).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ defaultPath: 'my-plan.noggin.yaml' }));
    expect(read(NEW_PATH)).toContain('title: My Plan');
    expect(loc).toBe(pathToFileURL(NEW_PATH).href);
  });

  it('create recreates an exactUri missing file without showing a dialog', async () => {
    const exactUri = pathToFileURL(NEW_PATH).href;
    const loc = await flows.create!('file://', { exactUri });
    expect(showSaveDialog).not.toHaveBeenCalled();
    expect(read(NEW_PATH)).toContain('schemaVersion');
    expect(loc).toBe(exactUri);
  });

  it('create with copyFromUri replaces the chosen file with everything in that noggin', async () => {
    const original = path.join(DIR, 'original.yaml');
    const src = await openFileNoggin(original);
    await src.setTitle({ title: 'Original', by: 'user' });
    await src.add({ title: 'one', by: 'user' });
    await src.dispose();
    fs.writeFileSync(NEW_PATH, 'something else');
    showSaveDialog.mockResolvedValue({ canceled: false, filePath: NEW_PATH });
    await flows.create!('file://', { copyFromUri: pathToFileURL(original).href });
    const copy = await openFileNoggin(NEW_PATH);
    expect(copy.title).toBe('Original');
    expect(copy.items.map((it) => 'title' in it && it.title)).toEqual(['one']);
    expect(copy.collaborators.map((c) => c.id)).toEqual(['user']);
    await copy.dispose();
  });

  it('ignores non-file schemes', async () => {
    expect(await flows.pickToOpen!('memory://')).toBeNull();
    expect(await flows.create!('memory://')).toBeNull();
  });
});
