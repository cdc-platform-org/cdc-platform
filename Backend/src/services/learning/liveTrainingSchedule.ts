/**
 * Service (learning): "has this live training already ended?"
 * Exports: isLiveTrainingEnded, notEndedLiveTrainingWhere, LIVE_TRAINING_ENDED_MESSAGE.
 * Used by the public list (finished sessions leave the "scheduled" list) and by
 * every registration/checkout path (no new seats or payments after the end):
 * routes/liveTrainings.ts, routes/payments/learningCheckout.ts,
 * routes/stripePayments.ts and services/payments/learningCheckoutService.ts.
 */
import { Prisma } from '@prisma/client';

// endDate is optional. Without it the training is treated as a single
// session that ends a few hours after it starts — the same fallback the
// meeting-link window in routes/liveTrainings.ts uses.
export const SINGLE_SESSION_LENGTH_MS = 6 * 60 * 60 * 1000;

export const LIVE_TRAINING_ENDED_MESSAGE = 'This training has already ended. Registration and payment are closed.';

interface ScheduleFields {
  scheduledAt: Date;
  startDate: Date | null;
  endDate: Date | null;
}

export function isLiveTrainingEnded(t: ScheduleFields, now: Date = new Date()): boolean {
  const end = t.endDate
    ? t.endDate.getTime()
    : (t.startDate ?? t.scheduledAt).getTime() + SINGLE_SESSION_LENGTH_MS;
  return end < now.getTime();
}

/** Prisma filter matching exactly the rows isLiveTrainingEnded() returns false for. */
export function notEndedLiveTrainingWhere(now: Date = new Date()): Prisma.LiveTrainingWhereInput {
  const cutoff = new Date(now.getTime() - SINGLE_SESSION_LENGTH_MS);
  return {
    OR: [
      { endDate: { gte: now } },
      { endDate: null, startDate: { gte: cutoff } },
      { endDate: null, startDate: null, scheduledAt: { gte: cutoff } },
    ],
  };
}
