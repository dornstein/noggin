// The state of app updates, for the title bar (see TitleBar.tsx). Main
// checks, downloads and installs them.

import { useEffect, useState } from 'react';

import type { UpdaterStatus } from './desktop-requests';
import { getDesktopClient } from './rpc-client';

export function useUpdaterStatus(): UpdaterStatus {
  const [status, setStatus] = useState<UpdaterStatus>({ kind: 'idle' });

  useEffect(() => {
    // Without main (?mock in a plain browser) there are no updates.
    if (!window.nogginRpcIpc) return;
    const desktop = getDesktopClient();
    let current = true;
    const updates = desktop.onUpdate('update', (next) => {
      current = false;
      setStatus(next);
    });
    desktop.request('update.status', undefined)
      .then((s) => { if (current) setStatus(s); })
      .catch(() => { /* the next update says where things are */ });
    return () => { current = false; updates.dispose(); };
  }, []);

  return status;
}
