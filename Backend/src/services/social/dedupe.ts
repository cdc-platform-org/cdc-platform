/**
 * One idempotency key for every social post, shared by the PR 85 publisher
 * (social/publisher.ts, formatDrafts.ts) and the Autonomous CMO queue
 * (cmo/campaigns.ts): MarketingPost.dedupeKey is unique, so the same product
 * can never be drafted, and therefore never posted, twice in the same
 * platform / format / market / funnel stage.
 */
export type SocialFormat = 'IMAGE' | 'CAROUSEL' | 'REEL' | 'VIDEO' | 'STORY' | 'PIN';

/** Funnel stage a format belongs to when the caller has none (launch posts). */
export const DEFAULT_STAGE: Record<SocialFormat, string> = {
  IMAGE: 'LAUNCH',
  CAROUSEL: 'LAUNCH',
  REEL: 'VIDEO_REACH',
  VIDEO: 'VIDEO_REACH',
  STORY: 'LAUNCH_STORY',
  PIN: 'LAUNCH_PIN',
};

export function socialDedupeKey(productId: string, platform: string, format: SocialFormat, market = 'GE', stage = DEFAULT_STAGE[format]): string {
  // VIDEO on Facebook and REEL are the same short-video slot.
  const f = format === 'VIDEO' ? 'REEL' : format;
  return [productId, platform.toUpperCase(), f, market.toUpperCase(), stage.toUpperCase()].join(':');
}
