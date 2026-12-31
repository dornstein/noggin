// CT smoke for the auto-sizing path in <NogginTree>.
//
// Pins behaviour that jsdom can't observe: when the tree is mounted
// inside a `display: none` parent that later becomes visible, every
// row must render with a real (non-zero) bounding box. The tree
// uses `flex: 1` on its root and a `ResizeObserver` on the same
// element to drive its virtualized viewport, so any future change
// to either the auto-sizer or the flex layout has to keep this
// working.
//
// (Originally added after a playground tab-switch glitch where the
// tree appeared empty. We couldn't reproduce the exact failure in
// CT — modern Chromium's ResizeObserver handles the display
// transition reliably — but the code path is now under coverage so
// any genuine regression of the auto-sizer or the flex layout
// surfaces here instead of in production.)

import { test, expect } from '@playwright/experimental-ct-react';
import { ItemCardsTree } from './fixtures/ItemCardsTree';
import { LargeTree } from './fixtures/LargeTree';
import { TreeWithNotifications } from './fixtures/TreeWithNotifications';
import { SearchOverflowTree } from './fixtures/SearchOverflowTree';
import { TreeInHiddenParent } from './fixtures/TreeInHiddenParent';
import { TreeWithSibling } from './fixtures/TreeWithSibling';
import { DesktopSelectionTree } from './fixtures/DesktopSelectionTree';

test.use({ viewport: { width: 800, height: 600 } });

test('hierarchy guides continue through inline notifications only on open branches', async ({ mount }) => {
  const tree = await mount(<TreeWithNotifications />);
  const parent = tree.locator('.noggin-item-row').filter({ hasText: 'Parent item' });
  const first = tree.locator('.noggin-item-row').filter({ hasText: 'First child' });
  const last = tree.locator('.noggin-item-row').filter({ hasText: 'Last child' });
  const notifications = tree.locator('.noggin-row-notifications');
  await expect(notifications).toHaveCount(3);

  const assertContinues = async (index: number, above: typeof parent, next: typeof parent, guide: string) => {
    const extension = notifications.nth(index).locator('.noggin-guide-rail');
    await expect(extension).toHaveCount(1);
    await expect.poll(async () => {
      const start = (await above.locator(guide).boundingBox())!;
      const middle = (await extension.boundingBox())!;
      const end = (await next.locator('.noggin-guide-rail').boundingBox())!;
      return Math.max(
        Math.abs(start.x - middle.x),
        Math.abs(middle.x - end.x),
        Math.abs(start.y + start.height - middle.y),
        Math.abs(middle.y + middle.height - end.y),
      );
    }).toBeLessThan(1);
  };
  await assertContinues(0, parent, first, '.noggin-guide-stem');
  await assertContinues(1, first, last, '.noggin-guide-rail');
  await expect(notifications.nth(2).locator('.noggin-guides')).toHaveCount(0);
});

