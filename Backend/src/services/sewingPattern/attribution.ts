/**
 * Sewing pattern studio — brand & attribution printed on every generated PDF (A4 tiles, assembly maps, plotter sheet,
 * cover sheet, EN/KA instructions, PDF import) and written into the PDF metadata (Author / Creator / Keywords).
 * Exports: Attribution, DEFAULT_ATTRIBUTION, attributionSchema, resolveAttribution, attributionLine, attributionBlock,
 *          applyPdfAttribution.
 *
 * Values are admin-editable (Pattern Studio form) and travel with the spec / import request; blank fields fall back to
 * the defaults. The renderers only place the text in margins and title blocks — never inside the 1:1 pattern window.
 */
import { z } from 'zod';
import type { PDFDocument } from 'pdf-lib';
import type { Prim } from './drawing';

export interface Attribution {
  studio: string; // "Produced by" — the studio that made the digital file
  creator: string; // "Created by" — the pattern designer
  organization: string; // brand / organisation the pattern is sold under
}

export const DEFAULT_ATTRIBUTION: Attribution = { studio: 'cdc.org.ge', creator: 'Mania Vashakidze', organization: 'Targo Mania' };

export const attributionSchema = z.object({ studio: z.string().max(60), creator: z.string().max(60), organization: z.string().max(60) }).partial();

const clean = (s: unknown, max: number) => (typeof s === 'string' ? s.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** Admin input (any field may be missing or blank) → a complete attribution. */
export function resolveAttribution(input?: Partial<Attribution> | null): Attribution {
  return {
    studio: clean(input?.studio, 60) || DEFAULT_ATTRIBUTION.studio,
    creator: clean(input?.creator, 60) || DEFAULT_ATTRIBUTION.creator,
    organization: clean(input?.organization, 60) || DEFAULT_ATTRIBUTION.organization,
  };
}

/**
 * One-line credit. `tile` = A4 tile / plotter footer, `en` / `ka` = the monolingual instruction PDFs (names stay as the
 * admin typed them, so the Georgian line keeps a Latin-script creator name exactly as written).
 */
export function attributionLine(a: Attribution, kind: 'tile' | 'en' | 'ka'): string {
  if (kind === 'en') return `Digital pattern produced by ${a.studio} Studio · Created by ${a.creator} · ${a.organization}`;
  if (kind === 'ka') return `ციფრული თარგი დამზადებულია ${a.studio}-ის სტუდიოს მიერ · ავტორი: ${a.creator} · ${a.organization}`;
  return `${a.organization} · Created by ${a.creator} · Produced by ${a.studio} Studio`;
}

/**
 * A small framed credit block (three lines) for the bottom of a cover / assembly / print-check page or a plotter corner.
 * (x, y) = top-left of the block in page mm; `anchor: 'end'` right-aligns it at x.
 */
export function attributionBlock(a: Attribution, x: number, y: number, lang: 'en' | 'ka' | 'both' = 'en', anchor: 'start' | 'end' = 'start', scale = 1): Prim[] {
  const rows =
    lang === 'ka'
      ? [`${a.organization}`, `ავტორი: ${a.creator}`, `დამზადებულია ${a.studio}-ის სტუდიოს მიერ`]
      : lang === 'both'
        ? [`${a.organization}`, `Created by · ავტორი: ${a.creator}`, `Produced by ${a.studio} Studio · ${a.studio}-ის სტუდია`]
        : [`${a.organization}`, `Created by ${a.creator}`, `Produced by ${a.studio} Studio`];
  const size = 2.8 * scale;
  const lh = size * 1.45;
  const out: Prim[] = [{ t: 'poly', closed: false, pts: [{ x: anchor === 'end' ? x - 60 * scale : x, y }, { x: anchor === 'end' ? x : x + 60 * scale, y }], style: { stroke: '#d1d5db', width: 0.2 * scale } }];
  rows.forEach((text, i) => out.push({ t: 'text', x, y: y + lh * (i + 1), size: i === 0 ? size * 1.15 : size, text, anchor, color: i === 0 ? '#111827' : '#6b7280', bold: i === 0 }));
  return out;
}

/** PDF metadata: Author = creator, Creator = studio, Keywords = all three (visible in every viewer's document properties). */
export function applyPdfAttribution(doc: PDFDocument, a: Attribution, subject?: string): void {
  doc.setAuthor(a.creator);
  doc.setCreator(`${a.studio} Studio`);
  doc.setKeywords([a.organization, a.creator, a.studio, 'sewing pattern']);
  if (subject) doc.setSubject(subject);
}
