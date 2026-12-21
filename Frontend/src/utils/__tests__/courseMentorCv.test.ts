// node --test src/utils/__tests__/courseMentorCv.test.ts — when the mentor's "CV / Experience" button exists and what it opens.
import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error TS5097 — imported with its .ts extension for node's type stripping
const { courseMentorCv, isHttpUrl } = (await import('../courseMentorCv.ts')) as typeof import('../courseMentorCv');

const CV = 'https://www.linkedin.com/in/mentor';

test('an older course without the fields, and one with blank fields, has no button', () => {
  assert.equal(courseMentorCv({ mentorName: 'Nino' }, 'ka'), null);
  assert.equal(courseMentorCv({ mentorName: 'Nino', mentorCvUrl: ' ', mentorExperience: '', mentorExperienceEn: null }, 'ka'), null);
});

test('a link, a summary, or both are kept', () => {
  assert.deepEqual(courseMentorCv({ mentorName: 'Nino', mentorCvUrl: CV }, 'ka'), { url: CV, experience: null });
  assert.deepEqual(courseMentorCv({ mentorName: 'Nino', mentorExperience: 'გამოცდილება' }, 'ka'), { url: null, experience: 'გამოცდილება' });
  assert.deepEqual(courseMentorCv({ mentorName: 'Nino', mentorCvUrl: CV, mentorExperience: 'გამოცდილება' }, 'ka'), { url: CV, experience: 'გამოცდილება' });
});

test('the summary follows the site language and falls back to the other one', () => {
  const both = { mentorName: 'Nino', mentorExperience: 'ქართული', mentorExperienceEn: 'English' };
  assert.equal(courseMentorCv(both, 'ka')?.experience, 'ქართული');
  assert.equal(courseMentorCv(both, 'en')?.experience, 'English');
  assert.equal(courseMentorCv({ ...both, mentorExperienceEn: null }, 'en')?.experience, 'ქართული');
  assert.equal(courseMentorCv({ ...both, mentorExperience: ' ' }, 'ka')?.experience, 'English');
});

test('no button for the AI teacher or a course without a mentor name', () => {
  assert.equal(courseMentorCv({ mentorName: 'Aia', mentorCvUrl: CV, deliveryMode: 'AI_AGENT_COURSE' }, 'ka'), null);
  assert.equal(courseMentorCv({ mentorName: null, mentorCvUrl: CV, deliveryMode: 'LIVE_WORKSHOP' }, 'ka'), null);
});

test('only complete http(s) links open', () => {
  assert.equal(isHttpUrl(CV), true);
  for (const bad of ['javascript:alert(1)', 'data:text/html,x', '//evil.example', 'linkedin.com/in/x', 'https://', '']) assert.equal(isHttpUrl(bad), false, bad);
  assert.equal(courseMentorCv({ mentorName: 'Nino', mentorCvUrl: 'javascript:alert(1)' }, 'ka'), null);
});
