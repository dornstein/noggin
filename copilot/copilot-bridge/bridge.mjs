// Everything noggin asks of Copilot, and everything it hears from it.
//
// Copilot's session stays in here. Others get functions, and pass a `signal`
// to the ones that can be canceled. Aborting it uses the cancel the SDK
// documents for that call, and the call then rejects with the signal's reason,
// so whoever aborted it can tell a cancel from a failure. A call that finished
// anyway still gives its result.
//
// Never cancel with `session.abort()`: it stops the agent's whole turn.
//
// Knows nothing about noggins, or about VS Code's tools.

import { randomUUID } from 'node:crypto';

/** How long a canceled call gets to say how it ended. */
const CANCEL_GRACE_MS = 2_000;
const FIND_CALL_EVERY_MS = 100;

const NO_SESSIONS = [
  /method not found/i,
  /session management.*(?:disabled|unavailable|not enabled|not supported)/i,
  /creation handler|no.*create handler|sessionCreationHandler/i,
  /session\.management\.create.*(?:not available|unavailable|disabled|not supported)/i,
];

const delay = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

const trimmed = (value) => (typeof value === 'string' && value.trim() ? value.trim() : null);

/** The error for something this version of Copilot, or the app around it, can't do. */
export function unavailable(message, cause) {
  return Object.assign(new Error(message, { cause }), { code: 'unavailable' });
}

/**
 * Do some work, and when `signal` aborts, ask whatever is doing it to `stop`.
 * The work then still answers for itself, because it may have finished anyway,
 * unless that takes too long.
 *
 * @template T
 * @param {() => Promise<T>} work
 * @param {{ signal?: AbortSignal, stop?: () => unknown, graceMs?: number }} [options]
 * @returns {Promise<T>}
 */
