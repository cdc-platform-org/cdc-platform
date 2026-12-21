/**
 * Admin: generate a course's syllabus and lessons from knowledge (RAG) sources in the curriculum editor.
 * Mounted under /api/courses by curriculumAdmin.ts, next to the lesson-format generation of generationAdmin.ts (which stays as it was).
 *   GET  /:courseId/knowledge-sources              the picker: folders + VERIFIED documents and glossary sets
 *   GET  /:courseId/knowledge-sources/auto-match   documents the course's title / description are about (search only, no model)
 *   POST /:courseId/knowledge-sources/check        document / chunk counts and warnings for a selection (no model, no embeddings)
 *   GET  /lessons/:lessonId/knowledge-status       state of the documents a built lesson cites (live, pending replacement, replaced, removed)
 *   POST /:courseId/generate-course                { generationMode: 'syllabus_only' | 'full_course', folderIds, knowledgeSourceIds, ... }
 * SUPER_ADMIN / MANAGER only. Thin: validation here, logic in services/courseRagGeneration.
 */
import { NextFunction, Request, Response, Router } from 'express';
import { authenticate, requireAdminRole } from '../../middleware/auth';
import { rateLimit } from '../../middleware/rateLimit';
import { logAdminAction } from '../../services/account/auditLogService';
import {
  CourseRagError, autoMatchSources, checkSelection, generateCourseFromKnowledge, lessonSourceStatus, listCourseKnowledgeSources, loadCourseForGeneration,
} from '../../services/courseRagGeneration';
import { courseRagGenerateSchema, knowledgeSelectionSchema } from '../../schemas/courseRagGenerationSchemas';

const router = Router();
const admin = [authenticate, requireAdminRole('SUPER_ADMIN', 'MANAGER')];

// Each new syllabus is one bounded model call (a repeat of the same input is served from the preview cache); this keeps a stuck
// double-clicker (or a script) from paying for dozens.
const generateLimit = rateLimit({ windowMs: 10 * 60 * 1000, max: 20, message: 'Too many course generations. Please wait a few minutes.', keyGenerator: (req) => req.user?.id ?? req.ip ?? 'unknown' });

type Handler = (req: Request, res: Response) => Promise<unknown>;
// A CourseRagError carries its HTTP status and a stable code the editor translates; anything else is a real bug.
const handle = (fn: Handler) => (req: Request, res: Response, next: NextFunction) => {
  fn(req, res).catch((err) => {
    if (err instanceof CourseRagError) return res.status(err.status).json({ message: err.message, code: err.code });
    next(err);
  });
};

router.get('/:courseId/knowledge-sources', ...admin, handle(async (req, res) => {
  await loadCourseForGeneration(req.params.courseId);
  res.json({ data: await listCourseKnowledgeSources() });
}));

router.get('/:courseId/knowledge-sources/auto-match', ...admin, handle(async (req, res) => {
  const course = await loadCourseForGeneration(req.params.courseId);
  res.json({ data: await autoMatchSources(course) });
}));

router.get('/lessons/:lessonId/knowledge-status', ...admin, handle(async (req, res) => {
  res.json({ data: await lessonSourceStatus(req.params.lessonId) });
}));

router.post('/:courseId/knowledge-sources/check', ...admin, handle(async (req, res) => {
  const body = knowledgeSelectionSchema.safeParse(req.body ?? {});
  if (!body.success) return res.status(400).json({ errors: body.error.issues });
  const course = await loadCourseForGeneration(req.params.courseId);
  res.json({ data: await checkSelection(course, body.data, body.data.language) });
}));

router.post('/:courseId/generate-course', ...admin, generateLimit, handle(async (req, res) => {
  const body = courseRagGenerateSchema.safeParse(req.body ?? {});
  if (!body.success) return res.status(400).json({ errors: body.error.issues });
  const result = await generateCourseFromKnowledge(req.params.courseId, body.data);
  if (result.build) {
    await logAdminAction({
      action: 'COURSE_RAG_BUILD',
      targetType: 'Course',
      targetId: req.params.courseId,
      performedById: req.user!.id,
      metadata: { previewId: result.syllabus.previewId, mode: result.syllabus.mode, sections: result.build.sectionsCreated, lessons: result.build.lessonsCreated, sources: result.syllabus.sources.length },
    });
  }
  res.status(result.build ? 201 : 200).json({ data: result });
}));

export default router;
