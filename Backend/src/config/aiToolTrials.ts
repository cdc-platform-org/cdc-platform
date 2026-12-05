/**
 * Free trial rules for every AI tool: one 7-day trial per user per tool,
 * capped in the tool's real cost unit. The counter lives in AiToolTrial
 * (prisma) and is spent by services/marketplace/aiToolTrialService.ts — the
 * tool routes pass `meter` to requireDigitalToolAccess on the endpoints that
 * actually call a paid AI provider.
 */
export const AI_TOOL_TRIAL_DAYS = 7;

export type AiToolTrialUnit = 'book' | 'request' | 'generation' | 'message' | 'exam' | 'page';

export interface AiToolTrialRule {
  cap: number;
  unit: AiToolTrialUnit;
}

// Caps are sized so a trial shows the tool's full value while keeping the
// worst-case provider cost of one trial in the low single-digit GEL range.
export const AI_TOOL_TRIAL_RULES: Record<string, AiToolTrialRule> = {
  // One book: a book costs 2.3-6.8 GEL of AI, so 3 free books could cost ~20 GEL (owner decision 2026-12-04).
  'childrens-book': { cap: 1, unit: 'book' },
  'english-tutor': { cap: 30, unit: 'request' },
  'educator-hub': { cap: 15, unit: 'generation' },
  'ai-agents': { cap: 30, unit: 'request' },
  'chatbot-builder': { cap: 100, unit: 'message' },
  // The free demo: ONE watermarked preview, no file to download (routes/cncDxf.ts).
  'cnc-dxf': { cap: 1, unit: 'generation' },
  'media-studio': { cap: 10, unit: 'generation' },
  'design-studio': { cap: 30, unit: 'request' },
  'code-studio': { cap: 30, unit: 'request' },
  proctoring: { cap: 2, unit: 'exam' },
  'coloring-pages': { cap: 5, unit: 'page' },
};

// The chatbot trial also keeps the normal 1-active-agent limit (routes/agents.ts).

export function aiToolTrialRule(key: string): AiToolTrialRule | null {
  return AI_TOOL_TRIAL_RULES[key] ?? null;
}
