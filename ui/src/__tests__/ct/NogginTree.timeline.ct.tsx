import { test, expect } from '@playwright/experimental-ct-react';
import { DesktopSelectionTree } from './fixtures/DesktopSelectionTree';

test('Pulse keeps selection and renders activity rows cleanly without overlap', async ({ mount, page }) => {
  await mount(<DesktopSelectionTree seedKind="tasks-3" initialSelectedTitle="task-0" />);
  await expect(page.getByTestId('selected-title')).toHaveText('task-0');
  const first = page.getByRole('treeitem').filter({ has: page.locator('.title', { hasText: /^task-0$/ }) });
  await first.hover();
  await first.getByRole('button', { name: 'In progress', exact: true }).click();
  await expect(first.locator('.done-icon')).toHaveClass(/in_progress/);
  const second = page.getByRole('treeitem').filter({ has: page.locator('.title', { hasText: /^task-1$/ }) });
  await second.hover();
  await second.getByRole('button', { name: 'In progress', exact: true }).click();
  await expect(second.locator('.done-icon')).toHaveClass(/in_progress/);
  await page.getByRole('button', { name: /^View:/ }).click();
  await page.getByRole('menuitemradio', { name: 'Pulse' }).click();
  await expect(page.getByTestId('selected-title')).toHaveText('task-0');
  const rows = page.getByRole('treeitem');
  // 4 seeded Added entries + 2 Started transitions = 6 events, newest first.
  await expect(rows).toHaveCount(6);
  await expect(rows.nth(0).locator('.title')).toHaveText('task-1');
  await expect(rows.nth(0).locator('.noggin-activity-verb')).toHaveText('Started');
  await expect(rows.nth(1).locator('.title')).toHaveText('task-0');
  await expect(rows.nth(1).locator('.noggin-activity-verb')).toHaveText('Started');
  const firstBox = await rows.nth(0).boundingBox();
  const secondBox = await rows.nth(1).boundingBox();
  expect(firstBox!.y + firstBox!.height).toBeLessThanOrEqual(secondBox!.y + 1);

  await page.locator('.noggin-tree-root').evaluate((root) => { (root as HTMLElement).style.width = '320px'; });
  const root = await page.locator('.noggin-tree-root').boundingBox();
  const viewBtn = await page.getByRole('button', { name: 'View: Pulse' }).boundingBox();
  expect(viewBtn!.x + viewBtn!.width).toBeLessThanOrEqual(root!.x + root!.width);
});

test('Pulse keeps the visible item anchored when a new event arrives at the top', async ({ mount, page }) => {
  await mount(<DesktopSelectionTree />);
  await expect(page.getByTestId('selected-title')).toHaveText('task-0');
  const row = (title: string) => page.getByRole('treeitem').filter({
    has: page.locator('.title').filter({ hasText: new RegExp(`^${title}$`) }),
  });
  for (let i = 0; i < 8; i++) {
    const item = row(`task-${i}`);
    await item.hover();
    await item.getByRole('button', { name: 'In progress', exact: true }).click();
    await expect(item.locator('.done-icon')).toHaveClass(/in_progress/);
  }
  await page.getByRole('button', { name: /^View:/ }).click();
  await page.getByRole('menuitemradio', { name: 'Pulse' }).click();
  const scroller = page.getByRole('tree').locator(':scope > div').first();
  await scroller.evaluate((element) => { element.scrollTop = 90; });
  const startedRow = (title: string) => page.getByRole('treeitem').filter({
    has: page.locator('.noggin-activity-verb', { hasText: 'Started' }),
  }).filter({
    has: page.locator('.title', { hasText: new RegExp(`^${title}$`) }),
  });
  await expect.poll(async () => (await startedRow('task-3').boundingBox())?.y).toBeDefined();
  await startedRow('task-2').locator('.noggin-activity-verb').click();
  await expect(page.getByTestId('selected-title')).toHaveText('task-2');
  await scroller.evaluate((element) => { element.scrollTop = 90; });
  await expect.poll(() => scroller.evaluate((element) => element.scrollTop)).toBe(90);
  const before = await startedRow('task-3').boundingBox();
  // Toggle task-2 done via Space so a new Closed Pulse entry prepends at the top while scrolled.
  await page.keyboard.press('Space');
  await expect.poll(async () => Math.round((await startedRow('task-3').boundingBox())?.y ?? -1))
    .toBe(Math.round(before!.y));
  await expect.poll(() => scroller.evaluate((element) => element.scrollTop)).toBeGreaterThan(90);
});