for (const view of ['orient', 'natural', 'flow'] as const) {
  test(`${view}: cards and notes start where their item's title does`, async ({ mount, page }) => {
    const component = await mount(<ItemCardsTree view={view} />);
    const cards = page.locator('.noggin-item-cards .noggin-notif-card');
    await expect(cards.first()).toBeVisible();
    if (view === 'orient') await page.getByRole('option', { name: 'Other stream' }).locator('.noggin-orient-roster-arrow').click();
    const offsets = (anchor: 'title' | 'label') => component.evaluate((root, anchor) => {
      const left = (el: Element) => el.getBoundingClientRect().left;
      return [...root.querySelectorAll('.noggin-item-cards .noggin-notif-card')].map((card) => {
        const title = [...root.querySelectorAll('.noggin-item-row :is(.title, .noggin-slice-title, .noggin-slice-title-strong)')]
          .filter((el) => card.textContent!.includes(`About ${el.textContent}`) && el.getBoundingClientRect().top < card.getBoundingClientRect().top)
          .at(-1)!;
        const target = anchor === 'title' ? title : title.closest('.noggin-item-row')!.querySelector('.row-label')!;
        return Math.round(left(card) - left(target));
      });
    }, anchor);
    const count = await cards.count();
    expect(count).toBeGreaterThan(2);
    expect(await offsets('title')).toEqual(Array(count).fill(0));
    const notes = await component.evaluate((root) => [...root.querySelectorAll('.noggin-item-note')].map((note) => {
      const row = note.closest('.noggin-item-row')!;
      const title = row.querySelector(':is(.title, .noggin-slice-title, .noggin-slice-title-strong)')!;
      const box = note.getBoundingClientRect();
      return {
        title: title.textContent,
        offset: Math.round(box.left - title.getBoundingClientRect().left),
        oneLine: box.height < 24,
        insideRow: box.bottom <= row.getBoundingClientRect().bottom,
        slotFits: !row.closest('[role="treeitem"]') || row.getBoundingClientRect().bottom <= row.closest('[role="treeitem"]')!.getBoundingClientRect().bottom + 1,
      };
    }));
    // In Orient the root heads the stream, and the child between it and the active step is only a dimmed row, for context.
    const noted = [...(view === 'orient' ? [] : ['Active child']), 'Deep step', 'Other stream', 'Root stream'];
    expect(notes.sort((a, b) => a.title!.localeCompare(b.title!))).toEqual(
      noted.map((title) => ({ title, offset: 0, oneLine: true, insideRow: true, slotFits: true })),
    );
    await component.update(<ItemCardsTree view={view} width={300} />);
    await expect.poll(() => offsets('label')).toEqual(Array(count).fill(0));
  });

  test(`${view}: resting on a note line shows the whole formatted note`, async ({ mount, page }) => {
    await mount(<ItemCardsTree view={view} width={760} />);
    const card = page.locator('.noggin-note-card');
    const line = (text: string) => page.locator('.noggin-item-note').filter({ hasText: text }).first();

    await line('Where the step left off').hover();
    await page.waitForTimeout(800);
    await expect(card).toHaveCount(0);

    // The row can start off-screen; the list is still settling just after it scrolls.
    await expect(async () => {
      await page.mouse.move(1, 1);
      await line('Where the stream left off').hover();
      await expect(card.locator('h2')).toHaveText('Results', { timeout: 1000 });
    }).toPass();
    await expect(card.locator('table')).toBeVisible();
    const box = (await card.boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(600);
    expect(await card.evaluate((el) => {
      const { left, bottom } = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(left + 40, bottom - 6));
    })).toBe(true);
    expect(await card.evaluate((el) => el.scrollWidth <= el.clientWidth && el.scrollHeight > el.clientHeight)).toBe(true);

    const selected = page.locator('[aria-selected="true"]');
    const before = await selected.allTextContents();
    await card.locator('h2').click();
    expect(await selected.allTextContents()).toEqual(before);
    await page.mouse.wheel(0, 2000);
    await expect(card.getByText('Step 30 of what happened')).toBeInViewport();

    await page.mouse.move(1, 1);
    await expect(card).toHaveCount(0);
  });

  for (const [show, width] of [['path', 760], ['position', 760], ['key', 760], ['none', 760], ['path', 280]] as const) {
    test(`${view}, ${show} labels at ${width}px: a note's icon sits beside it, clear of the tree line`, async ({ mount, page }) => {
      const component = await mount(<ItemCardsTree view={view} show={show} width={width} />);
      const notes = page.locator('.noggin-item-note');
      await expect(notes.first()).toBeVisible();
      if (view === 'orient') await page.getByRole('option', { name: 'Other stream' }).locator('.noggin-orient-roster-arrow').click();
      const icons = await component.evaluate((root) => [...root.querySelectorAll('.noggin-item-note')].map((note) => {
        const row = note.closest('.noggin-orient-gutter-cell, .noggin-row')!;
        const icon = note.querySelector('.codicon')!.getBoundingClientRect();
        const state = row.querySelector('.noggin-state, .done-icon, .twisty')!.getBoundingClientRect();
        const stem = row.querySelector('.noggin-guide-stem, .noggin-orient-guide-stem')?.getBoundingClientRect();
        return {
          gap: note.getBoundingClientRect().left - icon.right,
          underState: Math.abs((icon.left + icon.right) / 2 - (state.left + state.right) / 2) <= 1,
          clear: !stem || stem.left > icon.right || stem.right < icon.left || (stem.top >= icon.bottom && stem.height >= 0),
        };
      }));
      expect(icons.length).toBeGreaterThan(2);
      for (const icon of icons) {
        expect(icon.gap).toBeGreaterThanOrEqual(3);
        expect(icon.gap).toBeLessThanOrEqual(9);
        expect(icon.clear).toBe(true);
      }
      expect(icons.some((icon) => icon.underState)).toBe(show === 'none' || (width < 300 && view !== 'orient'));
    });
  }
}

