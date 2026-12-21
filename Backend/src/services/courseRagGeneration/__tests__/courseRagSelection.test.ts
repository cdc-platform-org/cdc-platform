/**
 * Pure rules of course generation from knowledge sources: which chunks a selection may use (folders + sub-folders,
 * uncategorized, single documents, never the Aia hub), the prompt budget, glossary sets, script / coverage warnings,
 * and the citation guard that drops anything the model did not ground in a supplied chunk. No database, no model.
 */
jest.mock('../../../lib/prisma', () => ({ prisma: {} }));

import type { IndexEntry } from '../../knowledgeBase';
import { stemSet, topicTerms } from '../../knowledgeBase/textTerms';
import { folderSubtreeIds } from '../../readyCourseAgent/ragSources';
import { enforceCitations, extractiveSyllabus, flattenGlossary, normalizeRef } from '../citations';
import {
  coverageShare, dominantScript, filterEntries, groupHitsByDocument, isGlossaryDocument, labelSources, localeWarning, scriptShare, selectGroundingChunks,
} from '../selection';
import type { GroundingSource } from '../types';
import type { AiSyllabus } from '../../../schemas/courseRagGenerationSchemas';

type AiLesson = AiSyllabus['sections'][number]['lessons'][number];

let seq = 0;
function entry(over: Partial<IndexEntry> & { sourceFilename: string; content: string }): IndexEntry {
  seq++;
  return {
    chunkId: `chunk-${seq}`, documentId: `doc-${over.sourceFilename}`, title: over.sourceFilename, folderId: null, folderSlug: null,
    resourceType: 'MANUAL_UPLOAD', toolKey: null, stems: stemSet(over.content), contextStems: new Set<string>(), embedding: [], ...over,
  };
}

describe('source filtering', () => {
  const folders = [{ id: 'design', parentId: null }, { id: 'figma', parentId: 'design' }, { id: 'other', parentId: null }, { id: 'uncat', parentId: null }];
  const entries = [
    entry({ sourceFilename: 'design-basics.md', content: 'Colour and contrast', folderId: 'design' }),
    entry({ sourceFilename: 'figma-frames.md', content: 'Frames in Figma', folderId: 'figma' }),
    entry({ sourceFilename: 'python.md', content: 'Python loops', folderId: 'other' }),
    entry({ sourceFilename: 'loose-note.md', content: 'A note without a folder', folderId: null }),
    entry({ sourceFilename: 'design-studio-tool', content: 'Open the design studio', folderId: 'hub', folderSlug: 'aia-tools' }),
  ];

  test('a picked folder brings its sub-folders; other folders stay out', () => {
    const picked = filterEntries(entries, { folderIds: folderSubtreeIds(['design'], folders), sourceKeys: [] });
    expect(picked.map((e) => e.sourceFilename)).toEqual(['design-basics.md', 'figma-frames.md']);
  });

  test('single documents are picked by key, chunks without a folder count as "uncategorized"', () => {
    expect(filterEntries(entries, { folderIds: [], sourceKeys: ['python.md'] }).map((e) => e.sourceFilename)).toEqual(['python.md']);
    expect(filterEntries(entries, { folderIds: ['uncat'], sourceKeys: [] }, { uncategorizedId: 'uncat' }).map((e) => e.sourceFilename)).toEqual(['loose-note.md']);
  });

  test('Aia hub entries (workspace links) never become course material, even when picked by key', () => {
    expect(filterEntries(entries, { folderIds: ['hub'], sourceKeys: ['design-studio-tool'] })).toEqual([]);
  });

  test('an empty selection matches nothing (the no-sources fallback starts here)', () => {
    expect(filterEntries(entries, { folderIds: [], sourceKeys: [] })).toEqual([]);
  });

  test('glossary sets are recognised by catalogue type or name, in several languages', () => {
    expect(isGlossaryDocument({ sourceFilename: 'x.md', sourceType: 'glossary' })).toBe(true);
    expect(isGlossaryDocument({ sourceFilename: 'design-glossary.md', title: null })).toBe(true);
    expect(isGlossaryDocument({ sourceFilename: 'a.md', title: 'დიზაინის ტერმინები' })).toBe(true);
    expect(isGlossaryDocument({ sourceFilename: 'a.md', title: 'Figma frames' })).toBe(false);
  });
});

