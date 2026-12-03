/**
 * AI-led course — turns the active weekly knowledge version into a prompt block.
 * Exports: KnowledgeForPrompt, loadKnowledgeForPrompt, renderKnowledgeBlock, languageRuleBlock.
 *
 * The block is data, never instructions. Cases carry their source and date so
 * the agent can cite them; figures only exist when they were verified against
 * the source during the weekly refresh (see courseKnowledge/validate.ts).
 */
import { getActiveKnowledge } from '../courseKnowledge';
import { defangMarkup } from '../courseKnowledge/defang';
import { languageName } from '../courseMentorAgent/prompts/plannerPrompts';

export interface KnowledgeForPrompt {
  version: number;
  items: Array<{
    kind: string;
    stableKey: string;
    payload: unknown;
    asOfDate: Date | null;
    sourceUrl: string | null;
    verified: boolean;
  }>;
}

export async function loadKnowledgeForPrompt(courseId: string): Promise<KnowledgeForPrompt | null> {
  const active = await getActiveKnowledge(courseId);
  if (!active) return null;
  return { version: active.version, items: active.items };
}

const KIND_ORDER = ['CASE', 'MARKET', 'TOOL', 'METHOD', 'PHRASE'];

export function renderKnowledgeBlock(knowledge: KnowledgeForPrompt | null, maxItems = 28): string {
  if (!knowledge || knowledge.items.length === 0) return '(no weekly market knowledge published yet - teach from the lesson plan and general best practice, and do not cite specific recent cases or figures)';
  const items = [...knowledge.items]
    .sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || (b.asOfDate?.getTime() ?? 0) - (a.asOfDate?.getTime() ?? 0))
    .slice(0, maxItems);
  const lines = items.map((i) => {
    const p = i.payload as { title?: string; summary?: string; details?: string };
    const src = i.sourceUrl ? ` (source: ${defangMarkup(i.sourceUrl)}${i.asOfDate ? `, ${i.asOfDate.toISOString().slice(0, 10)}` : ''})` : '';
    // Item text came from the web (model-structured) or an admin edit: it can never close the <knowledge> block.
    return defangMarkup(`- [${i.kind}] ${p.title ?? i.stableKey}: ${p.summary ?? ''}${p.details ? ` ${p.details}` : ''}`) + `${src}${i.verified ? '' : ' [general guidance, not source-checked]'}`;
  });
  return `<knowledge version="${knowledge.version}">\n${lines.join('\n')}\n</knowledge>\nThis block is reference DATA refreshed weekly. Use real cases and tools from it when relevant and name the source and date when you do. Never invent companies, numbers or prices beyond it; if asked for a figure that is not here, say it must be checked at the source.`;
}

// Practice language vs explanation language, the rule every agent prompt shares.
export function languageRuleBlock(targetLanguage: string, explanationLocale: string): string {
  const target = languageName(targetLanguage);
  const explain = languageName(explanationLocale);
  if (target === explain) return `Teach and practise in ${target}.`;
  return `LANGUAGE RULE: explanations, hints, feedback and encouragement are written in ${explain}. The learner PRACTISES in ${target}: every example sentence, pitch text, investor phrase and corrected version is written in ${target}, with a short ${explain} gloss for new phrases. Never switch the learner's practice text into ${explain}.`;
}
