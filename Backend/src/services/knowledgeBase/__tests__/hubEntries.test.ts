// Aia knowledge hub entries: the text template (render / parse), the input rules, the migration that writes the default
// workspaces, and that keyword search finds the design studio for design topics. No database.
import { readFileSync } from 'fs';
import { join } from 'path';
import { HUB_DEFAULT_ENTRIES } from '../hubDefaults';
import { parseHubContent, renderHubContent, validateHubInput } from '../hubEntries';
import { rankEntries } from '../hybridSearch';
import type { IndexEntry } from '../knowledgeIndex';
import { stemSet, topicTerms } from '../textTerms';

const base = { title: 'Canva tutorial', url: 'https://www.canva.com/learn/', description: 'How to start.\nSecond line.', topics: 'design, social posts' };

describe('renderHubContent / parseHubContent', () => {
  it('reads back what it wrote, including a multi-line description', () => {
    const parsed = parseHubContent(renderHubContent('links', base));
    expect(parsed).toEqual({ url: base.url, topics: base.topics, description: base.description, mediaKind: null });
  });

  it('keeps the media kind and adds the "suggest this tool" hint only to tools', () => {
    expect(parseHubContent(renderHubContent('media', { ...base, mediaKind: 'image' })).mediaKind).toBe('image');
    expect(parseHubContent(renderHubContent('media', base)).mediaKind).toBe('video');
    const tool = renderHubContent('tools', { ...base, url: '/dashboard/tools/design-studio' });
    expect(tool).toContain('suggest working in this tool at /dashboard/tools/design-studio');
    expect(parseHubContent(tool).description).toBe(base.description); // the hint is not part of the editable text
    expect(renderHubContent('links', base)).not.toContain('suggest working');
  });

  it('treats a row that does not follow the template as one description', () => {
    expect(parseHubContent('just some text').description).toBe('just some text');
  });
});

describe('validateHubInput', () => {
  it('accepts a site path or an https link', () => {
    expect(validateHubInput('tools', { ...base, url: '/dashboard/tools/design-studio?mode=photo&tour=1' }).url).toBe('/dashboard/tools/design-studio?mode=photo&tour=1');
    expect(validateHubInput('links', base).url).toBe(base.url);
  });

  it.each(['javascript:alert(1)', 'http://example.com', '//evil.example', 'data:text/html,x', 'ftp://x', '/with space'])('rejects the address %s', (url) => {
    expect(() => validateHubInput('links', { ...base, url })).toThrow(/address/);
  });

  it('needs a title and a description', () => {
    expect(() => validateHubInput('links', { ...base, title: '  ' })).toThrow();
    expect(() => validateHubInput('links', { ...base, description: '' })).toThrow();
  });
});

describe('migration 20261208120000_aia_knowledge_hub', () => {
  const sql = readFileSync(join(__dirname, '../../../../prisma/migrations/20261208120000_aia_knowledge_hub/migration.sql'), 'utf8')
    .replace(/\r\n/g, '\n') // a Windows checkout (core.autocrlf) adds CR; the committed file is LF
    .replace(/''/g, "'");

  // An applied migration is never edited, so copy changed after it shipped (the admin edits the live row) only has to be seeded once.
  const REWORDED_SINCE_MIGRATION = new Set(['aia-hub/tools/lego-qr-generator']);
  it.each(HUB_DEFAULT_ENTRIES.map((e) => [e.id, e] as const))('writes %s exactly as renderHubContent renders it', (_id, e) => {
    if (REWORDED_SINCE_MIGRATION.has(e.id)) expect(sql).toContain(`"sourceFilename" = '${e.id}'`);
    else expect(sql).toContain(renderHubContent(e.category, e.input));
    expect(sql).toContain(`"sourceFilename" = '${e.id}'`); // idempotent: never written twice
  });

  it('only inserts data (no schema change)', () => {
    const statements = sql.split('\n').filter((line) => !line.startsWith('--')).join('\n');
    expect(statements).not.toMatch(/^\s*(CREATE|ALTER|DROP)\b/im);
  });
});

describe('search finds the design studio', () => {
  const studio = HUB_DEFAULT_ENTRIES.find((e) => e.id === 'aia-hub/tools/design-studio')!;
  const other = HUB_DEFAULT_ENTRIES.find((e) => e.id === 'aia-hub/tools/audio-studio')!;
  const entry = (e: typeof studio): IndexEntry => {
    const content = renderHubContent(e.category, e.input);
    return { chunkId: e.id, documentId: e.id, sourceFilename: e.id, title: e.input.title, folderId: null, folderSlug: 'aia-tools', resourceType: 'AI_TOOL', toolKey: null, content, stems: stemSet(content), contextStems: new Set<string>(), embedding: [] };
  };

  it.each(['გრაფიკული დიზაინი', 'ლოგოს დიზაინი', 'Photoshop', 'logo design'])('for "%s"', (query) => {
    const hits = rankEntries([entry(other), entry(studio)], { terms: topicTerms(query), vector: null });
    expect(hits[0]?.entry.sourceFilename).toBe('aia-hub/tools/design-studio');
  });
});