for (const wrap of [false, true]) {
  test(`timeline: cards start where their item's title does${wrap ? ', with word wrap' : ''}`, async ({ mount, page }) => {
    const component = await mount(<ItemCardsTree view="timeline" wrap={wrap} />);
    const cards = page.locator('.noggin-pulse-notifications .noggin-notif-card');
    await expect(cards).toHaveCount(7);
    await expect(page.locator('.noggin-tree--wrap')).toHaveCount(wrap ? 1 : 0);
    const offsets = (anchor: string) => component.evaluate((root, anchor) => (
      [...root.querySelectorAll('.noggin-pulse-notifications')].map((block) => {
        const row = block.closest('.noggin-pulse-list-item')!.querySelector('.noggin-pulse-row')!;
        const card = block.querySelector('.noggin-notif-card')!.getBoundingClientRect();
        return {
          left: Math.round(card.left - row.querySelector(anchor)!.getBoundingClientRect().left),
          below: card.top >= row.getBoundingClientRect().bottom,
        };
      })
    ), anchor);
    const aligned = Array(7).fill({ left: 0, below: true });
    expect(await offsets('.title')).toEqual(aligned);
    await component.update(<ItemCardsTree view="timeline" wrap={wrap} width={300} />);
    await expect.poll(() => offsets('.row-label')).toEqual(aligned);
  });
}

test('NogginTree renders rows when its parent becomes visible after mount', async ({ mount, page }) => {
  const component = await mount(<TreeInHiddenParent />);

  // While hidden, the tree must NOT lock in a 0×0 size. We then make
  // the parent visible and expect every row to render AND have real
  // dimensions — arborist will emit treeitems even with a 0×0
  // viewport, so we have to check the bounding box too.
  await component.getByRole('button', { name: 'Show tree' }).click();

  const rows = page.getByRole('treeitem');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText('A');
  await expect(rows.nth(1)).toContainText('B');
  await expect(rows.nth(2)).toContainText('C');

  const tree = page.getByRole('tree');
  await expect.poll(async () => {
    const box = await tree.boundingBox();
    return box ? { w: Math.round(box.width), h: Math.round(box.height) } : null;
  }).toMatchObject({ w: expect.any(Number) });
  const box = await tree.boundingBox();
  expect(box?.width ?? 0).toBeGreaterThan(0);
  expect(box?.height ?? 0).toBeGreaterThan(0);
});

test('NogginTree survives parent resize from 0 -> measured -> 0 -> measured', async ({ mount, page }) => {
  const component = await mount(<TreeInHiddenParent />);
  const toggle = component.getByRole('button', { name: 'Show tree' });

  await toggle.click();                  // visible
  await expect(page.getByRole('treeitem')).toHaveCount(3);
  const firstBox = await page.getByRole('tree').boundingBox();
  expect(firstBox?.height ?? 0).toBeGreaterThan(0);

  await toggle.click();                  // hidden (0×0)
  await toggle.click();                  // visible again
  await expect(page.getByRole('treeitem')).toHaveCount(3);
  const secondBox = await page.getByRole('tree').boundingBox();
  expect(secondBox?.height ?? 0).toBeGreaterThan(0);
});

