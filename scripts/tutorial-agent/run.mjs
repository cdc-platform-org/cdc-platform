// CLI of the English tutorial video agent: storyboard -> voiceover -> screen capture -> MP4 with subtitles.
// Usage and options: README.md next to this file. Output: artifacts/tutorials/<slug>/.
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { isLocal, pickAuthMode } from './lib/auth.mjs';
import { loadSettings } from './lib/env.mjs';
import { assemble, durationOf, resolveFfmpeg, retime } from './lib/ffmpeg.mjs';
import { FORMATS, record } from './lib/recorder.mjs';
import { loadTool, staleSelectors } from './lib/repo.mjs';
import { buildStoryboard, validateSteps } from './lib/storyboard.mjs';
import { buildSrt } from './lib/subtitles.mjs';
import { DEFAULT_VOICE, pickProvider, synthesize } from './lib/tts.mjs';

const agentDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(agentDir, '../..');

const HELP = `node scripts/tutorial-agent/run.mjs --tool <slug> [options]
  --format 16:9|9:16     default 16:9
  --base-url <url>       default http://localhost:3000
  --dry-run              write storyboard.json only
  --storyboard <file>    render an edited storyboard.json instead of generating one
  --llm                  use the configured model: rewrite narration, or draft a tool that has no steps
  --allow-writes         token/login only: let the recording send non-GET API calls (blocked by default)
  --tts auto|azure|windows|edge|silent
  --voice <name>         Azure / edge voice; default en-GB-SoniaNeural
  --auth auto|demo|token|login|none     --auth-cookie <token>
  --no-env-file          ignore Backend/.env (use only real environment variables)
  --headed               show the browser while recording
  --keep-temp            keep frames and audio clips`;

