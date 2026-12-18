// Run: node --test src/components/home/studyGroups/__tests__/links.test.ts (Node >= 22.18 strips TS types).
// Where the homepage study-group onboarding sends each role: the class code must reach the Backend exactly as
// enrollmentService.joinCourseByCode reads it, the create link must open the teacher page's form, and a failed join
// must map to a message the visitor can act on.
import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error TS5097: Node's built-in type stripping needs the explicit .ts extension.
import { CREATE_GROUP_HREF, isPlausibleClassCode, joinErrorKey, learnCourseHref, learnWithCodeHref, normalizeClassCode } from '../links.ts';

test('a class code is normalised the same way the Backend reads it', () => {
  assert.equal(normalizeClassCode('  abc2345 '), 'ABC2345');
  assert.equal(normalizeClassCode('abc-23 45'), 'ABC2345');
  assert.equal(normalizeClassCode('ა b!c'), 'BC');
  assert.equal(normalizeClassCode(''), '');
});

test('only a code of 4 to 20 letters/digits counts as plausible', () => {
  assert.equal(isPlausibleClassCode('ABC'), false);
  assert.equal(isPlausibleClassCode(' ab-c2 '), true);
  assert.equal(isPlausibleClassCode('A'.repeat(20)), true);
  assert.equal(isPlausibleClassCode('A'.repeat(21)), false);
  assert.equal(isPlausibleClassCode('----'), false);
});

test('links into the group tool', () => {
  assert.equal(CREATE_GROUP_HREF, '/dashboard/tools/course-mentor?new=1');
  assert.equal(learnWithCodeHref(' abc 2345 '), '/dashboard/tools/course-mentor/learn?code=ABC2345');
  assert.equal(learnCourseHref('c 1/2'), '/dashboard/tools/course-mentor/learn/c%201%2F2');
});

test('a failed join maps to a specific message', () => {
  const failure = (status: number, code?: string) => ({ response: { status, data: code ? { code } : {} } });
  assert.equal(joinErrorKey(failure(404, 'BAD_CODE')), 'student.errors.badCode');
  assert.equal(joinErrorKey(failure(404, 'COURSE_NOT_ACTIVE')), 'student.errors.notActive');
  assert.equal(joinErrorKey(failure(409, 'GROUP_FULL')), 'student.errors.full');
  assert.equal(joinErrorKey(failure(409, 'COHORT_FULL')), 'student.errors.full');
  assert.equal(joinErrorKey(failure(429)), 'student.errors.tooMany');
  assert.equal(joinErrorKey(failure(500)), 'student.errors.generic');
  assert.equal(joinErrorKey(new Error('Network Error')), 'student.errors.generic');
});