test('search keeps text-editing keys and toolbar stays single-line across responsive breakpoints', async ({ mount, page }) => {
  const component = await mount(<TreeInHiddenParent />);
  await component.getByRole('button', { name: 'Show tree' }).click();
  const root = page.locator('.noggin-tree-root');
  const toolbar = page.locator('.noggin-tree-toolbar');
  const rightTab = page.locator('.noggin-tree-toolbar-right');

  // Wide (>= 520px): inline search keeps text-editing keys and shares one line with view/hide controls.
  await root.evaluate((el: HTMLElement) => { el.style.width = '540px'; });
  await expect(toolbar).toHaveAttribute('data-tier', 'wide');
  const search = page.getByRole('searchbox', { name: 'Search items' });
  await search.fill('A');
  await expect(page.getByRole('treeitem')).toHaveCount(1);
  await search.press('Home');
  await expect.poll(() => search.evaluate((input: HTMLInputElement) => input.selectionStart)).toBe(0);
  await search.press('ArrowRight');
  await expect.poll(() => search.evaluate((input: HTMLInputElement) => input.selectionStart)).toBe(1);
  await expect(search).toBeFocused();
  await search.press('Escape');
  await expect(search).toHaveValue('');
  await expect(page.getByRole('treeitem')).toHaveCount(3);

  const assertSingleLine = async () => {
    const rootBox = (await root.boundingBox())!;
    const toolbarBox = (await toolbar.boundingBox())!;
    const rightBox = (await rightTab.boundingBox())!;
    expect(rightBox.height).toBeLessThanOrEqual(toolbarBox.height + 1);
    expect(rightBox.x + rightBox.width).toBeLessThanOrEqual(rootBox.x + rootBox.width + 1);
  };

  await assertSingleLine();

  // Standard (420-519px): shortens search placeholder, stays single-line.
  await root.evaluate((el: HTMLElement) => { el.style.width = '460px'; });
  await expect(toolbar).toHaveAttribute('data-tier', 'standard');
  await expect(search).toHaveAttribute('placeholder', 'Search');
  await assertSingleLine();

  // Compact (300-419px): search collapses to trigger button; clicking opens single-line takeover.
  await root.evaluate((el: HTMLElement) => { el.style.width = '340px'; });
  await expect(toolbar).toHaveAttribute('data-tier', 'compact');
  await assertSingleLine();
  const collapsedHeight = (await toolbar.boundingBox())!.height;
  const searchBtn = page.getByRole('button', { name: 'Search items' });
  await searchBtn.click();
  const takeoverInput = page.getByRole('searchbox', { name: 'Search items' });
  await expect(takeoverInput).toBeFocused();
  expect((await toolbar.boundingBox())!.height).toBe(collapsedHeight);
  await takeoverInput.fill('A');
  await expect(page.getByRole('treeitem')).toHaveCount(1);
  await takeoverInput.press('Enter');
  await expect(page.getByRole('button', { name: 'Search items: A' })).toHaveAttribute('data-active', 'true');

  // Narrow (200-299px): view and hide triggers become icon-only, still single-line.
  await root.evaluate((el: HTMLElement) => { el.style.width = '240px'; });
  await expect(toolbar).toHaveAttribute('data-tier', 'narrow');
  await expect(page.getByRole('button', { name: 'View: Natural' })).toBeVisible();
  await expect(page.locator('.noggin-tree-view-label')).toHaveCount(0);
  await assertSingleLine();

  // Ultra-narrow (< 200px): views remain accessible via dropdown, still single-line.
  await root.evaluate((el: HTMLElement) => { el.style.width = '170px'; });
  await expect(toolbar).toHaveAttribute('data-tier', 'ultra-narrow');
  const viewMenuBtn = page.getByRole('button', { name: 'View: Natural' });
  await expect(viewMenuBtn).toBeVisible();
  await assertSingleLine();
  await viewMenuBtn.click();
  await page.getByRole('menuitemradio', { name: 'Flow' }).click();
  await expect(page.getByRole('button', { name: 'View: Flow' })).toBeVisible();
});

const ROW = 22;
// The selected row is taller, to fit its recommended actions.
const SELECTED_ROW = 26;
/** Room under the tree for the expanded quick-add box, so it never covers a row. */
const QUICK_ADD = 46;

