import * as vscode from 'vscode';
import {
  formatError,
  formatErrorText,
  formatTree,
  formatTarget,
  formatDeleteResult,
  providers,
  type Noggin,
  type Placement,
  type PlacementKind,
} from '../skills/noggin/noggin-api.mjs';
import { NogginHandle } from './noggin.js';

interface ToolDeps {
  handle: NogginHandle;
}

/** Changes made through these tools are attributed to the VS Code agent. */
const AGENT_BY = 'agent:vscode';

/**
 * Per-tool handler. Receives:
 *   - input:  the LM-provided JSON-Schema-validated arguments
 *   - noggin: the resolved Noggin (open VS Code noggin OR a transient
 *             opened from `input.noggin`); `null` for introspection
 *             tools (`noggin_providers`) that don't operate on a noggin
 *
 * Throwing surfaces as an error line; the returned value is rendered as
 * text by the tool's `format`.
 */
type ToolHandler = (input: any, noggin: Noggin | null) => unknown | Promise<unknown>;

/**
 * Tool descriptor. `needsNoggin` is true for the verbs that operate
 * on a noggin (everything except `noggin_providers`). When true, the
 * wrapper resolves `input.noggin` via the handle (defaulting to the
 * open noggin) and passes it to the handler. `format` renders the
 * handler's result as the text the model sees (the same text the MCP
 * server returns; see mcp/tools.mjs).
 */
interface ToolDef {
  handler: ToolHandler;
  needsNoggin: boolean;
  format: (data: any, input: any) => string;
}

const changedItem = (data: any) => formatTarget(data);

function placementFrom(input: any, opts: { required: boolean }): Placement | undefined {
  const kinds: PlacementKind[] = ['before', 'after', 'into'];
  const present = kinds.filter((k) => input?.[k]);
  if (present.length === 0) {
    if (opts.required) throw new Error('exactly one of before/after/into is required');
    return undefined;
  }
  if (present.length > 1) throw new Error('choose at most one of before/after/into');
  const kind = present[0]!;
  return { kind, anchor: String(input[kind]) };
}

function requirePath(input: any, tool: string): string {
  const p = typeof input?.path === 'string' ? input.path.trim() : '';
  if (!p) throw new Error(`${tool}: path is required`);
  return p;
}

const TOOLS: Record<string, ToolDef> = {
  noggin_show: {
    needsNoggin: true,
    format: (data, input) => formatTree(data, { notes: input?.withNotes === true }),
    handler: (input, noggin) => noggin!.show({
      path: typeof input?.path === 'string' && input.path ? input.path : undefined,
      withNotes: input?.withNotes === true,
      includeChildren: input?.noChildren === true ? false : undefined,
      withSiblings: input?.withSiblings === true || input?.withAll === true,
      withDescendants: input?.withDescendants === true || input?.withAll === true,
      by: AGENT_BY,
    }),
  },

  noggin_add: {
    needsNoggin: true,
    format: changedItem,
    handler: (input, noggin) => {
      const title = String(input?.title ?? '').trim();
      if (!title) throw new Error('noggin_add: title is required');
      let placement: Placement | undefined;
      try { placement = placementFrom(input, { required: false }); }
      catch (e) { throw new Error(`noggin_add: ${(e as Error).message}`); }
      return noggin!.add({ title, placement, by: AGENT_BY });
    },
  },

  noggin_done: {
    needsNoggin: true,
    format: changedItem,
    handler: (input, noggin) => noggin!.done({
      path: requirePath(input, 'noggin_done'),
      force: input?.force === true,
      closeAll: input?.closeAll === true,
      by: AGENT_BY,
    }),
  },

  noggin_edit: {
    needsNoggin: true,
    format: changedItem,
    handler: (input, noggin) => {
      const status = input?.status;
      const hasStatus = status !== undefined;
      const hasPaused = typeof input?.paused === 'boolean';
      const rawTitle = typeof input?.title === 'string' ? input.title : undefined;
      const hasTitle = typeof rawTitle === 'string' && rawTitle.trim() !== '';
      const hasPrerequisites = (input?.addPrerequisites?.length ?? 0) > 0 || (input?.removePrerequisites?.length ?? 0) > 0;
      if (!hasStatus && !hasPaused && !hasTitle && !hasPrerequisites) {
        throw new Error('noggin_edit: pass at least one of status, paused, title, addPrerequisites, or removePrerequisites');
      }
      return noggin!.edit({
        path: requirePath(input, 'noggin_edit'),
        status,
        paused: hasPaused ? input.paused : undefined,
        title: hasTitle ? rawTitle : undefined,
        addPrerequisites: input?.addPrerequisites,
        removePrerequisites: input?.removePrerequisites,
        force: input?.force === true,
        closeAll: input?.closeAll === true,
        by: AGENT_BY,
      });
    },
  },

  noggin_note: {
    needsNoggin: true,
    format: changedItem,
    handler: (input, noggin) => {
      const text = String(input?.text ?? '');
      if (!text.trim()) throw new Error('noggin_note: text is required');
      return noggin!.note({
        path: requirePath(input, 'noggin_note'),
        text,
        by: AGENT_BY,
      });
    },
  },

  noggin_move: {
    needsNoggin: true,
    format: changedItem,
    handler: (input, noggin) => {
      let placement: Placement;
      try { placement = placementFrom(input, { required: true })!; }
      catch (e) { throw new Error(`noggin_move: ${(e as Error).message}`); }
      return noggin!.move({
        path: requirePath(input, 'noggin_move'),
        placement,
        by: AGENT_BY,
      });
    },
  },

  noggin_delete: {
    needsNoggin: true,
    format: (data) => formatDeleteResult(data),
    handler: (input, noggin) => {
      return noggin!.delete({ path: requirePath(input, 'noggin_delete'), recursive: input?.recursive === true, by: AGENT_BY });
    },
  },

  noggin_where: {
    needsNoggin: true,
    format: (data) => String(data),
    handler: (_input, noggin) => noggin!.describe(),
  },

  noggin_providers: {
    needsNoggin: false,
    format: (data) => data.map((p: { scheme: string }) => `${p.scheme}://`).join('\n'),
    handler: () => providers.list(),
  },

  // noggin_copy stays at the handle level because it takes TWO
  // noggins (from + to) — the standard `noggin` arg + handle.resolve()
  // shape doesn't fit. handle.copy() applies the same defaulting rules
  // (each side defaults to the open noggin if omitted).
  noggin_copy: {
    needsNoggin: false,
    format: (data) => `Copied ${data.copied} item${data.copied === 1 ? '' : 's'}.`,
    handler: async (input, _noggin) => {
      const from = typeof input?.from === 'string' && input.from.trim() ? input.from.trim() : undefined;
      const to = typeof input?.to === 'string' && input.to.trim() ? input.to.trim() : undefined;
      if (!from && !to) {
        throw new Error('noggin_copy: pass at least one of `from` or `to` (the unspecified side defaults to the open noggin)');
      }
      // Stashed on the closure via the wrapper below.
      throw new Error('noggin_copy: wrapper should have intercepted this');
    },
  },
};

