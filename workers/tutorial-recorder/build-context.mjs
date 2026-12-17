// Copies exactly what the recorder image needs into an empty folder, so `az acr build` never uploads the repository root
// (node_modules, Backend/.env and other env files would go along). Usage: node workers/tutorial-recorder/build-context.mjs <empty-dir>
import { cpSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const target = process.argv[2];
if (!target) throw new Error('Usage: node workers/tutorial-recorder/build-context.mjs <empty-dir>');
const out = path.resolve(target);
if (existsSync(out) && readdirSync(out).length) throw new Error(`${out} is not empty.`);
mkdirSync(out, { recursive: true });

// No env files, virtualenvs, node_modules or local output anywhere in what is copied.
const skip = (src) => /(^|[\\/])(node_modules|\.venv|\.next|artifacts|test)([\\/]|$)/.test(path.relative(repoRoot, src)) || /(^|[\\/])\.env/.test(src);
for (const dir of ['Frontend/src', 'Frontend/pages', 'scripts/tutorial-agent', 'workers/tutorial-recorder']) {
  cpSync(path.join(repoRoot, dir), path.join(out, dir), { recursive: true, filter: (src) => !skip(src) });
}
console.log(`Build context ready in ${out}`);