async function main() {
  const { values: opt } = parseArgs({
    options: {
      tool: { type: 'string' }, format: { type: 'string', default: '16:9' }, 'base-url': { type: 'string', default: 'http://localhost:3000' },
      'dry-run': { type: 'boolean' }, storyboard: { type: 'string' }, llm: { type: 'boolean' }, tts: { type: 'string', default: 'auto' }, voice: { type: 'string' },
      auth: { type: 'string', default: 'auto' }, 'auth-cookie': { type: 'string' }, 'no-env-file': { type: 'boolean' },
      'allow-writes': { type: 'boolean' }, headed: { type: 'boolean' }, 'keep-temp': { type: 'boolean' }, help: { type: 'boolean' },
    },
  });
  if (opt.help || !opt.tool) { console.log(HELP); process.exit(opt.help ? 0 : 1); }
  const format = opt.format.replace('x', ':');
  if (!FORMATS[format]) throw new Error('--format must be 16:9 or 9:16.');

  const log = (m) => console.log(m);
  const warn = (m) => console.warn(`WARNING: ${m}`);
  let settings;
  const env = () => (settings ??= loadSettings(repoRoot, { useEnvFile: !opt['no-env-file'] }));

  const tool = loadTool(repoRoot, agentDir, opt.tool);
  let storyboard;
  if (opt.storyboard) {
    const given = JSON.parse(readFileSync(path.resolve(opt.storyboard), 'utf8'));
    storyboard = { ...given, tool: tool.slug, route: `/${tool.locale}${tool.route}`, steps: validateSteps(given.steps) };
  } else {
    storyboard = await buildStoryboard(tool, { useLlm: opt.llm, env, warn });
  }
  for (const selector of staleSelectors(storyboard.steps, tool.sources.map((s) => s.text).join('\n'))) {
    warn(`selector ${selector} was not found in the tool's source - update tools/${tool.slug}.json.`);
  }

  if (!/^\/(?![/\\])[^\s\\]*$/.test(storyboard.route)) throw new Error('The tool route must be a path on the site.');
  const outDir = path.join(repoRoot, 'artifacts/tutorials', tool.slug);
  mkdirSync(outDir, { recursive: true });
  // Videos of a real account can show personal details: keep this folder out of git.
  writeFileSync(path.join(repoRoot, 'artifacts/tutorials/.gitignore'), '*\n');
  const storyboardFile = path.join(outDir, 'storyboard.json');
  const json = `${JSON.stringify(storyboard, null, 2)}\n`;
  // Never lose hand edits (or a paid model draft) when regenerating.
  if (!opt.storyboard && existsSync(storyboardFile) && readFileSync(storyboardFile, 'utf8') !== json) {
    copyFileSync(storyboardFile, path.join(outDir, 'storyboard.previous.json'));
    warn('storyboard.json differed from the new one; the old file is saved as storyboard.previous.json.');
  }
  writeFileSync(storyboardFile, json);
  log(`Storyboard: ${storyboardFile}  (${storyboard.steps.length} steps, about ${storyboard.estimatedSeconds ?? '?'} s, ${storyboard.generatedBy ?? 'edited file'})`);
  if (opt['dry-run']) {
    for (const s of storyboard.steps) log(`  ${s.id}. ${s.narration}`);
    return;
  }

  const baseUrl = opt['base-url'].replace(/\/+$/, '');
  const token = opt['auth-cookie'] || process.env.TUTORIAL_AUTH_TOKEN || '';
  const authMode = pickAuthMode({ requested: opt.auth, token, baseUrl });
  // A model-drafted script has not been read by a person, so it may only click around inside the stubbed demo.
  if (storyboard.generatedBy?.endsWith(' draft') && authMode !== 'demo') {
    throw new Error('This storyboard was drafted by a model. Review its clicks, delete the "generatedBy" line and pass it with --storyboard, or use --auth demo on a local build.');
  }
  if ((authMode === 'token' || authMode === 'login') && !isLocal(baseUrl) && !baseUrl.startsWith('https://')) {
    throw new Error('Signing in on a remote site needs an https:// --base-url.');
  }
  await fetch(baseUrl, { signal: AbortSignal.timeout(90_000) }).catch(() => {
    throw new Error(`Nothing answers at ${baseUrl}.${isLocal(baseUrl) ? ' Start the Frontend first: pnpm --dir Frontend dev' : ''}`);
  });

  const bin = resolveFfmpeg(repoRoot, env());
  const provider = pickProvider(env(), opt.tts);
  const voice = provider === 'azure' || provider === 'edge' ? opt.voice || DEFAULT_VOICE : undefined;
  log(`Voice: ${provider}${voice ? ` ${voice}` : ''}${provider === 'azure' ? '' : '  (set AZURE_SPEECH_KEY and AZURE_SPEECH_REGION for the official, most natural voice)'}`);
  log(`Auth: ${authMode}`);

  const work = mkdtempSync(path.join(tmpdir(), 'tutorial-'));
  try {
    const clipFiles = [];
    const durations = [];
    for (const [i, step] of storyboard.steps.entries()) {
      const file = await synthesize({ provider, voice, env: env(), bin, text: step.narration, dir: work, index: i + 1 });
      clipFiles.push(file);
      durations.push(await durationOf(bin, file));
    }

    log('Recording...');
    const capture = await record({ repoRoot, baseUrl, storyboard, durations, format, framesDir: work, authMode, token, allowWrites: opt['allow-writes'], headed: opt.headed, log });

    const timeline = retime({ ...capture, durations });
    const segments = storyboard.steps.map((s, i) => ({ text: s.narration, at: timeline.starts[i], duration: durations[i] }));
    const srt = buildSrt(segments, format);
    writeFileSync(path.join(outDir, 'subtitles.srt'), srt);
    writeFileSync(path.join(outDir, `subtitles-${format.replace(':', 'x')}.srt`), srt); // each format has its own timing
    writeFileSync(path.join(work, 'subtitles.srt'), srt);

    const output = path.join(outDir, `tutorial-${format.replace(':', 'x')}.mp4`);
    log('Encoding...');
    await assemble({
      bin, workDir: work, frames: timeline.frames, total: timeline.total, format, width: capture.width, height: capture.height,
      clips: clipFiles.map((file, i) => ({ file, at: timeline.starts[i] })), srtName: 'subtitles.srt', output,
    });
    log(`Done: ${output}  (${timeline.total.toFixed(1)} s, ${capture.frames.length} frames)`);
  } finally {
    if (opt['keep-temp']) log(`Temp files kept in ${work}`);
    else rmSync(work, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(`ERROR: ${error.message}`);
  process.exit(1);
});
