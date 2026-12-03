// Builds the unpacked extension into dist/ (load it via chrome://extensions -> Load unpacked).
// Two passes: (1) side panel + offscreen pages + background worker as ES modules,
// (2) the content script as one classic IIFE file — MV3 content scripts cannot be modules.
import { build } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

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

console.log('extension built ->', outDir);