test('NogginTree shrinks to its visible rows and tracks search and empty states', async ({ mount, page }) => {
  const component = await mount(<TreeInHiddenParent />);
  await component.getByRole('button', { name: 'Show tree' }).click();

  const root = page.locator('.noggin-tree-root');
  const toolbar = page.locator('.noggin-tree-toolbar');
  const body = page.locator('.noggin-tree-body');
  const tree = page.getByRole('tree');

  await expect.poll(async () => Math.round((await tree.boundingBox())?.height ?? 0)).toBe(2 * ROW + SELECTED_ROW);
  const toolbarBox = (await toolbar.boundingBox())!;
  const initialRootBox = (await root.boundingBox())!;
  expect(initialRootBox.height).toBeLessThan(300);
  expect(Math.round(initialRootBox.height)).toBe(Math.round(toolbarBox.height + 2 * ROW + SELECTED_ROW + QUICK_ADD));

  // Mirror canvas styling: border-box + top padding on .noggin-tree-body must
  // add room for the padding instead of clipping the last row.
  await body.evaluate((el: HTMLElement) => {
    el.style.boxSizing = 'border-box';
    el.style.paddingTop = '2px';
  });
  await expect.poll(async () => Math.round((await body.boundingBox())?.height ?? 0)).toBe(2 * ROW + SELECTED_ROW + 2);
  await expect.poll(async () => Math.round((await tree.boundingBox())?.height ?? 0)).toBe(2 * ROW + SELECTED_ROW);

  // Filtering down to 1 row shrinks the tree.
  await page.getByRole('button', { name: 'Search items' }).click();
  const search = page.getByRole('searchbox', { name: 'Search items' });
  await search.fill('A');
  await expect(page.getByRole('treeitem')).toHaveCount(1);
  await expect.poll(async () => Math.round((await tree.boundingBox())?.height ?? 0)).toBe(SELECTED_ROW);
  const filteredRootBox = (await root.boundingBox())!;
  expect(Math.round(filteredRootBox.height)).toBe(Math.round(toolbarBox.height + SELECTED_ROW + 2 + QUICK_ADD));

  // An empty search result still reserves room for the status message.
  await search.fill('no-such-item');
  const emptyStatus = page.getByRole('status');
  await expect(emptyStatus).toContainText('Nothing matches “no-such-item”');
  const emptyBox = (await emptyStatus.boundingBox())!;
  expect(emptyBox.height).toBeGreaterThan(0);
  expect((await root.boundingBox())!.height).toBeLessThan(300);

  // Clearing the search grows the tree back to 3 rows.
  await search.press('Escape');
  await expect(page.getByRole('treeitem')).toHaveCount(3);
  await expect.poll(async () => Math.round((await tree.boundingBox())?.height ?? 0)).toBe(2 * ROW + SELECTED_ROW);
});

test('NogginTree resizes when collapsing and expanding a parent', async ({ mount, page }) => {
  await mount(<TreeWithSibling />);

  const root = page.locator('.noggin-tree-root');
  const tree = page.getByRole('tree');
  await expect(page.getByRole('treeitem')).toHaveCount(3);
  await expect.poll(async () => Math.round((await tree.boundingBox())?.height ?? 0)).toBe(2 * ROW + SELECTED_ROW);
  expect((await root.boundingBox())!.height).toBeLessThan(240);

  const firstRow = page.getByRole('treeitem').first();
  await firstRow.hover();
  await firstRow.getByRole('button', { name: 'Collapse' }).click();
  await expect(page.getByRole('treeitem')).toHaveCount(2);
  await expect.poll(async () => Math.round((await tree.boundingBox())?.height ?? 0)).toBe(ROW + SELECTED_ROW);

  await firstRow.hover();
  await firstRow.getByRole('button', { name: 'Expand' }).click();
  await expect(page.getByRole('treeitem')).toHaveCount(3);
  await expect.poll(async () => Math.round((await tree.boundingBox())?.height ?? 0)).toBe(2 * ROW + SELECTED_ROW);
});

