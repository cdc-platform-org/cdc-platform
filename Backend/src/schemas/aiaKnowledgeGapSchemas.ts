/**
 * Request validation for the "resources to add" list of the admin panel
 * (routes/admin/adminKnowledge.ts -> GET /gaps and PATCH /gaps/:id; logic in services/aiaKnowledge/gapService.ts).
 */
import { z } from 'zod';

export const gapListQuerySchema = z.object({
  status: z.enum(['OPEN', 'ADDED', 'DISMISSED', 'ALL']).default('OPEN'),
});

export const gapUpdateSchema = z.object({
  status: z.enum(['OPEN', 'ADDED', 'DISMISSED']),
  note: z.string().trim().max(300).optional(),
});
