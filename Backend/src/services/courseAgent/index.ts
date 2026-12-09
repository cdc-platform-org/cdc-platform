/**
 * AI-led course (AI teacher agent) — stage 2 public surface: access, Pitch Studio, Investor Q&A,
 * knowledge block for prompts. HTTP layer: routes/courseAgent.ts (mounted at /api/course-agent).
 */
export * from './access';
export * from './pitchStudio';
export * from './investorQa';
export * from './knowledgeBlock';
export * from './studentContext';
export * from './pitchDeck';
export { PITCH_SECTIONS, INVESTOR_PERSONAS } from './prompts';
