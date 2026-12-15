/**
 * Personal courses - material from the platform knowledge base (RAG) for a learner's goal.
 * Exports: KnowledgePassage, findPassagesForGoal, searchPassagesForGoal, recordGoalGap.
 *
 * A thin adapter over services/aiaKnowledge/grounding.ts (the platform's retrieval: hybrid keyword + vector search over the
 * knowledge library, so a goal in any of the nine languages can find Georgian or English material; only PUBLISHED + PUBLIC
 * chunks exist in that index). The best excerpts are handed to the model as DATA (fenced in prompts.ts). Nothing here decides
 * whether a course may be built: a goal with no material is still built from general knowledge, flagged `grounded: false`, and
 * recorded as a "resource to add" for the admins (recordGoalGap). A failed lookup is the same as "nothing found".
 * Only generation.buildOutline applies the strict switch (AIA_REQUIRE_KNOWLEDGE=true, off by default): then such a goal is refused
 * instead (KNOWLEDGE_GAP) and recorded with blocked = true.
 */
import { recordKnowledgeGap, retrieveGrounding } from '../aiaKnowledge';

export interface KnowledgePassage {
  source: string;
  text: string;
}

const MAX_PASSAGES = 5;

/** Excerpts for the goal. Several short queries (the goal, a lesson title) are each searched on their own and the best hits win. */
export async function findPassagesForGoal(...queries: string[]): Promise<KnowledgePassage[]> {
  const grounding = await retrieveGrounding(queries.filter(Boolean), { topK: MAX_PASSAGES });
  return grounding ? grounding.excerpts.map((e) => ({ source: e.title, text: e.text })) : [];
}

/**
 * Like findPassagesForGoal for one goal, but also says whether the LOOKUP ITSELF failed: then "no passages" means "unknown", not "the base has
 * nothing", and the strict switch must not refuse the learner for it.
 */
export async function searchPassagesForGoal(goal: string): Promise<{ passages: KnowledgePassage[]; failed: boolean }> {
  let failed = false;
  const grounding = await retrieveGrounding([goal].filter(Boolean), { topK: MAX_PASSAGES, onFailure: () => { failed = true; } });
  return { passages: grounding ? grounding.excerpts.map((e) => ({ source: e.title, text: e.text })) : [], failed };
}

/**
 * Tells the admin list ("resources to add") that a learner asked for a topic the base does not cover; `blocked` = the learner was really refused
 * (strict mode). Best effort: returns whether the gap was actually stored (false = not stored: the list is full, or the write failed).
 */
export async function recordGoalGap(goal: string, language: string, moduleTitles: string[], blocked = false): Promise<boolean> {
  try {
    return await recordKnowledgeGap({ topic: goal, language, moduleTitles, blocked, passages: 0, countRequest: true });
  } catch (err) {
    console.error('[personalCourses/knowledge] could not record the gap:', err instanceof Error ? err.message : err);
    return false;
  }
}
