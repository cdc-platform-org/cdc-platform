/**
 * Trainer material - the private library of a catalog course (a MentorCourse that only holds documents) and the rule
 * about which MentorCourse an admin may link to a course.
 * Exports: findLibraryId, findServingLibraryId, getOrCreateLibrary, MaterialLinkError, assertLinkableMentorCourse.
 *
 * A library stays DRAFT for ever (nobody can join it with its code) and is hidden from the course-mentor tool
 * (courseMentorAgent/courseService.ts). Deleting material lives in purge.ts.
 */
import { prisma } from '../../lib/prisma';
import { generateJoinCode } from '../courseMentorAgent/courseService';

/** The library the course may READ: its owner must still be the course's trainer (an admin can reassign a course). */
export async function findServingLibraryId(courseId: string): Promise<string | null> {
  const toolkit = await prisma.courseToolkit.findUnique({
    where: { courseId },
    select: { libraryId: true, library: { select: { teacherId: true } }, course: { select: { instructorId: true } } },
  });
  return toolkit?.library && toolkit.library.teacherId === toolkit.course.instructorId ? toolkit.libraryId : null;
}

export async function findLibraryId(courseId: string): Promise<string | null> {
  const toolkit = await prisma.courseToolkit.findUnique({ where: { courseId }, select: { libraryId: true } });
  return toolkit?.libraryId ?? null;
}

/** The course's library, created on the first upload. Two uploads at once still end with one library. */
export async function getOrCreateLibrary(courseId: string, teacherId: string): Promise<string> {
  const existing = await findLibraryId(courseId);
  if (existing) {
    if ((await findServingLibraryId(courseId)) !== existing) throw new MaterialLinkError(409, "This course's material belongs to its previous trainer. Please contact support.");
    return existing;
  }
  const course = await prisma.course.findUniqueOrThrow({ where: { id: courseId }, select: { title: true } });
  await prisma.courseToolkit.upsert({ where: { courseId }, create: { courseId }, update: {} });
  const today = new Date();
  // The calendar fields are required by MentorCourse and mean nothing for a library: no lessons are ever planned.
  const library = await prisma.mentorCourse.create({
    data: {
      teacherId, title: course.title, audience: '', goals: '', startDate: today, endDate: today,
      weekdays: [], minutesPerLesson: 0, taskTypes: [], excludedDates: [], joinCode: generateJoinCode(12),
    },
    select: { id: true },
  });
  const claimed = await prisma.courseToolkit.updateMany({ where: { courseId, libraryId: null }, data: { libraryId: library.id } });
  if (claimed.count === 1) return library.id;
  await prisma.mentorCourse.delete({ where: { id: library.id } });
  return (await findLibraryId(courseId))!;
}

export class MaterialLinkError extends Error {
  constructor(public status: number, message: string) {
    super(message);
    this.name = 'MaterialLinkError';
  }
}

/**
 * A trainer's documents may only teach the trainer's own course: linking a MentorCourse to a catalog course is allowed
 * when it belongs to that course's instructor or to the CDC team, and is never allowed for a course library or a company's course.
 */
export async function assertLinkableMentorCourse(mentorCourseId: string, courseId: string): Promise<void> {
  const [mentor, course] = await Promise.all([
    prisma.mentorCourse.findUnique({
      where: { id: mentorCourseId },
      select: { teacherId: true, organizationId: true, teacher: { select: { adminRole: true, role: true } }, libraryOf: { select: { courseId: true } } },
    }),
    prisma.course.findUnique({ where: { id: courseId }, select: { instructorId: true } }),
  ]);
  if (!mentor || !course) throw new MaterialLinkError(404, 'This AI-teacher structure was not found.');
  if (mentor.libraryOf) throw new MaterialLinkError(409, "This is a course's private material library: it cannot be linked to an AI teacher.");
  if (mentor.organizationId !== null) throw new MaterialLinkError(409, "This structure holds a company's private material: it cannot be linked to a catalog course.");
  const isStaff = !!mentor.teacher.adminRole || mentor.teacher.role === 'SuperAdmin';
  if (!isStaff && mentor.teacherId !== course.instructorId) {
    throw new MaterialLinkError(409, "This structure holds another trainer's material: it can only be used for that trainer's own course.");
  }
}
