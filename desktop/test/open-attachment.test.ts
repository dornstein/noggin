import { describe, it, expect, vi, beforeEach } from 'vitest';
import path from 'node:path';

const { openExternal, openPath, showItemInFolder, existsSync } = vi.hoisted(() => ({
  openExternal: vi.fn(),
  openPath: vi.fn(),
  showItemInFolder: vi.fn(),
  existsSync: vi.fn(),
}));

vi.mock('electron', () => ({ shell: { openExternal, openPath, showItemInFolder } }));
vi.mock('node:fs', async (original) => ({ ...await original<typeof import('node:fs')>(), existsSync }));

import { openAttachment } from '../src/main/open-attachment';

beforeEach(() => {
  vi.resetAllMocks();
  existsSync.mockReturnValue(true);
  openPath.mockResolvedValue('');
});

describe('openAttachment', () => {
  it('opens web addresses and no other kind of link', async () => {
    await openAttachment('https://example.com');
    expect(openExternal).toHaveBeenCalledWith('https://example.com');

    await expect(openAttachment('mailto:user@example.com')).rejects.toThrow(/mailto:/);
    expect(openExternal).toHaveBeenCalledTimes(1);
  });

  it('opens a file in its own app, and says why when it can\'t', async () => {
    const doc = path.resolve('docs/spec.md');
    await openAttachment(doc);
    expect(openPath).toHaveBeenCalledWith(doc);

    openPath.mockResolvedValue('No app is set up for it');
    await expect(openAttachment(doc)).rejects.toThrow(/No app is set up for it/);

    existsSync.mockReturnValue(false);
    await expect(openAttachment(doc)).rejects.toThrow(/File not found/);
  });

  it('shows a script in its folder instead of running it', async () => {
    const script = path.resolve('scripts/deploy.ps1');
    await openAttachment(script);
    expect(showItemInFolder).toHaveBeenCalledWith(script);
    expect(openPath).not.toHaveBeenCalled();
  });
});
