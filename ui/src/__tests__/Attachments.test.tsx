import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { verbs } from '@noggin/engine';
import { openMemoryNoggin } from '@noggin/engine/providers/memory';

import { NogginBanner } from '../NogginBanner';
import { NogginDetails } from '../NogginDetails';
import { NogginTree } from '../NogginTree';
import { createNogginActions } from '../actions';
import { detailsItemAt, projectTree } from '../treeOps';
import { formatNogginMarkdown, NogginMarkdown } from '../internal/NogginMarkdown';
import { describeHistoryEntry } from '../internal/timelineView';
import { formatAttachmentDisplay, formatUnresolvedDropMessage } from '../internal/attachments';
import { withBy } from './withBy';

function createDataTransfer(opts: {
  types?: string[];
  files?: File[];
  data?: Record<string, string>;
}): DataTransfer {
  const data = opts.data ?? {};
  const files = opts.files ?? [];
  const types = opts.types ?? [
    ...(files.length ? ['Files'] : []),
    ...Object.keys(data),
  ];
  return {
    types,
    files,
    items: files.map((f) => ({ kind: 'file', type: f.type, getAsFile: () => f })),
    dropEffect: 'none',
    getData: (type: string) => data[type] ?? '',
  } as unknown as DataTransfer;
}

