// An app's own requests and updates.
//
// Besides noggins and settings, an app's UI asks its backend for things
// only that app has, such as reloading or opening a chat. They travel
// here like everything else, so they cancel and fail the same way. This
// file doesn't know what any of them are: each app's UI declares its own
// list, and its backend answers it.
//
//   // the app's UI
//   export type PanelRequests = { 'chat.open': (params: { chatId: string }) => void };
//   export type PanelUpdates = { stale: { reason: string } };
//   const app = createAppClient<PanelRequests, PanelUpdates>(client);
//   await app.request('chat.open', { chatId }, { signal });
//   app.onUpdate('stale', ({ reason }) => …);
//
//   // its backend
//   const server = createNogginRpcServer<PanelRequests, PanelUpdates>({
//     transport,
//     requests: { 'chat.open': ({ chatId }, { signal }) => openChat(chatId, signal) },
//   });
//   server.sendUpdate('stale', { reason });

import type { RpcClient, RpcRequestOptions } from './client.ts';
import type { RpcRequestContext } from './server.ts';
import type { RpcDisposable } from './transport.ts';

/** Keeps an app's names apart from the protocol's own. */
export const APP_PREFIX = 'app.';

/** @public What an app's UI can ask for: each request's name, with a
 *  function type giving its params and its answer. */
export type AppRequestTypes<Requests> = { [Name in keyof Requests]: (params: never) => unknown };

/** @public What an app's backend can send unasked: each update's name and
 *  its data. */
export type AppUpdateTypes<Updates> = { [Name in keyof Updates]: unknown };

/** @public An app's backend's answer to each of its UI's requests. */
export type AppRequestHandlers<Requests extends AppRequestTypes<Requests>> = {
  [Name in keyof Requests]: (
    params: Parameters<Requests[Name]>[0],
    context: RpcRequestContext,
  ) => ReturnType<Requests[Name]> | Promise<ReturnType<Requests[Name]>>;
};

/** @public An app's UI's end of its own requests and updates. */
export interface AppClient<Requests extends AppRequestTypes<Requests>, Updates extends AppUpdateTypes<Updates>> {
  /** Cancels and fails like any other {@link RpcClient} request. */
  request<Name extends keyof Requests & string>(
    name: Name,
    params: Parameters<Requests[Name]>[0],
    options?: RpcRequestOptions,
  ): Promise<ReturnType<Requests[Name]>>;
  onUpdate<Name extends keyof Updates & string>(name: Name, handler: (data: Updates[Name]) => void): RpcDisposable;
}

/** @public Make an app's own requests over the connection its noggins use. */
export function createAppClient<
  Requests extends AppRequestTypes<Requests>,
  Updates extends AppUpdateTypes<Updates>,
>(client: RpcClient): AppClient<Requests, Updates> {
  return {
    request: (name, params, options) => client.request(APP_PREFIX + name, params, options),
    onUpdate: (name, handler) => client.onNotification((method, data) => {
      if (method === APP_PREFIX + name) handler(data as Updates[typeof name]);
    }),
  };
}
