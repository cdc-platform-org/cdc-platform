/**
 * Regression tests for the 2026-11 code audit (no DB, no network, no AI):
 * answer keys never reach the browser, every catalogued task type passes
 * generation validation, and the SSRF guard sees through IPv4-mapped / NAT64 /
 * 6to4 IPv6 forms. Uploaded-file reading is covered in submissionContent.test.ts.
 */
import { publicTask, generatedSchema } from '../taskService';
import { TASK_TYPE_KEYS } from '../taskTypes';
import { isPrivateAddress, ipv6ToBytes, assertPublicHost, guardedLookup } from '../sources/urlSources';

jest.mock('../../../lib/prisma', () => ({ prisma: {} }));
jest.mock('../../ai/aiAgentService', () => ({ callTextModel: jest.fn() }));
jest.mock('../../storage', () => ({ uploadToSpace: jest.fn() }));
jest.mock('../lessonRunner', () => ({ loadLessonContext: jest.fn() }));
jest.mock('../mentorModels', () => ({ jsonWithModel: jest.fn() }));
jest.mock('../usageLimits', () => ({ consumeUsage: jest.fn() }));
jest.mock('../enrollmentService', () => ({ assertCourseServing: jest.fn() }));
jest.mock('../curriculumPlanner', () => ({ parseModelJson: jest.fn() }));
jest.mock('../prompts/tutorPrompts', () => ({ buildGradingPrompt: jest.fn(), buildTaskGenerationPrompt: jest.fn() }));

describe('publicTask never leaks the answer key', () => {
  const row = {
    id: 't1', sessionId: 's1', type: 'QUIZ', isHomework: false, difficulty: 'easy',
    content: { title: 'Q', instructions: 'Pick one', options: ['a', 'b', 'c', 'd'] },
    answerKey: { correctOption: 2, modelAnswer: 'SECRET-MODEL-ANSWER', rubric: ['SECRET-RUBRIC'] },
    answer: null, attachment: 'https://private.example/submission.png', score: null, feedback: null,
    submittedAt: null, gradedAt: null, createdAt: new Date(),
  };

  it('returns only the allow-listed fields', () => {
    const out = publicTask(row);
    expect(Object.keys(out).sort()).toEqual(
      ['answer', 'attachment', 'content', 'difficulty', 'feedback', 'gradedAt', 'id', 'isHomework', 'isRemedial', 'review', 'score', 'submittedAt', 'topic', 'type'].sort()
    );
    // review (the right option) appears only once the quiz is answered and locked: quizReview.test.ts.
    expect(out.review).toBeNull();
    const json = JSON.stringify(out);
    expect(json).not.toContain('answerKey');
    expect(json).not.toContain('SECRET');
    expect(json).not.toContain('correctOption');
    expect(json).not.toContain('private.example');
    expect(out.attachment).toBe(true);
  });
});

describe('task generation accepts every catalogued type', () => {
  const base = { difficulty: 'medium', title: 'T', instructions: 'Do it', modelAnswer: 'A', rubric: ['r1', 'r2'] };

  it.each(TASK_TYPE_KEYS)('%s', (type) => {
    const parsed = generatedSchema.parse({ tasks: [{ ...base, type }] });
    expect(parsed.tasks[0].type).toBe(type);
  });

  it('normalises model spellings and falls back to SHORT_ANSWER', () => {
    const parsed = generatedSchema.parse({ tasks: [{ ...base, type: 'case-study' }, { ...base, type: 'Essay' }, { ...base, type: 'poem' }] });
    expect(parsed.tasks.map((t) => t.type)).toEqual(['CASE_STUDY', 'ESSAY', 'SHORT_ANSWER']);
  });
});

describe('SSRF guard', () => {
  it.each([
    '127.0.0.1', '10.1.2.3', '169.254.169.254', '168.63.129.16', '::ffff:a83f:8110', '192.168.0.1', '172.16.5.5', '100.64.0.1', '0.0.0.0', '255.255.255.255',
    '::1', '::', '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:a9fe:a9fe', '0:0:0:0:0:ffff:10.0.0.1', '::127.0.0.1',
    '64:ff9b::7f00:1', '64:ff9b::a9fe:a9fe', '2002:7f00:1::', '2002:a9fe:a9fe::1', 'fc00::1', 'fd12:3456::1', 'fe80::1%eth0',
    'ff02::1', '2001:db8::1', '2001::1', 'not-an-ip',
  ])('blocks %s', (ip) => {
    expect(isPrivateAddress(ip)).toBe(true);
  });

  it.each(['8.8.8.8', '1.1.1.1', '2606:4700:4700::1111', '2a00:1450:4001:80b::200e', '::ffff:8.8.8.8', '64:ff9b::808:808'])('allows public %s', (ip) => {
    expect(isPrivateAddress(ip)).toBe(false);
  });

  it('parses IPv6 to the right bytes', () => {
    expect(ipv6ToBytes('::ffff:127.0.0.1')).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0xff, 0xff, 127, 0, 0, 1]);
    expect(ipv6ToBytes('::ffff:7f00:1')).toEqual(ipv6ToBytes('::ffff:127.0.0.1'));
  });

  it('rejects bracketed IPv4-mapped links the URL parser rewrites to hex', async () => {
    const url = new URL('http://[::ffff:127.0.0.1]/admin');
    expect(url.hostname).toBe('[::ffff:7f00:1]');
    await expect(assertPublicHost(url)).rejects.toThrow(/private/);
    await expect(assertPublicHost(new URL('http://[::ffff:169.254.169.254]/latest/meta-data'))).rejects.toThrow(/private/);
    await expect(assertPublicHost(new URL('http://[64:ff9b::7f00:1]/'))).rejects.toThrow(/private/);
  });

  it('the connection-time lookup refuses private answers (DNS rebinding)', (done) => {
    guardedLookup('localhost', {}, (err) => {
      expect(err).toBeTruthy();
      expect((err as NodeJS.ErrnoException).code).toBe('EPRIVATEADDR');
      done();
    });
  });
});