test('quick add wraps, grows upward to a limit, and shrinks back once emptied', async ({ mount, page }) => {
  await mount(<TreeWithSibling />);
  const pill = page.getByTestId('noggin-quick-add');
  const input = page.getByRole('textbox', { name: 'Quick add item' });
  const height = async () => Math.round((await pill.boundingBox())!.height);
  const bottom = async () => {
    const b = (await pill.boundingBox())!;
    return Math.round(b.y + b.height);
  };
  await input.fill('Short');
  await expect.poll(height).toBe(30);
  const startBottom = await bottom();

  await input.fill('A request long enough that it has to wrap onto several lines of the box');
  await expect.poll(height).toBeGreaterThan(60);
  expect(await bottom()).toBe(startBottom);
  expect(await input.evaluate((el) => el.scrollHeight <= el.clientHeight)).toBe(true);
  const button = (await page.getByRole('button', { name: 'Add item' }).boundingBox())!;
  const box = (await input.boundingBox())!;
  expect(button.y).toBeGreaterThanOrEqual(box.y + box.height);

  await input.fill('Short');
  await input.press('Shift+Enter');
  const description = page.getByRole('textbox', { name: 'Description' });
  await expect(description).toBeFocused();
  const titleBox = (await input.boundingBox())!;
  const descriptionBox = (await description.boundingBox())!;
  expect(descriptionBox.y).toBeGreaterThanOrEqual(titleBox.y + titleBox.height);
  expect(descriptionBox.x).toBe(titleBox.x);
  expect(await bottom()).toBe(startBottom);

  await description.fill('line\n'.repeat(40));
  await expect.poll(async () => Math.round((await description.boundingBox())!.height)).toBe(200);
  expect(await bottom()).toBe(startBottom);
  await description.fill('');
  await description.press('Backspace');
  await expect(input).toBeFocused();
  await input.fill('');
  await expect.poll(height).toBe(30);
});

test('the inline new-child row grows with its text and pushes the rows below down', async ({ mount, page }) => {
  await mount(<DesktopSelectionTree seedKind="tasks-3" initialSelectedTitle="task-0" />);
  const row = (title: string) => page.locator('.noggin-row').filter({ hasText: title });
  await row('task-0').click({ button: 'right' });
  await page.getByRole('button', { name: 'Add inside' }).click();
  const input = page.getByRole('textbox', { name: 'New child item title' });
  const gap = async () => {
    const box = (await page.getByTestId('noggin-phantom-child').boundingBox())!;
    const next = (await row('task-1').boundingBox())!;
    return Math.round(next.y - (box.y + box.height));
  };
  await expect(input).toBeFocused();
  await expect.poll(gap).toBe(1);
  await input.fill('one\ntwo\nthree\nfour');
  const description = page.getByRole('textbox', { name: 'Description' });
  await expect.poll(async () => Math.round((await description.boundingBox())!.height)).toBe(60);
  await expect.poll(gap).toBe(1);
});

test("a card opens from the tabs hanging below it, but not from the space between them", async ({ mount, page }) => {
  await mount(<TreeWithNotifications />);
  const card = page.locator('.noggin-notif-card').first();
  const who = (await card.locator('.noggin-owner-tab').first().boundingBox())!;
  const middle = who.y + who.height / 2;
  await page.mouse.click(who.x + who.width + 40, middle);
  await expect(card).toHaveAttribute('data-expanded', 'false');
  await page.mouse.click(who.x + who.width - 4, middle);
  await expect(card).toHaveAttribute('data-expanded', 'true');
  const icon = card.getByRole('img');
  await expect(icon).toHaveText('');
  await icon.hover();
  await expect(page.locator('.noggin-collab-card-name')).toHaveText('copilot · test');
});

