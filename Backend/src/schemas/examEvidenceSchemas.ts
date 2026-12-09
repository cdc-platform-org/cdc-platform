import { z } from 'zod';
import { EVIDENCE_REASON_CODES } from '../services/examEvidence/policy';

// Text fields that travel next to the picture in the multipart upload (so every value arrives as a string). The type is
// the same list the plain event endpoint accepts; the reason is a short code from a fixed list, never free text.
export const evidenceUploadFieldsSchema = z.object({
  type: z.enum(['TAB_SWITCH', 'COPY_PASTE', 'FULLSCREEN_EXIT', 'FACE_MISSING', 'MULTIPLE_FACES', 'LOOKING_AWAY', 'BACKGROUND_VOICE']),
  reason: z.enum(EVIDENCE_REASON_CODES).optional(),
  confidence: z.coerce.number().min(0).max(1).optional(),
  // When the browser saw the violation. Informational (the server stamps its own receipt time).
  detectedAt: z.string().datetime().optional(),
});
