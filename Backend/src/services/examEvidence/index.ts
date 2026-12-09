/**
 * Exam violation evidence (camera frames kept with a proctoring violation) - public surface of the service.
 * Logic lives in evidenceService.ts, rules in policy.ts, the image gate in image.ts.
 */
export {
  assertAcceptingFrames,
  recordEvidence,
  listSubmissionEvidence,
  getEvidenceDownload,
  deleteSubmissionEvidence,
  deleteSessionEvidence,
  deleteLiveTrainingEvidence,
  deleteOwnerEvidence,
  purgeExpiredEvidence,
} from './evidenceService';
export type { EvidenceView } from './evidenceService';
export { EvidenceError } from './types';
export { isExamEvidenceEnabled, evidenceRetentionDays, EVIDENCE_UPLOAD_LIMIT_BYTES, EVIDENCE_REASON_CODES } from './policy';
