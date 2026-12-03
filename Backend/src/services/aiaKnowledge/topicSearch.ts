/**
 * Aia knowledge - does the platform knowledge base hold material on a topic?
 * Exports: MIN_PASSAGES, findTopicCoverage, clearKnowledgeIndex, TopicCoverage, and (re-exported from
 * knowledgeBase/textTerms) STEM_LENGTH, scrubPersonalData, stemOf, topicTerms, topicKey, sameTopic, requiredTerms,
 * passageMatches.
 *
 * The coverage check is a hybrid search (knowledgeBase/hybridSearch.ts) over the PUBLISHED + PUBLIC documents of
 * cdc_knowledge_documents: a chunk is "about the topic" when it holds enough of the topic's key words (Georgian
 * endings stripped, words cut to their first letters) OR - when the Azure OpenAI embedding deployment is configured
 * and the chunk is embedded - when its vector is close to the topic's, which is what finds Georgian or English material
 * for a topic asked in any of the nine languages. Without embeddings it is the keyword check it always was.
 * The topic is COVERED when at least MIN_PASSAGES chunks are about it. The passages are cached for a minute with ONE
 * shared load (the admin list checks up to 200 topics at once); every change of a document clears the cache at once.
 * Where it is used: knowledgeGate.ts (the check before a course is shown), gapService.ts (the admin list).
 */
import { searchKnowledge } from '../knowledgeBase/hybridSearch';
import { topicTerms } from '../knowledgeBase/textTerms';

export { STEM_LENGTH, passageMatches, requiredTerms, sameTopic, scrubPersonalData, stemOf, topicKey, topicTerms } from '../knowledgeBase/textTerms';
export { clearKnowledgeIndex } from '../knowledgeBase/knowledgeIndex';

/**
 * Matching chunks that make a topic "covered". One, on purpose: a short focused document is a SINGLE passage and
 * must be enough; a wrongly refused course (material exists) costs more than a wrongly shown one (the status quo
 * before this check existed).
 */
export const MIN_PASSAGES = 1;

export interface TopicCoverage {
  /** false = the topic has no key words, so nothing can be judged (callers let the course through). */
  judged: boolean;
  covered: boolean;
  /** Passages that matched. */
  passages: number;
  /** Up to five source files of the matching passages. */
  sources: string[];
  terms: string[];
  /** 'hybrid' = vectors took part, 'keyword' = keywords only. */
  mode: 'hybrid' | 'keyword';
}

export async function findTopicCoverage(topic: string): Promise<TopicCoverage> {
  const terms = topicTerms(topic);
  if (terms.length === 0) return { judged: false, covered: true, passages: 0, sources: [], terms, mode: 'keyword' };
  const { hits, mode } = await searchKnowledge(topic, { topK: 500, relevantOnly: true });
  return {
    judged: true,
    covered: hits.length >= MIN_PASSAGES,
    passages: hits.length,
    sources: [...new Set(hits.map((hit) => hit.entry.sourceFilename))].slice(0, 5),
    terms,
    mode,
  };
}
