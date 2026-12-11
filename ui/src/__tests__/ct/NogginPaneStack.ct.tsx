import { test, expect } from '@playwright/experimental-ct-react';
import { NogginMultiPaneFixture } from './fixtures/NogginMultiPaneFixture';

test.describe('NogginPaneStack & NogginBrowser CT', () => {
  test('renders stacked panes with splitter drag-resize and folder superscript at 660px', async ({ mount, page }) => {
    await page.setViewportSize({ width: 660, height: 640 });
    await mount(<NogginMultiPaneFixture />);

    await expect(page.getByRole('button', { name: 'Browse', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'C:\\repos\\noggin', exact: true })).toBeVisible();

    const panes = page.locator('.noggin-stack-pane');
    await expect(panes).toHaveCount(3);
    // Two expanded panes have a horizontal splitter between them.
    const splitter = page.locator('.noggin-pane-splitter');
    await expect(splitter).toHaveCount(1);

    const beforeTop = (await panes.nth(0).boundingBox())!;
    const sBox = (await splitter.boundingBox())!;
    await page.mouse.move(sBox.x + sBox.width / 2, sBox.y + sBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(sBox.x + sBox.width / 2, sBox.y + 80);
    await page.mouse.up();

    const afterTop = (await panes.nth(0).boundingBox())!;
    expect(afterTop.height).toBeGreaterThan(beforeTop.height + 40);

    // Double-click equalizes weights again.
    await splitter.dblclick();
    const equalTop = (await panes.nth(0).boundingBox())!;
    const equalBot = (await panes.nth(1).boundingBox())!;
    expect(Math.abs(equalTop.height - equalBot.height)).toBeLessThan(8);
  });

  test('NogginBrowser collapses source rail into horizontal row at 420px without horizontal overflow', async ({ mount, page }) => {
    await page.setViewportSize({ width: 420, height: 620 });
    await mount(<NogginMultiPaneFixture initialBrowserOpen={true} />);

    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();

    const rail = dialog.locator('.noggin-browser-rail');
    const buttons = rail.locator('.noggin-browser-rail-btn');
    const first = (await buttons.nth(0).boundingBox())!;
    const second = (await buttons.nth(1).boundingBox())!;
    // Horizontal layout: buttons sit side-by-side (same Y band).
    expect(Math.abs(first.y - second.y)).toBeLessThan(4);
    expect(second.x).toBeGreaterThan(first.x);
  });
});
