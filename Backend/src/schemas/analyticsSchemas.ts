// Zod schemas for self-hosted site analytics: the public tracker batch
// (POST /api/track) and the admin Traffic report query
// (GET /api/admin/analytics/traffic*). Normalisation (stripping query
// strings, deriving course ids) lives in services/analytics/ingest.ts.
import { z } from 'zod';

export const TRACK_EVENT_TYPES = ['page_view', 'click'] as const;

const id = z.string().trim().regex(/^[A-Za-z0-9-]{8,64}$/);

export const trackEventSchema = z.object({
  type: z.enum(TRACK_EVENT_TYPES),
  path: z.string().trim().min(1).max(300),
  target: z.string().trim().max(300).optional(),
});

export const trackBatchSchema = z.object({
  // Present only when the visitor accepted analytics cookies (see the
  // cookie banner); the API drops ids and userId otherwise.
  consent: z.boolean().default(false),
  visitorId: id.optional(),
  sessionId: id.optional(),
  referrer: z.string().trim().max(500).optional(),
  locale: z.string().trim().max(10).optional(),
  events: z.array(trackEventSchema).min(1).max(20),
});
export type TrackBatch = z.infer<typeof trackBatchSchema>;

export const trafficRangeSchema = z.object({
  days: z.coerce.number().int().min(1).max(180).default(30),
});

export const trafficSessionsSchema = z.object({
  days: z.coerce.number().int().min(1).max(180).default(7),
  // Optional exact email match to look up one signed-in user's activity.
  email: z.string().trim().toLowerCase().email().max(200).optional(),
});

export const trafficSessionParamsSchema = z.object({ sessionId: id });
