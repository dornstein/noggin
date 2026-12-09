import { createElement } from 'react';
import { render } from '@testing-library/react';
import { describe, it, expect } from 'vitest';
import { STATE_MARKS } from '@noggin/engine';
import { STATE_MARK, StateGlyph, stateLabelOf, underlyingStateOf } from '../internal/StateGlyph';

describe('STATE_MARK', () => {
  it("matches the engine's STATE_MARKS for every state", () => {
    expect(STATE_MARK).toEqual({ ...STATE_MARKS });
  });
});

describe('underlyingStateOf and stateLabelOf', () => {
  it('resolves the underlying live state for archived items', () => {
    expect(underlyingStateOf({ status: 'done' })).toBe('done');
    expect(underlyingStateOf({ status: 'draft' })).toBe('draft');
    expect(underlyingStateOf({ status: 'in_progress', paused: true })).toBe('paused');
    expect(underlyingStateOf({ status: 'pending', waiting: true })).toBe('waiting');
    expect(underlyingStateOf({ status: 'pending' })).toBe('ready');
  });

  it('formats archived labels with their underlying state', () => {
    expect(stateLabelOf({ status: 'done', archived: true })).toBe('Archived (Done)');
    expect(stateLabelOf({ status: 'draft', archived: true })).toBe('Archived (Draft)');
    expect(stateLabelOf({ status: 'pending', paused: true, archived: true })).toBe('Archived (Paused)');
    expect(stateLabelOf({ status: 'done', archived: false })).toBe('Done');
  });
});

describe('<StateGlyph>', () => {
  it('wraps the underlying state glyph inside the archived Banker\'s Box overlay', () => {
    const { container } = render(createElement(StateGlyph, { state: 'done', archived: true }));
    const glyph = container.querySelector('.noggin-state-glyph');
    expect(glyph).toHaveClass('is-archived');
    expect(glyph).not.toHaveClass('is-archived-empty');
    expect(glyph?.querySelector('.noggin-state-glyph-inner')?.textContent).toBe('✓');
  });

  it('renders an empty Banker\'s Box with handle for standalone archived state', () => {
    const { container } = render(createElement(StateGlyph, { state: 'archived' }));
    const glyph = container.querySelector('.noggin-state-glyph');
    expect(glyph).toHaveClass('is-archived', 'is-archived-empty');
    expect(glyph?.querySelector('.noggin-state-glyph-handle')).not.toBeNull();
    expect(glyph?.querySelector('.noggin-state-glyph-inner')).toBeNull();
  });

  it('renders non-archived glyphs unchanged', () => {
    const { container } = render(createElement(StateGlyph, { state: 'draft' }));
    const glyph = container.querySelector('.noggin-state-glyph');
    expect(glyph).not.toHaveClass('is-archived');
    expect(glyph?.textContent).toBe('◌');
  });
});
