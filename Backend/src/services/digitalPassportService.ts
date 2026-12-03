/**
 * @fileoverview Student Digital Skill Passport & Public QR Verification Service.
 * Aggregates a student's verified courses, 4-pillar readiness records, live cohort
 * attendance, certificates, and skills into a portable digital credential.
 *
 * Two views of the same data: `getStudentDigitalPassport` is the full private view
 * for the logged-in student; `getPublicDigitalPassportByCode` is what the QR/link
 * shows to anyone holding the opaque code — a deliberately small, read-only subset
 * (no per-pillar scores, no grader identity, no internal ids, no DB writes).
 * Code format/crypto lives in `passportCode.ts`.
 */

import { prisma } from '../lib/prisma';
import {
  EXAM_ELIGIBILITY_THRESHOLD,
  computeCourseReadiness,
  facultyDisplayName,
  getOrSyncCourseReadiness,
} from './readinessScoringService';
import { buildPassportCode, resolveUserIdFromPassportCode } from './passportCode';

export { buildPassportCode };

export async function getStudentDigitalPassport(userId: string) {
  const [user, storedRecords, enrollments, certificates] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        role: true,
        isVerifiedGraduate: true,
        createdAt: true,
      },
    }),
    prisma.courseReadinessRecord.findMany({
      where: { userId },
      include: {
        course: {
          select: { id: true, title: true, titleEn: true, category: true, skillsTaught: true },
        },
      },
      orderBy: { updatedAt: 'desc' },
    }),
    prisma.liveTrainingEnrollment.findMany({
      where: { userId },
      include: {
        liveTraining: {
          select: { id: true, title: true, titleEn: true, category: true, scheduledAt: true },
        },
      },
      orderBy: { enrolledAt: 'desc' },
    }),
    prisma.courseCertificate.findMany({
      where: { userId },
      include: { course: { select: { title: true, titleEn: true, skillsTaught: true } } },
      orderBy: { issuedAt: 'desc' },
    }),
  ]);

  if (!user) return null;
  const records = await Promise.all(storedRecords.map(async (record) => ({
    ...record, ...(await getOrSyncCourseReadiness(userId, record.courseId))?.record,
  })));

  const skills = Array.from(
    new Set([
      ...certificates.flatMap((c) => c.course.skillsTaught ?? []),
    ])
  );

  return {
    passportCode: buildPassportCode(user.id),
    student: {
      name: user.name,
      role: user.role,
      isVerifiedGraduate: user.isVerifiedGraduate,
      memberSince: user.createdAt,
    },
    stats: {
      coursesEvaluated: records.length,
      liveTrainingsAttended: enrollments.filter((e) => e.status === 'COMPLETED').length,
      certificatesIssued: certificates.length,
      averageReadiness:
        records.length > 0
          ? Math.round(records.reduce((acc, r) => acc + r.totalScore, 0) / records.length)
          : 0,
    },
    skills,
    courseHistory: records.map((r) => ({
      id: r.id,
      courseTitle: r.course.title,
      courseTitleEn: r.course.titleEn,
      category: r.course.category,
      mentorOrLecturer: facultyDisplayName(r.lecturerName),
      evaluatedAt: r.evaluatedAt,
      totalScore: r.totalScore,
      breakdown: {
        aiMentor: r.aiMentorScore,
        attendance: r.attendanceScore,
        assignments: r.assignmentsScore,
        lecturer: r.lecturerScore,
      },
      passedThreshold: r.totalScore >= EXAM_ELIGIBILITY_THRESHOLD,
    })),
    liveTrainingHistory: enrollments.map((e) => ({
      id: e.id,
      title: e.liveTraining.title,
      titleEn: e.liveTraining.titleEn,
      category: e.liveTraining.category,
      status: e.status,
      date: e.completedAt || e.enrolledAt,
    })),
    certificates: certificates.map((c) => ({
      id: c.id,
      code: c.verificationCode,
      courseTitle: c.course.title,
      issuedAt: c.issuedAt,
    })),
  };
}

/**
 * Public, unauthenticated view for a passport QR/link. Read-only on purpose: the
 * private view re-syncs readiness records (upserts), which an anonymous request
 * must never trigger. Scores are therefore recomputed with the same math but never
 * persisted (`computeCourseReadiness`), so a "passed" mark can't outlive the
 * student's actual progress just because they stopped logging in.
 * Returns null for malformed codes, unknown codes (including the old
 * user-id-derived ones) and banned / deletion-requested accounts alike.
 */
export async function getPublicDigitalPassportByCode(code: string) {
  const userId = resolveUserIdFromPassportCode(code);
  if (!userId) return null;

  const [user, records, liveTrainingsAttended, certificates] = await Promise.all([
    prisma.user.findFirst({
      where: { id: userId, isBanned: false, deletionRequestedAt: null },
      select: { name: true, isVerifiedGraduate: true },
    }),
    prisma.courseReadinessRecord.findMany({
      where: { userId },
      select: {
        courseId: true,
        evaluatedAt: true,
        course: { select: { title: true, titleEn: true, category: true } },
      },
      orderBy: { updatedAt: 'desc' },
    }),
    prisma.liveTrainingEnrollment.count({ where: { userId, status: 'COMPLETED' } }),
    prisma.courseCertificate.findMany({
      where: { userId },
      select: { verificationCode: true, issuedAt: true, course: { select: { title: true, skillsTaught: true } } },
      orderBy: { issuedAt: 'desc' },
    }),
  ]);
  if (!user) return null;

  const live = (
    await Promise.all(records.map(async (r) => ({ record: r, readiness: await computeCourseReadiness(userId, r.courseId) })))
  ).flatMap(({ record, readiness }) => (readiness ? [{ ...record, totalScore: readiness.scores.totalScore }] : []));

  return {
    passportCode: buildPassportCode(userId),
    student: { name: user.name, isVerifiedGraduate: user.isVerifiedGraduate },
    stats: {
      coursesEvaluated: live.length,
      liveTrainingsAttended,
      certificatesIssued: certificates.length,
      averageReadiness:
        live.length > 0 ? Math.round(live.reduce((acc, r) => acc + r.totalScore, 0) / live.length) : 0,
    },
    skills: Array.from(new Set(certificates.flatMap((c) => c.course.skillsTaught ?? []))),
    courseHistory: live.map((r) => ({
      courseId: r.courseId,
      courseTitle: r.course.title,
      courseTitleEn: r.course.titleEn,
      category: r.course.category,
      evaluatedAt: r.evaluatedAt,
      totalScore: r.totalScore,
      passedThreshold: r.totalScore >= EXAM_ELIGIBILITY_THRESHOLD,
    })),
    certificates: certificates.map((c) => ({
      code: c.verificationCode,
      courseTitle: c.course.title,
      issuedAt: c.issuedAt,
    })),
  };
}
