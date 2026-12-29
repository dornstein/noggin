import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';

import { StreamIcon, StreamsHelp } from '../internal/StreamsHelp';
import { HOVER_CLOSE_DELAY_MS, HOVER_OPEN_DELAY_MS } from '../internal/useHoverDwell';

const card = () => document.querySelector('.noggin-streams-card');
const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

describe('StreamsHelp', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  const setup = () => {
    render(<p><StreamsHelp text="Streams of active work" /></p>);
    return screen.getByRole('button', { name: 'Streams' });
  };

  it('explains streams once the pointer rests on the word, and closes after it leaves', async () => {
    const link = setup();
    expect(link.closest('p')).toHaveTextContent('Streams of active work');

    fireEvent.pointerEnter(link, { pointerType: 'mouse' });
    await wait(HOVER_OPEN_DELAY_MS - 50);
    expect(card()).toBeNull();
    await wait(100);
    expect(card()).toHaveTextContent('A stream is a piece of work that’s under way');
    expect(link).toHaveAccessibleDescription(/^A stream is .* You don’t create streams\./);

    fireEvent.pointerLeave(link, { pointerType: 'mouse' });
    await wait(HOVER_CLOSE_DELAY_MS + 50);
    expect(card()).toBeNull();
  });

  it('opens at once on click, stays open when clicked again, and closes on Escape', async () => {
    const link = setup();
    fireEvent.click(link);
    expect(card()).not.toBeNull();
    await wait(50);

    fireEvent.pointerDown(link, { pointerType: 'mouse' });
    expect(card()).not.toBeNull();
    fireEvent.click(link);
    expect(card()).not.toBeNull();

    fireEvent.keyDown(document, { key: 'Escape' });
    await wait(HOVER_OPEN_DELAY_MS + 50);
    expect(card()).toBeNull();
  });
});

describe('StreamIcon', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('explains streams on hover, and leaves clicks to the row it is in', async () => {
    const onRowClick = vi.fn();
    const onRowContextMenu = vi.fn();
    render(
      <div onClick={onRowClick} onContextMenu={onRowContextMenu}>
        <StreamIcon /> Redesign the website
      </div>,
    );
    const icon = screen.getByRole('img', { name: 'Stream' });

    fireEvent.pointerEnter(icon, { pointerType: 'mouse' });
    await wait(HOVER_OPEN_DELAY_MS + 50);
    expect(card()).toHaveTextContent('A stream is a piece of work that’s under way');

    fireEvent.click(card()!);
    fireEvent.contextMenu(card()!);
    expect(onRowClick).not.toHaveBeenCalled();
    expect(onRowContextMenu).not.toHaveBeenCalled();

    fireEvent.pointerDown(icon, { pointerType: 'mouse' });
    fireEvent.click(icon);
    await wait(HOVER_OPEN_DELAY_MS + 50);
    expect(onRowClick).toHaveBeenCalledOnce();
    expect(card()).toBeNull();
  });
});