describe('prompt budget', () => {
  const ranked = [
    { entry: entry({ sourceFilename: 'long.md', content: 'a'.repeat(100) }), score: 0.9, position: 0 },
    { entry: entry({ sourceFilename: 'long.md', content: 'b'.repeat(100) }), score: 0.8, position: 1 },
    { entry: entry({ sourceFilename: 'long.md', content: 'c'.repeat(100) }), score: 0.7, position: 2 },
    { entry: entry({ sourceFilename: 'short.md', content: 'd'.repeat(100) }), score: 0.2, position: 3 },
  ];

  test('round-robin: every document gives its best chunk before any gives its second', () => {
    const { chosen, truncated } = selectGroundingChunks(ranked, { maxChunks: 2, maxChars: 10_000 });
    expect(chosen.map((c) => c.entry.content[0])).toEqual(['a', 'd']);
    expect(truncated).toBe(true);
  });

  test('the character budget skips what does not fit; the result keeps reading order per document', () => {
    const { chosen } = selectGroundingChunks(ranked, { maxChunks: 10, maxChars: 300 });
    expect(chosen.map((c) => c.entry.content[0])).toEqual(['a', 'b', 'd']);
    expect(selectGroundingChunks(ranked, { maxChunks: 10, maxChars: 10_000 }).truncated).toBe(false);
  });

  test('labels are S1..Sn in prompt order and carry the glossary kind', () => {
    const sources = labelSources([{ entry: ranked[0].entry, glossary: false }, { entry: ranked[3].entry, glossary: true }]);
    expect(sources.map((s) => [s.id, s.kind, s.sourceKey])).toEqual([['S1', 'document', 'long.md'], ['S2', 'glossary', 'short.md']]);
    expect(sources[0].excerpt.length).toBeLessThanOrEqual(220);
  });
});

describe('warnings', () => {
  test('script share and the locale warning', () => {
    const english = scriptShare(['Frames and auto layout in Figma']);
    expect(dominantScript(english)).toBe('latin');
    expect(localeWarning('ka', english)).toEqual({ code: 'LOCALE_MISMATCH', share: 0 });
    expect(localeWarning('en', english)).toBeNull();
    expect(dominantScript(scriptShare(['ფერი და კონტრასტი დიზაინში']))).toBe('ka');
    expect(localeWarning('ka', scriptShare([]))).toBeNull();
  });

  test('coverage = share of the course words found in the chunks', () => {
    const chunks = [entry({ sourceFilename: 'a', content: 'Figma frames and auto layout' })];
    expect(coverageShare(topicTerms('Figma auto layout'), chunks)).toBe(1);
    expect(coverageShare(topicTerms('Python pandas dataframes'), chunks)).toBe(0);
    expect(coverageShare([], chunks)).toBeNull();
  });

  test('auto-match groups hits per document, best score first, without hub entries', () => {
    const hits = [
      { entry: entry({ sourceFilename: 'a', content: 'x' }), score: 0.4 },
      { entry: entry({ sourceFilename: 'a', content: 'y' }), score: 0.7 },
      { entry: entry({ sourceFilename: 'b', content: 'z' }), score: 0.5 },
      { entry: entry({ sourceFilename: 'hub', content: 'tool', folderSlug: 'aia-links' }), score: 0.9 },
    ];
    expect(groupHitsByDocument(hits, 5).map((m) => [m.key, m.score])).toEqual([['a', 0.7], ['b', 0.5]]);
  });
});

