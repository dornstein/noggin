// Renderer provider-flow helper tests (tier 1 · logic).
//
// The sidebar `+` menu drives file open/create through the host's
// provider flows (`provider.open` / `provider.create`) rather than
// picking + converting in the renderer.

import { describe, it, expect, vi, beforeEach } from 'vitest';

const { request } = vi.hoisted(() => ({ request: vi.fn() }));
vi.mock('../src/renderer/src/rpc-client', () => ({
  getRpcClient: () => ({ request }),
}));

import { open, create } from '../src/renderer/src/provider-flows';

beforeEach(() => { request.mockReset(); });

describe('renderer provider flows', () => {
  it('return the chosen location, or null when the user closed the dialog', async () => {
    request.mockResolvedValue({ location: 'file:///x.yaml' });
    expect(await open('file://')).toBe('file:///x.yaml');
    expect(request.mock.lastCall!.slice(0, 2)).toEqual(['provider.open', { scheme: 'file://' }]);
    expect(await create('file://')).toBe('file:///x.yaml');
    expect(request.mock.lastCall!.slice(0, 2)).toEqual(['provider.create', { scheme: 'file://' }]);

    request.mockResolvedValue({ location: null });
    expect(await open('file://')).toBeNull();
  });

  it('pass a failure on, so it can be shown', async () => {
    request.mockRejectedValue(new Error('disk full'));
    await expect(create('file://')).rejects.toThrow('disk full');
  });
});
