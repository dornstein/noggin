import { test, expect } from '@playwright/experimental-ct-react';
import { contrastRatio } from '../../contrast-check';
import { StateColorTree } from './fixtures/StateColorTree';

for (const theme of ['light', 'dark']) {
  test(`state-colored titles match their icons and clear 3:1 in ${theme}`, async ({ mount, page }) => {
    await page.evaluate((value) => { document.documentElement.dataset.nogginTheme = value; }, theme);
    await mount(<StateColorTree />);
    await page.locator('.title').filter({ hasText: /^Done item$/ }).click();
    const samples = await page.locator('.noggin-row').evaluateAll((rows) => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 1;
      const ctx = canvas.getContext('2d')!;
      const rgb = (color: string) => {
        ctx.clearRect(0, 0, 1, 1);
        ctx.fillStyle = color;
        ctx.fillRect(0, 0, 1, 1);
        const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
        return { r, g, b, a: 1 };
      };
      const probe = document.createElement('div');
      document.body.append(probe);
      const backgrounds = [
        '--noggin-canvas-bg', '--noggin-elevated-bg', '--noggin-sunken-bg',
        '--noggin-row-hover-bg', '--noggin-row-selected-bg',
      ].map((token) => {
        probe.style.backgroundColor = `var(${token})`;
        return { token, color: rgb(getComputedStyle(probe).backgroundColor) };
      });
      probe.remove();
      return rows.map((row) => {
        const title = row.querySelector('.title')!;
        const icon = row.querySelector('.done-icon')!;
        return {
          title: title.textContent,
          foreground: rgb(getComputedStyle(title).color),
          icon: rgb(getComputedStyle(icon).color),
          opacity: getComputedStyle(title).opacity,
          backgrounds,
        };
      });
    });
    expect(samples).toHaveLength(6);
    for (const sample of samples) {
      expect(sample.foreground).toEqual(sample.icon);
      expect(sample.opacity).toBe('1');
      for (const background of sample.backgrounds) {
        expect(contrastRatio(sample.foreground, background.color), `${sample.title} on ${background.token}`).toBeGreaterThanOrEqual(3);
      }
    }
    await page.locator('.title').filter({ hasText: /^Ready parent$/ }).click();
    await page.getByRole('button', { name: /^View:/ }).click();
    await page.getByRole('menuitemradio', { name: 'Flow' }).click();
    await page.locator('.noggin-flow-group-name').filter({ hasText: /^Done$/ }).click();
    const context = page.locator('.flow-context .title');
    await expect(context).toHaveText('Ready parent');
    // Nothing around the title may dim it either.
    expect(await context.evaluate((title) => {
      let opacity = 1;
      for (let el: Element | null = title; el; el = el.parentElement) opacity *= Number(getComputedStyle(el).opacity);
      return opacity;
    })).toBe(1);
    await page.getByRole('button', { name: /^View:/ }).click();
    await page.getByRole('menuitemradio', { name: 'Natural' }).click();
    await page.locator('.noggin-tree-root').evaluate((root) => { root.classList.remove('noggin-tree--state-titles'); });
    await expect(page.locator('.noggin-row.done .title').first()).toHaveCSS('opacity', '0.6');
    const restored = await page.locator('.title').filter({ hasText: /^Started item$/ }).evaluate((title) =>
      getComputedStyle(title).color === getComputedStyle(title.closest('.noggin-row')!).color);
    expect(restored).toBe(true);
  });
}
