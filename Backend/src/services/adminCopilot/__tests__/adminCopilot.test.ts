jest.mock('../../../lib/prisma', () => ({
  prisma: {
    course: { findUnique: jest.fn(), update: jest.fn() },
    adminCopilotAction: { create: jest.fn(), updateMany: jest.fn(), findUnique: jest.fn(), findUniqueOrThrow: jest.fn(), update: jest.fn(), findMany: jest.fn() },
    courseAgentConfig: { findUnique: jest.fn(), update: jest.fn() },
    $transaction: jest.fn(),
  },
}));
jest.mock('../../account/auditLogService', () => ({ logAdminAction: jest.fn() }));
jest.mock('../../ai/aiAgentService', () => ({ callTextModel: jest.fn() }));

import { prisma } from '../../../lib/prisma';
import { logAdminAction } from '../../account/auditLogService';
import { callTextModel } from '../../ai/aiAgentService';
import { tbilisiDayStart } from '../types';
import { parseStep, buildCopilotPrompt, runCopilotTurn } from '../planner';
import { allTools, toolByName } from '../registry';
import { confirmAction, cancelAction } from '../executor';

const db = prisma as unknown as Record<string, Record<string, jest.Mock>>;
const course = { id: '11111111-1111-4111-8111-111111111111', title: 'Course', originalPrice: 10000, isOnSale: false, discountPercent: null, discountEndDate: null, descriptionEn: '', description: 'ძველი აღწერა', agentConfig: { id: 'cfg', descriptionByLocale: {} } };

beforeEach(() => jest.clearAllMocks());

describe('helpers and prompt', () => {
  it('computes the Georgian day start (UTC+4)', () => {
    expect(tbilisiDayStart('2026-11-27').toISOString()).toBe('2026-11-26T20:00:00.000Z');
    expect(tbilisiDayStart(undefined, new Date('2026-11-27T21:00:00Z')).toISOString()).toBe('2026-11-27T20:00:00.000Z');
  });

  it('parses model steps and rejects garbage', () => {
    expect(parseStep('{"action":"reply","reply":"ok"}').reply).toBe('ok');
    expect(parseStep('```json\n{"action":"call","calls":[{"tool":"sales_report","args":{}}]}\n```').calls).toHaveLength(1);
    expect(() => parseStep('nonsense')).toThrow();
  });

  it('puts the copy standard, the VIP rule and the no-self-apply rule into the prompt', () => {
    const p = buildCopilotPrompt([{ role: 'user', content: 'hi' }], []);
    expect(p).toContain('free lessons for N days');
    expect(p).toContain('უფასო გაკვეთილები');
    expect(p).toContain('Educator VIP');
    expect(p).toContain('You CANNOT change anything yourself');
    expect(p).toContain('propose_course');
  });

  it('has the expected skills registered', () => {
    for (const name of ['sales_report', 'update_course_description', 'translate_course_description', 'update_course_pricing', 'update_agent_config', 'knowledge_source', 'refresh_course_knowledge', 'knowledge_version_action', 'update_ai_profile', 'set_ai_assignment', 'check_ai_assignments', 'propose_course']) {
      expect(toolByName(name)).toBeDefined();
    }
    expect(allTools.filter((t) => t.kind === 'write').every((t) => typeof (t as { prepare: unknown }).prepare === 'function')).toBe(true);
  });
});

describe('write tools prepare previews and enforce rules', () => {
  it('rejects a description that uses "free N-day trial" wording', async () => {
    db.course.findUnique.mockResolvedValue(course);
    const tool = toolByName('update_course_description') as any;
    await expect(tool.prepare({ courseId: course.id, texts: { en: 'Start your free 7-day trial of this course today and learn a lot.' } })).rejects.toThrow(/forbidden wording/);
  });

  it('accepts the "free lessons for 7 days" formula and previews old -> new', async () => {
    db.course.findUnique.mockResolvedValue(course);
    const tool = toolByName('update_course_description') as any;
    const r = await tool.prepare({ courseId: course.id, texts: { ka: 'უფასო გაკვეთილები 7 დღით და სრული კურსი AI მასწავლებელთან ერთად.' } });
    expect(r.preview.changes[0]).toMatchObject({ field: 'description (ka)', from: 'ძველი აღწერა' });
  });

  it('validates price rules: minimum price and future end date', async () => {
    db.course.findUnique.mockResolvedValue(course);
    const tool = toolByName('update_course_pricing') as any;
    await expect(tool.prepare({ courseId: course.id, originalPriceGel: 2.5, isOnSale: true, discountPercent: 90 })).rejects.toThrow(/minimum/);
    await expect(tool.prepare({ courseId: course.id, isOnSale: true, discountPercent: 20, discountEndDate: '2020-01-01T00:00:00.000Z' })).rejects.toThrow(/future/);
    const ok = await tool.prepare({ courseId: course.id, isOnSale: true, discountPercent: 20 });
    expect(ok.preview.warnings[0]).toMatch(/Customer-visible/);
    expect(ok.preview.changes.find((c: { field: string }) => c.field === 'price customers pay')).toMatchObject({ from: '100.00 GEL', to: '80.00 GEL' });
  });

  it('other-language descriptions need an agent', async () => {
    db.course.findUnique.mockResolvedValue({ ...course, agentConfig: null });
    const tool = toolByName('update_course_description') as any;
    await expect(tool.prepare({ courseId: course.id, texts: { de: 'Kostenlose Lektionen für 7 Tage und ein KI-Lehrer führt Sie durch.' } })).rejects.toThrow(/agent/);
  });
});

