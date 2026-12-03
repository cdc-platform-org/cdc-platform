/**
 * Course knowledge — validation of model-produced items (pure, no I/O).
 * Exports: normalizeUrl, hasNumericClaim, validateItems.
 *
 * Rules (the accuracy guard for prices/figures/cases):
 *  - schema must match, stableKey unique and prefixed with the item kind;
 *  - CASE and MARKET items need a source URL that was really fetched this run
 *    and a date inside the allowed window;
 *  - any item containing a figure (money, %, counts) is kept only when its
 *    `quote` can be found in the cited source text — otherwise it is dropped,
 *    never softened;
 *  - TOOL / METHOD / PHRASE without a source are kept as unverified general
 *    knowledge, as long as they carry no figures.
 */
import { rawItemSchema, StoredItem, ValidationContext, ValidationResult } from './types';

export function normalizeUrl(raw: string): string {
  try {
    const u = new URL(raw);
    u.hash = '';
    return u.href.replace(/\/$/, '').toLowerCase();
  } catch {
    return raw.trim().toLowerCase();
  }
}

const NUMERIC = /(\$|€|£|₾|usd|eur|gel)\s?\d|\d[\d.,]*\s?(%|percent|million|billion|m\b|bn\b|k\b|usd|eur|gel|₾|\$|€)|\b\d{3,}\b/i;

export function hasNumericClaim(text: string): boolean {
  return NUMERIC.test(text);
}

function squash(s: string): string {
  return s
    .toLowerCase()
    .replace(/[\s ]+/g, ' ')
    .replace(/[“”’"']/g, '')
    .trim();
}

export function validateItems(rawItems: unknown[], ctx: ValidationContext): ValidationResult {
  const dropped: ValidationResult['dropped'] = [];
  const items: StoredItem[] = [];
  const seen = new Set<string>();
  const oldest = new Date(ctx.now);
  // A review window counts whole days from UTC midnight - the same "since" date the prompt gives the model (structure.ts) - so an item the prompt allows is never dropped here.
  if (ctx.newsWindowDays && ctx.newsWindowDays > 0) oldest.setTime(Date.UTC(ctx.now.getUTCFullYear(), ctx.now.getUTCMonth(), ctx.now.getUTCDate()) - ctx.newsWindowDays * 86_400_000);
  else oldest.setMonth(oldest.getMonth() - ctx.maxAgeMonths);

  for (const raw of rawItems) {
    const parsed = rawItemSchema.safeParse(raw);
    if (!parsed.success) {
      const key = typeof (raw as { stableKey?: unknown })?.stableKey === 'string' ? (raw as { stableKey: string }).stableKey : 'unknown';
      dropped.push({ stableKey: key, reason: 'schema' });
      continue;
    }
    const it = parsed.data;
    if (seen.has(it.stableKey)) {
      dropped.push({ stableKey: it.stableKey, reason: 'duplicate' });
      continue;
    }
    if (!it.stableKey.startsWith(`${it.kind.toLowerCase()}:`)) {
      dropped.push({ stableKey: it.stableKey, reason: 'key-kind-mismatch' });
      continue;
    }

    const asOf = it.asOfDate ? new Date(`${it.asOfDate}T00:00:00Z`) : null;
    if (asOf && (Number.isNaN(asOf.getTime()) || asOf.getTime() > ctx.now.getTime() + 86_400_000)) {
      dropped.push({ stableKey: it.stableKey, reason: 'bad-date' });
      continue;
    }

    const needsSource = it.kind === 'CASE' || it.kind === 'MARKET';
    const sourceKey = it.sourceUrl ? normalizeUrl(it.sourceUrl) : null;
    const sourceText = sourceKey ? ctx.sourceTexts.get(sourceKey) : undefined;

    if (needsSource) {
      if (!sourceKey || sourceText === undefined) {
        dropped.push({ stableKey: it.stableKey, reason: 'source-not-fetched' });
        continue;
      }
      if (!asOf || asOf < oldest) {
        dropped.push({ stableKey: it.stableKey, reason: 'stale-or-undated' });
        continue;
      }
    } else if (sourceKey && sourceText === undefined) {
      dropped.push({ stableKey: it.stableKey, reason: 'source-not-fetched' });
      continue;
    }

    const body = `${it.title} ${it.summary} ${it.details ?? ''}`;
    const verified = !!(it.quote && sourceText && squash(sourceText).includes(squash(it.quote)));

    if (hasNumericClaim(body) && !verified) {
      dropped.push({ stableKey: it.stableKey, reason: 'unverified-figure' });
      continue;
    }
    if (needsSource && !verified) {
      dropped.push({ stableKey: it.stableKey, reason: 'quote-not-in-source' });
      continue;
    }

    seen.add(it.stableKey);
    const expiresAt = needsSource && asOf ? new Date(asOf.getTime() + ctx.maxAgeMonths * 30 * 86_400_000) : null;
    items.push({
      kind: it.kind,
      stableKey: it.stableKey,
      payload: {
        title: it.title,
        summary: it.summary,
        ...(it.details ? { details: it.details } : {}),
        ...(verified && it.quote ? { quote: it.quote } : {}),
      },
      asOfDate: asOf,
      expiresAt,
      sourceUrl: it.sourceUrl ?? null,
      confidence: verified ? 0.9 : 0.5,
      verified,
    });
  }

  const total = rawItems.length;
  return { items, dropped, total, validRatio: total === 0 ? 0 : items.length / total };
}
