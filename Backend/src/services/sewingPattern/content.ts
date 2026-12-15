/**
 * Sewing pattern studio — the editable content of a pattern: names, size chart, sewing guide and listing copy.
 * Exports: PatternContent, buildContent, mergeContent, applyContentToPattern, contentSchema, ContentEdits.
 *
 * `buildContent` is the AI/engine draft. The admin can change any part of it in the review panel; every renderer
 * (cover PDF, A4 PDF, A0 PDF, ZIP, store/Etsy copy) then reads the MERGED content, so an edit made once shows up
 * everywhere. Edits come from the browser, so they are validated and clamped here (lengths, counts, finite numbers).
 */
import { z } from 'zod';
import { buildGuide, type SewingGuide } from './guide';
import { buildPatternListing } from './listing';
import { buildSizeChart, type SizeChart } from './sizeChart';
import type { GradedPattern } from './types';

export interface PatternContent {
  meta: { title: string; brand: string };
  parts: Array<{ id: string; nameEn: string; nameKa: string; cutCount: number }>;
  sizeChart: SizeChart;
  guide: SewingGuide;
  listing: { titleEn: string; titleKa: string; tags: string[]; descriptionEn: string; descriptionKa: string; priceGel: number; etsyUsd: number };
}

export function buildContent(pattern: GradedPattern): PatternContent {
  const listing = buildPatternListing(pattern);
  return {
    meta: { title: pattern.spec.title, brand: pattern.spec.brand },
    parts: pattern.pieces.map((p) => ({ id: p.id, nameEn: p.nameEn, nameKa: p.nameKa, cutCount: p.cut.count })),
    sizeChart: buildSizeChart(pattern.spec),
    guide: buildGuide(pattern),
    listing: { titleEn: listing.titleEn, titleKa: listing.titleKa, tags: listing.tags, descriptionEn: listing.descriptionEn, descriptionKa: listing.descriptionKa, priceGel: listing.pricing.cdcGel, etsyUsd: listing.pricing.etsyUsd },
  };
}

const str = (max: number) => z.string().max(max);
const bi = z.object({ en: str(1500), ka: str(1800) });

export const contentSchema = z
  .object({
    meta: z.object({ title: str(120), brand: str(40) }).partial(),
    parts: z.array(z.object({ id: str(40), nameEn: str(80), nameKa: str(100), cutCount: z.number().int().min(1).max(20) })).max(30),
    sizeChart: z.object({
      columns: z.array(z.object({ key: str(20), en: str(30), ka: str(40) })).min(1).max(10),
      rows: z.array(z.object({ size: str(10), cm: z.array(z.number().finite().min(0).max(1000)).max(10) })).min(1).max(20),
    }),
    guide: z
      .object({
        fabric: z.object({
          recommended: z.array(bi).max(10),
          stretch: bi.nullable(),
          widthCm: z.number().min(60).max(300),
          yardage: z.array(z.object({ size: str(10), metres: z.number().finite().min(0).max(100), yards: z.number().finite().min(0).max(110) })).max(20),
        }),
        notions: z.array(bi).max(20),
        cutting: z.array(bi).max(20),
        steps: z.array(bi).max(40),
      })
      .partial(),
    listing: z
      .object({
        titleEn: str(140),
        titleKa: str(200),
        tags: z.array(str(20)).max(13),
        descriptionEn: str(5000),
        descriptionKa: str(6000),
        priceGel: z.number().finite().min(0).max(1000),
        etsyUsd: z.number().finite().min(0).max(1000),
      })
      .partial(),
  })
  .partial();
export type ContentEdits = z.infer<typeof contentSchema>;

const clean = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim();

/** The draft with the admin's edits laid over it (any section may be missing from `edits`). */
export function mergeContent(base: PatternContent, edits?: ContentEdits | null): PatternContent {
  if (!edits) return base;
  const out: PatternContent = JSON.parse(JSON.stringify(base));
  if (edits.meta) {
    if (edits.meta.title !== undefined && clean(edits.meta.title)) out.meta.title = clean(edits.meta.title);
    if (edits.meta.brand !== undefined && clean(edits.meta.brand)) out.meta.brand = clean(edits.meta.brand);
  }
  if (edits.parts) {
    for (const e of edits.parts) {
      const p = out.parts.find((x) => x.id === e.id); // unknown ids are ignored: the pieces themselves come from the engine
      if (!p) continue;
      p.nameEn = clean(e.nameEn) || p.nameEn;
      p.nameKa = clean(e.nameKa) || p.nameKa;
      p.cutCount = e.cutCount;
    }
  }
  if (edits.sizeChart) {
    const n = edits.sizeChart.columns.length;
    out.sizeChart = {
      columns: edits.sizeChart.columns.map((c) => ({ key: clean(c.key) || 'col', en: clean(c.en), ka: clean(c.ka) })),
      rows: edits.sizeChart.rows.map((r) => ({ size: clean(r.size), cm: Array.from({ length: n }, (_, i) => r.cm[i] ?? 0) })),
    };
  }
  if (edits.guide) {
    const g = edits.guide;
    const cleanBi = (x: { en: string; ka: string }) => ({ en: clean(x.en), ka: clean(x.ka) });
    if (g.fabric) out.guide.fabric = { ...g.fabric, recommended: g.fabric.recommended.map(cleanBi), stretch: g.fabric.stretch ? cleanBi(g.fabric.stretch) : null };
    if (g.notions) out.guide.notions = g.notions.map(cleanBi).filter((x) => x.en || x.ka);
    if (g.cutting) out.guide.cutting = g.cutting.map(cleanBi).filter((x) => x.en || x.ka);
    if (g.steps) out.guide.steps = g.steps.map(cleanBi).filter((x) => x.en || x.ka);
  }
  if (edits.listing) {
    const l = edits.listing;
    const t = out.listing;
    if (l.titleEn !== undefined) t.titleEn = clean(l.titleEn).slice(0, 140) || t.titleEn;
    if (l.titleKa !== undefined) t.titleKa = clean(l.titleKa) || t.titleKa;
    if (l.tags) t.tags = [...new Set(l.tags.map((x) => clean(x).toLowerCase().slice(0, 20)).filter(Boolean))].slice(0, 13);
    if (l.descriptionEn !== undefined) t.descriptionEn = clean(l.descriptionEn) || t.descriptionEn;
    if (l.descriptionKa !== undefined) t.descriptionKa = clean(l.descriptionKa) || t.descriptionKa;
    if (l.priceGel !== undefined) t.priceGel = l.priceGel;
    if (l.etsyUsd !== undefined) t.etsyUsd = l.etsyUsd;
  }
  return out;
}

/** A copy of the graded pattern with the edited title, brand, part names and cut counts (what the drawings print). */
export function applyContentToPattern(pattern: GradedPattern, content: PatternContent): GradedPattern {
  const byId = new Map(content.parts.map((p) => [p.id, p]));
  return {
    spec: { ...pattern.spec, title: content.meta.title, brand: content.meta.brand },
    pieces: pattern.pieces.map((p) => {
      const e = byId.get(p.id);
      return e ? { ...p, nameEn: e.nameEn, nameKa: e.nameKa, cut: { ...p.cut, count: e.cutCount } } : p;
    }),
  };
}
