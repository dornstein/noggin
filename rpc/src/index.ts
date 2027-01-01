// Public surface of @noggin/rpc.
//
// Framework: envelopes, errors, transport, client, server, heartbeats.
// Protocol:  the typed noggin-rpc method table + notification shapes.
//
// Transport implementations live behind subpath exports so consumers
// that only need one don't pay for the others:
//
//   import { createMemoryTransportPair } from '@noggin/rpc/transports/memory';
//   import { createElectronIpcMainTransport } from '@noggin/rpc/transports/electron-ipc';
//   import { createPostMessageTransport } from '@noggin/rpc/transports/postmessage';

// Framework
export type {
  RpcRequest,
  RpcCancel,
  RpcResponse,
  RpcError,
  RpcErrorPayload,
  RpcNotification,
  RpcPing,
  RpcPong,
  RpcMessage,
} from './envelope.ts';
export {
  isRequest,
  isCancel,
  isResponse,
  isError,
  isNotification,
  isPing,
  isPong,
} from './envelope.ts';

export { NogginRpcError, toErrorPayload, type RpcFrameworkErrorCode } from './errors.ts';
export type { RpcDisposable, Transport } from './transport.ts';
export { RpcClient, type RpcClientOptions, type RpcRequestOptions, type HeartbeatOptions } from './client.ts';
export { RpcServer, type RpcServerOptions, type RpcHandler, type RpcRequestContext } from './server.ts';

// Phase 2: server adapter
export {
  createNogginRpcServer,
  type CreateNogginRpcServerOptions,
  type NogginRpcServer,
  type IdentityLookup,
  type ProviderFlows,
} from './server-adapter.ts';

// An app's own requests and updates
export {
  createAppClient,
  type AppClient,
  type AppRequestHandlers,
  type AppRequestTypes,
  type AppUpdateTypes,
} from './app-channel.ts';

// Phase 3: client-side noggin handle. Implements the engine's `Noggin`
// interface so UI components consume it identically to an in-process
// noggin.
export {
  RemoteNoggin,
  remoteVerbs,
  type RemoteNogginOptions,
} from './remote-noggin.ts';
export {
  openRemoteNoggin,
  type OpenRemoteNogginOptions,
} from './open-remote-noggin.ts';

// Client-side helper for the `provider.open` / `provider.create`
// RPC methods (host-driven native dialogs). Shared by every UI host
// so the request/response + cancel-shaped-null handling lives once.
export {
  createProviderFlowsClient,
  type ProviderFlowsClient,
} from './provider-flows-client.ts';

// Client-side SettingsStore over the `settings.*` RPC methods.
export {
  createRemoteSettings,
  type RemoteSettingsStore,
} from './remote-settings.ts';

// Protocol surface
export type {
  RpcProtocol,
  RpcNotifications,
  RpcMethod,
  RpcRequestOf,
  RpcResponseOf,
  RpcNotificationMethod,
  RpcNotificationOf,
  SessionId,
  SubscriptionId,
  // noggin.*
  NogginOpenRequest,
  NogginOpenResponse,
  NogginCloseRequest,
  NogginCloseResponse,
  NogginSnapshotRequest,
  NogginSnapshotResponse,
  NogginShowRequest,
  NogginShowResponse,
  NogginSubscribeRequest,
  NogginSubscribeResponse,
  NogginUnsubscribeRequest,
  NogginUnsubscribeResponse,
  NogginChangedNotification,
  NogginErroredNotification,
  // verb.*
  VerbRequest,
  VerbAddRequest,
  VerbMoveRequest,
  VerbDoneRequest,
  VerbEditRequest,
  VerbNoteRequest,
  VerbDeleteRequest,
  VerbLinkRequest,
  VerbSetInstructionsRequest,
  VerbSetSkillRequest,
  VerbDeleteSkillRequest,
  VerbArchiveCollaboratorRequest,
  VerbSetCollaboratorAppearanceRequest,
  VerbReplaceCollaboratorRequest,
  VerbCopyRequest,
  VerbViewResponse,
  // provider.*
  ProviderDescriptor,
  ProviderInstance,
  ProviderListRequest,
  ProviderListResponse,
  ProviderCreateRequest,
  ProviderCreateResponse,
  ProviderOpenRequest,
  ProviderOpenResponse,
  ProviderListInstancesRequest,
  ProviderListInstancesResponse,
  ProviderDescribeRequest,
  ProviderDescribeResponse,
  // settings.*
  SettingsValuesRequest,
  SettingsValuesResponse,
  SettingsSetRequest,
  SettingsSetResponse,
  SettingsChangedNotification,
  // engine type re-exports
  Attachment,
  Item,
  ItemKey,
  ItemPath,
  ChangeEvent,
  CurrentTreeView,
  DeleteResult,
  CopyResult,
  CopyOptions,
  NogginDocument,
  NogginErrorCode,
  // identity.*
  IdentityAccountSource,
  IdentityCurrentRequest,
  IdentityCurrentResponse,
  IdentityFindRequest,
  IdentityFindResponse,
} from './protocol.ts';

export { feedbackUrl } from './feedback.ts';
