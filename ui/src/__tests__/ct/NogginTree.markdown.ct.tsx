import { test, expect } from '@playwright/experimental-ct-react';
import { MarkdownTree } from './fixtures/MarkdownTree';

test.use({ viewport: { width: 1180, height: 760 } });

test('Markdown fits wide and narrow hosts, preserves live reading position, and supports keyboard contents navigation', async ({ mount, page }) => {
  const component = await mount(<MarkdownTree />);
  const reading = page.getByRole('region', { name: 'Read-only Markdown view' });
  const outline = page.getByRole('navigation', { name: 'Document outline' });
  await expect(reading).toBeVisible();
  await expect(outline).toBeVisible();
  await expect(page.getByRole('tree')).toHaveCount(0);
  const hostBox = (await page.getByTestId('markdown-host').boundingBox())!;
  const readingBox = (await reading.boundingBox())!;
  expect(readingBox.height).toBeGreaterThan(300);
  expect(readingBox.y + readingBox.height).toBeLessThanOrEqual(hostBox.y + hostBox.height + 1);
  expect(await reading.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);

  await outline.getByRole('link', { name: /Reading item 8$/ }).click();
  const heading = page.getByRole('heading', { name: /Reading item 8$/ });
  await expect(heading).toBeFocused();
  const before = (await heading.boundingBox())!.y - (await reading.boundingBox())!.y;
  await component.getByRole('button', { name: 'Append above' }).click();
  await expect(page.getByText('A new note above the current reading position.', { exact: true }).first()).toBeAttached();
  const after = (await heading.boundingBox())!.y - (await reading.boundingBox())!.y;
  expect(Math.abs(after - before)).toBeLessThanOrEqual(2);
  await expect(outline.getByRole('link', { name: /Reading item 8$/ })).toHaveAttribute('aria-current', 'location');

  await page.setViewportSize({ width: 390, height: 760 });
  await expect(outline).toBeHidden();
  const contents = page.getByRole('button', { name: 'On this page' });
  await expect(contents).toBeVisible();
  expect(await reading.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  await contents.click();
  const destination = page.getByRole('menuitem', { name: /Reading item 2$/ });
  await destination.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: /Reading item 2$/ })).toBeFocused();
  await expect(page.getByRole('menu')).toHaveCount(0);
});
