import { describe, it, expect } from 'vitest';
import { STATE_MARKS } from '@noggin/engine';
import { STATE_MARK } from '../internal/StateGlyph';

describe('STATE_MARK', () => {
  it("matches the engine's STATE_MARKS for every state", () => {
    expect(STATE_MARK).toEqual({ ...STATE_MARKS });
  });
});
