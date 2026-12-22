/**
 * Mastery Drill — the learner's side: the next question on a weak topic, grading an answer, "explain it differently" and
 * the "repeat your weak topics" gate in front of the final exam. Choosing, grading and scheduling are drillEngine.ts (pure
 * code, no model); the questions come from the shared lesson bank (drillBank.ts). The only model call here is "explain it
 * differently", after EXPLAIN_AFTER_WRONG wrong answers in a row, cached per question + locale + wrong answer.
 * Exports: isDrillEnabled, drillAccess, drillLocale, readinessFor, startOneMissingBank, getDrill, answerDrill, explainDifferently,
 * getDrillReadiness, DrillView.
 *
 * Off unless MENTOR_DRILL_ENABLED=true. A topic whose bank cannot serve a question falls back to the phase-1 AI practice
 * round (remedialService.practiceWeakTopic) through `fallback`, so the drill never strands a learner.
 */
import { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { CourseMentorError } from './types';
import { assertCourseServing, assertEnrolled } from './enrollmentService';
import { assertLinkedCourseAccess } from '../courseAgent/progressBridge';
import { requireSeat } from './seats/seatAccess';
import { consumeUsage, type UsageOptions } from './usageLimits';
import { jsonWithModel } from './mentorModels';
import { SAFE_LOCALES } from './lessonRunner';
import { cleanTopic, masteryStatus, recordTopicAttempt, type MasteryStatus } from './topicMastery';
import {
  EXPLAIN_AFTER_WRONG,
  answerHash,
  correctAnswerView,
  examGate,
  gradeAnswer,
  nextBox,
  pickNext,
  presentContent,
  shuffleOrder,
  toOriginalAnswer,
  wrongStreak,
  type CardState,
  type DrillAnswer,
  type DrillContent,
  type DrillItemType,
  type DrillKey,
} from './drillEngine';
import { claimBank, decideClaim, releaseClaim, writeBank } from './drillBank';
import { buildExplainDifferentlyPrompt } from './prompts/drillPrompts';

export const isDrillEnabled = (): boolean => process.env.MENTOR_DRILL_ENABLED === 'true';
const RECENT_ANSWERS = 12;

export async function drillAccess(studentId: string, courseId: string) {
  if (!isDrillEnabled()) throw new CourseMentorError(404, 'Practice drill is not available.', 'DRILL_DISABLED');
  const enrollment = await assertEnrolled(studentId, courseId);
  await assertCourseServing(courseId);
  await assertLinkedCourseAccess(studentId, courseId);
  const seat = await requireSeat(studentId, courseId);
  return { enrollment, seat };
}

type MasteryRow = {
  id: string; topic: string; attempts: number; failures: number; streak: number; requiredStreak: number;
  masteryScore: number; streakItemIds: string[]; firstFailedAt: Date | null; sourceLessonId: string | null;
};
type TopicView = { masteryId: string; topic: string; status: MasteryStatus; masteryScore: number; streak: number; requiredStreak: number };

async function loadMastery(enrollmentId: string) {
  const rows: MasteryRow[] = await prisma.mentorTopicMastery.findMany({
    where: { enrollmentId, attempts: { gt: 0 } },
    select: { id: true, topic: true, attempts: true, failures: true, streak: true, requiredStreak: true, masteryScore: true, streakItemIds: true, firstFailedAt: true, sourceLessonId: true },
  });
  return rows.map((r) => ({ ...r, status: masteryStatus(r) }));
}

const topicView = (r: MasteryRow & { status: MasteryStatus }): TopicView =>
  ({ masteryId: r.id, topic: r.topic, status: r.status, masteryScore: r.masteryScore, streak: r.streak, requiredStreak: r.requiredStreak });

// Shared by the whole group, so the bank is written in the course's teaching language (as the shared BASIC tasks are,
// taskService.ts), never in one learner's UI language: one bank per lesson, not one per language a learner switches to.
export async function drillLocale(courseId: string): Promise<string> {
  const course = await prisma.mentorCourse.findUnique({ where: { id: courseId }, select: { teachingLocale: true } });
  const locale = course?.teachingLocale ?? 'ka';
  return SAFE_LOCALES.includes(locale) ? locale : 'ka';
}

export interface DrillView {
  state: 'QUESTION' | 'PREPARING' | 'DONE' | 'EXHAUSTED' | 'NO_BANK';
  question: ({ itemId: string; topic: string; type: DrillItemType } & DrillContent) | null;
  topics: TopicView[];
  gate: ReturnType<typeof examGate>;
  // Where the bank cannot serve: the phase-1 AI practice round on this topic (POST /courses/:id/mastery/:masteryId/practice).
  fallback: { masteryId: string; topic: string } | null;
  // Why a missing bank was not started now (e.g. the daily AI limit): the learner can still drill the banks that exist.
  bankBlocked: string | null;
}

type BankStateRow = { id: string; lessonId: string; status: string; startedAt: Date; tries: number };

/**
 * Starts at most ONE missing (or stale / retryable) bank among `lessonIds`, in their order, so a page load costs one model
 * call at most. The learner spends one 'aiCalls' unit (as for the shared theory page); a refusal gives the claim back and is
 * reported in `bankBlocked` instead of failing the page. Shared by the drill and the final exam (finalExamService.ts).
 */
export async function startOneMissingBank(input: {
  studentId: string; courseId: string; lessonIds: string[]; banks: BankStateRow[]; locale: string; usage: UsageOptions;
}): Promise<{ preparing: boolean; bankBlocked: string | null }> {
  const now = new Date();
  const bankOf = new Map(input.banks.map((b) => [b.lessonId, b]));
  // A FAILED bank waiting for its retry is not "preparing": its topics fall back to the AI practice round meanwhile.
  let preparing = input.banks.some((b) => b.status === 'GENERATING' && decideClaim(b, now) === 'WAIT');
  const missing = input.lessonIds.find((id) => { const d = decideClaim(bankOf.get(id) ?? null, now); return d === 'CREATE' || d === 'TAKE_OVER'; });
  if (!missing) return { preparing, bankBlocked: null };
  const claim = await claimBank(input.courseId, missing, input.locale);
  if (!('bankId' in claim)) return { preparing: preparing || claim.state === 'WAIT', bankBlocked: null };
  try {
    await consumeUsage(input.studentId, 'aiCalls', input.usage);
  } catch (err) {
    await releaseClaim(claim.bankId, claim.claimedAt, err instanceof CourseMentorError ? err.code ?? 'LIMIT' : 'ERROR');
    if (!(err instanceof CourseMentorError)) throw err;
    return { preparing, bankBlocked: err.code ?? 'LIMIT' };
  }
  void writeBank(claim.bankId, claim.claimedAt, { userId: input.studentId, kind: 'TASK', courseId: input.courseId });
  preparing = true;
  return { preparing, bankBlocked: null };
}

const asQuestion = (itemId: string, topic: string, type: string, content: unknown, shownOrder: number[]): DrillView['question'] =>
  ({ itemId, topic, type: type as DrillItemType, ...presentContent(type as DrillItemType, content as DrillContent, shownOrder) });

export async function getDrill(studentId: string, courseId: string): Promise<DrillView> {
  const { enrollment, seat } = await drillAccess(studentId, courseId);
  const mastery = await loadMastery(enrollment.id);
  const lessons = await prisma.mentorLesson.findMany({ where: { courseId }, orderBy: { position: 'asc' }, select: { id: true, topics: true } });
  const coreTopics = lessons.flatMap((l) => l.topics.map((t) => cleanTopic(t, t)));
  const gate = examGate(mastery.map((m) => ({ topic: m.topic, status: m.status, masteryScore: m.masteryScore })), coreTopics);
  const open = mastery.filter((m) => m.status !== 'MASTERED').sort((a, b) => a.masteryScore - b.masteryScore);
  const base = { topics: open.map(topicView), gate, fallback: null, bankBlocked: null };
  if (!open.length) return { ...base, state: 'DONE', question: null };

  // A question already on the learner's screen comes back unchanged (a reload never re-rolls an easier one).
  const openTopics = new Set(open.map((m) => m.topic));
  const pending = await prisma.mentorDrillCard.findFirst({
    where: { enrollmentId: enrollment.id, openedAt: { not: null }, item: { status: 'ACTIVE', courseId } },
    orderBy: { lastShownAt: 'desc' },
    select: { id: true, shownOrder: true, item: { select: { id: true, topic: true, type: true, content: true } } },
  });
  if (pending && openTopics.has(pending.item.topic)) {
    return { ...base, state: 'QUESTION', question: asQuestion(pending.item.id, pending.item.topic, pending.item.type, pending.item.content, pending.shownOrder) };
  }
  if (pending) await prisma.mentorDrillCard.update({ where: { id: pending.id }, data: { openedAt: null } }); // its topic got mastered meanwhile

  // Which lesson's bank serves which weak topic: where it was first missed, else the first lesson that teaches it.
  const lessonOf = (m: MasteryRow) => m.sourceLessonId ?? lessons.find((l) => l.topics.some((t) => cleanTopic(t, t) === m.topic))?.id ?? null;
  const lessonIds = [...new Set(open.map(lessonOf).filter((id): id is string => !!id))];
  const locale = await drillLocale(courseId);
  const banks = await prisma.mentorQuestionBank.findMany({ where: { lessonId: { in: lessonIds }, locale }, select: { id: true, lessonId: true, status: true, startedAt: true, tries: true } });
  // At most ONE new bank per request, for the weakest topic's lesson (lessonIds are in weakest-first order).
  const { preparing, bankBlocked } = await startOneMissingBank({ studentId, courseId, lessonIds, banks, locale, usage: { tier: seat.limits } });

  const ready = banks.filter((b) => b.status === 'READY').map((b) => b.id);
  const items = ready.length
    ? await prisma.mentorQuestionItem.findMany({
      where: { bankId: { in: ready }, status: 'ACTIVE', examOnly: false, topic: { in: [...openTopics] } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { id: true, topic: true },
    })
    : [];
  const cards: (CardState & { seen: number })[] = items.length
    ? await prisma.mentorDrillCard.findMany({ where: { enrollmentId: enrollment.id, itemId: { in: items.map((i) => i.id) } }, select: { itemId: true, box: true, dueAt: true, lastShownAt: true, seen: true } })
    : [];
  const recent = await prisma.mentorDrillAttempt.findMany({ where: { enrollmentId: enrollment.id }, orderBy: { createdAt: 'desc' }, take: RECENT_ANSWERS, select: { itemId: true, topic: true, correct: true } });
  const cardMap = new Map(cards.map((c): [string, CardState & { seen: number }] => [c.itemId, c]));
  const now = new Date();
  const pick = pickNext({
    topics: open.map((m) => ({ topic: m.topic, status: m.status, masteryScore: m.masteryScore, firstFailedAt: m.firstFailedAt, streakItemIds: m.streakItemIds })),
    items, cards: cardMap, recent, now,
  });

  if (pick.kind === 'ITEM') {
    const item = await prisma.mentorQuestionItem.findUniqueOrThrow({ where: { id: pick.itemId }, select: { id: true, topic: true, type: true, content: true, answerKey: true } });
    const seen = cardMap.get(item.id)?.seen ?? 0;
    const shownOrder = shuffleOrder(item.type as DrillItemType, item.content as unknown as DrillContent, item.answerKey as unknown as DrillKey, `${enrollment.id}:${item.id}:${seen}`);
    await prisma.mentorDrillCard.upsert({
      where: { enrollmentId_itemId: { enrollmentId: enrollment.id, itemId: item.id } },
      create: { enrollmentId: enrollment.id, itemId: item.id, topic: item.topic, shownOrder, openedAt: now, lastShownAt: now },
      update: { shownOrder, openedAt: now, lastShownAt: now },
    });
    await prisma.mentorQuestionItem.update({ where: { id: item.id }, data: { timesShown: { increment: 1 } } });
    return { ...base, bankBlocked, state: 'QUESTION', question: asQuestion(item.id, item.topic, item.type, item.content, shownOrder) };
  }
  if (preparing) return { ...base, bankBlocked, state: 'PREPARING', question: null };
  const stuck = pick.kind === 'EXHAUSTED' ? open.find((m) => m.topic === pick.topics[0]) ?? open[0] : open[0];
  return {
    ...base,
    bankBlocked,
    state: items.length ? 'EXHAUSTED' : 'NO_BANK',
    question: null,
    fallback: { masteryId: stuck.id, topic: stuck.topic },
  };
}

// The answer as the browser sends it, in DISPLAY indexes; mapped back server-side with the card's stored order.
export const drillAnswerSchema = z.object({
  itemId: z.string().min(1).max(64),
  answer: z.object({
    choice: z.number().int().min(0).max(10).optional(),
    text: z.string().max(200).optional(),
    order: z.array(z.number().int().min(0).max(10)).max(10).optional(),
    pairs: z.array(z.number().int().min(0).max(10)).max(10).optional(),
  }),
});

type LockedCard = { id: string; box: number; shownOrder: number[] | null; openedAt: Date | null };

export async function answerDrill(studentId: string, courseId: string, input: z.infer<typeof drillAnswerSchema>) {
  const { enrollment } = await drillAccess(studentId, courseId);
  const now = new Date();
  const result = await prisma.$transaction(async (tx) => {
    // Locked: a double click (or two tabs) answers the question once.
    const [card] = await tx.$queryRaw<LockedCard[]>`
      SELECT "id", "box", "shownOrder", "openedAt" FROM "mentor_drill_cards"
      WHERE "enrollmentId" = ${enrollment.id} AND "itemId" = ${input.itemId} FOR UPDATE`;
    if (!card || !card.openedAt) throw new CourseMentorError(409, 'This question is not open any more. Load the next one.', 'NO_OPEN_QUESTION');
    const item = await tx.mentorQuestionItem.findUnique({
      where: { id: input.itemId },
      select: { courseId: true, lessonId: true, topic: true, type: true, answerKey: true, explanation: true, sourceExcerpt: true, status: true },
    });
    if (!item || item.courseId !== courseId || item.status !== 'ACTIVE') throw new CourseMentorError(404, 'Question not found.', 'NOT_FOUND');
    const type = item.type as DrillItemType;
    const key = item.answerKey as unknown as DrillKey;
    const shownOrder = card.shownOrder ?? [];
    const original = toOriginalAnswer(type, shownOrder, input.answer as DrillAnswer);
    if (!original) throw new CourseMentorError(400, 'This answer does not fit the question.', 'INVALID_ANSWER');
    const correct = gradeAnswer(type, key, original);
    const box = nextBox(card.box, correct, now);
    await tx.mentorDrillCard.update({ where: { id: card.id }, data: { box: box.box, dueAt: box.dueAt, seen: { increment: 1 }, lastResult: correct, openedAt: null } });
    await tx.mentorDrillAttempt.create({ data: { enrollmentId: enrollment.id, itemId: input.itemId, topic: item.topic, answer: JSON.stringify(original), correct } });
    if (correct) await tx.mentorQuestionItem.update({ where: { id: input.itemId }, data: { timesCorrect: { increment: 1 } } });
    const mastery = await recordTopicAttempt(enrollment.id, item.topic, correct ? 100 : 0, item.lessonId, tx, `item:${input.itemId}`);
    return { correct, type, key, shownOrder, item, mastery };
  });

  const recent = await prisma.mentorDrillAttempt.findMany({ where: { enrollmentId: enrollment.id, topic: result.item.topic }, orderBy: { createdAt: 'desc' }, take: EXPLAIN_AFTER_WRONG, select: { itemId: true, topic: true, correct: true } });
  return {
    correct: result.correct,
    // The right answer and the passage of the material after a miss: shown from the bank, no model call.
    correctAnswer: result.correct ? null : correctAnswerView(result.type, result.key, result.shownOrder),
    explanation: result.item.explanation,
    sourceExcerpt: result.correct ? null : result.item.sourceExcerpt,
    mastery: { topic: result.mastery.topic, status: result.mastery.status, streak: result.mastery.streak, requiredStreak: result.mastery.requiredStreak, masteryScore: result.mastery.masteryScore },
    canExplainDifferently: !result.correct && wrongStreak(recent, result.item.topic) >= EXPLAIN_AFTER_WRONG,
  };
}

const answerText = (type: DrillItemType, content: DrillContent, answer: DrillAnswer): string => {
  if (type === 'FILL_BLANK') return answer.text ?? '';
  if (type === 'MCQ' || type === 'TRUE_FALSE') return content.options?.[answer.choice ?? -1] ?? '';
  if (type === 'ORDERING') return (answer.order ?? []).map((i) => content.items?.[i] ?? '?').join(' -> ');
  return (answer.pairs ?? []).map((r, l) => `${content.left?.[l] ?? '?'} = ${content.right?.[r] ?? '?'}`).join('; ');
};
const keyText = (type: DrillItemType, content: DrillContent, key: DrillKey): string =>
  type === 'FILL_BLANK' ? (key.accepted ?? []).join(' / ') : answerText(type, content, { choice: key.correct, order: key.order, pairs: key.pairs });

/**
 * A different explanation after EXPLAIN_AFTER_WRONG wrong answers in a row on the topic. Cached per question, locale and
 * (normalised) wrong answer: the second learner with the same mistake gets the stored text, free and instantly.
 */
export async function explainDifferently(studentId: string, courseId: string, itemId: string) {
  const { enrollment, seat } = await drillAccess(studentId, courseId);
  const item = await prisma.mentorQuestionItem.findUnique({
    where: { id: itemId },
    select: { id: true, courseId: true, topic: true, type: true, content: true, answerKey: true, explanation: true, sourceExcerpt: true, bank: { select: { locale: true } } },
  });
  if (!item || item.courseId !== courseId) throw new CourseMentorError(404, 'Question not found.', 'NOT_FOUND');
  const recent = await prisma.mentorDrillAttempt.findMany({ where: { enrollmentId: enrollment.id, topic: item.topic }, orderBy: { createdAt: 'desc' }, take: EXPLAIN_AFTER_WRONG, select: { itemId: true, topic: true, correct: true, answer: true } });
  const last = recent.find((r) => r.itemId === itemId);
  if (!last || last.correct || wrongStreak(recent, item.topic) < EXPLAIN_AFTER_WRONG) {
    throw new CourseMentorError(409, 'Try a few more questions first: the stored explanation comes with every answer.', 'EXPLAIN_LOCKED');
  }
  const answer = JSON.parse(last.answer) as DrillAnswer;
  const locale = item.bank.locale;
  const hash = answerHash(answer);
  const hit = await prisma.mentorExplanationCache.findUnique({ where: { itemId_locale_answerHash: { itemId, locale, answerHash: hash } }, select: { text: true } });
  if (hit) return { explanation: hit.text, cached: true };

  await consumeUsage(studentId, 'aiCalls', { tier: seat.limits });
  const type = item.type as DrillItemType;
  const content = item.content as unknown as DrillContent;
  const prompt = buildExplainDifferentlyPrompt({
    locale,
    topic: item.topic,
    question: content.prompt,
    correctAnswer: keyText(type, content, item.answerKey as unknown as DrillKey),
    learnerAnswer: answerText(type, content, answer),
    storedExplanation: item.explanation,
    sourceExcerpt: item.sourceExcerpt,
  });
  const { explanation } = await jsonWithModel('mini', prompt, z.object({ explanation: z.string().min(1) }), 700, { userId: studentId, kind: 'TASK', courseId });
  const text = explanation.trim().slice(0, 2000);
  // First writer wins: two learners with the same mistake at the same moment store one text.
  const stored = await prisma.mentorExplanationCache.upsert({
    where: { itemId_locale_answerHash: { itemId, locale, answerHash: hash } },
    create: { itemId, locale, answerHash: hash, text },
    update: {},
    select: { text: true },
  });
  return { explanation: stored.text, cached: false };
}

/** The "repeat your weak topics" gate of one enrollment (access already checked by the caller). */
export async function readinessFor(enrollmentId: string, courseId: string) {
  const mastery = await loadMastery(enrollmentId);
  const lessons = await prisma.mentorLesson.findMany({ where: { courseId }, select: { topics: true } });
  return examGate(mastery.map((m) => ({ topic: m.topic, status: m.status, masteryScore: m.masteryScore })), lessons.flatMap((l) => l.topics.map((t) => cleanTopic(t, t))));
}

/** The gate alone (for the exam page): open when no answered topic is WEAK or PRACTICING. */
export async function getDrillReadiness(studentId: string, courseId: string) {
  const { enrollment } = await drillAccess(studentId, courseId);
  return readinessFor(enrollment.id, courseId);
}
