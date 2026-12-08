import type { NogginNode } from '@noggin/ui';

// VS Code SymbolKind.Constant (neutral lined-card Codicon).
const SYMBOL_KIND_CONSTANT = 13;

export interface DraggedSymbol {
  fsPath: string;
  name: string;
  kind: number;
  range: {
    startLineNumber: number;
    startColumn: number;
    endLineNumber: number;
    endColumn: number;
  };
}

function formatDraggedItemName(node: NogginNode): string {
  const title = node.title || '(untitled)';
  const keyPart = node.linkTo ? `${node.key} → ${node.linkTo}` : node.key;
  return `${title} [${keyPart}]`;
}

// VS Code identifies application/vnd.code.symbols attachments strictly by
// `${fsPath}:${startLineNumber}` (ignoring symbol name and columns). Hash the
// canonical item key into a deterministic positive 31-bit line number so
// distinct items get distinct IDs while keeping a zero-width range (no YAML
// leaked into the prompt) and deduplicating re-drags of the same item.
function symbolLineForKey(key: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return ((hash >>> 0) % 0x7fffffff) + 1;
}

export function buildDraggedSymbol(fsPath: string, node: NogginNode): DraggedSymbol {
  const line = symbolLineForKey(node.linkTo ?? node.key);
  return {
    fsPath,
    name: formatDraggedItemName(node),
    kind: SYMBOL_KIND_CONSTANT,
    range: { startLineNumber: line, startColumn: 1, endLineNumber: line, endColumn: 1 },
  };
}
