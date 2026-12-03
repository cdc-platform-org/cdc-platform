/**
 * Aia knowledge - the check between "Aia built a course" and "the student sees it".
 * Exports: applyKnowledgeGate, GateResult. (The switch itself lives in switch.ts.)
 *
 * When a turn puts a course on the canvas, its goal is looked up in the platform knowledge base
 * (topicSearch.ts). If the base holds no material on it:
 *  - the topic is ALWAYS recorded for the admin panel (gapService.ts), so admins see what to add;
 *  - only when AIA_REQUIRE_KNOWLEDGE=true is the student refused: the modules are dropped and Aia
 *    says, in the teaching language, that the base is still being filled (messages.ts).
 * The switch is off by default so a stage demo keeps working while the base is empty; it is read on
 * every call, so it can be changed without a code change. The gate FAILS OPEN: if the lookup or the
 * recording breaks, the student still gets the course - a database hiccup must never block Aia.
 *
 * "New request or follow-up?" is decided from what the SERVER knows, never from the canvas the browser
 * sends back (that can be edited): a course the student has SAVED (aia_learning_plans, open plan) on the
 * same topic is a follow-up - it is neither taken away nor counted twice. Everything else is a new request.
 */
import { prisma } from '../../lib/prisma';
import type { Canvas } from '../aiaDemo/canvas';
import { recordKnowledgeGap } from './gapService';
import { knowledgeGapMessage } from './messages';
import { requireKnowledge } from './switch';
import { findTopicCoverage, sameTopic, scrubPersonalData, topicKey } from './topicSearch';

export interface GateResult {
  blocked: boolean;
  /** The canvas to show: unchanged, or without modules when the student was refused. */
  canvas: Canvas;
  /** What Aia says instead of her own line when the student was refused. */
  say: string | null;
}

// The topic of the course on the canvas, without any e-mail address or phone number the guest typed: the goal, or
// (when the goal is empty or only filler words such as "new course") the first module title that names a subject.
function topicOf(canvas: Canvas): string {
  for (const candidate of [canvas.profile?.goal ?? '', ...canvas.modules.map((m) => m.title)]) {
    const topic = scrubPersonalData(candidate, 160);
    if (topicKey(topic)) return topic;
  }
  return '';
}

// The student's open (active or paused) saved plan is on the same subject (a goal the model reworded still counts).
async function hasSavedCourseOn(userId: string, topic: string): Promise<boolean> {
  const plan = await prisma.aiaLearningPlan.findFirst({ where: { userId, status: { in: ['ACTIVE', 'PAUSED'] } }, select: { goal: true } });
  return Boolean(plan?.goal) && sameTopic(scrubPersonalData(plan?.goal ?? '', 160), topic);
}

export async function applyKnowledgeGate(args: { canvas: Canvas; userId: string; language: string }): Promise<GateResult> {
  const { canvas, userId, language } = args;
  const pass: GateResult = { blocked: false, canvas, say: null };
  if (canvas.modules.length === 0) return pass; // no course on the canvas yet

  const topic = topicOf(canvas);
  try {
    const coverage = await findTopicCoverage(topic);
    if (coverage.covered) return pass;
    const followUp = await hasSavedCourseOn(userId, topic);
    const blocked = requireKnowledge() && !followUp;
    // Aia tells the student the topic "has been passed to the team": never refuse (or say so) when it was not recorded.
    let recorded = false;
    try {
      recorded = await recordKnowledgeGap({ topic, language, moduleTitles: canvas.modules.map((m) => m.title), blocked, passages: coverage.passages, countRequest: !followUp });
    } catch (err) {
      console.error('[aiaKnowledge] could not record the gap, letting the course through:', err instanceof Error ? err.message : err);
    }
    if (!blocked || !recorded) return pass;
    return { blocked: true, canvas: { ...canvas, modules: [], showFinale: false }, say: knowledgeGapMessage(language) };
  } catch (err) {
    console.error('[aiaKnowledge] check failed, letting the course through:', err instanceof Error ? err.message : err);
    return pass;
  }
}
