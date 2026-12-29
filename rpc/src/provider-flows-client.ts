// createProviderFlowsClient — client-side helper for the
// `provider.open` / `provider.create` RPC methods: a provider's native
// "open" / "create" flow, driven by the host process rather than the
// sandboxed UI.

import type { RpcClient, RpcRequestOptions } from './client.ts';
import type { ProviderCreateResponse, ProviderOpenResponse } from './protocol.ts';

/**
 * @public
 * Client-side handle for driving a provider's host-side open/create
 * flows. Returned by {@link createProviderFlowsClient}. Each resolves to
 * a canonical location, or null when the user closed the host's dialog
 * without choosing. Like any request, it rejects when it's canceled
 * through `options.signal` or fails.
 */
export interface ProviderFlowsClient {
  /** Run the provider's "open" flow for `scheme` (e.g. `'file://'`). */
  open(scheme: string, hints?: Record<string, unknown>, options?: RpcRequestOptions): Promise<string | null>;
  /** Run the provider's "create" flow for `scheme`. */
  create(scheme: string, hints?: Record<string, unknown>, options?: RpcRequestOptions): Promise<string | null>;
}

/**
 * @public
 * Build a {@link ProviderFlowsClient} bound to `client`.
 */
export function createProviderFlowsClient(client: RpcClient): ProviderFlowsClient {
  return {
    async open(scheme, hints, options) {
      return (await client.request<ProviderOpenResponse>('provider.open', { scheme, hints }, options)).location;
    },
    async create(scheme, hints, options) {
      return (await client.request<ProviderCreateResponse>('provider.create', { scheme, hints }, options)).location;
    },
  };
}
