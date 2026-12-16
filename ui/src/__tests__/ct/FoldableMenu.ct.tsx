import { test, expect } from '@playwright/experimental-ct-react';
import { FoldableMenuFixture } from './fixtures/FoldableMenuFixture';

test.describe('FoldableMenu — live hover & viewport behavior', () => {
  test('hovering consecutive submenu groups keeps only one flyout open (DropdownMenu)', async ({ mount, page }) => {
    await page.setViewportSize({ width: 800, height: 600 });
    await mount(<FoldableMenuFixture align="start" />);
    await page.getByTestId('open-dropdown').click();
    await expect(page.getByRole('menu')).toHaveCount(1);

    await page.getByRole('menuitem', { name: 'Add' }).hover();
    await page.waitForTimeout(200);
    await expect(page.getByRole('menu')).toHaveCount(2);
    await expect(page.getByRole('menuitem', { name: /Sibling after/ })).toBeVisible();

    await page.getByRole('menuitem', { name: 'Copy & link' }).hover();
    await page.waitForTimeout(250);
    await expect(page.getByRole('menu')).toHaveCount(2);
    await expect(page.getByRole('menuitem', { name: 'Copy item key' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: /Sibling after/ })).toHaveCount(0);

    await page.getByRole('menuitem', { name: 'Status' }).hover();
    await page.waitForTimeout(250);
    await expect(page.getByRole('menu')).toHaveCount(2);
    await expect(page.getByRole('menuitem', { name: /Mark done/ })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Copy item key' })).toHaveCount(0);

    // Moving to a plain non-submenu item closes any open flyout.
    await page.getByRole('menuitem', { name: 'Open details' }).hover();
    await page.waitForTimeout(200);
    await expect(page.getByRole('menu')).toHaveCount(1);
  });

  test('hovering consecutive submenu groups keeps only one flyout open (ContextMenu, modal=false)', async ({ mount, page }) => {
    await page.setViewportSize({ width: 800, height: 600 });
    await mount(<FoldableMenuFixture align="start" />);
    await page.getByTestId('context-row').click({ button: 'right' });
    await expect(page.getByRole('menu')).toHaveCount(1);

    await page.getByRole('menuitem', { name: 'Add' }).hover();
    await page.waitForTimeout(200);
    await expect(page.getByRole('menu')).toHaveCount(2);

    await page.getByRole('menuitem', { name: 'Copy & link' }).hover();
    await page.waitForTimeout(250);
    await expect(page.getByRole('menu')).toHaveCount(2);
    await expect(page.getByRole('menuitem', { name: 'Copy item key' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: /Sibling after/ })).toHaveCount(0);
  });

  test('side-panel width (~420px) keeps pins and flyouts working; ultra-narrow (<340px) folds inline', async ({ mount, page }) => {
    await page.setViewportSize({ width: 420, height: 600 });
    await mount(<FoldableMenuFixture align="end" />);
    await page.getByTestId('open-dropdown').click();
    await expect(page.getByRole('menu')).toHaveCount(1);
    await expect(page.locator('.ctx-group-pin')).toHaveCount(3);
    await page.getByRole('menuitem', { name: 'Add' }).hover();
    await page.waitForTimeout(200);
    await expect(page.getByRole('menu')).toHaveCount(2);

    // Ultra-narrow viewport hides pins and folds inline on click.
    await page.setViewportSize({ width: 300, height: 600 });
    await expect(page.locator('.ctx-group-pin')).toHaveCount(0);
    await page.getByRole('menuitem', { name: 'Add' }).click();
    await expect(page.getByRole('menuitem', { name: /Sibling after/ })).toBeVisible();
  });
});
