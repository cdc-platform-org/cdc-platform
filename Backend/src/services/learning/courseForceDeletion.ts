/**
 * SUPER_ADMIN force deletion of a catalog course: removes the course and every record that belongs to it,
 * whatever its status, delivery mode, students or money. The ordinary (non-force) delete, with its guards,
 * lives in routes/courses/catalog.ts. The course's private material library is purged by the caller AFTER the
 * transaction commits (services/materialRights/purge.ts: it also deletes files, which cannot be rolled back).
 */
import { Prisma } from '@prisma/client';
import { releasePromoUse } from '../payments/giftCardService';

/**
 * Runs inside the caller's transaction, after the caller has locked the course row.
 *
 * Payment rows are erased on purpose (owner's decision), so their key facts are first copied into the audit
 * log: money that BOG/Stripe really moved must stay reconcilable, and a still-PENDING gateway order can be
 * paid after its row is gone.
 */
export async function forceDeleteCourse(tx: Prisma.TransactionClient, courseId: string, adminId: string): Promise<string[]> {
  const [bog, stripe, passes, orders, enrollments, certificates, agent, course] = await Promise.all([
    // Learning passes bought for this course carry "<KIND>:<courseId>" as their reference.
    tx.bogPayment.findMany({
      where: { OR: [{ purpose: 'COURSE', referenceId: courseId }, { referenceId: { endsWith: `:${courseId}` } }] },
      select: {
        id: true, bogOrderId: true, userId: true, purpose: true, referenceId: true, promoCodeId: true, amount: true, giftCardAmount: true, currency: true, status: true, createdAt: true,
        refunds: { select: { id: true, amount: true, status: true, bogActionId: true, createdAt: true } },
      },
    }),
    tx.stripePayment.findMany({
      where: { OR: [{ purpose: 'COURSE', referenceId: courseId }, { referenceId: { endsWith: `:${courseId}` } }] },
      select: { id: true, stripeSessionId: true, stripePaymentIntentId: true, userId: true, promoCodeId: true, amount: true, amountGel: true, currency: true, status: true, createdAt: true },
    }),
    tx.learningPass.count({ where: { courseId } }),
    tx.order.findMany({ where: { courses: { some: { id: courseId } } }, select: { id: true, status: true, totalPrice: true, courses: { select: { id: true } } } }),
    tx.courseEnrollment.findMany({ where: { courseId }, select: { userId: true, netAmount: true } }),
    tx.courseCertificate.findMany({ where: { courseId }, select: { userId: true } }),
    tx.courseAgentConfig.findUnique({ where: { courseId }, select: { mentorCourseId: true, ragBuildStatus: true } }),
    tx.course.findUnique({ where: { id: courseId }, select: { title: true, status: true, deliveryMode: true, instructorId: true } }),
  ]);

  // The AI teacher structure is erased only when it was made FOR this course (agent build, or its lessons are tied to
  // this course's lessons). An admin can also link a teacher's own class to a course: that one is only unlinked.
  // Decided before the course goes, while its lesson ids still exist.
  const mentorCourseId = agent?.mentorCourseId ?? null;
  let ownsMentorCourse = false;
  if (mentorCourseId) {
    const lessonIds = (await tx.lesson.findMany({ where: { section: { courseId } }, select: { id: true } })).map((l) => l.id);
    ownsMentorCourse =
      (!!agent?.ragBuildStatus || (await tx.mentorLesson.count({ where: { courseId: mentorCourseId, catalogLessonId: { in: lessonIds } } })) > 0) &&
      (await tx.courseAgentConfig.count({ where: { mentorCourseId, courseId: { not: courseId } } })) === 0;
  }

  // An order that also holds other courses stays (it is their record too); this course drops out of it by cascade.
  await tx.order.deleteMany({ where: { id: { in: orders.filter((o) => o.courses.length === 1).map((o) => o.id) } } });
  // An unfinished checkout may hold part of a gift card; only its payment row could ever give it back, so do it now.
  // Claimed PENDING -> FAILED first, as the bank callback does, so only one of the two ever returns the balance.
  for (const payment of bog) {
    const claimed = await tx.bogPayment.updateMany({ where: { id: payment.id, status: 'PENDING' }, data: { status: 'FAILED' } });
    if (claimed.count) await releasePromoUse(payment, tx);
  }
  // Same for a pending Stripe checkout: its claimed promo use goes back before the row is deleted.
  for (const payment of stripe) {
    const claimed = await tx.stripePayment.updateMany({ where: { id: payment.id, status: 'PENDING' }, data: { status: 'FAILED' } });
    if (claimed.count) await releasePromoUse(payment, tx);
  }
  // BogRefund restricts its payment; MentorshipBooking cascades but never points at a course payment.
  await tx.bogRefund.deleteMany({ where: { bogPaymentId: { in: bog.map((p) => p.id) } } });
  await tx.bogPayment.deleteMany({ where: { id: { in: bog.map((p) => p.id) } } });
  await tx.stripePayment.deleteMany({ where: { id: { in: stripe.map((p) => p.id) } } });
  await tx.learningPass.deleteMany({ where: { courseId } });
  await tx.learningTrial.updateMany({ where: { courseId }, data: { courseId: null } });
  await tx.courseCertificate.deleteMany({ where: { courseId } });
  await tx.courseEnrollment.deleteMany({ where: { courseId } });
  // Sections/lessons/progress, exam, ratings, discussion, agent config + knowledge versions cascade from here.
  await tx.course.delete({ where: { id: courseId } });

  // No FK to the course: its plan, documents, lessons and mentor enrollments cascade from the MentorCourse.
  // The stored originals are returned to the caller, which deletes them once the transaction has committed.
  let storedFiles: string[] = [];
  if (mentorCourseId && ownsMentorCourse) {
    const documents = await tx.mentorSourceDocument.findMany({ where: { courseId: mentorCourseId, storageUrl: { not: null } }, select: { storageUrl: true } });
    storedFiles = documents.map((d) => d.storageUrl!);
    await tx.mentorCourse.deleteMany({ where: { id: mentorCourseId } });
  }

  await tx.auditLog.create({
    data: {
      action: 'course.force-delete',
      targetType: 'Course',
      targetId: courseId,
      performedById: adminId,
      metadata: JSON.parse(JSON.stringify({
        course,
        mentorCourse: mentorCourseId && { id: mentorCourseId, deleted: ownsMentorCourse },
        passes,
        enrollments,
        certificates,
        bogPayments: bog,
        stripePayments: stripe,
        orders: orders.map(({ courses, ...o }) => ({ ...o, keptBecauseShared: courses.length > 1 })),
      })),
    },
  });
  return storedFiles;
}
