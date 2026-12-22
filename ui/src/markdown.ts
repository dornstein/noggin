// Markdown rendering used by both the notes list (read-only) and the
// note editor's preview pane. Lazy-imports `marked` so the bundle
// stays small for hosts that don't use markdown features yet.

import { marked } from 'marked';

export interface RenderMarkdownOptions {
  /** Convert single line breaks to `<br>` (true for chat-like notes, false for prose descriptions). Default true. */
  breaks?: boolean;
}

/** Render markdown to HTML. Trusted source (user's own notes/descriptions). */
export function renderMarkdown(src: string, opts?: RenderMarkdownOptions): string {
  if (!src) return '';
  const breaks = opts?.breaks ?? true;
  try {
    return marked.parse(src, { async: false, gfm: true, breaks }) as string;
  } catch {
    const escaped = escapeHtml(src);
    return breaks ? escaped.replace(/\n/g, '<br>') : escaped;
  }
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c] as string));
}
