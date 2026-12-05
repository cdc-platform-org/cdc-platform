// Free-trial abuse checks (services/marketplace/trialAbuseGuard.ts) through the
// real trial start paths: verified email, +tag/dot aliases of an address that
// already used the trial, and the per-network limit. Real database, no network.
import { randomUUID } from 'crypto';
import { prisma } from '../../lib/prisma';
import { createUser } from '../../test/factories';
import { AiToolTrialError, startAiToolTrial } from '../marketplace/aiToolTrialService';
import { TRIAL_NETWORK_LIMIT, canonicalEmail, checkTrialAbuse } from '../marketplace/trialAbuseGuard';
import { activateLearningTrial } from '../learning/learningTrialService';

const users: string[] = [];
// A random /24 in the benchmarking range per run, so a shared test DB never mixes runs.
const net = `198.18.${Math.floor(Math.random() * 250)}`;

async function person(overrides: Parameters<typeof createUser>[0] = {}) {
  const u = await createUser(overrides);
  users.push(u.id);
  return u;
}

async function codeOf(p: Promise<unknown>): Promise<string> {
  try { await p; return 'OK'; } catch (err) { return err instanceof AiToolTrialError ? err.code : (err as { code?: string }).code ?? 'THROWN'; }
}

afterAll(async () => {
  await prisma.aiToolTrial.deleteMany({ where: { userId: { in: users } } });
  await prisma.learningTrial.deleteMany({ where: { userId: { in: users } } });
  await prisma.loginEvent.deleteMany({ where: { userId: { in: users } } });
  await prisma.user.deleteMany({ where: { id: { in: users } } });
  await prisma.$disconnect();
});

test('canonicalEmail folds case, +tags, and Gmail dots / googlemail', () => {
  expect(canonicalEmail(' Ana.Beri+promo@GMail.com ')).toBe('anaberi@gmail.com');
  expect(canonicalEmail('ana.beri@googlemail.com')).toBe('anaberi@gmail.com');
  // Other providers may treat dots as meaningful: keep them, drop only the +tag.
  expect(canonicalEmail('ana.beri+x@cdc.org.ge')).toBe('ana.beri@cdc.org.ge');
});

test('an unverified email cannot start an AI tool trial or the learning trial', async () => {
  const u = await person({ emailVerifiedAt: null });
  expect(await codeOf(startAiToolTrial(u.id, 'media-studio'))).toBe('TRIAL_EMAIL_UNVERIFIED');
  expect(await codeOf(activateLearningTrial(u.id, {}))).toBe('TRIAL_EMAIL_UNVERIFIED');
  expect(await prisma.aiToolTrial.count({ where: { userId: u.id } })).toBe(0);
});

test('a dot / +tag alias of an address that used the trial gets no second one; another tool still works', async () => {
  const id = randomUUID().replace(/-/g, '').slice(0, 10);
  const first = await person({ email: `tr.${id}@gmail.com` });
  const alias = await person({ email: `T.R${id}+again@googlemail.com` });
  expect(await codeOf(startAiToolTrial(first.id, 'media-studio'))).toBe('OK');
  // The SQL twin of canonicalEmail matched the alias in the database.
  expect(await codeOf(startAiToolTrial(alias.id, 'media-studio'))).toBe('TRIAL_ALREADY_USED');
  expect(await codeOf(startAiToolTrial(alias.id, 'design-studio'))).toBe('OK');
});

test(`one network address may start at most ${TRIAL_NETWORK_LIMIT} trials of one tool; other networks and tools are not affected`, async () => {
  const shared = `${net}.20`;
  // A plain login from the shared address does not count; only trial starts do.
  const bystander = await person();
  await prisma.loginEvent.create({ data: { userId: bystander.id, ip: shared } });
  await prisma.aiToolTrial.create({ data: { userId: bystander.id, toolKey: 'code-studio', endsAt: new Date(Date.now() + 86_400_000), capUnits: 1 } });
  for (let i = 0; i < TRIAL_NETWORK_LIMIT; i++) {
    // These accounts never logged in from here: the trial start itself must be remembered.
    const u = await person();
    expect(await codeOf(startAiToolTrial(u.id, 'code-studio', { ip: shared }))).toBe('OK');
  }
  const next = await person();
  expect(await codeOf(startAiToolTrial(next.id, 'code-studio', { ip: shared }))).toBe('TRIAL_NETWORK_LIMIT');
  expect(await checkTrialAbuse({ userId: next.id, product: { kind: 'ai-tool', toolKey: 'educator-hub' }, ip: shared })).toBeNull();
  // IPv4 is matched exactly: a neighbour in the same /24 (e.g. a mobile carrier range) is not blocked.
  expect(await checkTrialAbuse({ userId: next.id, product: { kind: 'ai-tool', toolKey: 'code-studio' }, ip: `${net}.21` })).toBeNull();
  // Carrier-grade NAT addresses are never used as a signal.
  expect(await checkTrialAbuse({ userId: next.id, product: { kind: 'ai-tool', toolKey: 'code-studio' }, ip: '100.64.1.1' })).toBeNull();
  expect(await codeOf(startAiToolTrial(next.id, 'code-studio', { ip: '198.19.7.7' }))).toBe('OK');
  // A local / unknown address skips the network check instead of blocking.
  expect(await checkTrialAbuse({ userId: next.id, product: { kind: 'ai-tool', toolKey: 'media-studio' }, ip: '127.0.0.1' })).toBeNull();
});

test('the learning trial shares the alias and network checks', async () => {
  const id = randomUUID().replace(/-/g, '').slice(0, 10);
  const first = await person({ email: `lt${id}@gmail.com` });
  const alias = await person({ email: `l.t${id}+2@gmail.com` });
  expect(await codeOf(activateLearningTrial(first.id, { ip: `${net}.90` }))).toBe('OK');
  expect(await codeOf(activateLearningTrial(alias.id, {}))).toBe('TRIAL_ALREADY_USED');
  expect(await prisma.loginEvent.count({ where: { userId: first.id, ip: `${net}.90`, userAgent: 'trial-start' } })).toBe(1);
});