test('a card reply sits beside the buttons, then takes the full width once it passes one line', async ({ mount, page }) => {
  await mount(<TreeWithNotifications canReply />);
  const card = page.locator('.noggin-notif-card').filter({ hasText: 'Inline note' }).first();
  await card.locator('.noggin-notif-bar').click({ position: { x: 5, y: 5 } });
  const input = card.getByRole('textbox');
  const reply = card.locator('.noggin-notif-reply-wrap');
  const choice = card.locator('.noggin-notif-actions').getByRole('button', { name: 'Go ahead' });
  const box = async (el: typeof reply) => (await el.boundingBox())!;
  await input.fill('Yes');
  const short = await box(reply);
  expect(short.y).toBeLessThan((await box(choice)).y + (await box(choice)).height);

  await input.fill('Yes, but first check that the other views still show the item in the right place, then go ahead');
  await expect.poll(async () => (await box(reply)).width).toBeGreaterThan(short.width);
  expect((await box(reply)).y).toBeGreaterThanOrEqual((await box(choice)).y + (await box(choice)).height);
  expect((await box(reply)).height).toBeGreaterThan(short.height);
  expect(await input.evaluate((el) => el.scrollHeight <= el.clientHeight)).toBe(true);
  // The row below moves down to make room.
  const cardBox = await box(card);
  await expect.poll(async () => (await box(page.locator('.noggin-row').filter({ hasText: 'First child' }))).y)
    .toBeGreaterThanOrEqual(cardBox.y + cardBox.height);

  await input.fill('');
  await expect.poll(async () => (await box(reply)).height).toBe(short.height);
});

test('NogginTree caps at its container height when content overflows', async ({ mount, page }) => {
  await mount(<LargeTree />);

  const host = page.getByTestId('tree-host');
  const root = page.locator('.noggin-tree-root');
  const toolbar = page.locator('.noggin-tree-toolbar');
  const tree = page.getByRole('tree');

  const toolbarH = Math.round((await toolbar.boundingBox())!.height);
  await expect.poll(async () => Math.round((await root.boundingBox())?.height ?? 0)).toBe(220);
  await expect.poll(async () => Math.round((await tree.boundingBox())?.height ?? 0)).toBe(220 - toolbarH - QUICK_ADD);

  // Block container with a definite height (matches desktop's .treepane).
  await host.evaluate((el: HTMLElement) => { el.style.display = 'block'; });
  await expect.poll(async () => Math.round((await root.boundingBox())?.height ?? 0)).toBe(220);
  await expect.poll(async () => Math.round((await tree.boundingBox())?.height ?? 0)).toBe(220 - toolbarH - QUICK_ADD);

  // Nested canvas-style wrapper (.noggin-zones > .noggin-tree-section > .noggin-tree-root):
  // the outer flex wrapper must still cap the overflowing tree at the container height.
  await host.evaluate((el: HTMLElement) => {
    el.style.display = 'flex';
    el.style.flexDirection = 'column';
    el.style.height = '220px';
    const rootEl = el.querySelector('.noggin-tree-root') as HTMLElement;
    const section = document.createElement('section');
    section.dataset.testid = 'canvas-tree-section';
    section.style.display = 'flex';
    section.style.flexDirection = 'column';
    section.style.flex = '0 1 auto';
    section.style.maxHeight = '100%';
    section.style.minHeight = '0';
    section.style.overflow = 'hidden';
    el.appendChild(section);
    section.appendChild(rootEl);
  });
  const section = page.getByTestId('canvas-tree-section');
  await expect.poll(async () => Math.round((await section.boundingBox())?.height ?? 0)).toBe(220);
  await expect.poll(async () => Math.round((await root.boundingBox())?.height ?? 0)).toBe(220);
  await expect.poll(async () => Math.round((await tree.boundingBox())?.height ?? 0)).toBe(220 - toolbarH - QUICK_ADD);

  // Resizing the container taller expands the capped tree, and shorter shrinks it.
  await host.evaluate((el: HTMLElement) => { el.style.height = '340px'; });
  await expect.poll(async () => Math.round((await section.boundingBox())?.height ?? 0)).toBe(340);
  await expect.poll(async () => Math.round((await root.boundingBox())?.height ?? 0)).toBe(340);
  await expect.poll(async () => Math.round((await tree.boundingBox())?.height ?? 0)).toBe(340 - toolbarH - QUICK_ADD);

  await host.evaluate((el: HTMLElement) => { el.style.height = '150px'; });
  await expect.poll(async () => Math.round((await section.boundingBox())?.height ?? 0)).toBe(150);
  await expect.poll(async () => Math.round((await root.boundingBox())?.height ?? 0)).toBe(150);
  await expect.poll(async () => Math.round((await tree.boundingBox())?.height ?? 0)).toBe(150 - toolbarH - QUICK_ADD);

  // Collapsing quick add gives its room back to the tree.
  await page.getByRole('button', { name: 'Collapse quick add' }).click();
  await expect.poll(async () => Math.round((await tree.boundingBox())?.height ?? 0)).toBe(150 - toolbarH);
});

