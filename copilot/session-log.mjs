// Reads a chat's own event log
// (`~/.copilot/session-state/<conversation>/events.jsonl`). Logs grow to
// hundreds of megabytes, so never read a whole one: read backwards from the
// end, or forwards from the start, and stop as soon as possible.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const CHUNK_BYTES = 1 << 20;
const MAX_BYTES = 64 << 20;
const FIRST_PROMPT_BYTES = 4 << 20;
const NEWLINE = 10;

/** Yields a file's lines from last to first, as Buffers, giving up after `maxBytes`. */
function* linesFromEnd(fd, size, { chunkBytes, maxBytes }) {
  let position = size;
  // The start of the line that began in the chunk before.
  let rest = Buffer.alloc(0);
  while (position > 0 && size - position < maxBytes) {
    const length = Math.min(chunkBytes, position);
    position -= length;
    const chunk = Buffer.allocUnsafe(length + rest.length);
    fs.readSync(fd, chunk, 0, length, position);
    rest.copy(chunk, length);
    let end = chunk.length;
    for (let i = chunk.lastIndexOf(NEWLINE); i >= 0; i = i > 0 ? chunk.lastIndexOf(NEWLINE, i - 1) : -1) {
      if (end > i + 1) yield chunk.subarray(i + 1, end);
      end = i;
    }
    rest = Buffer.from(chunk.subarray(0, end));
  }
  if (position === 0 && rest.length > 0) yield rest;
}

const defaultCopilotHome = () => process.env.COPILOT_HOME || path.join(os.homedir(), '.copilot');
const logPath = (copilotHome, conversationId) => path.join(copilotHome, 'session-state', conversationId, 'events.jsonl');

/** The newest title a chat was given, or undefined if there's none near the end of its log. */
export function readTitle(conversationId, {
  copilotHome = defaultCopilotHome(),
  chunkBytes = CHUNK_BYTES,
  maxBytes = MAX_BYTES,
} = {}) {
  if (!conversationId) return undefined;
  let fd;
  try {
    fd = fs.openSync(logPath(copilotHome, conversationId), 'r');
    for (const line of linesFromEnd(fd, fs.fstatSync(fd).size, { chunkBytes, maxBytes })) {
      if (!line.includes('session.title_changed') && !line.includes('rename_chat')) continue;
      let event;
      try { event = JSON.parse(line.toString('utf8')); } catch { continue; }
      const title = event.type === 'session.title_changed' ? event.data?.title
        : event.type === 'tool.execution_start' && event.data?.toolName === 'rename_chat' ? event.data.arguments?.title
          : undefined;
      if (typeof title === 'string' && title.trim()) return title;
    }
    return undefined;
  } catch {
    return undefined;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

/** The first thing a chat was asked, or undefined if it isn't near the start of its log. */
export function readFirstPrompt(conversationId, { copilotHome = defaultCopilotHome(), maxBytes = FIRST_PROMPT_BYTES } = {}) {
  if (!conversationId) return undefined;
  let fd;
  try {
    fd = fs.openSync(logPath(copilotHome, conversationId), 'r');
    const start = Buffer.allocUnsafe(Math.min(maxBytes, fs.fstatSync(fd).size));
    const length = fs.readSync(fd, start, 0, start.length, 0);
    for (const line of start.toString('utf8', 0, length).split('\n')) {
      if (!line.includes('"user.message"')) continue;
      let event;
      try { event = JSON.parse(line); } catch { continue; }
      const content = event.data?.content;
      if (event.type === 'user.message' && !event.agentId && typeof content === 'string' && content.trim()) return content;
    }
    return undefined;
  } catch {
    return undefined;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

/**
 * A chat's newest request, or its newest whose prompt `isMatch`: what it was
 * asked, and the last thing it said before it was asked something else.
 * Subagents and steering are part of the request.
 *
 * @returns {{ prompt?: string, reply?: string }}
 */
export function readRequest(conversationId, isMatch = () => true, {
  copilotHome = defaultCopilotHome(),
  chunkBytes = CHUNK_BYTES,
  maxBytes = MAX_BYTES,
} = {}) {
  if (!conversationId) return {};
  let fd;
  try {
    fd = fs.openSync(logPath(copilotHome, conversationId), 'r');
    let reply;
    for (const line of linesFromEnd(fd, fs.fstatSync(fd).size, { chunkBytes, maxBytes })) {
      const isPrompt = line.includes('"user.message"');
      if (!isPrompt && (reply !== undefined || !line.includes('"assistant.message"'))) continue;
      let event;
      try { event = JSON.parse(line.toString('utf8')); } catch { continue; }
      const content = event.data?.content;
      if (event.agentId || typeof content !== 'string' || !content.trim()) continue;
      if (event.type === 'assistant.message') reply ??= content;
      else if (event.type === 'user.message' && event.data.delivery !== 'steering') {
        if (isMatch(content)) return { prompt: content, ...(reply !== undefined ? { reply } : {}) };
        reply = undefined;
      }
    }
    return {};
  } catch {
    return {};
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}
