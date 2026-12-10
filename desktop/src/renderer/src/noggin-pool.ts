// Multi-noggin RemoteNoggin session pool for Desktop.
//
// Maintains one live `RemoteNoggin` handle per open URI in the stack:
// opens lazily as panes are added, subscribes to live changes and
// errors (including missing-file detection), projects trees on change,
// and disposes cleanly when a pane is closed or the window unmounts.

import { useCallback, useEffect, useReducer, useRef } from 'react';

import { openRemoteNoggin } from '@noggin/rpc';
import {
  projectTree,
  uiErrorMessage,
  type NogginNode,
  type NogginPaneData,
} from '@noggin/ui';
import type { Noggin, NogginError } from '@noggin/engine';

import { getRpcClient } from './rpc-client';

function errorText(err: unknown): string {
  if (err && typeof err === 'object' && 'code' in err) return uiErrorMessage(err as NogginError);
  return err instanceof Error ? err.message : String(err);
}

function isMissingFileError(err: unknown): boolean {
  const code = err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code) : '';
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return code === 'ENOENT' || /ENOENT|no such file|not found/i.test(msg);
}

export interface DesktopPaneSession {
  uri: string;
  noggin: Noggin | null;
  nodes: NogginNode[];
  tick: number;
  loading: boolean;
  error: string | null;
  missing: boolean;
  title: string | null;
  dispose: () => void;
}

export interface MultiNogginPool {
  getSession(uri: string): DesktopPaneSession | undefined;
  getPaneData(uri: string): NogginPaneData;
  reloadUri(uri: string): void;
  metadataByUri(): Record<string, { title?: string; itemsDone?: number; itemsTotal?: number }>;
  version: number;
}

export function useMultiNogginPool(openUris: readonly string[]): MultiNogginPool {
  const mapRef = useRef<Map<string, DesktopPaneSession>>(new Map());
  const [version, bump] = useReducer((x: number) => x + 1, 0);

  const openHandle = useCallback((uri: string, opts: { forceReload?: boolean } = {}) => {
    const existing = mapRef.current.get(uri);
    if (existing && !opts.forceReload) return;
    if (existing) existing.dispose();

    let cancelled = false;
    let opened: Noggin | null = null;
    const subs: { dispose(): void }[] = [];

    const session: DesktopPaneSession = {
      uri,
      noggin: null,
      nodes: [],
      tick: (existing?.tick ?? 0) + 1,
      loading: true,
      error: null,
      missing: false,
      title: existing?.title ?? null,
      dispose: () => {
        cancelled = true;
        for (const s of subs) s.dispose();
        subs.length = 0;
        if (opened) {
          const toClose = opened;
          opened = null;
          void toClose.dispose();
        }
      },
    };
    mapRef.current.set(uri, session);
    bump();

    void (async () => {
      try {
        const client = getRpcClient();
        const n = await openRemoteNoggin({ client, location: uri, by: 'user' });
        if (cancelled) {
          await n.dispose();
          return;
        }
        opened = n;
        session.noggin = n;
        session.nodes = projectTree(n);
        session.loading = false;
        session.error = null;
        session.missing = false;
        session.title = n.title ?? null;
        session.tick += 1;

        subs.push(n.onDidChange(() => {
          session.nodes = projectTree(n);
          session.title = n.title ?? null;
          session.tick += 1;
          bump();
        }));
        subs.push(n.onDidError((err: NogginError) => {
          session.error = errorText(err);
          session.missing = isMissingFileError(err);
          session.tick += 1;
          bump();
        }));
        bump();
      } catch (err) {
        if (cancelled) return;
        session.loading = false;
        session.error = errorText(err);
        session.missing = isMissingFileError(err);
        session.tick += 1;
        bump();
      }
    })();
  }, []);

  const urisKey = openUris.join('\0');
  useEffect(() => {
    const desired = new Set(openUris);
    for (const [uri, session] of [...mapRef.current.entries()]) {
      if (!desired.has(uri)) {
        session.dispose();
        mapRef.current.delete(uri);
      }
    }
    for (const uri of desired) {
      if (!mapRef.current.has(uri)) {
        openHandle(uri);
      }
    }
    bump();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urisKey, openHandle]);

  useEffect(() => () => {
    for (const session of mapRef.current.values()) session.dispose();
    mapRef.current.clear();
  }, []);

  const getSession = useCallback((uri: string) => mapRef.current.get(uri), []);

  const getPaneData = useCallback((uri: string): NogginPaneData => {
    const s = mapRef.current.get(uri);
    return {
      uri,
      noggin: s?.noggin ?? null,
      tick: s?.tick ?? 0,
      loading: s?.loading ?? false,
      error: s?.error ?? null,
      missing: s?.missing ?? false,
      title: s?.title ?? null,
    };
  }, []);

  const reloadUri = useCallback((uri: string) => {
    openHandle(uri, { forceReload: true });
  }, [openHandle]);

  const metadataByUri = useCallback(() => {
    const out: Record<string, { title?: string; itemsDone?: number; itemsTotal?: number }> = {};
    for (const [uri, s] of mapRef.current.entries()) {
      if (s.noggin) {
        let total = 0;
        let done = 0;
        for (const item of s.noggin.items) {
          if ('linkTo' in item) continue;
          total += 1;
          if (item.status === 'done') done += 1;
        }
        out[uri] = { title: s.noggin.title ?? undefined, itemsDone: done, itemsTotal: total };
      } else if (s.title) {
        out[uri] = { title: s.title };
      }
    }
    return out;
  }, []);

  return { getSession, getPaneData, reloadUri, metadataByUri, version };
}