describe('chat loop never applies a write', () => {
  it('prepares a pending action and does not touch the course', async () => {
    db.course.findUnique.mockResolvedValue(course);
    db.adminCopilotAction.create.mockResolvedValue({ id: 'act1', expiresAt: new Date(Date.now() + 60_000) });
    (callTextModel as jest.Mock)
      .mockResolvedValueOnce(JSON.stringify({ action: 'call', calls: [{ tool: 'update_course_pricing', args: { courseId: course.id, isOnSale: true, discountPercent: 20 } }] }))
      .mockResolvedValueOnce(JSON.stringify({ action: 'reply', reply: 'Prepared, please confirm.' }));
    const r = await runCopilotTurn('admin1', [{ role: 'user', content: 'set 20% off' }]);
    expect(r.pending).toHaveLength(1);
    expect(r.pending[0].preview.target.id).toBe(course.id);
    expect(db.course.update).not.toHaveBeenCalled();
  });

  it('ignores an unknown tool and bad args', async () => {
    (callTextModel as jest.Mock)
      .mockResolvedValueOnce(JSON.stringify({ action: 'call', calls: [{ tool: 'drop_database', args: {} }, { tool: 'update_course_pricing', args: { courseId: 'x' } }] }))
      .mockResolvedValueOnce(JSON.stringify({ action: 'reply', reply: 'Cannot.' }));
    const r = await runCopilotTurn('admin1', [{ role: 'user', content: 'x' }]);
    expect(r.pending).toHaveLength(0);
    expect(db.adminCopilotAction.create).not.toHaveBeenCalled();
  });
});

describe('confirm / cancel', () => {
  const row = { id: 'act1', adminId: 'admin1', tool: 'update_course_pricing', args: { courseId: course.id, isOnSale: true, discountPercent: 20 }, preview: { summary: 'Change course price / discount', target: { type: 'Course', id: course.id, label: 'Course' }, changes: [{ field: 'sale', from: 'off', to: 'on' }] } };

  it('applies the stored args once and writes the audit log', async () => {
    db.adminCopilotAction.updateMany.mockResolvedValue({ count: 1 });
    db.adminCopilotAction.findUniqueOrThrow.mockResolvedValue(row);
    db.course.update.mockResolvedValue({});
    const r = await confirmAction('admin1', 'act1');
    expect(r.status).toBe('APPLIED');
    expect(db.course.update).toHaveBeenCalledWith({ where: { id: course.id }, data: { isOnSale: true, discountPercent: 20 } });
    expect(logAdminAction).toHaveBeenCalledWith(expect.objectContaining({ action: 'COPILOT_UPDATE_COURSE_PRICING', performedById: 'admin1', targetId: course.id }));
  });

  it('does not apply an already handled, expired or foreign action', async () => {
    db.adminCopilotAction.updateMany.mockResolvedValue({ count: 0 });
    db.adminCopilotAction.findUnique.mockResolvedValue({ ...row, status: 'APPLIED' });
    await expect(confirmAction('admin1', 'act1')).rejects.toMatchObject({ status: 409 });
    db.adminCopilotAction.findUnique.mockResolvedValue({ ...row, adminId: 'someone-else', status: 'PENDING' });
    await expect(confirmAction('admin1', 'act1')).rejects.toMatchObject({ status: 404 });
    db.adminCopilotAction.findUnique.mockResolvedValue({ ...row, status: 'PENDING' });
    await expect(confirmAction('admin1', 'act1')).rejects.toMatchObject({ status: 410 });
    expect(db.course.update).not.toHaveBeenCalled();
  });

  it('cancels and logs', async () => {
    db.adminCopilotAction.updateMany.mockResolvedValue({ count: 1 });
    db.adminCopilotAction.findUniqueOrThrow.mockResolvedValue(row);
    expect((await cancelAction('admin1', 'act1')).status).toBe('CANCELLED');
    expect(logAdminAction).toHaveBeenCalledWith(expect.objectContaining({ action: 'COPILOT_CANCELLED' }));
  });
});
