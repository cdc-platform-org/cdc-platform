/**
 * Service (certificates & digital passport): what the public certificate check (/verify/<code>) may show about a course
 * certificate beyond the name - the modules of the course, the practical tools it includes, the skills the holder is
 * verified in, and how it was assessed.
 * Exports: CertificatePassport, loadCertificatePassport.
 *
 * Everything comes from data that already exists (no AI, no migration): Course sections, Course.aiToolKeys (config/digitalTools),
 * Course.skillsTaught and the holder's VerifiedSkill rows (written when the certificate is issued, routes/courses/examAndCertificates.ts),
 * and the passed final-exam attempt (certificateCourseDetails.ts). Wording rules for whoever prints this:
 *  - `skillsBasis` says what the skills list really is: VERIFIED_RECORD = the holder has a verified-skill record for each (earned
 *    when this certificate was issued, after the passed exam when the course has one); COURSE_PROGRAM = only the course's own
 *    list (an older certificate without records) - never present that one as "confirmed".
 *  - `tools` are the tools INCLUDED in the course programme; there is no per-student tool usage log, so never say the holder "used" them.
 *  - The exam SCORE is deliberately not returned (the page is public); only that the exam was passed, the pass mark and the date. The pass
 *    mark is the exam's CURRENT one, so it is only shown while the passed score still reaches it (compared here, never sent): after an admin
 *    raises it, the page says "passed" without a number instead of a mark the holder never met.
 * The PDF generator (certificateA4Service / certificateA4PageTwo) has its own loader, certificateCourseDetails.ts, which this reuses.
 */
import { prisma } from '../../lib/prisma';
import { DIGITAL_TOOLS } from '../../config/digitalTools';
import { loadCourseCertificateDetails } from './certificateCourseDetails';

export interface CertificatePassport {
  modules: Array<{ title: string; titleEn: string | null }>;
  tools: Array<{ key: string; label: string }>;
  skills: string[];
  skillsBasis: 'VERIFIED_RECORD' | 'COURSE_PROGRAM';
  assessment: { kind: 'EXAM'; passingScore: number | null; date: string | null } | { kind: 'COURSE_COMPLETION' } | null;
  lessonCount: number | null;
  totalSeconds: number | null;
}

export async function loadCertificatePassport(courseId: string, userId: string): Promise<CertificatePassport> {
  const [details, course, verified] = await Promise.all([
    loadCourseCertificateDetails(courseId, userId),
    prisma.course.findUnique({ where: { id: courseId }, select: { aiToolKeys: true } }),
    prisma.verifiedSkill.findMany({ where: { userId }, select: { skillName: true } }),
  ]);
  const taught = (details.skills ?? []).map((s) => s.trim()).filter(Boolean);
  const verifiedNames = new Set(verified.map((v) => v.skillName));
  const confirmed = taught.filter((s) => verifiedNames.has(s));
  const modules = (details.modules ?? []).filter((m) => m.title?.trim()).map((m) => ({ title: m.title.trim(), titleEn: m.titleEn?.trim() || null }));
  const tools = (course?.aiToolKeys ?? []).flatMap((key) => {
    const tool = DIGITAL_TOOLS.find((t) => t.key === key);
    return tool ? [{ key: tool.key, label: tool.label }] : [];
  });
  const a = details.assessment;
  return {
    modules,
    tools,
    skills: confirmed.length > 0 ? confirmed : taught,
    skillsBasis: confirmed.length > 0 ? 'VERIFIED_RECORD' : 'COURSE_PROGRAM',
    assessment: a?.kind === 'EXAM' ? { kind: 'EXAM', passingScore: a.score >= a.passingScore ? a.passingScore : null, date: a.date ? a.date.toISOString() : null } : a?.kind === 'COURSE_COMPLETION' ? { kind: 'COURSE_COMPLETION' } : null,
    lessonCount: details.lessonCount ?? null,
    totalSeconds: details.totalSeconds ?? null,
  };
}
