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

test('preload exposes the two rpc bridges and no legacy shell', async () => {
  const bridges = await win.evaluate(() => ({
    shell: typeof (window as Record<string, unknown>).shell,
    nogginRpcIpc: typeof (window as Record<string, unknown>).nogginRpcIpc,
    hostServicesRpc: typeof (window as Record<string, unknown>).hostServicesRpc,
  }));
  expect(bridges.shell).toBe('undefined');
  expect(bridges.nogginRpcIpc).toBe('object');
  expect(bridges.hostServicesRpc).toBe('object');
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
