import { describe, expect, it, vi } from 'vitest';

import { createAutoOpen } from './auto-open.mjs';

const NOGGIN = 'file:///c:/work/.noggin.yaml';

function setup(overrides = {}) {
  const deps = {
    isEnabled: () => true,
    hasOpened: async () => false,
    isOpen: async () => false,
    open: vi.fn(async () => {}),
    onError: vi.fn(),
    ...overrides,
  };
  return { ...deps, autoOpen: createAutoOpen(deps) };
}

describe('createAutoOpen', () => {
  it('opens the noggin the chat touched, the first time only', async () => {
    const { autoOpen, open } = setup();
    await Promise.all([autoOpen.itemTouched(NOGGIN), autoOpen.itemTouched('file:///c:/other.yaml')]);
    await autoOpen.itemTouched(NOGGIN);
    expect(open.mock.calls).toEqual([[NOGGIN]]);
  });

  it.each([
    ['the setting is off', { isEnabled: () => false }],
    ['the chat has had the panel open before', { hasOpened: async () => true }],
    ['the panel is already open', { isOpen: async () => true }],
  ])("doesn't open it when %s", async (_why, overrides) => {
    const { autoOpen, open } = setup(overrides);
    await autoOpen.itemTouched(NOGGIN);
    expect(open).not.toHaveBeenCalled();
  });

  it("reports a panel that can't open, and doesn't try again", async () => {
    const error = new Error('no panels here');
    const open = vi.fn(async () => { throw error; });
    const { autoOpen, onError } = setup({ open });
    await autoOpen.itemTouched(NOGGIN);
    await autoOpen.itemTouched(NOGGIN);
    expect(onError.mock.calls).toEqual([[error]]);
    expect(open).toHaveBeenCalledTimes(1);
  });
});
