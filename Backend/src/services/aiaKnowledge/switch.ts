/**
 * Aia knowledge - the one switch: AIA_REQUIRE_KNOWLEDGE.
 * Exports: requireKnowledge.
 *
 * Off (default): a topic the knowledge base does not cover is only RECORDED for the admin panel and
 * the course is shown as before - a stage demo keeps working while the base is still empty.
 * On ("true"): the student is told the base is still being filled and gets no course. Read on every
 * call, so changing the App Service setting needs a restart but no code change. Own file so that
 * knowledgeGate.ts and gapService.ts can both use it without importing each other.
 */
export const requireKnowledge = (): boolean => (process.env.AIA_REQUIRE_KNOWLEDGE ?? '').trim().toLowerCase() === 'true';
