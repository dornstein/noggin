import * as fs from 'node:fs';
import * as path from 'node:path';
import * as os from 'node:os';
import * as vscode from 'vscode';
import { isLink, STATE_MARKS, type Entry, type Item } from '../skills/noggin/noggin-api.mjs';
import { NogginHandle } from './noggin.js';
import { NogginSession } from './session.js';
import { pickVscodeTodoLocation } from './vscode-todo-picker.js';

interface CommandContext {
  handle: NogginHandle;
  session: NogginSession;
  output: vscode.OutputChannel;
}

type VerbResult = unknown;

/** Command-palette changes are the user's. */
const USER = 'user';

export function registerCommands(
  context: vscode.ExtensionContext,
  ctx: CommandContext,
): void {
  const { handle, session, output } = ctx;

  async function runVerb(
    verb: string,
    op: () => Promise<VerbResult> | VerbResult,
    announce?: string,
  ): Promise<void> {
    if (!handle.isOpen) {
      vscode.window.showWarningMessage('Noggin: no noggin is open. Use "Noggin: Open" or "Noggin: New" first.');
      return;
    }
    try {
      const result = await op();
      if (announce) {
        const title = result && typeof result === 'object' && 'title' in result ? String((result as { title: unknown }).title ?? '') : '';
        const text = title ? `${announce}: ${title}` : announce;
        vscode.window.setStatusBarMessage(`Noggin — ${text}`, 3000);
      }
      output.appendLine(`[${new Date().toISOString()}] noggin ${verb}`);
      if (result) output.appendLine(formatResult(result));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      vscode.window.showErrorMessage(`Noggin: ${msg}`);
      output.appendLine(`[${new Date().toISOString()}] ERROR: ${msg}`);
    }
  }

  /** The item a command acts on: the one passed in (tree gesture), else
   *  one the user picks. Resolves links to the item they point at. */
  async function pickTarget(arg: Entry | undefined, title: string): Promise<{ entry: Entry; item: Item; path: string } | undefined> {
    if (!handle.isOpen) {
      vscode.window.showWarningMessage('Noggin: no noggin is open. Use "Noggin: Open" or "Noggin: New" first.');
      return undefined;
    }
    let entry: Entry | null;
    if (arg && typeof arg === 'object' && arg.key) {
      entry = handle.findByKey(arg.key) ?? arg;
    } else {
      const picked = await pickItem(handle, title);
      if (!picked) return undefined;
      entry = handle.tryResolvePath(picked);
    }
    const path = handle.pathOf(entry);
    const item = handle.itemOf(entry);
    if (!entry || !path || !item) {
      vscode.window.showErrorMessage('Noggin: could not resolve the target item.');
      return undefined;
    }
    return { entry, item, path };
  }

  // ── File management ────────────────────────────────────────────────────

  context.subscriptions.push(
    vscode.commands.registerCommand('noggin.new', async () => {
      const folders = vscode.workspace.workspaceFolders;
      const defaultDir = folders && folders.length ? folders[0].uri.fsPath : os.homedir();
      const defaultUri = vscode.Uri.file(path.join(defaultDir, '.noggin.yaml'));
      const target = await vscode.window.showSaveDialog({
        title: 'New Noggin',
        defaultUri,
        filters: { 'Noggin (YAML)': ['yaml', 'yml'] },
        saveLabel: 'Create',
      });
      if (!target) return;
      try {
        if (fs.existsSync(target.fsPath)) {
          const choice = await vscode.window.showWarningMessage(
            `A file already exists at ${target.fsPath}. Open it instead of creating a new one?`,
            { modal: true },
            'Open',
          );
          if (choice !== 'Open') return;
          await session.open(target.fsPath);
        } else {
          await session.create(target.fsPath);
        }
      } catch (err) {
        vscode.window.showErrorMessage(`Noggin: could not create ${target.fsPath}: ${(err as Error).message}`);
      }
    }),

    vscode.commands.registerCommand('noggin.openFile', async () => {
      const folders = vscode.workspace.workspaceFolders;
      const defaultUri = folders && folders.length
        ? vscode.Uri.file(folders[0].uri.fsPath)
        : vscode.Uri.file(os.homedir());
      const picked = await vscode.window.showOpenDialog({
        title: 'Open Noggin',
        defaultUri,
        canSelectMany: false,
        canSelectFiles: true,
        canSelectFolders: false,
        filters: { 'Noggin (YAML)': ['yaml', 'yml'], 'All files': ['*'] },
        openLabel: 'Open',
      });
      if (!picked || picked.length === 0) return;
      await session.open(picked[0].fsPath);
    }),

    vscode.commands.registerCommand('noggin.openWorkspaceNoggin', async () => {
      const target = NogginSession.workspaceNogginPath();
      if (!target) {
        vscode.window.showWarningMessage('Noggin: no workspace folder is open.');
        return;
      }
      try {
        await session.create(target);
      } catch (err) {
        vscode.window.showErrorMessage(`Noggin: could not open workspace noggin: ${(err as Error).message}`);
      }
    }),

    vscode.commands.registerCommand('noggin.openCopilotTodo', async () => {
      const uri = await pickVscodeTodoLocation(context);
      if (!uri) return;
      try {
        await session.open(uri);
      } catch (err) {
        vscode.window.showErrorMessage(`Noggin: could not open Copilot todo list: ${(err as Error).message}`);
      }
    }),

    vscode.commands.registerCommand('noggin.close', async () => {
      await session.close();
    }),
  );

  // ── Tree show ──────────────────────────────────────────────────────────

  context.subscriptions.push(
    vscode.commands.registerCommand('noggin.show', async () => {
      if (!handle.isOpen) {
        vscode.window.showWarningMessage('Noggin: no noggin is open.');
        return;
      }
      try {
        const result = await handle.show({ withNotes: true });
        output.clear();
        output.appendLine(formatResult(result));
        output.show(true);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        vscode.window.showErrorMessage(`Noggin: ${msg}`);
      }
    }),
  );

  // ── Mutations ──────────────────────────────────────────────────────────

  context.subscriptions.push(
    vscode.commands.registerCommand('noggin.add', async () => {
      const title = await vscode.window.showInputBox({
        title: 'Noggin: add',
        prompt: 'Title for the new item (added at the end of the top level)',
      });
      if (!title) return;
      runVerb('add', () => handle.add({ title, by: USER }), 'added');
    }),

    vscode.commands.registerCommand('noggin.done', async (arg?: Entry) => {
      try {
        const picked = await pickTarget(arg, 'Mark which item done?');
        if (!picked) return;
        const { item: target, path: targetPath } = picked;

        const waitingOn = (target.after ?? [])
          .map((k) => handle.itemOf(handle.findByKey(k)))
          .filter((p): p is Item => !!p && p.status !== 'done');
        if (waitingOn.length > 0) {
          const choice = await vscode.window.showWarningMessage(
            `"${target.title}" is waiting on ${waitingOn.length} open prerequisite${waitingOn.length === 1 ? '' : 's'}. Mark it done anyway?`,
            { modal: true, detail: waitingOn.map((p) => `${handle.pathOf(p)} ${p.title}`).join('\n') },
            'Mark Done Anyway',
          );
          if (choice !== 'Mark Done Anyway') return;
          runVerb('done (force)', () => handle.edit({ path: targetPath, status: 'done', force: true, by: USER }), 'done');
          return;
        }

        const openCount = handle.countOpenDescendants(target);
        if (openCount > 0) {
          const label = `"${target.title}"`;
          const choice = await vscode.window.showWarningMessage(
            `Close ${label} and its ${openCount} open descendant${openCount === 1 ? '' : 's'}?`,
            {
              modal: true,
              detail: `Marking ${label} done requires every open item underneath it to be marked done too. This cannot be undone in one step.`,
            },
            'Close All',
          );
          if (choice !== 'Close All') return;
          // `edit --status done --close-all` closes leaves first, then the target,
          // all in one atomic store write.
          runVerb('done (recursive)', () =>
            handle.edit({ path: targetPath, status: 'done', closeAll: true, by: USER }), 'done');
          return;
        }

        runVerb('done', () => handle.edit({ path: targetPath, status: 'done', by: USER }), 'done');
      } catch (err) {
        vscode.window.showErrorMessage(`Noggin: ${(err as Error).message}`);
      }
    }),

    vscode.commands.registerCommand('noggin.reopen', async (arg?: Entry) => {
      const picked = await pickTarget(arg, 'Reopen which item?');
      if (!picked) return;
      runVerb('edit', () => handle.edit({ path: picked.path, status: 'pending', by: USER }), 'reopened');
    }),

    /**
     * UI gesture for the state-toggle icons (tree row + details header).
     * Open → invoke noggin.done (handles the cascade confirm for parents with
     * open descendants); Done → invoke noggin.reopen.
     */
    vscode.commands.registerCommand('noggin.toggleDone', async (arg?: Entry) => {
      const picked = await pickTarget(arg, 'Toggle which item?');
      if (!picked) return;
      const next = picked.item.status === 'done' ? 'noggin.reopen' : 'noggin.done';
      await vscode.commands.executeCommand(next, picked.entry);
    }),

    vscode.commands.registerCommand('noggin.note', async (arg?: Entry) => {
      const picked = await pickTarget(arg, 'Add a note to which item?');
      if (!picked) return;
      const text = await vscode.window.showInputBox({
        title: `Noggin: note on "${picked.item.title}"`,
        prompt: 'Note text (will be timestamped)',
      });
      if (!text) return;
      runVerb('note', () => handle.note({ path: picked.path, text, by: USER }), 'note appended');
    }),

    vscode.commands.registerCommand('noggin.retitle', async (arg?: Entry) => {
      const picked = await pickTarget(arg, 'Retitle which item?');
      if (!picked) return;
      const newTitle = await vscode.window.showInputBox({
        title: `Noggin: retitle "${picked.item.title}"`,
        prompt: 'New title',
        value: picked.item.title,
      });
      if (!newTitle) return;
      runVerb('edit', () => handle.edit({ path: picked.path, title: newTitle, by: USER }), 'retitled');
    }),

    vscode.commands.registerCommand('noggin.delete', async (arg?: Entry) => {
      const picked = await pickTarget(arg, 'Delete which item?');
      if (!picked) return;
      const { entry, item, path: p } = picked;
      const label = `"${item.title}"`;
      if (isLink(entry)) {
        const choice = await vscode.window.showWarningMessage(
          `Remove this link to ${label}?`,
          { modal: true, detail: `Only this link is removed; ${label} itself stays.` },
          'Remove Link',
        );
        if (choice !== 'Remove Link') return;
        runVerb('delete', () => handle.delete({ path: p, by: USER }), 'link removed');
        return;
      }
      const descendants = handle.countDescendants(item);
      const detail = descendants > 0
        ? `${label} has ${descendants} descendant${descendants === 1 ? '' : 's'}. Deleting will remove the whole subtree.`
        : `${label} will be removed.`;
      const choice = await vscode.window.showWarningMessage(
        `Delete ${label}?`,
        { modal: true, detail },
        'Delete',
      );
      if (choice !== 'Delete') return;
      runVerb('delete', () => handle.delete({ path: p, recursive: descendants > 0, by: USER }), 'deleted');
    }),
  );
}

