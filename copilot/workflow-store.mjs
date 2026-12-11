// Local persistence for workflow-executed noggin skill runs
// (`~/.noggin/workflows.json`, or `$NOGGIN_HOME/workflows.json`).
//
// Keeps workflow status, captured Markdown output, errors, and unread state
// strictly out of `.noggin.yaml` while surviving canvas reloads and chat switches.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { withFileLock } from '../settings/src/file-lock.ts';

export const WORKFLOW_STORE_FORMAT = 'noggin-workflows';
export const WORKFLOW_STORE_VERSION = 1;
const MAX_RUNS = 200;

const VALID_STATUSES = new Set([
  'pending',
  'running',
  'completed',
  'paused',
  'halted',
  'cancelled',
  'error',
]);

const ACTIVE_STATUSES = new Set(['pending', 'running', 'paused']);

export function defaultWorkflowStorePath(env = process.env) {
  const home = env.NOGGIN_HOME?.trim() || path.join(os.homedir(), '.noggin');
  return path.resolve(home, 'workflows.json');
}

export function normalizeWorkflowUri(uri) {
  const trimmed = String(uri ?? '').trim();
  if (/^file:\/\/\/[A-Za-z]:/.test(trimmed)) {
    return trimmed.replace(/^file:\/\/\/([A-Za-z]):/, (_m, d) => `file:///${d.toLowerCase()}:`);
  }
  return trimmed;
}

export function sanitizeWorkflowRun(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const runId = typeof raw.runId === 'string' ? raw.runId.trim() : '';
  const nogginUri = typeof raw.nogginUri === 'string' ? raw.nogginUri.trim() : '';
  const skillName = typeof raw.skillName === 'string' ? raw.skillName.trim() : '';
  if (!runId || !nogginUri || !skillName) return null;

  const collaboratorId = typeof raw.collaboratorId === 'string' && raw.collaboratorId.trim()
    ? raw.collaboratorId.trim()
    : `workflow:copilot/${runId}`;
  const status = VALID_STATUSES.has(raw.status) ? raw.status : 'error';
  const now = new Date().toISOString();
  const createdAt = typeof raw.createdAt === 'string' && raw.createdAt.trim() ? raw.createdAt.trim() : now;
  const updatedAt = typeof raw.updatedAt === 'string' && raw.updatedAt.trim() ? raw.updatedAt.trim() : createdAt;

  const out = {
    runId,
    collaboratorId,
    nogginUri,
    skillName,
    status,
    createdAt,
    updatedAt,
  };
  if (typeof raw.displayName === 'string' && raw.displayName.trim()) {
    out.displayName = raw.displayName.trim();
  }
  if (typeof raw.itemKey === 'string' && raw.itemKey.trim()) out.itemKey = raw.itemKey.trim();
  if (typeof raw.itemLabel === 'string' && raw.itemLabel.trim()) out.itemLabel = raw.itemLabel.trim();
  if (typeof raw.extraInstructions === 'string' && raw.extraInstructions.trim()) {
    out.extraInstructions = raw.extraInstructions.trim();
  }
  if (typeof raw.sessionId === 'string' && raw.sessionId.trim()) out.sessionId = raw.sessionId.trim();
  if (typeof raw.phase === 'string' && raw.phase.trim()) out.phase = raw.phase.trim();
  if (typeof raw.latestActivity === 'string' && raw.latestActivity.trim()) {
    out.latestActivity = raw.latestActivity.trim();
  }
  if (typeof raw.completedAt === 'string' && raw.completedAt.trim()) out.completedAt = raw.completedAt.trim();
  if (typeof raw.durationMs === 'number' && Number.isFinite(raw.durationMs) && raw.durationMs >= 0) {
    out.durationMs = Math.round(raw.durationMs);
  }
  if (typeof raw.output === 'string') out.output = raw.output;
  if (typeof raw.error === 'string' && raw.error.trim()) out.error = raw.error.trim();
  if (typeof raw.unread === 'boolean') out.unread = raw.unread;
  if (raw.archived === true) out.archived = true;
  return out;
}

export function sanitizeWorkflowStoreDoc(raw) {
  const seen = new Set();
  const runs = [];
  if (raw && typeof raw === 'object' && Array.isArray(raw.runs)) {
    for (const entry of raw.runs) {
      const clean = sanitizeWorkflowRun(entry);
      if (!clean || seen.has(clean.runId)) continue;
      seen.add(clean.runId);
      runs.push(clean);
    }
  }
  runs.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  if (runs.length > MAX_RUNS) {
    const active = runs.filter((r) => ACTIVE_STATUSES.has(r.status));
    const settled = runs.filter((r) => !ACTIVE_STATUSES.has(r.status));
    const kept = [...active, ...settled].slice(0, MAX_RUNS);
    kept.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return {
      format: WORKFLOW_STORE_FORMAT,
      version: WORKFLOW_STORE_VERSION,
      runs: kept,
    };
  }
  return {
    format: WORKFLOW_STORE_FORMAT,
    version: WORKFLOW_STORE_VERSION,
    runs,
  };
}

