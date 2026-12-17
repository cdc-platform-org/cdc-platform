// Reads what the repo knows about a tool: its optional config (tools/<slug>.json), the page and component
// source, the English page copy, and whether the config's selectors still exist in that source.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { loadDemo } from './demoApi.mjs';

export const SLUG_RE = /^[a-z0-9][a-z0-9-]*$/;

function readIfExists(file) {
  return existsSync(file) ? readFileSync(file, 'utf8') : null;
}

function catalogRoute(repoRoot, slug) {
  const catalog = readIfExists(path.join(repoRoot, 'Frontend/src/components/admin/toolCatalog/catalogData.ts')) ?? '';
  const line = catalog.split('\n').find((l) => l.includes(`slug: '${slug}'`));
  return line ? { route: line.match(/route: '([^']+)'/)?.[1], name: line.match(/name: '([^']+)'/)?.[1] } : {};
}

/** First `title:` / `subtitle:` inside an `en: {` copy block, if the page has one. */
export function englishCopy(source) {
  const block = source.slice(Math.max(0, source.search(/\ben:\s*\{/)));
  const pick = (key) => block.match(new RegExp(`\\b${key}:\\s*(['"])((?:(?!\\1).)+)\\1`))?.[2];
  return { title: pick('title'), subtitle: pick('subtitle') };
}

/** Selectors that name a test id or an element id which the tool's source no longer contains. */
export function staleSelectors(steps, sourceText) {
  const missing = [];
  for (const step of steps) {
    for (const { selector } of step.actions) {
      if (!selector) continue;
      const testId = selector.match(/data-testid="([^"]+)"/)?.[1];
      const id = selector.match(/^#([\w-]+)$/)?.[1];
      if (testId && !sourceText.includes(`"${testId}"`) && !sourceText.includes('data-testid={`')) missing.push(selector);
      if (id && !sourceText.includes(`id="${id}"`)) missing.push(selector);
    }
  }
  return missing;
}

export function loadTool(repoRoot, agentDir, slug) {
  if (!SLUG_RE.test(slug)) throw new Error(`Invalid tool slug "${slug}" (use a-z, 0-9 and "-").`);
  const configFile = path.join(agentDir, 'tools', `${slug}.json`);
  const config = existsSync(configFile) ? JSON.parse(readFileSync(configFile, 'utf8')) : {};
  const catalog = catalogRoute(repoRoot, slug);
  const route = config.route ?? catalog.route ?? `/tools/${slug}`;

  const candidates = config.sources ?? [`Frontend/pages${route}.tsx`, `Frontend/pages${route}/index.tsx`];
  // Sources are pasted into model prompts, so a config must not be able to point at secrets or leave Frontend/.
  const frontend = path.join(repoRoot, 'Frontend');
  for (const rel of candidates) {
    const inside = path.relative(frontend, path.resolve(repoRoot, rel));
    if (inside.startsWith('..') || path.isAbsolute(inside) || /(^|[\\/])\.env/i.test(rel)) throw new Error(`Source "${rel}" must be a source file under Frontend/.`);
  }
  const sources = candidates
    .map((rel) => ({ rel, text: readIfExists(path.join(repoRoot, rel)) }))
    .filter((s) => s.text !== null);
  if (!sources.length) {
    throw new Error(`No source file found for "${slug}". Add scripts/tutorial-agent/tools/${slug}.json with "route" and "sources".`);
  }
  const copy = englishCopy(sources[0].text);
  return {
    slug,
    route,
    locale: config.locale ?? 'en',
    name: config.name ?? copy.title ?? catalog.name ?? slug,
    description: config.description ?? copy.subtitle ?? '',
    sources,
    steps: config.steps ?? null,
    // Languages whose site UI the config's selectors also work in (they are English button names otherwise); other languages record the English UI.
    uiLocales: config.uiLocales ?? ['en'],
    // Hand-written narration per language: { "ka": ["line 1", ...] } with one line per step.
    i18n: config.i18n ?? {},
    // Extra spoken forms for the voice only, per language (lib/pronunciation.mjs); subtitles keep the written text.
    pronounce: config.pronounce && typeof config.pronounce === 'object' ? config.pronounce : {},
    // Demo-mode visitor start, browser storage and canned API answers (lib/demoApi.mjs).
    demo: loadDemo(agentDir, config.demo),
  };
}
