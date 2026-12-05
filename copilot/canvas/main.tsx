// Canvas page entry. Bundled for the browser by scripts/sync-skill.mjs into
// plugin/extensions/noggin/canvas/ and served by ../canvas-server.mjs.
//
// The page is plain web content (no VS Code webview), so there are no
// --vscode-* variables to map; the auto theme follows the OS light/dark
// preference unless the Theme menu (in the noggin pane's header) forces one.

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@noggin/ui/styles.css';
import '@noggin/ui/themes/auto.css';

import { App } from './App';
import './app.css';

const root = document.getElementById('root');
if (!root) throw new Error('#root not found');

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
