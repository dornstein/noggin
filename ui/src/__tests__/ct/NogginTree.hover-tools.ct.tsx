// Hovering a row shows its tools over it, without hiding who's on the item
// or moving anything.
import { expect, test } from '@playwright/experimental-ct-react';
import { HoverToolsTree } from './fixtures/HoverToolsTree';

test.use({ viewport: { width: 800, height: 700 } });

const BESIDE_TITLE = '.noggin-row-activity-group, .noggin-orient-actors, .noggin-slice-row-right, .noggin-pulse-cue';

for (const view of ['orient', 'natural', 'flow', 'timeline'] as const) {
  for (const { width, wrap } of [{ width: 640, wrap: false }, { width: 340, wrap: true }]) {
    test(`${view} at ${width}px${wrap ? ', wrapped' : ''}: a hovered row's tools sit on its title's first line, clear of its icons`, async ({ mount, page }) => {
      await mount(<HoverToolsTree view={view} width={width} wrap={wrap} />);
      const titles = page.locator('.noggin-item-row:not(.is-compacted) :is(.title, .noggin-slice-title, .noggin-slice-title-strong)');
      await expect(titles.first()).toBeVisible();
      const tools = page.locator('.noggin-card-tools');
      const count = await titles.count();
      expect(count).toBeGreaterThan(2);
      let withIcons = 0;
      for (let i = 0; i < count; i++) {
        await page.mouse.move(790, 690);
        await expect(tools).toHaveCount(0);
        const row = titles.nth(i).locator('xpath=ancestor::*[contains(@class, "noggin-item-row")][1]');
        await titles.nth(i).scrollIntoViewIfNeeded();
        const before = await row.boundingBox();
        await titles.nth(i).hover({ position: { x: 4, y: 6 } });
        await expect(tools).toHaveCount(1);
        await expect(tools).toBeVisible();
        const seen = await titles.nth(i).evaluate((title, beside) => {
          const el = document.querySelector('.noggin-card-tools')!;
          const box = el.getBoundingClientRect();
          const host = el.parentElement!;
          const icons = [...host.querySelectorAll(beside)].map((icon) => icon.getBoundingClientRect()).filter((r) => r.width > 0);
          const text = title.getBoundingClientRect();
          const line = Math.min(text.height, parseFloat(getComputedStyle(title).lineHeight) || text.height);
          return {
            owner: host.contains(title),
            icons: icons.length,
            covered: icons.filter((r) => r.left < box.right && r.right > box.left).length,
            inRow: box.right <= host.getBoundingClientRect().right,
            titleShows: box.left - text.left,
            offLine: Math.abs((box.top + box.bottom) / 2 - (text.top + line / 2)),
          };
        }, BESIDE_TITLE);
        expect(seen).toMatchObject({ owner: true, covered: 0, inRow: true });
        expect(seen.titleShows).toBeGreaterThan(40);
        expect(seen.offLine).toBeLessThan(1.5);
        expect(await row.boundingBox()).toEqual(before);
        withIcons += seen.icons > 0 ? 1 : 0;
      }
      // Pulse shows who made a change on its heading instead.
      if (view !== 'timeline') expect(withIcons).toBeGreaterThan(0);
    });
  }

  test(`${view}: using a hovered row's tools acts on it without selecting it`, async ({ mount, page }) => {
    await mount(<HoverToolsTree view={view} />);
    const row = page.locator('.noggin-item-row', { hasText: 'Short step' }).first();
    await row.hover();
    await row.getByRole('button', { name: 'More actions' }).click();
    const card = page.getByRole('dialog', { name: 'Item actions' });
    await expect(card).toBeVisible();
    await expect(page.locator('.noggin-item-row.has-card')).toHaveCount(0);
    await page.keyboard.press('Escape');

    // Selected, it has only the tools on its title line.
    await row.click({ position: { x: 90, y: 10 } });
    await expect(row).toHaveClass(/has-card/);
    await expect(row.locator('.noggin-card-tools')).toHaveCount(1);
    await expect(page.locator('.noggin-card-tools--hover')).toHaveCount(0);
  });
}
