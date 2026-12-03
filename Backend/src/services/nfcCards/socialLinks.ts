/**
 * Social-link list of an NFC card: kinds, the labels used in the vCard, and tolerant parsing of the stored JSON.
 * Request validation of the same shape lives in schemas/nfcCardSchemas.ts; the stored column is a plain Json.
 */
import { z } from 'zod';

export const SOCIAL_KINDS = ['facebook', 'linkedin', 'instagram', 'telegram', 'youtube', 'github', 'custom'] as const;
export type SocialKind = (typeof SOCIAL_KINDS)[number];

export const SOCIAL_LABELS: Record<SocialKind, string> = {
  facebook: 'Facebook',
  linkedin: 'LinkedIn',
  instagram: 'Instagram',
  telegram: 'Telegram',
  youtube: 'YouTube',
  github: 'GitHub',
  custom: 'Link',
};

export interface SocialLink {
  id: string;
  kind: SocialKind;
  url: string;
  title: string | null;
  order: number;
}

/** http(s) only: a stored "javascript:" or "data:" link would run on the public card page. */
export function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}

const stored = z.object({
  id: z.string().min(1).max(64),
  kind: z.enum(SOCIAL_KINDS),
  url: z.string().max(2048).refine(isHttpUrl),
  title: z.string().max(60).nullable().optional(),
  order: z.number().int().optional(),
});

/** Reads the Json column defensively: a hand-edited row must never break the public page, bad entries are skipped. */
export function parseSocialLinks(value: unknown): SocialLink[] {
  if (!Array.isArray(value)) return [];
  const links: SocialLink[] = [];
  value.forEach((entry, index) => {
    const parsed = stored.safeParse(entry);
    if (!parsed.success) return;
    links.push({
      id: parsed.data.id,
      kind: parsed.data.kind,
      url: parsed.data.url,
      title: parsed.data.title?.trim() || null,
      order: parsed.data.order ?? index,
    });
  });
  return links.sort((a, b) => a.order - b.order);
}

/** Text shown on the button / used as the vCard label: the admin's title, else the network name. */
export function socialLabel(link: Pick<SocialLink, 'kind' | 'title'>): string {
  return link.title?.trim() || SOCIAL_LABELS[link.kind];
}
