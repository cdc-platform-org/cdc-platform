/**
 * Course knowledge — step 1: collect text from the curated source list.
 * Exports: collectSources, CollectedSource.
 *
 * Only admin-curated URLs are read (no open web search). Fetching goes through
 * the SSRF-safe helpers of the course-mentor source layer. A failing source is
 * recorded on its row and skipped — it never fails the whole run.
 */
import { prisma } from '../../lib/prisma';
import { extractTextFromUrl, safeFetch } from '../courseMentorAgent/sources/urlSources';
import { htmlToText } from '../courseMentorAgent/sources/fileExtractors';
import { fetchPublicPage } from '../knowledgeCurator/curatorFetch';
import { isOfficialUrl } from '../knowledgeCurator/sourceRegistry';
import { normalizeUrl } from './validate';
import { defangMarkup } from './defang';

export interface CollectedSource {
  url: string;
  label: string;
  text: string;
}

const MAX_SOURCES = 12;
const MAX_CHARS_PER_SOURCE = 12_000;

/**
 * `officialOnly` (CourseAgentConfig.officialSourcesOnly): a source is read ONLY if its host is on the curator's allow-list of official
 * hosts (knowledgeCurator/sourceRegistry.ts), and it is fetched through the curator's own door, which re-checks that allow-list on every
 * redirect hop and refuses private addresses. Any other curated link is skipped with a clear reason on its row.
 */
export async function collectSources(courseId: string, opts: { officialOnly?: boolean } = {}): Promise<CollectedSource[]> {
  const rows = await prisma.courseKnowledgeSource.findMany({
    where: { courseId, active: true },
    orderBy: { createdAt: 'asc' },
    take: MAX_SOURCES,
  });

  const out: CollectedSource[] = [];
  for (const row of rows) {
    try {
      let text: string;
      if (opts.officialOnly) {
        if (!isOfficialUrl(row.url)) throw new Error('Not an allow-listed official source (this course reads official sources only).');
        text = (await fetchPublicPage(row.url, { mode: 'text' })).text ?? '';
      } else if (row.kind === 'RSS') {
        const fetched = await safeFetch(row.url);
        text = htmlToText(fetched.buffer.toString('utf8'));
      } else {
        text = (await extractTextFromUrl(row.url, 'ka', { azureOnly: false })).text; // a public link of a catalog course, never a company's
      }
      text = text.replace(/\s+\n/g, '\n').trim();
      if (text.length < 200) throw new Error('Source returned too little text.');
      out.push({ url: row.url, label: row.label, text: text.slice(0, MAX_CHARS_PER_SOURCE) });
      await prisma.courseKnowledgeSource.update({ where: { id: row.id }, data: { lastFetchedAt: new Date(), lastError: null } });
    } catch (err) {
      await prisma.courseKnowledgeSource.update({
        where: { id: row.id },
        data: { lastFetchedAt: new Date(), lastError: (err as Error).message.slice(0, 500) },
      });
    }
  }
  return out;
}

export function sourceTextMap(sources: CollectedSource[]): Map<string, string> {
  // The model quotes the text it was shown (angle brackets replaced, see defang.ts), so a quote is verified against that same text.
  return new Map(sources.map((s) => [normalizeUrl(s.url), defangMarkup(s.text)]));
}
