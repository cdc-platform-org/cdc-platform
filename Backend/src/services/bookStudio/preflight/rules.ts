/**
 * Book Studio — KDP preflight rules over a PdfReport (plan §7.3). A report with any ERROR blocks `READY`.
 * Exports: Issue, InteriorSpec, CoverSpec, checkInterior, checkCover, hasErrors.
 *
 * Phase A0 covers the checks that need no layout analysis: page size/count, even count, fonts embedded, image
 * resolution, cover dimensions from the final page count. Margin measurement, barcode-zone emptiness and safe-zone
 * checks need the rendered pixels and arrive with the typesetting milestone (M2/M3).
 */
import { coverDimensions, interiorPageSize, KDP_MIN_PAGES, maxPagesFor, normalizePageCount, PaperType, TrimPreset } from '../kdp/kdpSpecs';
import type { PdfReport } from './pdfInspect';

export interface Issue {
  severity: 'ERROR' | 'WARN';
  code: string;
  message: string;
}

export interface InteriorSpec {
  trim: TrimPreset;
  /** Defaults to white paper (828 pages); cream tops out at 776. */
  paper?: PaperType;
  bleed: boolean;
  /** Pages the typesetter reports; must equal the PDF's page count. */
  declaredPages?: number;
}

export interface CoverSpec {
  trim: TrimPreset;
  paper: PaperType;
  /** Final interior page count the spine is calculated from. */
  interiorPages: number;
}

const SIZE_TOL_IN = 0.01;
// Below 200 ppi KDP prints visibly soft (ERROR); 200–299 is accepted but flagged (WARN). VERIFY thresholds in M1.
const PPI_ERROR = 200;
const PPI_WARN = 300;

export function hasErrors(issues: Issue[]): boolean {
  return issues.some((i) => i.severity === 'ERROR');
}

function fontAndImageIssues(report: PdfReport, issues: Issue[]) {
  for (const font of report.fonts) {
    if (!font.embedded) issues.push({ severity: 'ERROR', code: 'FONT_NOT_EMBEDDED', message: `font "${font.name}" is not embedded (pages ${font.pages.slice(0, 5).join(', ')})` });
  }
  for (const img of report.images) {
    if (img.ppi < PPI_ERROR) issues.push({ severity: 'ERROR', code: 'IMAGE_PPI_LOW', message: `image on page ${img.page} is ${img.ppi} ppi (< ${PPI_ERROR})` });
    else if (img.ppi < PPI_WARN) issues.push({ severity: 'WARN', code: 'IMAGE_PPI_BELOW_300', message: `image on page ${img.page} is ${img.ppi} ppi (< ${PPI_WARN})` });
  }
}

export function checkInterior(report: PdfReport, spec: InteriorSpec): Issue[] {
  const issues: Issue[] = [];
  const expected = interiorPageSize(spec.trim, spec.bleed);
  const maxPages = maxPagesFor(spec.paper ?? 'white');
  if (report.pageCount < KDP_MIN_PAGES || report.pageCount > maxPages) {
    issues.push({ severity: 'ERROR', code: 'PAGE_COUNT_RANGE', message: `${report.pageCount} pages is outside KDP's ${KDP_MIN_PAGES}–${maxPages}` });
  }
  if (report.pageCount % 2 !== 0) issues.push({ severity: 'ERROR', code: 'PAGE_COUNT_ODD', message: `page count ${report.pageCount} must be even (pad to ${normalizePageCount(report.pageCount)})` });
  if (spec.declaredPages !== undefined && spec.declaredPages !== report.pageCount) {
    issues.push({ severity: 'ERROR', code: 'PAGE_COUNT_MISMATCH', message: `declared ${spec.declaredPages} pages but the PDF has ${report.pageCount}` });
  }
  const wrong = report.pages
    .map((p, i) => ({ p, page: i + 1 }))
    .filter(({ p }) => Math.abs(p.widthIn - expected.widthIn) > SIZE_TOL_IN || Math.abs(p.heightIn - expected.heightIn) > SIZE_TOL_IN);
  if (wrong.length > 0) {
    issues.push({ severity: 'ERROR', code: 'PAGE_SIZE', message: `${wrong.length} page(s) differ from ${expected.widthIn}×${expected.heightIn} in (first: page ${wrong[0].page} is ${wrong[0].p.widthIn}×${wrong[0].p.heightIn})` });
  }
  fontAndImageIssues(report, issues);
  return issues;
}

export function checkCover(report: PdfReport, spec: CoverSpec): Issue[] {
  const issues: Issue[] = [];
  const expected = coverDimensions(spec.trim, spec.interiorPages, spec.paper);
  if (report.pageCount !== 1) issues.push({ severity: 'ERROR', code: 'COVER_PAGES', message: `cover PDF must be one page (got ${report.pageCount})` });
  const page = report.pages[0];
  if (page && (Math.abs(page.widthIn - expected.widthIn) > SIZE_TOL_IN || Math.abs(page.heightIn - expected.heightIn) > SIZE_TOL_IN)) {
    issues.push({ severity: 'ERROR', code: 'COVER_SIZE', message: `cover is ${page.widthIn}×${page.heightIn} in, expected ${expected.widthIn}×${expected.heightIn} (spine ${expected.spineIn})` });
  }
  fontAndImageIssues(report, issues);
  return issues;
}
