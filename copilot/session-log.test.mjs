import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { readFirstPrompt, readRequest, readTitle } from './session-log.mjs';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'noggin-session-log-'));
afterEach(() => fs.rmSync(path.join(home, 'session-state'), { recursive: true, force: true }));

const event = (type, content, extra = {}) => JSON.stringify({ type, data: { content, ...extra.data }, ...(extra.agentId ? { agentId: extra.agentId } : {}) });
function write(lines) {
  const dir = path.join(home, 'session-state', 'c1');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'events.jsonl'), lines.join('\n') + '\n');
}
function read(lines, opts, isMatch) {
  write(lines);
  return readRequest('c1', isMatch, { copilotHome: home, ...opts });
}

describe('readRequest', () => {
  const log = [
    event('user.message', 'first'),
    event('assistant.message', 'first answer'),
    event('user.message', 'build it — größe 📦'),
    event('assistant.message', 'started'),
    event('user.message', 'also this', { data: { delivery: 'steering' } }),
    event('assistant.message', 'half done ✅'),
    event('assistant.message', 'subagent talk', { agentId: 'a1' }),
    event('assistant.message', '   '),
    event('tool.execution_start', undefined, { data: { toolName: 'grep', arguments: { pattern: '"user.message"' } } }),
    '{"type":"assistant.message","data":{"content":"cut of',
  ];

  it('finds the current request and its last message, wherever the chunks fall', () => {
    for (const chunkBytes of [1, 7, 64, 1 << 20]) {
      expect(read(log, { chunkBytes })).toEqual({ prompt: 'build it — größe 📦', reply: 'half done ✅' });
    }
  });

  it("doesn't pass off an earlier request's answer as this one's, and copes with nothing to read", () => {
    expect(read([...log.slice(0, 2), event('user.message', 'second')])).toEqual({ prompt: 'second' });
    expect(read([''])).toEqual({});
    expect(readRequest('nope', undefined, { copilotHome: home })).toEqual({});
    expect(readRequest(undefined)).toEqual({});
  });

  it('looks further back for a particular request', () => {
    expect(read(log, {}, (prompt) => prompt === 'first')).toEqual({ prompt: 'first', reply: 'first answer' });
    expect(read(log, {}, () => false)).toEqual({});
  });

  it('gives up on a request that started too far back', () => {
    const long = [event('user.message', 'long ago'), ...Array(50).fill(event('tool.execution_complete', 'x'.repeat(100))), event('assistant.message', 'latest')];
    expect(read(long, { chunkBytes: 256, maxBytes: 1024 })).toEqual({});
  });
});

describe('readTitle and readFirstPrompt', () => {
  it('find the newest title and the first prompt, reading no more than they may', () => {
    const opts = { copilotHome: home };
    write([
      event('session.title_changed', undefined, { data: { title: 'Old name' } }),
      event('user.message', 'what a subagent was asked', { agentId: 'a1' }),
      event('user.message', 'first'),
      event('tool.execution_start', undefined, { data: { toolName: 'rename_chat', arguments: { title: 'New name' } } }),
      event('user.message', 'second, which mentions rename_chat'),
    ]);
    expect(readTitle('c1', { ...opts, chunkBytes: 16 })).toBe('New name');
    expect(readFirstPrompt('c1', opts)).toBe('first');
    expect(readTitle('c1', { ...opts, chunkBytes: 16, maxBytes: 32 })).toBeUndefined();
    expect(readFirstPrompt('c1', { ...opts, maxBytes: 100 })).toBeUndefined();
    expect(readTitle('nope', opts)).toBeUndefined();
    expect(readFirstPrompt('nope', opts)).toBeUndefined();
  });
});
