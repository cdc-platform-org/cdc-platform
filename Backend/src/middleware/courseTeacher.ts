/**
 * Middleware - "this is the course's own trainer" (Course.instructorId), for routes under a :courseId.
 * Exports: requireCourseTeacher.
 *
 * Anyone else gets 404, admins included: a trainer's material is theirs alone. Use after `authenticate`.
 */
import { Request, Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma';

export async function requireCourseTeacher(req: Request, res: Response, next: NextFunction) {
  const course = await prisma.course.findUnique({ where: { id: req.params.courseId }, select: { instructorId: true, status: true } });
  if (!course || course.instructorId !== req.user!.id) return res.status(404).json({ message: 'Course not found.' });
  res.locals.courseStatus = course.status;
  next();
}
