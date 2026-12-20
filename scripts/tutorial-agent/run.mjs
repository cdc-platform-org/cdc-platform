// CLI of the tutorial video agent: storyboard -> voiceover (Azure Neural, any of the nine site languages) -> real screen capture -> MP4 with subtitles + cover.
// Usage and options: README.md next to this file. Output: artifacts/tutorials/<slug>/.
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { isLocal, pickAuthMode } from './lib/auth.mjs';
import { loadSettings } from './lib/env.mjs';
import { assemble, durationOf, resolveFfmpeg, retime, runFfmpeg } from './lib/ffmpeg.mjs';
import { LANGUAGES, localizeSteps, parseLanguages, uiLocaleFor } from './lib/languages.mjs';
import { FORMATS, record } from './lib/recorder.mjs';
import { loadTool, staleSelectors } from './lib/repo.mjs';
import { buildStoryboard, validateSteps } from './lib/storyboard.mjs';
import { readApproved } from './lib/approved.mjs';
import { narrationFor } from './lib/translate.mjs';
import { spokenText } from './lib/pronunciation.mjs';
import { buildSrt } from './lib/subtitles.mjs';
import { DEFAULT_GEMINI_VOICE } from './lib/geminiTts.mjs';
import { DEFAULT_VOICE as DEFAULT_EDGE_VOICE, pickProvider, synthesize } from './lib/tts.mjs';

const agentDir = path.dirname(fileURLToPath(import.meta.url));
// TUTORIAL_REPO_ROOT: run this script from a git worktree against the main checkout (its installed packages, env file and artifacts/ folder).
const repoRoot = path.resolve(process.env.TUTORIAL_REPO_ROOT || path.resolve(agentDir, '../..'));

const HELP = `node scripts/tutorial-agent/run.mjs --tool <slug> [options]
  --format 16:9|9:16     default 16:9
  --base-url <url>       default http://localhost:3000
  --dry-run              write storyboard.json only
  --storyboard <file>    render an edited storyboard.json instead of generating one
  --approved-script <file>  {"scripts": {"ka": [steps], ...}}: the script an admin approved on /admin/tutorials; each language plays
                         exactly its steps and words (no model call, no translation; a language without one is an error)
  --llm                  use the configured model: rewrite narration, or draft a tool that has no steps
  --allow-writes         token/login only: let the recording send non-GET API calls (blocked by default)
  --lang <code|a,b|all>  ka en de es fr uk tr hy az; default en. Narration: tools/<slug>.json "i18n" or the model (--llm not needed)
  --tts auto|azure|gemini|windows|edge|silent   auto = Gemini TTS for Georgian (only Gemini or silent allowed for it), Azure Neural for the rest (stops without credentials); the others only when named
  --voice <name>         override the voice (default: the language's Azure Neural voice; Gemini: Aoede, Kore, Sulafat, Charon)
  --auth auto|demo|token|login|none     --auth-cookie <token>
  --remote-demo          allow --auth demo on a live https site (all /api stubbed, non-GET requests and trackers blocked)
  --out-dir <dir>        write the videos here instead of artifacts/tutorials/<slug>
  --manifest <file>      write a JSON list of what each language produced (used by workers/tutorial-recorder)
  --no-env-file          ignore Backend/.env (use only real environment variables)
  --headed               show the browser while recording
  --keep-temp            keep frames and audio clips`;