test('searching long rows with chips and hover never introduces a horizontal scrollbar that hides the last row', async ({ mount, page }) => {
  await mount(<SearchOverflowTree />);
  // The list draws only the rows near what fits, so don't count on seeing every one.
  await expect(page.getByRole('treeitem', { name: /Other item 5/ })).toBeVisible();

  // Trigger search takeover (compact tier at 380px width) and filter to 2 rows.
  await page.getByRole('button', { name: 'Search items' }).click();
  const search = page.getByRole('searchbox', { name: 'Search items' });
  await search.fill('flight');
  await expect(page.getByRole('treeitem')).toHaveCount(2);

  const inspectList = async () => page.locator('[role="tree"] > div').evaluate((el: HTMLElement) => {
    const cs = getComputedStyle(el);
    const items = Array.from(el.querySelectorAll<HTMLElement>('[role="treeitem"]')).map((ti) => {
      const row = ti.querySelector<HTMLElement>('.noggin-row');
      return {
        tiW: ti.getBoundingClientRect().width,
        tiSW: ti.scrollWidth,
        rowW: row?.getBoundingClientRect().width ?? 0,
        rowSW: row?.scrollWidth ?? 0,
        rowRight: row?.getBoundingClientRect().right ?? 0,
        elRight: el.getBoundingClientRect().right,
      };
    });
    return {
      overflowX: cs.overflowX,
      overflowY: cs.overflowY,
      clientWidth: el.clientWidth,
      scrollWidth: el.scrollWidth,
      clientHeight: el.clientHeight,
      scrollHeight: el.scrollHeight,
      offsetHeight: el.offsetHeight,
      items,
    };
  });

  const beforeHover = await inspectList();
  expect(beforeHover.overflowX).toBe('hidden');
  expect(beforeHover.scrollWidth, JSON.stringify(beforeHover)).toBeLessThanOrEqual(beforeHover.clientWidth);
  expect(beforeHover.clientHeight, JSON.stringify(beforeHover)).toBe(beforeHover.offsetHeight);
  expect(beforeHover.items[1]!.rowSW, JSON.stringify(beforeHover)).toBeLessThanOrEqual(beforeHover.items[1]!.rowW);

  // Verify the last matching row sits completely inside the visible list viewport.
  const listBox = (await page.locator('[role="tree"] > div').boundingBox())!;
  const lastRow = page.getByRole('treeitem').last();
  const lastRowBox = (await lastRow.boundingBox())!;
  expect(lastRowBox.y + lastRowBox.height).toBeLessThanOrEqual(listBox.y + listBox.height + 0.5);

  // Also verify while hovering the last (long-titled) row, when StateButtons + CopyKey appear,
  // and at an ultra-narrow width (220px) where trailing controls exceed the row width.
  await lastRow.hover();
  const onHover = await inspectList();
  expect(onHover.scrollWidth, JSON.stringify(onHover)).toBeLessThanOrEqual(onHover.clientWidth);
  expect(onHover.clientHeight, JSON.stringify(onHover)).toBe(onHover.offsetHeight);

  await page.getByTestId('tree-host').evaluate((el: HTMLElement) => { el.style.width = '220px'; });
  await lastRow.hover();
  const narrowHover = await inspectList();
  expect(narrowHover.scrollWidth, JSON.stringify(narrowHover)).toBeLessThanOrEqual(narrowHover.clientWidth);
  expect(narrowHover.clientHeight, JSON.stringify(narrowHover)).toBe(narrowHover.offsetHeight);
});

