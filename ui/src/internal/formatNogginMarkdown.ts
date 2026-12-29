import type { Noggin } from '@noggin/engine';
import type { NogginNode } from '../types';
import { itemFor, projectTree } from '../treeOps';
import { formatAttachmentDisplay } from './attachments';
import { STATE_MARK, stateOf } from './StateGlyph';

function documentRows(nodes: readonly NogginNode[], depth = 0): Array<{ node: NogginNode; depth: number }> {
  return nodes.flatMap((node) => [
    { node, depth },
    ...(node.linkTo ? [] : documentRows(node.children, depth + 1)),
  ]);
}

export function formatNogginMarkdown(noggin: Noggin, title: string, includeNotes: boolean): string {
  const rows = documentRows(projectTree(noggin));
  const canonical = new Map(rows.filter(({ node }) => !node.linkTo).map(({ node }) => [node.key, node]));
  const blocks = [`# ${title}`];

  if (!rows.length) blocks.push('This noggin has no items.');
  for (const { node, depth } of rows) {
    const state = stateOf(node);
    const hashes = '#'.repeat(Math.min(depth + 2, 6));
    blocks.push(`${hashes} ${node.path} ${STATE_MARK[state]} ${node.title || '(untitled)'}`);

    if (node.linkTo) {
      const target = canonical.get(node.linkTo);
      blocks.push(target ? `Linked item · See ${target.path}` : 'Linked item');
      continue;
    }

    const item = itemFor(noggin, node.key);
    if (item?.description?.trim()) blocks.push(item.description.trim());
    const prerequisites = (item?.after ?? []).flatMap((key) => {
      const prerequisite = canonical.get(key);
      return prerequisite ? [`${STATE_MARK[stateOf(prerequisite)]} ${prerequisite.path} ${prerequisite.title || '(untitled)'}`] : [];
    });
    if (prerequisites.length) {
      blocks.push(`${state === 'waiting' ? 'Waiting on' : 'Prerequisites'}: ${prerequisites.join(', ')}`);
    }
    if (item?.attachments?.length) {
      const links = item.attachments.map((a) => `[${a.label || formatAttachmentDisplay(a).primary}](${a.target})`);
      blocks.push(`Attachments: ${links.join(', ')}`);
    }
    if (includeNotes) {
      const notes = (item?.history ?? [])
        .filter((entry) => entry.kind === 'note')
        .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
      for (const note of notes) {
        const timestamp = new Date(note.timestamp).toLocaleString(undefined, {
          year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
        });
        const body = note.text.trim();
        blocks.push(body ? `*${timestamp}*\n\n${body}` : `*${timestamp}*`);
      }
    }
  }

  const instructions = noggin.instructions.trim();
  if (instructions) blocks.push('## Instructions', instructions);
  return `${blocks.join('\n\n')}\n`;
}
