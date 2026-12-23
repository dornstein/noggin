// Shared IPC contract for the Help menu items surfaced in the
// custom title bar's hamburger.
//
// All of these live in the main process: `openUrl` routes through
// `shell.openExternal` (so links open in the OS default browser),
// and `showAbout` and `sendFeedback` do the same as their entries in
// the native app menu.

export const HELP_IPC = {
  /** renderer → main: open a URL in the OS default browser. */
  openUrl: 'help:open-url',
  /** renderer → main: show the About dialog. */
  showAbout: 'help:show-about',
  /** renderer → main: open GitHub's feedback page. */
  sendFeedback: 'help:send-feedback',
} as const;
