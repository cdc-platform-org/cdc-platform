// Provider settings for the tutorial agent. Reads ONLY the variable names listed below from Backend/.env
// (never the whole file into process.env, never printed). Real environment variables win over the file.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const ALLOWED = [
  'AZURE_SPEECH_KEY', 'AZURE_SPEECH_REGION',
  'AZURE_OPENAI_API_KEY', 'AZURE_OPENAI_ENDPOINT', 'AZURE_OPENAI_DEPLOYMENT_NAME', 'AZURE_OPENAI_DEPLOYMENT', 'AZURE_OPENAI_API_VERSION',
  'GEMINI_API_KEY', 'FFMPEG_PATH',
];

export function parseEnv(text) {
  const out = {};
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)$/);
    if (!m) continue;
    const raw = m[2].trim();
    const quoted = raw.match(/^(["'])(.*?)\1/);
    out[m[1]] = quoted ? quoted[2] : raw.replace(/\s+#.*$/, '').trim();
  }
  return out;
}

export function loadSettings(repoRoot, { useEnvFile = true } = {}) {
  const file = path.join(repoRoot, 'Backend', '.env');
  const fromFile = useEnvFile && existsSync(file) ? parseEnv(readFileSync(file, 'utf8')) : {};
  const settings = {};
  for (const name of ALLOWED) settings[name] = (process.env[name] || fromFile[name] || '').trim();
  return settings;
}
