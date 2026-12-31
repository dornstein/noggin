// What a person does in a demo, with a pointer that shows it. It only uses
// what's on the screen, the way the user would.

import { atPace } from '../../internal/pace.js';
import type { Stage } from '../framework.js';
import { find, rowOf } from './screen.js';

const MOVE_MS = 450;
const PRESS_MS = 160;
const TYPE_MS = 45;
const LINGER_MS = 1200;

const MOUSE = { bubbles: true, cancelable: true, button: 0, pointerType: 'mouse' } as const;

export class Person {
  private pointer: HTMLElement | null = null;
  private lingering: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly stage: Stage<unknown>) {
    stage.stopped.addEventListener('abort', () => this.leave(), { once: true });
  }

  private leave(): void {
    clearTimeout(this.lingering);
    this.pointer?.remove();
    this.pointer = null;
  }

  private async moveTo(target: Element): Promise<{ clientX: number; clientY: number }> {
    clearTimeout(this.lingering);
    let pointer = this.pointer;
    if (!pointer) {
      pointer = document.createElement('div');
      pointer.className = 'noggin-demo-pointer';
      pointer.ariaHidden = 'true';
      pointer.innerHTML = '<svg viewBox="0 0 18 18" width="18" height="18"><path d="M2 1.5v13l3.4-3.2 2.2 5 2.3-1-2.2-4.9h4.8z" fill="#fff" stroke="#111" stroke-width="1.2" stroke-linejoin="round"/></svg>';
      pointer.style.translate = `${innerWidth / 2}px ${innerHeight / 2}px`;
      document.body.append(pointer);
      this.pointer = pointer;
    }
    const box = target.getBoundingClientRect();
    const clientX = box.left + Math.min(box.width / 2, 60);
    const clientY = box.top + box.height / 2;
    const from = pointer.style.translate;
    pointer.style.translate = `${clientX}px ${clientY}px`;
    pointer.animate?.({ translate: [from, pointer.style.translate] }, { duration: MOVE_MS, easing: 'cubic-bezier(0.4, 0, 0.2, 1)' });
    await this.stage.wait(MOVE_MS);
    return { clientX, clientY };
  }

  private async click(target: HTMLElement): Promise<void> {
    const at = { ...MOUSE, ...await this.moveTo(target), detail: 1 };
    this.pointer?.classList.add('is-pressed');
    await this.stage.wait(PRESS_MS);
    this.pointer?.classList.remove('is-pressed');
    target.dispatchEvent(new PointerEvent('pointerdown', at));
    // A real press also moves the keyboard here.
    if (target.dispatchEvent(new MouseEvent('mousedown', at))) {
      target.closest<HTMLElement>('button, input, textarea, [tabindex]')?.focus({ preventScroll: true });
    }
    target.dispatchEvent(new PointerEvent('pointerup', at));
    target.dispatchEvent(new MouseEvent('mouseup', at));
    target.dispatchEvent(new MouseEvent('click', at));
    this.lingering = setTimeout(() => this.leave(), atPace(LINGER_MS));
    await this.stage.wait(250);
  }

  /** Click something. `what` is how to say it when it's not there. */
  async clickOn(look: () => HTMLElement | null | undefined, what: string): Promise<void> {
    await this.click(await find(this.stage, look, what));
  }

  /** Choose something from the menu that's open, by what it says. */
  async pick(command: string): Promise<void> {
    await this.clickOn(() => [...document.querySelectorAll<HTMLElement>('[role="menu"] [role^="menuitem"]')].find((entry) => (
      entry.getAttribute('aria-disabled') !== 'true'
      && (entry.ariaLabel ?? entry.querySelector('.ctx-label')?.textContent ?? entry.textContent)?.trim() === command
    )), `“${command}” in the menu`);
  }

  /** Select an item, with the keyboard on it. */
  async select(itemKey: string): Promise<void> {
    await this.clickOn(() => rowOf(itemKey), 'the item on the screen');
  }

  /** Choose something from an item's menu, by the name it has there. */
  async choose(itemKey: string, command: string): Promise<void> {
    const row = await find(this.stage, () => rowOf(itemKey), 'the item on the screen');
    await this.moveTo(row);
    row.dispatchEvent(new PointerEvent('pointerover', MOUSE));
    row.dispatchEvent(new MouseEvent('mouseover', MOUSE));
    row.dispatchEvent(new PointerEvent('pointermove', MOUSE));
    row.dispatchEvent(new MouseEvent('mousemove', MOUSE));
    const around = row.closest('.noggin-orient-gutter-row') ?? row.closest('[role="treeitem"]') ?? row.parentElement!;
    await this.click(await find(this.stage, () => around.querySelector<HTMLElement>('[aria-label="More actions"]'), "the item's menu"));
    await this.click(await find(
      this.stage,
      () => [...document.querySelectorAll<HTMLElement>('.noggin-actions-popover button')].find((button) => button.ariaLabel === command),
      `“${command}” in the item's menu`,
    ));
  }

  /** Type where the cursor is. */
  async type(text: string): Promise<void> {
    const field = await find(this.stage, () => {
      const { activeElement } = document;
      return activeElement instanceof HTMLInputElement || activeElement instanceof HTMLTextAreaElement ? activeElement : null;
    }, 'anywhere to type');
    // React only notices a change made with the field's own setter.
    const setValue = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')!.set!;
    for (let length = 1; length <= text.length; length++) {
      await this.stage.wait(TYPE_MS);
      setValue.call(field, text.slice(0, length));
      field.dispatchEvent(new InputEvent('input', { bubbles: true }));
    }
    await this.stage.wait(300);
  }

  async press(key: string, held: { ctrlKey?: boolean } = {}): Promise<void> {
    document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key, ...held, bubbles: true, cancelable: true }));
    await this.stage.wait(300);
  }

  /** Add an item with quick add: in a state, or next to the selected item. */
  async quickAdd(text: string, { state, as }: { state?: string; as?: 'Add as child' | 'Add as peer' } = {}): Promise<void> {
    const box = () => document.querySelector<HTMLElement>('textarea.noggin-quick-add-input');
    if (!box()) await this.clickOn(() => document.querySelector<HTMLElement>('button.noggin-quick-add-trigger'), 'quick add');
    if (state) {
      await this.clickOn(() => document.querySelector<HTMLElement>('.noggin-quick-add-state-btn'), "quick add's state");
      await this.pick(state);
    }
    await this.clickOn(box, 'quick add');
    await this.type(text);
    if (!as) return this.press('Enter');
    await this.clickOn(() => document.querySelector<HTMLElement>('.noggin-quick-add-more'), 'the ways to add');
    await this.pick(as);
  }

  private card(cardId: string): Promise<HTMLElement> {
    return find(this.stage, () => document.querySelector<HTMLElement>(`[data-notification-id="${CSS.escape(cardId)}"]`), 'the card');
  }

  async dismiss(cardId: string): Promise<void> {
    const card = await this.card(cardId);
    await this.clickOn(() => card.querySelector<HTMLElement>('button[aria-label^="Dismiss"]'), 'how to dismiss the card');
  }

  /** Answer a card with one of its choices, opening it first if it's closed. */
  async answer(cardId: string, choice: string): Promise<void> {
    const card = await this.card(cardId);
    const button = () => [...card.querySelectorAll<HTMLElement>('button')].find(({ textContent }) => textContent?.trim() === choice);
    if (!button()) await this.click(await find(this.stage, () => card.querySelector<HTMLElement>('[aria-expanded="false"]'), 'how to open the question'));
    const answer = await find(this.stage, button, `the “${choice}” button`);
    await this.stage.wait(600);
    await this.click(answer);
  }
}
