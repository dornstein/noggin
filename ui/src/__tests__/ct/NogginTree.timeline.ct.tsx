import { test, expect } from '@playwright/experimental-ct-react';
import { DesktopSelectionTree } from './fixtures/DesktopSelectionTree';

test('Timeline keeps selection and renders change previews below non-overlapping rows', async ({ mount, page }) => {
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
  await page.getByRole('radio', { name: 'Timeline' }).click();
  await expect(page.getByRole('treeitem')).toHaveCount(2);
  await expect(page.getByTestId('selected-title')).toHaveText('task-0');
  const rows = page.getByRole('treeitem');
  await expect(rows.nth(0).locator('.title')).toHaveText('task-1');
  await expect(rows.nth(1).locator('.title')).toHaveText('task-0');
  await expect(rows.nth(0).locator('.noggin-timeline-preview')).toHaveText('started');
  const title = await rows.nth(0).locator('.title').boundingBox();
  const preview = await rows.nth(0).locator('.noggin-timeline-change').boundingBox();
  const next = await rows.nth(1).boundingBox();
  expect(preview!.y).toBeGreaterThanOrEqual(title!.y + title!.height);
  expect(preview!.y + preview!.height).toBeLessThanOrEqual(next!.y);

  await page.locator('.noggin-tree-root').evaluate((root) => { (root as HTMLElement).style.width = '320px'; });
  const root = await page.locator('.noggin-tree-root').boundingBox();
  for (const label of ['Natural', 'Flow', 'Timeline']) {
    const button = await page.getByRole('radio', { name: label }).boundingBox();
    expect(button!.x + button!.width).toBeLessThanOrEqual(root!.x + root!.width);
  }
});

test('Timeline keeps the visible item anchored when another item moves to the top', async ({ mount, page }) => {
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
  await page.getByRole('radio', { name: 'Timeline' }).click();
  const scroller = page.getByRole('tree').locator(':scope > div').first();
  await scroller.evaluate((element) => { element.scrollTop = 144; });
  await expect.poll(async () => (await row('task-5').boundingBox())?.y).toBeDefined();
  const before = await row('task-5').boundingBox();
  await row('task-2').hover();
  await row('task-2').getByRole('button', { name: 'Ready', exact: true }).click();
  await expect.poll(async () => (await row('task-5').boundingBox())?.y).toBe(before!.y);
  await expect.poll(() => scroller.evaluate((element) => element.scrollTop)).toBe(216);
});
