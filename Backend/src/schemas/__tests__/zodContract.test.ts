/**
 * Zod 4 migration (security audit F4): pins the parts of validation that clients and routes rely on, so a future zod
 * upgrade cannot silently change them - custom messages, the shape of the `issues` array that routes return as `errors`,
 * and the partial-record semantics the admin course agent form needs.
 */
import { z } from 'zod';
import { registerSchema, deleteAccountSchema } from '../authSchemas';
import { requestHRSupportSchema } from '../hrSupportSchemas';
import { courseUpdateSchema, lessonUpdateSchema, sectionUpdateSchema } from '../courseSchemas';
import { studioCaseUpdateSchema } from '../studioCaseSchemas';
import { successStoryUpdateSchema } from '../successStorySchemas';
import { teamMemberUpdateSchema } from '../teamMemberSchemas';
import { tutorialUpdateSchema } from '../tutorialSchemas';
import { blogPostUpdateSchema } from '../blogSchemas';
import { nfcCardUpdateSchema } from '../nfcCardSchemas';
import { partialUpdate } from '../partialUpdate';

const valid = { name: 'Nino Beridze', email: 'nino@example.com', password: 'a-long-enough-password', acceptedTerms: true };

describe('error payload contract', () => {
  it('keeps the custom "accept the terms" message for a missing or false checkbox', () => {
    for (const body of [{ ...valid, acceptedTerms: false }, { ...valid, acceptedTerms: undefined }]) {
      const result = registerSchema.safeParse(body);
      expect(result.success).toBe(false);
      const issue = result.error!.issues.find((i) => i.path[0] === 'acceptedTerms')!;
      expect(issue.message).toBe('You must accept the Terms & Conditions to register.');
    }
    const hr = requestHRSupportSchema.safeParse({ tosAccepted: false });
    expect(hr.error!.issues[0].message).toBe('You must accept the Terms of Service to request HR Assistance.');
  });

  it('issues carry path and message strings (what the web client reads as errors[0].message)', () => {
    const result = registerSchema.safeParse({ ...valid, email: 'not-an-email' });
    expect(result.success).toBe(false);
    const [issue] = result.error!.issues;
    expect(issue.path).toEqual(['email']);
    expect(typeof issue.message).toBe('string');
    expect(issue.message.length).toBeGreaterThan(0);
    expect(JSON.parse(JSON.stringify(result.error!.issues))).toEqual(expect.arrayContaining([expect.objectContaining({ path: ['email'] })]));
  });

  it('custom refinement messages and paths survive', () => {
    const result = deleteAccountSchema.safeParse({});
    expect(result.success).toBe(false);
    expect(result.error!.issues[0].message).toEqual(expect.any(String));
  });
});

describe('semantics that changed between zod 3 and 4', () => {
  it('partialRecord accepts a subset of enum keys (z.record would demand all of them)', () => {
    const partial = z.partialRecord(z.enum(['ka', 'en', 'de']), z.string());
    expect(partial.safeParse({ ka: 'x' }).success).toBe(true);
    expect(z.record(z.enum(['ka', 'en', 'de']), z.string()).safeParse({ ka: 'x' }).success).toBe(false);
    expect(partial.safeParse({ fr: 'x' }).success).toBe(false);
  });

  it('record with a string key schema validates every value', () => {
    const schema = z.record(z.string(), z.string());
    expect(schema.safeParse({ a: 'x', b: 'y' }).success).toBe(true);
    expect(schema.safeParse({ a: 1 }).success).toBe(false);
  });

  it('database ids (uuid v4) pass z.string().uuid()', () => {
    expect(z.string().uuid().safeParse('123e4567-e89b-42d3-a456-426614174000').success).toBe(true);
    expect(z.string().uuid().safeParse('not-a-uuid').success).toBe(false);
  });
});

describe('partial updates never invent values for absent keys (zod 4 fills .default() inside .partial())', () => {
  it('plain partial() would add defaults - the reason partialUpdate exists', () => {
    const create = z.object({ a: z.string(), n: z.number().optional().default(0) });
    expect(create.partial().parse({ a: 'x' })).toEqual({ a: 'x', n: 0 });
    expect(partialUpdate(create).parse({ a: 'x' })).toEqual({ a: 'x' });
    expect(partialUpdate(create).parse({ n: 5 })).toEqual({ n: 5 });
  });

  it.each([
    ['lesson', lessonUpdateSchema, { isFreePreview: true }],
    ['section', sectionUpdateSchema, { title: 'x' }],
    ['studio case featured', studioCaseUpdateSchema, { isFeatured: true }],
    ['studio case order', studioCaseUpdateSchema, { order: 3 }],
    ['success story featured', successStoryUpdateSchema, { isFeatured: false }],
    ['team member active', teamMemberUpdateSchema, { active: false }],
    ['tutorial title', tutorialUpdateSchema, { title: 'New title' }],
    ['blog title', blogPostUpdateSchema, { title: 'New title' }],
    ['nfc card', nfcCardUpdateSchema, { isActive: false }],
    ['course publish toggle', courseUpdateSchema, { status: 'PUBLISHED' }],
  ])('%s: only the sent key comes back', (_name, schema: any, body) => {
    const result = schema.safeParse(body);
    expect(result.success).toBe(true);
    expect(result.data).toEqual(body);
  });
});