describe('citation guard', () => {
  const allowed = new Set(['S1', 'S2']);
  const lesson = (over: Partial<AiLesson>): AiLesson => ({ title: 'L', outline: ['point'], objectives: [], keyTerms: [], quickChecks: [], sources: ['S1'], ...over });

  test('refs are normalised; unknown ids are removed; uncited lessons, terms and checks are dropped and counted', () => {
    expect(normalizeRef(' [s2] ')).toBe('S2');
    const { sections, dropped } = enforceCitations({
      sections: [
        {
          title: 'Basics', summary: '',
          lessons: [
            lesson({
              sources: ['s1', 'S9'],
              keyTerms: [{ term: 'Frame', definition: 'A container', sources: ['S2'] }, { term: 'Invented', definition: 'Not in sources', sources: ['S7'] }],
              quickChecks: [{ question: 'What is a frame?', sources: [] }],
            }),
            lesson({ title: 'Hallucinated', sources: ['S5'], keyTerms: [{ term: 'X', definition: 'Y', sources: ['S1'] }] }),
          ],
        },
        { title: 'Empty after guard', summary: '', lessons: [lesson({ sources: [] })] },
      ],
    }, allowed);
    expect(sections).toHaveLength(1);
    expect(sections[0].lessons.map((l) => l.title)).toEqual(['L']);
    expect(sections[0].lessons[0].sources).toEqual(['S1']);
    expect(sections[0].lessons[0].keyTerms.map((t) => t.term)).toEqual(['Frame']);
    expect(sections[0].lessons[0].quickChecks).toEqual([]);
    expect(sections[0].sources).toEqual(['S1']);
    // Invented term + uncited check + hallucinated lesson with its term + the empty section's lesson.
    expect(dropped).toBe(5);
  });

  test('the lesson cap holds whatever the model returns', () => {
    const many = { sections: [{ title: 'S', summary: '', lessons: Array.from({ length: 12 }, (_, i) => lesson({ title: `L${i}` })) }] };
    expect(enforceCitations(many, allowed, 5).sections[0].lessons).toHaveLength(5);
  });

  test('the glossary merges a term cited in two lessons', () => {
    const term = (sources: string[]) => ({ term: 'Frame', definition: 'A container', sources });
    const glossary = flattenGlossary([{ title: 'S', summary: '', sources: [], lessons: [lesson({ keyTerms: [term(['S1'])] }), lesson({ keyTerms: [{ ...term(['S2']), term: 'frame' }] })] }]);
    expect(glossary).toEqual([{ term: 'Frame', definition: 'A container', sources: ['S1', 'S2'] }]);
  });
});

describe('extractive fallback', () => {
  const source = (id: string, key: string): GroundingSource => ({ id, sourceKey: key, title: `${key} title`, documentId: `d-${key}`, chunkId: null, kind: 'document', excerpt: '' });

  test('one section per document, lessons titled by headings, every lesson cites its own chunk, no invented glossary', () => {
    const sections = extractiveSyllabus([
      { source: source('S1', 'a'), content: '## Frames\nA frame groups layers on the canvas.\nFrames can be nested inside other frames.' },
      { source: source('S2', 'a'), content: '## Auto layout\nAuto layout arranges children in a row or a column.' },
      { source: source('S3', 'b'), content: 'Colour contrast makes text readable for everyone.' },
    ], 2);
    expect(sections.map((s) => s.title)).toEqual(['a title', 'b title']);
    expect(sections[0].lessons.map((l) => [l.title, l.sources])).toEqual([['Frames', ['S1']]]);
    expect(sections[0].lessons[0].outline[0]).toBe('A frame groups layers on the canvas.');
    expect(sections[1].lessons[0].sources).toEqual(['S3']);
    expect(sections.flatMap((s) => s.lessons.flatMap((l) => [...l.keyTerms, ...l.quickChecks]))).toEqual([]);
  });
});
