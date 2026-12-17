// Run: node --test src/components/tools/courseMentor/learn/__tests__/enrollRequiredLib.test.ts (Node >= 22.18 strips TS types).
// The NOT_ENROLLED refusal turns into the enroll card, and its button leads to the right page.
import test from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error TS5097: Node's built-in type stripping needs the explicit .ts extension.
import { enrollHref, notEnrolledCourse } from '../enrollRequiredLib.ts';

const apiError = (data: unknown) => ({ response: { data } });

test('an AI-led course refusal carries the catalog course to enroll in', () => {
  assert.deepEqual(notEnrolledCourse(apiError({ code: 'NOT_ENROLLED', message: 'Enroll in this course to use the AI teacher.', courseId: '6998837a-6b10-440c-a5f1-6b912842d90b' })), { courseId: '6998837a-6b10-440c-a5f1-6b912842d90b' });
  assert.equal(enrollHref('6998837a-6b10-440c-a5f1-6b912842d90b'), '/courses/6998837a-6b10-440c-a5f1-6b912842d90b');
});

test('not joined to the mentor course (no courseId) -> back to my courses; a strange id is not trusted', () => {
  assert.deepEqual(notEnrolledCourse(apiError({ code: 'NOT_ENROLLED', message: 'You are not enrolled in this course.' })), { courseId: null });
  assert.deepEqual(notEnrolledCourse(apiError({ code: 'NOT_ENROLLED', courseId: '../../admin' })), { courseId: null });
  assert.deepEqual(notEnrolledCourse(apiError({ code: 'NOT_ENROLLED', courseId: 42 })), { courseId: null });
  assert.equal(enrollHref(null), '/dashboard/tools/course-mentor/learn');
});

test('other errors keep their own handling', () => {
  assert.equal(notEnrolledCourse(apiError({ code: 'PASS_REQUIRED' })), null);
  assert.equal(notEnrolledCourse(new Error('network')), null);
  assert.equal(notEnrolledCourse(null), null);
  assert.equal(notEnrolledCourse(undefined), null);
});
