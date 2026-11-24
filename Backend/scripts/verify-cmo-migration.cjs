/* Applies only the additive CMO migration in a throwaway schema of a local *_test database.
 * No .env loading; no connection to a remote database is permitted. */
const { PrismaClient } = require('@prisma/client');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { randomUUID } = require('crypto');

async function main() {
  const url = new URL(process.env.TEST_DATABASE_URL || 'postgresql://postgres:devpassword123@localhost:5432/cdc_platform_test');
  if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) || !/^\/\w+_test$/.test(url.pathname)) {
    throw new Error('Verification requires a local database whose name ends in _test.');
  }
  const schema = `cmo_verify_${randomUUID().replace(/-/g, '')}`;
  url.searchParams.set('schema', schema);
  const db = new PrismaClient({ datasources: { db: { url: url.toString() } } });
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'cdc-cmo-schema-'));
  let created = false;
  try {
    await db.$executeRawUnsafe(`CREATE SCHEMA "${schema}"`);
    created = true;
    const sql = fs.readFileSync(path.join(__dirname, '../prisma/migrations/20261125120000_autonomous_cmo/migration.sql'), 'utf8');
    for (const statement of sql.replace(/--[^\n]*/g, '').split(';').map(s => s.trim()).filter(Boolean)) {
      await db.$executeRawUnsafe(statement);
    }
    const fullSchema = fs.readFileSync(path.join(__dirname, '../prisma/schema.prisma'), 'utf8');
    const isolated = `datasource db {\n provider = "postgresql"\n url = env("DATABASE_URL")\n}\n${fullSchema.slice(fullSchema.indexOf('model CmoCampaign {'))}`;
    const schemaPath = path.join(temporary, 'schema.prisma');
    fs.writeFileSync(schemaPath, isolated);
    execFileSync(process.execPath, [require.resolve('prisma/build/index.js'), 'migrate', 'diff', '--from-url', url.toString(),
      '--to-schema-datamodel', schemaPath, '--exit-code'], { stdio: 'pipe', env: { ...process.env, DATABASE_URL: url.toString() } });
    const campaign = await db.cmoCampaign.create({ data: { productId: 'test-product', market: 'GE', destination: 'https://cdc.org.ge/store/test' } });
    const duplicates = await Promise.allSettled([1, 2].map(() => db.cmoCampaign.create({ data: { productId: 'same-product', market: 'US', destination: 'https://etsy.com/listing/1' } })));
    if (duplicates.filter(r => r.status === 'fulfilled').length !== 1) throw new Error('Campaign uniqueness did not hold.');
    const task = await db.cmoTask.create({ data: { campaignId: campaign.id, stage: 'LAUNCH', channel: 'INSTAGRAM', format: 'IMAGE', scheduledAt: new Date(), payload: {} } });
    const claims = await Promise.all([1, 2].map(() => db.cmoTask.updateMany({ where: { id: task.id, status: 'SCHEDULED' }, data: { status: 'PUBLISHING' } })));
    if (claims.reduce((sum, claim) => sum + claim.count, 0) !== 1) throw new Error('Concurrent delivery claim did not hold.');
    const event = { eventKey: 'same-event', channel: 'INSTAGRAM', accountId: 'account', senderId: 'sender', kind: 'COMMENT', objectId: 'comment', text: 'LINK', occurredAt: new Date() };
    const replay = await db.cmoWebhookEvent.createMany({ data: [event, event], skipDuplicates: true });
    if (replay.count !== 1) throw new Error('Webhook deduplication failed.');
    const snapshot = { source: 'INSTAGRAM', externalId: 'post1', productId: 'product1', bucket: '1', metrics: { reach: 1 } };
    await Promise.all([1, 2].map(() => db.cmoMetricSnapshot.createMany({ data: [snapshot], skipDuplicates: true })));
    if (await db.cmoMetricSnapshot.count() !== 1) throw new Error('Snapshot idempotency failed.');
    console.log('PASS: migration matches Prisma; campaign uniqueness, concurrent claims, webhook replay and snapshot idempotency verified in disposable PostgreSQL schema.');
  } finally {
    if (created) await db.$executeRawUnsafe(`DROP SCHEMA "${schema}" CASCADE`);
    await db.$disconnect();
    // Only files created by this script in its own mkdtemp directory.
    if (fs.existsSync(path.join(temporary, 'schema.prisma'))) fs.unlinkSync(path.join(temporary, 'schema.prisma'));
    fs.rmdirSync(temporary);
  }
}
main().catch(err => { console.error('CMO migration verification failed:', err.message); process.exitCode = 1; });
