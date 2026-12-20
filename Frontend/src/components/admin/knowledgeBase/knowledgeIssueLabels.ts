// The "პრობლემური მასალები" block of the knowledge centre (KnowledgeIssuesPanel.tsx): words, badge colours and the small selection
// helpers. Pure (no imports) so it runs under `node --test`. The queue itself lives in the Backend (services/knowledgeBase/issues.ts).
export type IssueTypeName = 'BROKEN_LINK' | 'OUTDATED' | 'DUPLICATE';

export const ISSUE_TYPE_LABEL: Record<IssueTypeName, string> = {
  BROKEN_LINK: 'გატეხილი ბმული',
  OUTDATED: 'მოძველებული',
  DUPLICATE: 'დუბლიკატი',
};

export const ISSUE_TYPE_TONE: Record<IssueTypeName, string> = {
  BROKEN_LINK: 'bg-red-100 text-red-700',
  OUTDATED: 'bg-amber-100 text-amber-800',
  DUPLICATE: 'bg-violet-100 text-violet-700',
};

/** The URLs a broken-link problem is about (detail.links of the Backend), for the line under the reason. */
export function issueUrls(detail: unknown): string[] {
  const links = (detail as { links?: unknown } | null)?.links;
  if (!Array.isArray(links)) return [];
  return links.map((link) => (link as { url?: unknown })?.url).filter((url): url is string => typeof url === 'string');
}

/** After a reload only the ids that are still listed stay selected (a trashed or ignored problem drops out). */
export function keepListed(selected: ReadonlySet<string>, listedIds: readonly string[]): Set<string> {
  const listed = new Set(listedIds);
  return new Set([...selected].filter((id) => listed.has(id)));
}

/** The "select all" checkbox: everything when not everything is selected yet, nothing otherwise. */
export function toggleAll(selected: ReadonlySet<string>, listedIds: readonly string[]): Set<string> {
  return listedIds.length > 0 && listedIds.every((id) => selected.has(id)) ? new Set() : new Set(listedIds);
}

/** One row's checkbox. */
export function toggleOne(selected: ReadonlySet<string>, id: string): Set<string> {
  const next = new Set(selected);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

/** The message after moving problems to the trash. */
export function trashOutcomeText(trashed: number, skipped: number): string {
  const parts = [trashed > 0 ? `ურნაში გადავიდა ${trashed} მასალა; მათი ვექტორები ძიებიდან ამოიშალა. აღდგენა შესაძლებელია „ურნის“ ჩანართიდან.` : 'ურნაში არაფერი გადავიდა.'];
  if (skipped > 0) parts.push(`${skipped} ჩანაწერი გამოტოვდა (უკვე გადაწყვეტილია ან დოკუმენტი აღარ არსებობს).`);
  return parts.join(' ');
}
