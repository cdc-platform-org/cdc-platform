/**
 * Georgian-script detection for the English-only (Etsy) asset stream.
 * Exports: GEORGIAN_RE, hasGeorgian, georgianFields.
 *
 * Covers Georgian (U+10A0–U+10FF), Mtavruli (U+1C90–U+1CBF) and
 * Nuskhuri/Asomtavruli supplement (U+2D00–U+2D2F).
 */
export const GEORGIAN_RE = /[Ⴀ-ჿᲐ-Ჿⴀ-⴯]/u;

export function hasGeorgian(text: string | null | undefined): boolean {
  return !!text && GEORGIAN_RE.test(text);
}

/** Names of the fields (label -> text) that contain Georgian characters. */
export function georgianFields(fields: Record<string, string | string[] | null | undefined>): string[] {
  return Object.entries(fields)
    .filter(([, v]) => (Array.isArray(v) ? v.some((x) => hasGeorgian(x)) : hasGeorgian(v ?? '')))
    .map(([k]) => k);
}
