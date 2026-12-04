// Builds the unpacked extension into dist/ (load it via chrome://extensions -> Load unpacked).
// Three passes: (1) side panel + offscreen pages + background worker as ES modules,
// (2) the Office content script and (3) the CDC connect script, each one classic IIFE file —
// MV3 content scripts cannot be modules.
import { build } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { readFileSync, writeFileSync } from 'node:fs';

const root = resolve(fileURLToPath(new URL('.', import.meta.url)), '..');
const src = resolve(root, 'src');
const outDir = resolve(root, 'dist');

await build({
  configFile: false,
  root: src,
  base: '/',
  publicDir: resolve(root, 'public'),
  plugins: [react()],
  logLevel: 'warn',
  build: {
    outDir,
    emptyOutDir: true,
    target: 'chrome116',
    sourcemap: false,
    rollupOptions: {
      input: {
        sidepanel: resolve(src, 'sidepanel/index.html'),
        offscreen: resolve(src, 'offscreen/offscreen.html'),
        background: resolve(src, 'background/index.ts'),
      },
      output: {
        entryFileNames: (chunk) => (chunk.name === 'background' ? 'background.js' : 'assets/[name]-[hash].js'),
      },
    },
  },
});

await build({
  configFile: false,
  root,
  publicDir: false,
  logLevel: 'warn',
  build: {
    outDir,
    emptyOutDir: false,
    target: 'chrome116',
    sourcemap: false,
    lib: { entry: resolve(src, 'content/index.ts'), formats: ['iife'], name: 'cdcOfficeTutor', fileName: () => 'content.js' },
  },
});

// (3) the CDC-website connect script, also a classic IIFE (shared/cdc.ts, connect/index.ts).
await build({
  configFile: false,
  root,
  publicDir: false,
  logLevel: 'warn',
  build: {
    outDir,
    emptyOutDir: false,
    target: 'chrome116',
    sourcemap: false,
    lib: { entry: resolve(src, 'connect/index.ts'), formats: ['iife'], name: 'cdcOfficeTutorConnect', fileName: () => 'connect.js' },
  },
});

// Production builds drop the local-dev connect page (http://localhost:3000); OT_DEV=1 keeps it.
if (process.env.OT_DEV !== '1') {
  const manifestPath = resolve(outDir, 'manifest.json');
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  for (const cs of manifest.content_scripts) cs.matches = cs.matches.filter((m) => !m.startsWith('http://localhost'));
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
}

console.log('extension built ->', outDir, process.env.OT_DEV === '1' ? '(dev: localhost connect page allowed)' : '');