export async function cancelable(work, { signal, stop = () => {}, graceMs = CANCEL_GRACE_MS } = {}) {
  if (!signal) return work();
  signal.throwIfAborted();
  let onAbort;
  let timer;
  const givenUp = new Promise((_, reject) => {
    onAbort = () => {
      Promise.resolve().then(stop).catch(() => {});
      timer = setTimeout(() => reject(signal.reason), graceMs);
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
  try {
    return await Promise.race([work(), givenUp]);
  } catch (error) {
    throw signal.aborted ? signal.reason : error;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', onAbort);
  }
}

/** A tool's answer as text. Throws when the tool says it failed. */
function readToolResult(name, result) {
  if (typeof result === 'string') return result;
  const text = result?.textResultForLlm;
  if (result?.resultType && result.resultType !== 'success') {
    throw Object.assign(new Error(String(result.error || text || `${name} failed`)), { toolText: text });
  }
  return text ?? '';
}

function isToolMissing(name, error) {
  return error?.code === -32601
    || new RegExp(`unknown tool.*${name}|tool.*${name}.*(?:not found|does not exist)|${name}.*(?:not available|unavailable|not supported)`, 'i').test(String(error?.message ?? error));
}

/**
 * @param {object} sdk
 * @param {(config: object) => Promise<object>} sdk.joinSession
 * @param {(declaration: object) => object} [sdk.createCanvas]
 * @param {new (code: string, message: string) => Error} [sdk.CanvasError]
 * @param {number} [sdk.graceMs]
 */
export function createCopilotBridge({ joinSession, createCanvas, CanvasError, graceMs }) {
  let onJoined;
  const joined = new Promise((resolve) => { onJoined = resolve; });

  return {
    /**
     * Become part of the chat. Everything else here waits for this.
     *
     * @param {{ panel?: object, tools?: object[], hooks?: object, commands?: object[] }} [parts]
     */
    async join({ panel, tools = [], hooks, commands = [] } = {}) {
      onJoined(await joinSession({
        canvases: panel ? [createCanvas(panel)] : [],
        tools,
        hooks,
        interaction: { commands },
      }));
    },

    conversationId: async () => (await joined).sessionId,

    /** Hear of one kind of event, or of every event without a `type`. */
    on(...typeAndListener) {
      void joined.then((session) => session.on(...typeAndListener));
    },

    /** Say something in the chat. */
    async log(message, options) {
      await (await joined).log(message, options);
    },

    async readWorkspace() {
      const found = await (await joined).rpc.workspaces.getWorkspace().catch(() => undefined);
      return { cwd: trimmed(found?.workspace?.cwd), branch: trimmed(found?.workspace?.branch) };
    },

    /** The agent's own todos, or null where Copilot doesn't keep any. */
    async readTodos() {
      const { plan } = (await joined).rpc;
      return typeof plan?.readSqlTodosWithDependencies === 'function' ? plan.readSqlTodosWithDependencies() : null;
    },

    /** Messages the agent hasn't got to yet. */
    readPendingMessages: async () => (await joined).rpc.queue.pendingItems(),

    isAutopilot: async () => (await (await joined).rpc.mode.get()) === 'autopilot',

    /** Whether tools run without the user being asked. */
    async allowsAllTools() {
      try {
        return (await (await joined).rpc.permissions.getMode())?.mode === 'allow-all';
      } catch {
        return false;
      }
    },

    async switchOffMcpServer(serverName) {
      await (await joined).rpc.mcp.disable({ serverName });
    },

    /** Restart this extension. */
    async reload() {
      const session = await joined;
      try {
        await session.rpc.extensions.reload();
      } catch (error) {
        // Reloading closes this process's connection before ending it, so an
        // answer that never came means it worked.
        const message = String(error?.message ?? error);
        if (error?.code !== -32097 && !/connection (?:got )?disposed|connection is closed/i.test(message)) throw error;
      }
    },

    // ── Asking the user ────────────────────────────────────────────────

    async openForm(request) {
      const session = await joined;
      if (!session.capabilities?.ui?.elicitation) throw unavailable('forms are not available here');
      return session.rpc.ui.elicitation(request);
    },

    /** @returns {Promise<string | null | undefined>} The option picked, null for none, or undefined where this can't be asked. */
    async pickOne(question, options) {
      const session = await joined;
      if (!session.capabilities?.ui?.elicitation) return undefined;
      return await session.ui.select(question, options) || null;
    },

    // ── Panels ─────────────────────────────────────────────────────────

    /** The error a panel's `open` throws, for the agent to read. */
    panelError: (code, message) => new CanvasError(code, message),

    /** The open panels of one kind. Empty where Copilot can't say. */
    async listPanels(canvasId) {
      try {
        const { openCanvases } = await (await joined).rpc.canvas.listOpen();
        return (openCanvases ?? []).filter((panel) => panel.canvasId === canvasId);
      } catch {
        return [];
      }
    },

    /** Open a panel, or refresh the one with this `instanceId`. */
    async openPanel({ canvasId, instanceId, extensionId, input }) {
      await (await joined).rpc.canvas.open({ canvasId, ...(extensionId ? { extensionId } : {}), instanceId, input: input ?? {} });
    },

    async closePanel(instanceId) {
      try {
        await (await joined).rpc.canvas.close({ instanceId });
      } catch { /* already closed, or Copilot can't close it */ }
    },

    // ── Work that can be canceled ──────────────────────────────────────

    /** Send this chat a message, as the user. Canceling takes it back unless the agent has answered it. */
    send({ prompt, displayPrompt }, { signal } = {}) {
      return cancelable(async () => {
        const session = await joined;
        const messageId = await session.send({ prompt, displayPrompt });
        if (!signal?.aborted) return;
        const { removed } = await session.rpc.queue.withdrawMessage({ messageId, expectedPrompt: prompt });
        if (removed) throw signal.reason;
      }, { signal, graceMs });
    },

    /** Ask the model something the chat never sees. */
    askModel({ serverName, systemPrompt, prompt, maxTokens }, { signal } = {}) {
      const requestId = randomUUID();
      return cancelable(async () => {
        const { action, result, error } = await (await joined).rpc.mcp.executeSampling({
          requestId,
          serverName,
          mcpRequestId: 1,
          request: { systemPrompt, messages: [{ role: 'user', content: { type: 'text', text: prompt } }], maxTokens },
        });
        if (action !== 'success') throw new Error(error ?? `sampling ${action}`);
        return String(result?.content?.text ?? '');
      }, {
        signal,
        graceMs,
        stop: async () => (await joined).rpc.mcp.cancelSamplingExecution({ requestId }),
      });
    },

    /** Whether `startSession` works here. */
    async canStartSessions() {
      try {
        const { management } = (await joined).rpc;
        if (typeof management?.configure !== 'function' || typeof management?.create !== 'function') return false;
        const policy = await management.configure({});
        return Boolean(policy?.enabled && policy?.create);
      } catch {
        return false;
      }
    },

    /** Start a session without VS Code. Copilot has no cancel for this, so canceling only stops waiting. */
    startSession({ prompt, name, cwd }, { signal } = {}) {
      return cancelable(async () => {
        try {
          const created = await (await joined).rpc.management.create({ prompt, name, ...(cwd ? { cwd } : {}) });
          return created?.sessionId ? { sessionId: created.sessionId } : {};
        } catch (error) {
          const message = String(error?.message ?? error);
          throw error?.code === -32601 || NO_SESSIONS.some((re) => re.test(message)) ? unavailable(message, error) : error;
        }
      }, { signal, graceMs });
    },

    /** Whether this chat has a tool. Undefined until its tools have loaded, or where Copilot can't say. */
    async hasTool(name) {
      try {
        const { tools } = await (await joined).rpc.tools.getCurrentMetadata();
        return tools?.some((tool) => tool.name === name);
      } catch {
        return undefined;
      }
    },

    /**
     * Run one of the tools the app around Copilot offers, for whoever knows
     * that app. Canceling ends the call, and tells the tool.
     *
     * @returns {Promise<string>} The tool's answer.
     */
    callTool(name, args, { signal } = {}) {
      // Copilot's own prefix for calls the agent didn't make: hooks.mjs doesn't count those as the agent working.
      const toolCallId = signal && `direct-${randomUUID()}`;
      let isOver = false;
      return cancelable(async () => {
        const { tools } = (await joined).rpc;
        if (typeof tools?.execute !== 'function') throw unavailable(`${name} isn't available here.`);
        try {
          return readToolResult(name, await tools.execute({ name, arguments: args, ...(toolCallId ? { toolCallId } : {}) }));
        } catch (error) {
          throw isToolMissing(name, error) ? unavailable(error.message, error) : error;
        } finally {
          isOver = true;
        }
      }, {
        signal,
        graceMs,
        stop: async () => {
          const { tools } = (await joined).rpc;
          // Canceled right away, it may not be listed yet, so look more than once.
          for (let waited = 0; !isOver && waited < CANCEL_GRACE_MS; waited += FIND_CALL_EVERY_MS) {
            const call = (await tools.listPendingRequests()).items.find((item) => item.toolCallId === toolCallId);
            if (call) {
              await tools.handlePendingToolCall({ requestId: call.requestId, error: 'Canceled' });
              return;
            }
            await delay(FIND_CALL_EVERY_MS);
          }
        },
      });
    },
  };
}