async function main() {
  const { values: opt } = parseArgs({
    options: {
      tool: { type: 'string' }, format: { type: 'string', default: '16:9' }, 'base-url': { type: 'string', default: 'http://localhost:3000' },
      lang: { type: 'string', default: 'en' }, 'dry-run': { type: 'boolean' }, storyboard: { type: 'string' }, llm: { type: 'boolean' }, tts: { type: 'string', default: 'auto' }, voice: { type: 'string' },
      auth: { type: 'string', default: 'auto' }, 'auth-cookie': { type: 'string' }, 'no-env-file': { type: 'boolean' },
      'allow-writes': { type: 'boolean' }, headed: { type: 'boolean' }, 'keep-temp': { type: 'boolean' }, help: { type: 'boolean' },
      'remote-demo': { type: 'boolean' }, 'out-dir': { type: 'string' }, manifest: { type: 'string' }, 'approved-script': { type: 'string' },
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
  const languages = parseLanguages(opt.lang);
  if (opt['approved-script'] && (opt.storyboard || opt.llm)) throw new Error('--approved-script is played as it is: it cannot be combined with --storyboard or --llm.');
  // Every language's approved steps are checked before anything is voiced, so a bad script costs nothing.
  const approved = opt['approved-script'] ? readApproved(path.resolve(opt['approved-script']), languages) : null;
  let storyboard;
  if (approved) {
    storyboard = { tool: tool.slug, title: tool.name, language: languages[0], route: `/${tool.locale}${tool.route}`, generatedBy: 'approved script', steps: approved[languages[0]] };
  } else if (opt.storyboard) {
    const given = JSON.parse(readFileSync(path.resolve(opt.storyboard), 'utf8'));
    storyboard = { ...given, tool: tool.slug, route: `/${tool.locale}${tool.route}`, steps: validateSteps(given.steps) };
  } else {
    storyboard = await buildStoryboard(tool, { useLlm: opt.llm, env, warn });
  }
  for (const selector of staleSelectors(approved ? Object.values(approved).flat() : storyboard.steps, tool.sources.map((s) => s.text).join('\n'))) {
    warn(`selector ${selector} was not found in the tool's source - update tools/${tool.slug}.json.`);
  }

  if (!/^\/(?![/\\])[^\s\\]*$/.test(storyboard.route)) throw new Error('The tool route must be a path on the site.');
  const outDir = opt['out-dir'] ? path.resolve(opt['out-dir']) : path.join(repoRoot, 'artifacts/tutorials', tool.slug);
  mkdirSync(outDir, { recursive: true });
  // Videos of a real account can show personal details: keep this folder out of git.
  if (!opt['out-dir']) writeFileSync(path.join(repoRoot, 'artifacts/tutorials/.gitignore'), '*\n');
  const baseUrl = opt['base-url'].replace(/\/+$/, '');
  const token = opt['auth-cookie'] || process.env.TUTORIAL_AUTH_TOKEN || '';
  const authMode = pickAuthMode({ requested: opt.auth, token, baseUrl, remoteDemo: opt['remote-demo'] });
  // A model-drafted script has not been read by a person, so it may only click around inside the stubbed demo.
  if (storyboard.generatedBy?.endsWith(' draft') && authMode !== 'demo') {
    throw new Error('This storyboard was drafted by a model. Review its clicks, delete the "generatedBy" line and pass it with --storyboard, or use --auth demo on a local build.');
  }
  if ((authMode === 'token' || authMode === 'login') && !isLocal(baseUrl) && !baseUrl.startsWith('https://')) {
    throw new Error('Signing in on a remote site needs an https:// --base-url.');
  }
  // A tour that signs in half-way (the "signIn" action) cannot do so as a visitor: say so before any speech is billed.
  if (authMode === 'none' && (approved ? Object.values(approved).flat() : storyboard.steps).some((s) => s.actions.some((a) => a.type === 'signIn'))) {
    throw new Error('This storyboard signs in half-way: record it with --auth demo on a local build (or token / login).');
  }
  const master = storyboard; // English steps: the clicks every language repeats

  // One storyboard file per language, so hand edits to the wording survive (the English one is storyboard.json, as before).
  const boardFor = async (lang) => {
    const file = path.join(outDir, lang === 'en' ? 'storyboard.json' : `storyboard.${lang}.json`);
    // The admin approved these exact words and clicks: no tool-file text, no saved file and no model translation can replace them.
    if (approved) return { board: { ...master, language: lang, steps: approved[lang] }, file, approved: true };
    if (lang === 'en') {
      const json = `${JSON.stringify(master, null, 2)}\n`;
      // Never lose hand edits (or a paid model draft) when regenerating.
      if (!opt.storyboard && existsSync(file) && readFileSync(file, 'utf8') !== json) {
        copyFileSync(file, path.join(outDir, 'storyboard.previous.json'));
        warn('storyboard.json differed from the new one; the old file is saved as storyboard.previous.json.');
      }
      writeFileSync(file, json);
      return { board: master, file };
    }
    if (existsSync(file)) {
      const given = JSON.parse(readFileSync(file, 'utf8'));
      return { board: { ...master, ...given, steps: validateSteps(given.steps) }, file };
    }
    const steps = await narrationFor({ tool, steps: master.steps, lang, env, warn });
    const board = { ...master, language: lang, generatedBy: `${master.generatedBy} + ${lang} narration`, steps };
    writeFileSync(file, `${JSON.stringify(board, null, 2)}\n`);
    return { board, file };
  };

  if (opt['dry-run']) {
    for (const lang of languages) {
      const { board, file } = await boardFor(lang);
      log(`Storyboard (${lang}): ${file}  (${board.steps.length} steps)`);
      for (const s of board.steps) log(`  ${s.id}. ${s.narration}`);
    }
    return;
  }

  await fetch(baseUrl, { signal: AbortSignal.timeout(90_000) }).catch(() => {
    throw new Error(`Nothing answers at ${baseUrl}.${isLocal(baseUrl) ? ' Start the Frontend first: pnpm --dir Frontend dev' : ''}`);
  });
  const bin = resolveFfmpeg(repoRoot, env());
  // Resolve every language's engine before recording anything, so a missing key stops the run at once.
  const providers = Object.fromEntries(languages.map((l) => [l, pickProvider(env(), opt.tts, l)]));
  log(`Voice engines: ${languages.map((l) => `${l}=${providers[l]}`).join(' ')}`);
  log(`Auth: ${authMode}`);

  const made = []; // --manifest: what each language produced, for the recorder job (workers/tutorial-recorder)
  const failed = []; // a language that fails does not throw away the ones already made (their voices are paid for)
  for (const lang of languages) {
    // Which part of the run failed (the model step names its model itself): shown to the admin with the error.
    let step = lang === 'en' ? 'script' : 'translate';
    try {
      const spec = LANGUAGES[lang];
      const { board, approved: asApproved } = await boardFor(lang);
      const uiLocale = uiLocaleFor(tool, lang);
      // An approved script already holds the paths and typed text of its locale (the admin saw and edited them): played as it is.
      const prepared = { ...board, route: `/${uiLocale}${tool.route}`, steps: asApproved ? board.steps : localizeSteps(board.steps, uiLocale) };
      const provider = providers[lang];
      const voice = provider === 'gemini' ? opt.voice || DEFAULT_GEMINI_VOICE : provider === 'edge' ? opt.voice || (lang === 'en' ? DEFAULT_EDGE_VOICE : spec.voice) : opt.voice || spec.voice;
      log(`\n== ${spec.name} (${lang}) - voice ${provider === 'azure' || provider === 'edge' || provider === 'gemini' ? voice : provider}, UI ${uiLocale}`);
      const suffix = `${lang === 'en' ? '' : `${lang}-`}${format.replace(':', 'x')}`;

      const work = mkdtempSync(path.join(tmpdir(), 'tutorial-'));
      try {
        step = `tts ${provider}`;
        const clipFiles = [];
        const durations = [];
        for (const [i, line] of prepared.steps.entries()) {
          // The voice gets the spoken form ("AIA" -> "აია" / "Aya"); the subtitles below keep the narration as written.
          const file = await synthesize({ provider, voice, langCode: lang, lang: spec, env: env(), bin, text: spokenText(line.narration, lang, tool.pronounce), dir: work, index: i + 1, log: warn });
          clipFiles.push(file);
          durations.push(await durationOf(bin, file));
        }

        step = 'record';
        log('Recording...');
        const capture = await record({ repoRoot, baseUrl, storyboard: prepared, durations, format, framesDir: work, authMode, token, allowWrites: opt['allow-writes'], headed: opt.headed, log, demo: tool.demo, locale: uiLocale });

        const timeline = retime({ ...capture, durations });
        const segments = prepared.steps.map((s, i) => ({ text: s.narration, at: timeline.starts[i], duration: durations[i] }));
        const srt = buildSrt(segments, format);
        const srtFile = path.join(outDir, lang === 'en' ? 'subtitles.srt' : `subtitles-${lang}.srt`);
        writeFileSync(srtFile, srt);
        writeFileSync(path.join(outDir, `subtitles-${suffix}.srt`), srt); // each format has its own timing
        writeFileSync(path.join(work, 'subtitles.srt'), srt);

        const output = path.join(outDir, `tutorial-${suffix}.mp4`);
        step = 'encode';
        log('Encoding...');
        await assemble({
          bin, workDir: work, frames: timeline.frames, total: timeline.total, format, width: capture.width, height: capture.height,
          clips: clipFiles.map((file, i) => ({ file, at: timeline.starts[i] })), srtName: 'subtitles.srt', output, font: spec.font,
        });
        // Cover: a clean frame of the real UI a moment into the first step.
        const cover = path.join(outDir, `cover-${lang}.png`);
        await runFfmpeg(bin, ['-y', '-ss', String(Math.min(2, timeline.total / 2)), '-i', output, '-frames:v', '1', cover]);
        log(`Done: ${output}  (${timeline.total.toFixed(1)} s, ${capture.frames.length} frames) + ${path.basename(srtFile)} + ${path.basename(cover)}`);
        made.push({ lang, mp4: output, srt: srtFile, cover, seconds: Math.round(timeline.total) });
      } finally {
        if (opt['keep-temp']) log(`Temp files kept in ${work}`);
        else rmSync(work, { recursive: true, force: true });
      }
    } catch (error) {
      const where = String(error.message).includes('(step:') ? '' : `[${step}] `;
      warn(`${lang} failed: ${where}${error.message}`);
      failed.push({ lang, error: `${where}${String(error.message)}`.slice(0, 300) });
    }
  }
  if (opt.manifest) writeFileSync(path.resolve(opt.manifest), `${JSON.stringify({ tool: tool.slug, results: made, failed }, null, 2)}\n`);
  else if (made.length) log(`\nUpload the MP4 + .srt + cover of each language at /admin/tutorials (the item "${tool.name}" -> screen recording).`);
  if (failed.length) throw new Error(failed.map((f) => `${f.lang}: ${f.error}`).join('; '));
}

main().catch((error) => {
  console.error(`ERROR: ${error.message}`);
  process.exit(1);
});
