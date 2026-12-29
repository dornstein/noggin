// Vitest config for the @noggin/ui package.
//
// We bundle React components and the @noggin/cli engine directly from
// source. Tests run in jsdom and have access to a full DOM, so the
// same components our hosts (desktop, extension) ship can be driven
// end-to-end with real keyboard/mouse events and a live in-memory
// noggin.

import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  server: {
    fs: { allow: [fileURLToPath(new URL('..', import.meta.url))] },
  },
  resolve: {
    alias: {
      '@noggin/ui': fileURLToPath(new URL('./src/index.ts', import.meta.url)),
      '@noggin/rpc/transports/memory': fileURLToPath(new URL('../rpc/src/transports/memory.ts', import.meta.url)),
      '@noggin/rpc': fileURLToPath(new URL('../rpc/src/index.ts', import.meta.url)),
      '@noggin/engine/skills': fileURLToPath(new URL('../engine/skills.mjs', import.meta.url)),
      '@testing-library/react': fileURLToPath(new URL('./node_modules/@testing-library/react', import.meta.url)),
      '@testing-library/user-event': fileURLToPath(new URL('./node_modules/@testing-library/user-event', import.meta.url)),
      'react': fileURLToPath(new URL('./node_modules/react', import.meta.url)),
      'react-dom': fileURLToPath(new URL('./node_modules/react-dom', import.meta.url)),
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/__tests__/setup.ts'],
    css: false,
    include: ['src/**/*.test.{ts,tsx}', '../copilot/canvas/*.test.tsx', '../copilot/*.test.mjs', '../copilot/*-bridge/*.test.mjs'],
  },
});
