// Open what an attachment points at: a web address in the browser, a file
// in its own app. A script or program is shown in its folder, never run.

import { existsSync } from 'node:fs';
import path from 'node:path';
import { shell } from 'electron';
import { resolveAttachmentTarget } from '@noggin/engine/providers/file';

const REVEAL_ONLY_EXTENSIONS = new Set([
  '.exe', '.bat', '.cmd', '.com', '.msi', '.ps1', '.vbs', '.vbe',
  '.jse', '.wsf', '.wsh', '.scr', '.pif', '.cpl', '.sh', '.command', '.app',
]);

export async function openAttachment(target: string, noggin?: string): Promise<void> {
  const resolved = resolveAttachmentTarget(target, noggin);
  if (resolved.kind === 'url') {
    if (!/^https?:\/\//i.test(resolved.url)) throw new Error(`Can't open this kind of link: ${resolved.url}`);
    await shell.openExternal(resolved.url);
    return;
  }
  if (!existsSync(resolved.path)) throw new Error(`File not found: ${resolved.path}`);
  if (REVEAL_ONLY_EXTENSIONS.has(path.extname(resolved.path).toLowerCase())) {
    shell.showItemInFolder(resolved.path);
    return;
  }
  const problem = await shell.openPath(resolved.path);
  if (problem) throw new Error(`Couldn't open ${resolved.path}: ${problem}`);
}
