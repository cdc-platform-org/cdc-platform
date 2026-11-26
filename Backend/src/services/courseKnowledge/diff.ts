/**
 * Course knowledge — merge and diff between versions (pure, no I/O).
 * Exports: mergeWithPrevious, MergeResult.
 *
 * A refresh never replaces the whole knowledge base: items from the previous
 * published version are carried forward unless they expired or the new run
 * produced a fresher item with the same stableKey. Keys are stable, so
 * exercises referencing them keep working.
 */
import { DiffSummary, StoredItem } from './types';

export interface MergeResult {
  items: StoredItem[];
  diff: DiffSummary;
}

function same(a: StoredItem, b: StoredItem): boolean {
  return (
    JSON.stringify([a.payload, a.sourceUrl, a.asOfDate?.toISOString() ?? null]) === JSON.stringify([b.payload, b.sourceUrl, b.asOfDate?.toISOString() ?? null])
  );
}

export function mergeWithPrevious(previous: StoredItem[], fresh: StoredItem[], now: Date): MergeResult {
  const prevByKey = new Map(previous.map((p) => [p.stableKey, p]));
  const freshByKey = new Map(fresh.map((f) => [f.stableKey, f]));
  const diff: DiffSummary = { added: [], updated: [], expired: [], unchanged: 0 };
  const merged: StoredItem[] = [];

  for (const f of fresh) {
    const p = prevByKey.get(f.stableKey);
    if (!p) diff.added.push(f.stableKey);
    else if (same(p, f)) diff.unchanged += 1;
    else diff.updated.push(f.stableKey);
    merged.push(f);
  }
  for (const p of previous) {
    if (freshByKey.has(p.stableKey)) continue;
    if (p.expiresAt && p.expiresAt.getTime() < now.getTime()) {
      diff.expired.push(p.stableKey);
      continue;
    }
    diff.unchanged += 1;
    merged.push(p);
  }
  return { items: merged, diff };
}
