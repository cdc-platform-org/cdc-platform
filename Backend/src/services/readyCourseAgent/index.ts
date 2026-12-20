/**
 * Ready-made course agent ("AIA's sibling"): builds, publishes and updates self-paced paid courses from VERIFIED
 * knowledge-hub documents only. Admin API: routes/admin/adminReadyCourses.ts (/api/admin/ready-courses).
 *   ragSources.ts   which documents count as verified, their text and hash
 *   studioLinks.ts  platform workspace links per lesson (pure)
 *   build.ts        create a DRAFT course + AI teacher, plan it from the sources, catalog lessons, exam, knowledge v1
 *   update.ts       compare with the hub, re-plan only outdated modules as a DRAFT version N+1, apply it on publish
 *   publish.ts      one-click publish, LIVE / AI lists, settings, version decisions that also touch lessons
 *   lessonDurations.ts  lesson lengths from the lesson blueprints; recompute of lessons still at the old fixed 35:00
 */
export { createReadyCourse, startReadyCourseBuild, runReadyCourseBuild, BUILD_INSTRUCTIONS } from './build';
export { previewRagUpdate, createRagUpdateDraft, prepareRagApply, applyRagUpdateInTx, discardRagUpdate } from './update';
export type { UpdatePreview, RagUpdateDiff, PreparedApply } from './update';
export {
  publishReadyCourse, unpublishReadyCourse, listCoursesByKind, setDeliveryMode, updateReadyCourseSettings, publishCourseVersion, rejectCourseVersion, publishBlockers,
} from './publish';
export type { CourseKind } from './publish';
export { loadVerifiedDocuments, isVerifiedStatus, folderSubtreeIds } from './ragSources';
export { ReadyCourseError } from './types';
export { localizeCourseImages } from './localizeImages';
export { recomputeLegacyDurations } from './lessonDurations';
export type { RecomputeResult } from './lessonDurations';
