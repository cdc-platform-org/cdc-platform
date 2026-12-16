/**
 * Course Mentor student pass — renewal reminders (there is no auto-charge, so the student / parent is told in time).
 * Exports: sweepMentorPassReminders, REMINDER_DAYS_BEFORE.
 *
 * Runs hourly (server.ts in-process timer + POST /api/cron/sweep-mentor-pass-reminders). For each pass period about to end:
 *   SOON  — within REMINDER_DAYS_BEFORE days of the end; ENDED — within one day after the end.
 * Skipped when the student already renewed (a later period of the same tier) or holds another tier that runs longer.
 * Each reminder is an in-site notification + an email, sent once: the MentorPassReminder row (primary key grantId + kind) is
 * claimed BEFORE sending, so a second sweep or a second instance never repeats it.
 */
import { Prisma } from '@prisma/client';
import { prisma } from '../../../lib/prisma';
import { MENTOR_PASS_NOTE, MENTOR_PASS_TIERS, mentorPassGrantKey } from '../../../config/courseMentorPricing';
import { sendMentorPassReminderEmail } from '../../integrations/emailService';

export const REMINDER_DAYS_BEFORE = 3;
const DAY_MS = 86_400_000;
const PASS_KEYS = MENTOR_PASS_TIERS.map(mentorPassGrantKey);
const tierLabel = (resourceId: string) => (resourceId === mentorPassGrantKey('MENTOR') ? 'მენტორი' : 'ბაზისური');

async function claim(grantId: string, kind: 'SOON' | 'ENDED'): Promise<boolean> {
  try {
    await prisma.mentorPassReminder.create({ data: { grantId, kind } });
    return true;
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return false;
    throw err;
  }
}

export async function sweepMentorPassReminders(now = new Date()): Promise<{ sent: number }> {
  const ending = await prisma.accessGrant.findMany({
    where: {
      resourceType: 'DIGITAL_TOOL',
      resourceId: { in: PASS_KEYS },
      note: { startsWith: MENTOR_PASS_NOTE },
      revokedAt: null,
      userId: { not: null },
      expiresAt: { gt: new Date(now.getTime() - DAY_MS), lte: new Date(now.getTime() + REMINDER_DAYS_BEFORE * DAY_MS) },
    },
    select: { id: true, userId: true, resourceId: true, expiresAt: true, user: { select: { email: true } } },
  });

  let sent = 0;
  for (const grant of ending) {
    const userId = grant.userId!;
    const endsAt = grant.expiresAt!;
    // Renewed, or another pass carries on after this one: nothing to remind about.
    const later = await prisma.accessGrant.count({
      where: { userId, resourceType: 'DIGITAL_TOOL', resourceId: { in: PASS_KEYS }, note: { startsWith: MENTOR_PASS_NOTE }, revokedAt: null, expiresAt: { gt: endsAt } },
    });
    if (later > 0) continue;

    const kind = endsAt > now ? 'SOON' : 'ENDED';
    if (!(await claim(grant.id, kind))) continue;

    const label = tierLabel(grant.resourceId);
    const endsOn = endsAt.toISOString().slice(0, 10);
    const title = kind === 'SOON' ? `AI მენტორის პასი (${label}) მალე იწურება` : `AI მენტორის პასს (${label}) ვადა გაუვიდა`;
    const message = kind === 'SOON'
      ? `პასს ვადა ${endsOn}-ს ეწურება. ავტომატურად არაფერი ჩამოიჭრება: გასაგრძელებლად გადაიხადეთ შემდეგი 30 დღე კურსის გვერდიდან.`
      : `პასს ვადა ${endsOn}-ს გაუვიდა. გაკვეთილების გასაგრძელებლად გადაიხადეთ შემდეგი 30 დღე კურსის გვერდიდან.`;
    await prisma.notification.create({ data: { userId, title, message, type: 'MENTOR_PASS_REMINDER' } });
    if (grant.user?.email) {
      sendMentorPassReminderEmail(grant.user.email, kind, label, endsOn).catch((err) =>
        console.error('[mentor-pass-reminder] email failed:', err instanceof Error ? err.message : err)
      );
    }
    sent++;
  }
  return { sent };
}