async function pickItem(handle: NogginHandle, title: string): Promise<string | undefined> {
  const items = handle.roots.flatMap((r) => flattenForPick(handle, r, 0));
  if (items.length === 0) {
    vscode.window.showInformationMessage('Noggin is empty.');
    return undefined;
  }
  const pick = await vscode.window.showQuickPick(items, { title, matchOnDescription: true });
  return pick?.path;
}

interface PickItem extends vscode.QuickPickItem { path: string }

function flattenForPick(handle: NogginHandle, entry: Entry, depth: number): PickItem[] {
  const p = handle.pathOf(entry) ?? '?';
  const indent = '  '.repeat(depth);
  const item = handle.itemOf(entry);
  const mark = item ? `${stateMarkOf(handle, item)} ` : '';
  const link = isLink(entry) ? ' $(link)' : '';
  const out: PickItem[] = [{
    label: `${indent}${mark}${item?.title || '(untitled)'}${link}`,
    description: p,
    path: p,
  }];
  for (const child of handle.childrenOf(entry.key)) {
    out.push(...flattenForPick(handle, child, depth + 1));
  }
  return out;
}

/** The first state that applies: done, paused, in progress, waiting, ready. */
function stateMarkOf(handle: NogginHandle, item: Item): string {
  if (item.status === 'done') return STATE_MARKS.done;
  if (item.paused) return STATE_MARKS.paused;
  if (item.status === 'in_progress') return STATE_MARKS.in_progress;
  const waiting = (item.after ?? []).some((k) => {
    const prereq = handle.itemOf(handle.findByKey(k));
    return !!prereq && prereq.status !== 'done';
  });
  return waiting ? STATE_MARKS.waiting : STATE_MARKS.ready;
}

function formatResult(result: unknown): string {
  return JSON.stringify(result, null, 2);
}
