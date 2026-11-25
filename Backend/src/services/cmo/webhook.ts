import { createHash, createHmac, timingSafeEqual } from 'crypto';
import { z } from 'zod';
import { metaConfig } from '../social/meta';

export function equalSecret(provided: string, expected: string): boolean {
  return !!expected && timingSafeEqual(createHash('sha256').update(provided).digest(), createHash('sha256').update(expected).digest());
}

export function validSignature(body: Buffer | undefined, signature: string | undefined, secret = metaConfig().appSecret): boolean {
  if (!body || !secret || !signature || !/^sha256=[a-f0-9]{64}$/.test(signature)) return false;
  return timingSafeEqual(Buffer.from(signature.slice(7), 'hex'), createHmac('sha256', secret).update(body).digest());
}

const identity = z.object({ id: z.string().max(120) }).passthrough();
const envelope = z.object({
  object: z.enum(['instagram', 'page']),
  entry: z.array(z.object({
    id: z.string().max(120), time: z.number().optional(),
    changes: z.array(z.object({ field: z.string(), value: z.object({
      id: z.string().optional(), comment_id: z.string().optional(), post_id: z.string().optional(),
      text: z.string().optional(), message: z.string().optional(), from: identity.optional(),
      media: identity.optional(), item: z.string().optional(), verb: z.string().optional(),
      created_time: z.union([z.string(), z.number()]).optional(),
    }).passthrough() })).max(100).optional(),
    messaging: z.array(z.object({ sender: identity, recipient: identity, timestamp: z.number(),
      message: z.object({ mid: z.string().max(200), text: z.string().max(2000).optional(), is_echo: z.boolean().optional(),
        is_deleted: z.boolean().optional() }).passthrough().optional(),
    }).passthrough()).max(100).optional(),
  }).passthrough()).max(100),
});

export interface InboundEvent {
  eventKey: string; channel: 'INSTAGRAM' | 'FACEBOOK'; accountId: string; senderId: string;
  kind: 'COMMENT' | 'MESSAGE'; objectId: string; mediaId?: string; text: string; occurredAt: Date;
}

function eventTime(value: string | number | undefined): Date {
  if (typeof value === 'string' && !/^\d+$/.test(value)) return new Date(value);
  const n = Number(value);
  return new Date(n < 1e12 ? n * 1000 : n);
}

export const hasLeadKeyword = (text: string) => /(?:^|[^\p{L}\p{N}])(PRINT|LINK|ფასი)(?=$|[^\p{L}\p{N}])/iu.test(text);
export const isOptOut = (text: string) => /^(STOP|UNSUBSCRIBE|შეწყვეტა|გამოწერის გაუქმება)[.!\s]*$/iu.test(text.trim());

export function parseEvents(body: unknown, now = new Date()): InboundEvent[] {
  const parsed = envelope.safeParse(body);
  if (!parsed.success) return [];
  const channel = parsed.data.object === 'instagram' ? 'INSTAGRAM' : 'FACEBOOK';
  const { igUserId, pageId } = metaConfig();
  const own = channel === 'INSTAGRAM' ? igUserId : pageId;
  const result: InboundEvent[] = [];
  for (const entry of parsed.data.entry) {
    if (!own || entry.id !== own) continue;
    const push = (e: Omit<InboundEvent, 'eventKey' | 'channel' | 'accountId'>) => {
      if (!e.senderId || e.senderId === own || e.senderId === pageId || e.senderId === igUserId) return;
      const age = now.getTime() - e.occurredAt.getTime();
      if (!Number.isFinite(age) || age < -300_000 || age > (e.kind === 'COMMENT' ? 7 * 86400000 : 86400000)) return;
      result.push({ ...e, channel, accountId: own, eventKey: `${channel}:${own}:${e.kind}:${e.objectId}` });
    };
    for (const change of entry.changes || []) {
      const v = change.value;
      if (channel === 'INSTAGRAM' ? change.field !== 'comments' : change.field !== 'feed' || v.item !== 'comment' || v.verb !== 'add') continue;
      const id = v.comment_id || v.id;
      const text = (v.text || v.message || '').slice(0, 2000);
      if (!id || !v.from?.id || !hasLeadKeyword(text)) continue;
      push({ kind: 'COMMENT', objectId: id, mediaId: v.media?.id || v.post_id, senderId: v.from.id, text,
        occurredAt: eventTime(v.created_time ?? entry.time) });
    }
    for (const m of entry.messaging || []) {
      if (!m.message?.text || m.message.is_echo || m.message.is_deleted || m.recipient.id !== own) continue;
      push({ kind: 'MESSAGE', objectId: m.message.mid, senderId: m.sender.id,
        text: m.message.text, occurredAt: eventTime(m.timestamp) });
    }
  }
  return result;
}