class NogginTool implements vscode.LanguageModelTool<any> {
  constructor(
    private readonly name: string,
    private readonly def: ToolDef,
    private readonly deps: ToolDeps,
  ) {}

  async invoke(
    options: vscode.LanguageModelToolInvocationOptions<any>,
    _token: vscode.CancellationToken,
  ): Promise<vscode.LanguageModelToolResult> {
    const verb = this.name.replace(/^noggin_/, '').replace(/_/g, '-');
    const input = options.input ?? {};
    try {
      let data: unknown;
      if (this.name === 'noggin_copy') {
        // Special-case: two noggins, both optional, both default to
        // the open one. handle.copy() owns the open/dispose lifecycle.
        data = await this.deps.handle.copy({
          from: typeof input.from === 'string' && input.from.trim() ? input.from.trim() : undefined,
          to: typeof input.to === 'string' && input.to.trim() ? input.to.trim() : undefined,
          by: AGENT_BY,
        });
      } else if (this.def.needsNoggin) {
        // Resolve the target noggin: input.noggin overrides, else the open one.
        const resolved = await this.deps.handle.resolve(
          typeof input.noggin === 'string' ? input.noggin : null,
        );
        try {
          data = await this.def.handler(input, resolved.noggin);
        } finally {
          await resolved.dispose();
        }
      } else {
        data = await this.def.handler(input, null);
      }
      return new vscode.LanguageModelToolResult([
        new vscode.LanguageModelTextPart(this.def.format(data, input)),
      ]);
    } catch (err) {
      const { error } = formatError({ verb, error: err });
      return new vscode.LanguageModelToolResult([
        new vscode.LanguageModelTextPart(formatErrorText(error)),
      ]);
    }
  }

  async prepareInvocation(
    options: vscode.LanguageModelToolInvocationPrepareOptions<any>,
    _token: vscode.CancellationToken,
  ): Promise<vscode.PreparedToolInvocation> {
    const summary = summarize(this.name, options.input);
    return { invocationMessage: summary };
  }
}

function summarize(name: string, input: any): string {
  const verb = name.replace(/^noggin_/, '').replace(/_/g, '-');
  const bits: string[] = [];
  if (input?.noggin) bits.push(`@${input.noggin}`);
  if (input?.path) bits.push(String(input.path));
  if (input?.title) bits.push(`"${input.title}"`);
  if (input?.text) bits.push(`"${truncate(String(input.text), 40)}"`);
  if (input?.state) bits.push(`--${input.state}`);
  if (input?.force) bits.push('--force');
  if (input?.closeAll) bits.push('--close-all');
  for (const p of input?.addPrerequisites ?? []) bits.push(`--add-prerequisite ${p}`);
  for (const p of input?.removePrerequisites ?? []) bits.push(`--remove-prerequisite ${p}`);
  for (const k of ['before', 'after', 'into', 'from', 'to']) {
    if (input?.[k]) bits.push(`--${k} ${input[k]}`);
  }
  return `noggin ${verb}${bits.length ? ' ' + bits.join(' ') : ''}`;
}

function truncate(s: string, max: number): string {
  return s.length <= max ? s : s.slice(0, max - 1) + '…';
}

export function registerLanguageModelTools(
  context: vscode.ExtensionContext,
  deps: ToolDeps,
): void {
  for (const [name, def] of Object.entries(TOOLS)) {
    context.subscriptions.push(
      vscode.lm.registerTool(name, new NogginTool(name, def, deps)),
    );
  }
}
