// Desktop-side provider catalog — the seed for the
// `@noggin/ui` provider-type registry.
//
// The catalog itself (label, badge, icon, scheme) lives in the
// registry; this module's job is to provide the *pickers* that
// drive the `+` menu, because pickers need access to renderer
// affordances (native file dialogs, openNoggin) that
// only the host has.
//
// Usage:
//
//   const providers = useMemo(
//     () => createNogginProviderRegistry(
//       buildDesktopProviderTypes({ providerOpen, providerCreate, openNoggin }),
//     ),
//     [openNoggin],
//   );

import { defaultNogginProviders, type NogginProviderType, type WorkOptions } from '@noggin/ui';

/**
 * Host-supplied bridges every desktop picker needs. Built once in
 * App.tsx; passed into `buildDesktopProviderTypes(ctx)` to produce
 * a fully-wired catalog the registry can be seeded with.
 */
export interface DesktopProviderContext {
  /** Run a provider's "open" flow for `scheme` (host-driven native
   *  dialog). Returns a canonical location, or null on cancel. */
  providerOpen: (scheme: string, opts?: WorkOptions) => Promise<string | null>;
  /** Run a provider's "create" flow for `scheme` (host-driven save
   *  dialog + seed). Returns a canonical location, or null on cancel. */
  providerCreate: (scheme: string, opts?: WorkOptions) => Promise<string | null>;
  /** Open the noggin at `location`. */
  openNoggin: (location: string) => Promise<void>;
}

/**
 * Build the seeded list of provider descriptors used by the
 * desktop renderer. Pickers are bound here; the descriptor labels
 * / badges / icons come from `defaultNogginProviders`.
 *
 * Returns the same descriptors as `defaultNogginProviders`, but
 * with `pickers` filled in for `file` and `https`. The `memory`
 * entry retains its empty `pickers` array (memory noggins are not
 * user-creatable from the `+` menu).
 *
 * Each picker's `onSelect` resolves to a location URL, then hands
 * it to `ctx.openNoggin`. The list that runs a picker shows it if it fails.
 */
export function buildDesktopProviderTypes(ctx: DesktopProviderContext): readonly NogginProviderType[] {
  const wrapOpen = async (location: string | null): Promise<void> => {
    if (location) await ctx.openNoggin(location);
  };

  return defaultNogginProviders.map((p): NogginProviderType => {
    if (p.scheme === 'file') {
      return {
        ...p,
        pickers: [
          {
            id: 'file:open',
            label: 'Open existing YAML…',
            icon: 'folder-opened',
            mode: 'open',
            async onSelect(_value, opts) {
              await wrapOpen(await ctx.providerOpen('file://', opts));
            },
          },
          {
            id: 'file:new',
            label: 'New blank YAML…',
            icon: 'new-file',
            mode: 'new',
            async onSelect(_value, opts) {
              await wrapOpen(await ctx.providerCreate('file://', opts));
            },
          },
        ],
      };
    }
    if (p.scheme === 'https') {
      return {
        ...p,
        pickers: [
          {
            id: 'https:open-url',
            label: 'Open from URL…',
            icon: 'link',
            hint: 'Paste a URL that serves YAML',
            mode: 'open',
            input: {
              kind: 'url',
              label: 'URL',
              placeholder: 'https://example.com/path/to/noggin.yaml',
              validate: (v) => (v.trim() ? null : 'Enter a URL'),
            },
            async onSelect(value) {
              const raw = (value ?? '').trim();
              if (!raw) return;
              const withScheme = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
              await wrapOpen(withScheme);
            },
          },
        ],
      };
    }
    return p;
  });
}