export function openWorkflowStore({
  filePath = defaultWorkflowStorePath(),
  onError,
} = {}) {
  const resolvedPath = path.resolve(filePath);
  const fileName = path.basename(resolvedPath);
  const dirPath = path.dirname(resolvedPath);
  let writeTail = Promise.resolve();
  const listeners = new Set();
  let watcher = null;
  let watchTimer = null;
  let lastSeenJson = '';

  function readDocSync() {
    try {
      if (!fs.existsSync(resolvedPath)) return sanitizeWorkflowStoreDoc(null);
      const parsed = JSON.parse(fs.readFileSync(resolvedPath, 'utf8'));
      if (parsed?.format !== WORKFLOW_STORE_FORMAT || parsed?.version !== WORKFLOW_STORE_VERSION) {
        return sanitizeWorkflowStoreDoc(null);
      }
      return sanitizeWorkflowStoreDoc(parsed);
    } catch (error) {
      onError?.(error);
      return sanitizeWorkflowStoreDoc(null);
    }
  }

  function emit(runs) {
    const json = JSON.stringify(runs);
    if (json === lastSeenJson) return;
    lastSeenJson = json;
    for (const listener of [...listeners]) {
      try { listener(runs); } catch { /* listener error shouldn't break watch */ }
    }
  }

  function writeDocSync(doc) {
    const clean = sanitizeWorkflowStoreDoc(doc);
    const json = JSON.stringify(clean, null, 2) + '\n';
    fs.mkdirSync(dirPath, { recursive: true });
    const tmp = `${resolvedPath}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2, 8)}.tmp`;
    fs.writeFileSync(tmp, json, 'utf8');
    fs.renameSync(tmp, resolvedPath);
    emit(clean.runs);
    return clean;
  }

  function ensureWatching() {
    if (watcher) return;
    try {
      fs.mkdirSync(dirPath, { recursive: true });
      lastSeenJson = JSON.stringify(readDocSync().runs);
      watcher = fs.watch(dirPath, (_eventType, changedName) => {
        if (changedName && changedName.toString() !== fileName && !changedName.toString().startsWith(`${fileName}.`)) {
          return;
        }
        if (watchTimer) clearTimeout(watchTimer);
        watchTimer = setTimeout(() => {
          watchTimer = null;
          emit(readDocSync().runs);
        }, 40);
        watchTimer.unref?.();
      });
      watcher.unref?.();
    } catch (error) {
      onError?.(error);
    }
  }

  function stopWatchingIfIdle() {
    if (listeners.size > 0) return;
    if (watchTimer) {
      clearTimeout(watchTimer);
      watchTimer = null;
    }
    if (watcher) {
      try { watcher.close(); } catch { /* ignore */ }
      watcher = null;
    }
  }

  function enqueue(task) {
    const next = writeTail.then(() => task());
    writeTail = next.catch(() => {});
    return next;
  }

  return {
    path: resolvedPath,
    readAll() {
      return readDocSync().runs;
    },
    get(runId) {
      if (!runId) return null;
      return readDocSync().runs.find((r) => r.runId === runId) ?? null;
    },
    async upsert(patch) {
      if (!patch || typeof patch.runId !== 'string' || !patch.runId.trim()) {
        throw new Error('workflow runId is required');
      }
      return enqueue(() => withFileLock(resolvedPath, () => {
        const doc = readDocSync();
        const idx = doc.runs.findIndex((r) => r.runId === patch.runId);
        const now = new Date().toISOString();
        const merged = idx >= 0
          ? { ...doc.runs[idx], ...patch, updatedAt: patch.updatedAt ?? now }
          : { ...patch, createdAt: patch.createdAt ?? now, updatedAt: patch.updatedAt ?? now };
        const clean = sanitizeWorkflowRun(merged);
        if (!clean) throw new Error(`invalid workflow run record for ${patch.runId}`);
        const nextRuns = idx >= 0
          ? doc.runs.map((r, i) => (i === idx ? clean : r))
          : [clean, ...doc.runs];
        writeDocSync({ ...doc, runs: nextRuns });
        return clean;
      }));
    },
    async remove(runId) {
      if (!runId) return false;
      return enqueue(() => withFileLock(resolvedPath, () => {
        const doc = readDocSync();
        const nextRuns = doc.runs.filter((r) => r.runId !== runId);
        if (nextRuns.length === doc.runs.length) return false;
        writeDocSync({ ...doc, runs: nextRuns });
        return true;
      }));
    },
    async markRead(runId) {
      if (!runId) return null;
      return enqueue(() => withFileLock(resolvedPath, () => {
        const doc = readDocSync();
        const idx = doc.runs.findIndex((r) => r.runId === runId);
        if (idx < 0) return null;
        if (doc.runs[idx].unread === false) return doc.runs[idx];
        const updated = { ...doc.runs[idx], unread: false };
        const nextRuns = doc.runs.map((r, i) => (i === idx ? updated : r));
        writeDocSync({ ...doc, runs: nextRuns });
        return updated;
      }));
    },
    async setArchived(runId, archived = true, extraPatch = undefined) {
      if (!runId) return null;
      return enqueue(() => withFileLock(resolvedPath, () => {
        const doc = readDocSync();
        const idx = doc.runs.findIndex((r) => r.runId === runId);
        if (idx < 0) return null;
        const cur = doc.runs[idx];
        const next = { ...cur, ...(extraPatch ?? {}) };
        if (archived) {
          next.archived = true;
          next.unread = false;
        } else {
          delete next.archived;
        }
        const clean = sanitizeWorkflowRun(next);
        if (!clean) return cur;
        const nextRuns = doc.runs.map((r, i) => (i === idx ? clean : r));
        writeDocSync({ ...doc, runs: nextRuns });
        return clean;
      }));
    },
    onDidChange(listener) {
      listeners.add(listener);
      ensureWatching();
      return {
        dispose() {
          listeners.delete(listener);
          stopWatchingIfIdle();
        },
      };
    },
    dispose() {
      listeners.clear();
      stopWatchingIfIdle();
    },
  };
}
