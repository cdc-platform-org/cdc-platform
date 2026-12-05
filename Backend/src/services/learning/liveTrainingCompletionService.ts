/**
 * Completing a live training / workshop seat, shared by the admin panel
 * (routes/admin/adminLiveTrainings.ts) and the trainer workspace
 * (routes/trainerClassroomTools.ts):
 *   1. enrollment -> COMPLETED (completedAt set once),
 *   2. CDC Graduate status (graduateStatusService),
 *   3. a LiveTrainingCertificate with a public verification code, PDF
 *      emailed to the student.
 * The certificate step never undoes or blocks the completion: a missing PDF
 * template or a failed email is logged and can be retried with
 * issueLiveTrainingCertificate().
 */
import { prisma } from '../../lib/prisma';
import { logAdminAction } from '../account/auditLogService';
import { grantGraduateStatus } from './graduateStatusService';
import { generateVerificationCode } from './certificateService';
import { generateCertificateA4Pdf } from './certificateA4Service';
import { sendCertificateEmail } from '../integrations/emailService';

export interface CompletableEnrollment {
  id: string;
  userId: string;
  liveTrainingId: string;
  status: string;
}

async function instructorNameFor(liveTrainingId: string): Promise<string> {
  const assignments = await prisma.liveTrainingTrainerAssignment.findMany({
    where: { liveTrainingId, trainerProfile: { active: true } },
    include: { trainerProfile: { include: { user: { select: { name: true } } } } },
    orderBy: { createdAt: 'asc' },
    take: 2,
  });
  const names = assignments.map((a) => a.trainerProfile.user.name).filter(Boolean);
  return names.length ? names.join(', ') : 'CDC Faculty';
}

/** Idempotent: returns the existing certificate when one was already issued. */
export async function issueLiveTrainingCertificate(userId: string, liveTrainingId: string) {
  const existing = await prisma.liveTrainingCertificate.findUnique({ where: { userId_liveTrainingId: { userId, liveTrainingId } } });
  if (existing) return existing;

  const [user, training] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { name: true, email: true, legalFirstNameKa: true, legalLastNameKa: true, legalFirstNameEn: true, legalLastNameEn: true } }),
    prisma.liveTraining.findUnique({ where: { id: liveTrainingId }, select: { title: true, titleEn: true, language: true } }),
  ]);
  if (!user || !training) throw new Error('Certificate: user or training not found.');

  const issuedAt = new Date();
  const instructorName = await instructorNameFor(liveTrainingId);
  let certificate;
  try {
    certificate = await prisma.liveTrainingCertificate.create({
      data: { userId, liveTrainingId, verificationCode: generateVerificationCode(issuedAt), instructorName, issuedAt },
    });
  } catch (err: any) {
    // A concurrent completion already issued it.
    if (err?.code === 'P2002') {
      return prisma.liveTrainingCertificate.findUniqueOrThrow({ where: { userId_liveTrainingId: { userId, liveTrainingId } } });
    }
    throw err;
  }

  try {
    const nameKa = user.legalFirstNameKa && user.legalLastNameKa ? `${user.legalFirstNameKa} ${user.legalLastNameKa}` : null;
    const nameEn = user.legalFirstNameEn && user.legalLastNameEn ? `${user.legalFirstNameEn} ${user.legalLastNameEn}` : null;
    const lang = training.language === 'ENGLISH' ? 'en' : 'ka';
    // Same A4 certificate the public download link serves (an English-only training gets the English version).
    const pdf = await generateCertificateA4Pdf({
      studentName: nameKa || user.name,
      studentNameEn: nameEn,
      courseTitle: training.title,
      courseTitleEn: training.titleEn,
      instructorName,
      format: 'LIVE',
      assessment: { kind: 'LIVE_COMPLETION' },
      issueDate: issuedAt,
      verificationCode: certificate.verificationCode,
    }, lang === 'en' ? 'en' : 'both');
    await sendCertificateEmail(user.email, nameKa || user.name, training.title, pdf, `CDC-Certificate-${certificate.verificationCode}.pdf`, certificate.verificationCode, lang);
    certificate = await prisma.liveTrainingCertificate.update({ where: { id: certificate.id }, data: { emailSentAt: new Date() } });
  } catch (err) {
    console.error(`[liveTrainingCompletion] certificate email for ${certificate.id} failed:`, err instanceof Error ? err.message : err);
  }
  return certificate;
}

export async function completeLiveTrainingEnrollment(
  enrollment: CompletableEnrollment,
  trainingTitle: string,
  performedById: string,
  performedAs: 'admin' | 'trainer' = 'admin'
) {
  const updated = await prisma.liveTrainingEnrollment.update({
    where: { id: enrollment.id },
    data: { status: 'COMPLETED', completedAt: new Date() },
    include: { user: { select: { id: true, name: true, email: true } } },
  });
  await logAdminAction({
    action: performedAs === 'trainer' ? 'liveTraining.enrollment.complete.byTrainer' : 'liveTraining.enrollment.complete',
    targetType: 'LiveTrainingEnrollment',
    targetId: enrollment.id,
    performedById,
    metadata: { trainingTitle, userId: enrollment.userId },
  });
  await grantGraduateStatus(enrollment.userId, performedById, 'live_training_completed', {
    liveTrainingId: enrollment.liveTrainingId,
    trainingTitle,
  });
  let certificateCode: string | null = null;
  try {
    certificateCode = (await issueLiveTrainingCertificate(enrollment.userId, enrollment.liveTrainingId)).verificationCode;
  } catch (err) {
    console.error(`[liveTrainingCompletion] certificate for enrollment ${enrollment.id} failed:`, err instanceof Error ? err.message : err);
  }
  return { ...updated, certificateCode };
}
