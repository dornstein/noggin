// Desktop app-level E2E smoke (tier 4 · end-to-end).
//
// Launches the real Electron app and asserts the guarantees the
// contract test can't see: the preload surface, the renderer keyboard
// accelerators, and the app actions relocated to the sidebar kebab.
// Requires a prior `npm run build` (loads the packaged renderer bundle).

import { test, expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(__dirname, '..', '..');

let app: ElectronApplication;
let win: Page;
let temp: string;

test.beforeAll(async () => {
  temp = fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-e2e-'));
  app = await electron.launch({
    args: [APP_ROOT, `--user-data-dir=${path.join(temp, 'app')}`],
    env: { ...process.env, NOGGIN_HOME: path.join(temp, 'home') } as Record<string, string>,
  });
  win = await app.firstWindow();
  // The window is blank at first, and a blank page counts as loaded.
  await win.locator('.noggin-stack-bar').waitFor();
});

test.afterAll(async () => {
  await app?.close();
  fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

test('the window reaches the main process only over the shared connection', async () => {
  const bridges = await win.evaluate(() => (
    ['nogginRpcIpc', 'dnd', 'shell', 'help', 'updater', 'hostServicesRpc']
      .filter((name) => name in window)
  ));
  expect(bridges).toEqual(['nogginRpcIpc', 'dnd']);
});

test('renders shared multi-noggin stack bar without left sidebar', async () => {
  await expect(win.locator('.sidebar-host')).toHaveCount(0);
  await expect(win.locator('.noggin-stack-bar')).toHaveCount(1);
  await expect(win.getByRole('button', { name: 'New', exact: true })).toBeVisible();
  await expect(win.getByRole('button', { name: 'Open', exact: true })).toBeVisible();
});

test('Ctrl+K opens the shared NogginOpenDialog modal', async () => {
  await win.keyboard.press('Control+k');
  await expect(win.getByRole('dialog', { name: 'Open noggin' })).toBeVisible();
  await win.keyboard.press('Escape');
});

test('the titlebar menu surfaces the desktop actions', async () => {
  await win.locator('button[aria-label="Menu"]').click();
  const menu = win.locator('[role="menu"]');
  await expect(menu).toContainText('Details pane');
  await expect(menu).toContainText('Installed providers');
  await expect(menu).toContainText('About noggin');
  await win.keyboard.press('Escape');
});

test('exports the focused noggin to a Markdown file from the titlebar menu', async () => {
  const source = path.join(temp, 'export-fixture.noggin.yaml');
  const destination = path.join(temp, 'export.md');
  fs.writeFileSync(source, 'schemaVersion: 1\ntitle: Export fixture\nitems: []\n', 'utf8');
  await app.evaluate(({ dialog }, { source, destination }) => {
    const showOpenDialog = dialog.showOpenDialog;
    dialog.showOpenDialog = async () => {
      dialog.showOpenDialog = showOpenDialog;
      return { canceled: false, filePaths: [source] };
    };
    const showSaveDialog = dialog.showSaveDialog;
    dialog.showSaveDialog = async () => {
      dialog.showSaveDialog = showSaveDialog;
      return { canceled: false, filePath: destination };
    };
  }, { source, destination });

  await win.keyboard.press('Control+k');
  await win.getByRole('button', { name: 'From disk…' }).click();
  await expect(win.getByRole('dialog', { name: 'Open noggin' })).toBeHidden();
  await win.getByRole('button', { name: 'Menu', exact: true }).click();
  await win.getByRole('menuitem', { name: 'Export to Markdown…' }).click();
  const exportDialog = win.getByRole('dialog', { name: 'Export to Markdown' });
  await expect(exportDialog).not.toContainText('Whole noggin');
  await exportDialog.getByRole('button', { name: 'Save as…' }).click();
  await expect(exportDialog).toBeHidden();
  expect(fs.readFileSync(destination, 'utf8')).toBe('# Export fixture\n\nThis noggin has no items.\n');
});
