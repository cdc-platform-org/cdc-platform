/**
 * Aia knowledge - public entry point.
 *
 * What it does: before a NEW personal course is shown, checks that the platform knowledge base
 * (cdc_knowledge_documents) holds material on the topic. No material -> the topic goes onto the admin
 * panel's "resources to add" list and, when AIA_REQUIRE_KNOWLEDGE=true, Aia tells the student that the
 * base is still being filled instead of showing a course.
 *
 *   topicSearch.ts    keyword check of a topic against the knowledge base passages
 *   knowledgeGate.ts  the decision (new course? covered? refuse?)
 *   switch.ts         the AIA_REQUIRE_KNOWLEDGE switch (off = record only, on = refuse)
 *   gapService.ts     the admin list: record, list, mark added / dismissed
 *   messages.ts       Aia's fixed sentence in the nine teaching languages
 * Callers: services/aiaDemo/aiaDemoService.ts (the gate), routes/admin/adminKnowledge.ts (the list, cache reset).
 */
export { retrieveGrounding, GROUNDING_TOP_K } from './grounding';
export type { Grounding, GroundingExcerpt } from './grounding';
export { applyKnowledgeGate } from './knowledgeGate';
export type { GateResult } from './knowledgeGate';
export { requireKnowledge } from './switch';
export { listKnowledgeGaps, recordKnowledgeGap, setKnowledgeGapStatus } from './gapService';
export type { GapReport, GapView } from './gapService';
export { KNOWLEDGE_GAP_MESSAGES, knowledgeGapMessage } from './messages';
export { MIN_PASSAGES, clearKnowledgeIndex, findTopicCoverage, topicKey, topicTerms } from './topicSearch';
export type { TopicCoverage } from './topicSearch';