describe('item attachments UI', () => {
  it('formats URL and file attachment labels and subtitles consistently', () => {
    expect(formatAttachmentDisplay({ target: 'https://datatracker.ietf.org/doc/draft-ietf-oauth-v2-1/', label: 'OAuth 2.1 RFC' }))
      .toMatchObject({ kind: 'url', primary: 'OAuth 2.1 RFC', secondary: 'datatracker.ietf.org' });
    expect(formatAttachmentDisplay({ target: 'https://github.com/dornstein/noggin/pull/2' }))
      .toEqual({
        kind: 'url',
        primary: 'github.com/dornstein/noggin/pull/2',
        tooltip: 'https://github.com/dornstein/noggin/pull/2',
      });
    expect(formatAttachmentDisplay({ target: 'src/auth/token-refresh.ts' }))
      .toMatchObject({ kind: 'file', primary: 'token-refresh.ts', secondary: 'src/auth/token-refresh.ts' });
  });

  it('adds, opens, removes, and drops attachments in NogginDetails while keeping Description then Note Composer first in DOM', async () => {
    const user = userEvent.setup();
    const noggin = withBy(await openMemoryNoggin());
    const key = (await verbs.add(noggin, { by: 'user', title: 'Build OAuth token refresh' })).targetKey!;
    const actions = createNogginActions(noggin);
    const onOpenAttachment = vi.fn();
    const normalizeAttachmentTarget = vi.fn(async (raw: string) =>
      raw.startsWith('/repo/') ? raw.slice('/repo/'.length) : raw,
    );

    const renderDetails = () => detailsItemAt(noggin, projectTree(noggin), key);
    const { container, rerender } = render(
      <NogginDetails
        item={renderDetails()}
        actions={actions}
        onOpenAttachment={onOpenAttachment}
        resolveDroppedFile={(f) => `/repo/docs/${f.name}`}
        normalizeAttachmentTarget={normalizeAttachmentTarget}
      />,
    );

    // Description and note composer precede aside and history in the DOM so narrow layout keeps them on top.
    const body = container.querySelector('.noggin-details-body')!;
    const children = Array.from(body.children);
    expect(children[0]).toHaveClass('noggin-details-description');
    expect(children[1]).toHaveClass('noggin-note-composer');
    expect(children[2]).toHaveClass('noggin-details-aside');
    expect(children[3]).toHaveClass('noggin-details-main');

    // Empty state renders compact drop strip + Add button.
    expect(screen.getByText('Drop file or URL')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Add attachment' }));
    await user.type(screen.getByLabelText('Attachment URL or file path'), 'https://example.com/rfc');
    await user.type(screen.getByLabelText('Attachment label (optional)'), 'OAuth 2.1 RFC');
    await user.click(screen.getByRole('button', { name: 'Add' }));

    await waitFor(() => expect(noggin.findByKey(key)).toMatchObject({
      attachments: [{ target: 'https://example.com/rfc', label: 'OAuth 2.1 RFC' }],
    }));

    rerender(
      <NogginDetails
        item={renderDetails()}
        actions={actions}
        onOpenAttachment={onOpenAttachment}
        resolveDroppedFile={(f) => `/repo/docs/${f.name}`}
        normalizeAttachmentTarget={normalizeAttachmentTarget}
      />,
    );

    // Click opens attachment through host handler.
    await user.click(screen.getByRole('button', { name: /^OAuth 2\.1 RFC/ }));
    expect(onOpenAttachment).toHaveBeenCalledWith({ target: 'https://example.com/rfc', label: 'OAuth 2.1 RFC' }, { signal: expect.any(AbortSignal) });

    // Dropping a file onto the Attachments card normalizes and attaches it.
    const dropZone = container.querySelector('[data-attachment-drop-zone="true"]')!;
    const file = new File(['hello'], 'auth-flow.md', { type: 'text/markdown' });
    const dt = createDataTransfer({ files: [file] });
    fireEvent.dragEnter(dropZone, { dataTransfer: dt });
    expect(dropZone).toHaveClass('is-drag-over');
    await act(async () => {
      fireEvent.drop(dropZone, { dataTransfer: dt });
    });

    await waitFor(() => expect(noggin.findByKey(key)).toMatchObject({
      attachments: [
        { target: 'https://example.com/rfc', label: 'OAuth 2.1 RFC' },
        { target: 'docs/auth-flow.md' },
      ],
    }));

    rerender(
      <NogginDetails
        item={renderDetails()}
        actions={actions}
        onOpenAttachment={onOpenAttachment}
        resolveDroppedFile={(f) => `/repo/docs/${f.name}`}
        normalizeAttachmentTarget={normalizeAttachmentTarget}
      />,
    );

    // Remove one attachment via hover button.
    await user.click(screen.getByRole('button', { name: 'Remove attachment "auth-flow.md"' }));
    await waitFor(() => expect(noggin.findByKey(key)).toMatchObject({
      attachments: [{ target: 'https://example.com/rfc', label: 'OAuth 2.1 RFC' }],
    }));

    // Dropping a file whose path can't be read shows on the item.
    const unlocatedFile = new File(['abc'], 'mystery.json', { type: 'application/json' });
    const unlocatedDt = createDataTransfer({ files: [unlocatedFile] });
    rerender(
      <NogginDetails
        item={renderDetails()}
        actions={actions}
        onOpenAttachment={onOpenAttachment}
        resolveDroppedFile={async () => null}
        normalizeAttachmentTarget={normalizeAttachmentTarget}
      />,
    );
    await act(async () => {
      fireEvent.drop(container.querySelector('[data-attachment-drop-zone="true"]')!, { dataTransfer: unlocatedDt });
    });
    expect(formatUnresolvedDropMessage(['a.json'], 'use the menu')).toMatch(/paste into \+ Add, or use the menu\.$/);
    await user.click(await screen.findByRole('button', { name: 'Attaching failed' }));
    const popup = await screen.findByRole('dialog', { name: 'Attaching failed' });
    expect(popup).toHaveTextContent(/mystery\.json.*paste into \+ Add\./);
    await user.click(within(popup).getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByRole('button', { name: 'Attaching failed' })).toBeNull();

    await noggin.dispose();
  });

  it('renders NogginBanner with explicit Dismiss button without dismissing on text click', async () => {
    const user = userEvent.setup();
    const onDismiss = vi.fn();
    render(<NogginBanner tone="error" onDismiss={onDismiss}>Something went wrong</NogginBanner>);

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Something went wrong');

    // Clicking the message text keeps it selectable and does not dismiss.
    await user.click(screen.getByText('Something went wrong'));
    expect(onDismiss).not.toHaveBeenCalled();

    // Clicking the explicit dismiss button dismisses.
    await user.click(within(alert).getByRole('button', { name: 'Dismiss' }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('attaches externally dropped URLs/files directly onto a NogginTree row without adding rest-state row badges', async () => {
    const noggin = withBy(await openMemoryNoggin());
    const key = (await verbs.add(noggin, { by: 'user', title: 'Add retry backoff' })).targetKey!;
    await verbs.edit(noggin, { by: 'user', key, addAttachments: ['src/retry.ts'] });
    const actions = createNogginActions(noggin);

    const { container } = render(
      <NogginTree
        nodes={projectTree(noggin)}
        actions={actions}
        onSelect={() => {}}
        listWidth={480}
        listHeight={200}
      />,
    );

    const row = container.querySelector('.noggin-row')!;
    // No rest-state attachment badge on tree rows.
    expect(row.querySelector('.noggin-drop-label')).toBeNull();
    expect(row.textContent).not.toContain('src/retry.ts');

    const dt = createDataTransfer({
      types: ['text/uri-list'],
      data: { 'text/uri-list': '# comment\nhttps://github.com/dornstein/noggin/pull/2\n' },
    });
    fireEvent.dragOver(row, { dataTransfer: dt });
    expect(row).toHaveClass('drop-into');
    expect(within(row as HTMLElement).getByText(/Attach to “Add retry backoff”/)).toBeInTheDocument();

    await act(async () => {
      fireEvent.drop(row, { dataTransfer: dt });
    });

    await waitFor(() => expect(noggin.findByKey(key)).toMatchObject({
      attachments: [
        { target: 'src/retry.ts' },
        { target: 'https://github.com/dornstein/noggin/pull/2' },
      ],
    }));

    await noggin.dispose();
  });

  it('renders attachments in Markdown source + preview and describes attachment history entries', async () => {
    const noggin = await openMemoryNoggin();
    const key = (await verbs.add(noggin, { by: 'user', title: 'Spec review' })).targetKey!;
    await verbs.edit(noggin, {
      by: 'user',
      key,
      addAttachments: [
        { target: 'https://example.com/rfc', label: 'OAuth 2.1 RFC' },
        'docs/plans/auth.md',
      ],
    });

    const md = formatNogginMarkdown(noggin, { show: 'path', includeNotes: true });
    expect(md).toContain('Attachments: [OAuth 2.1 RFC](https://example.com/rfc), [auth.md](docs/plans/auth.md)');

    const onOpenAttachment = vi.fn();
    render(<NogginMarkdown noggin={noggin} show="path" onOpenAttachment={onOpenAttachment} />);
    const link = screen.getByRole('link', { name: 'OAuth 2.1 RFC' });
    onOpenAttachment.mockRejectedValueOnce(new Error('No browser'));
    fireEvent.click(link);
    expect(onOpenAttachment).toHaveBeenCalledWith({ target: 'https://example.com/rfc', label: 'OAuth 2.1 RFC' }, { signal: expect.any(AbortSignal) });
    fireEvent.click(await screen.findByRole('button', { name: 'Opening the attachment failed' }));
    expect(screen.getByRole('dialog')).toHaveTextContent('No browser');
    expect(onOpenAttachment).toHaveBeenCalledTimes(1);

    const hist = describeHistoryEntry({
      timestamp: '2026-12-08T00:00:00.000Z',
      kind: 'attachments',
      added: ['https://example.com/rfc', 'docs/plans/auth.md'],
    });
    expect(hist).toEqual({ kind: 'edited', verbLabel: 'Attached', text: 'Attached 2 items' });

    await noggin.dispose();
  });
});
