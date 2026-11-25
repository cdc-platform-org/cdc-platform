/**
 * When an enrolled student may see a live training's meeting link: from 2h
 * before the session starts until it ends — never days early. Used by
 * GET /live-trainings/mine and the live classroom page.
 *
 * The start is startDate, or scheduledAt when no startDate was set (trainer-
 * created trainings often only have scheduledAt). The window closes at endDate
 * (the security rule from the "hide training links" fix — no grace period after
 * it), or 6h after the start when endDate is unset.
 */
const MEETING_LINK_VISIBLE_BEFORE_MS = 2 * 60 * 60 * 1000;
const MEETING_LINK_VISIBLE_FALLBACK_MS = 6 * 60 * 60 * 1000;

export function isMeetingLinkVisible(
  training: { startDate: Date | null; endDate: Date | null; scheduledAt?: Date | null },
  now = Date.now()
): boolean {
  const startAt = training.startDate ?? training.scheduledAt ?? null;
  if (!startAt) return false;
  const start = startAt.getTime();
  const end = training.endDate ? training.endDate.getTime() : start + MEETING_LINK_VISIBLE_FALLBACK_MS;
  return now >= start - MEETING_LINK_VISIBLE_BEFORE_MS && now <= end;
}
