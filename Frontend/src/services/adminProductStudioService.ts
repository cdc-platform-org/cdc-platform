// API client for the Product & Etsy Studio's own endpoints (Backend/src/routes/admin/adminProductStudio.ts):
// sewing-pattern analyze / preview / kit / publish, the PDF-import mode (adminPatternPdfImport.ts) and the Etsy package export.
import apiClient from './apiClient';

export type GarmentType = 'tshirt' | 'dress' | 'skirt' | 'hoodie' | 'tote' | 'vest' | 'trousers' | 'shorts' | 'apron' | 'jacket' | 'shirt' | 'hat' | 'scarf' | 'sweatshirt' | 'joggers' | 'tracksuit';

// 'adult-xs-3xl' is the Women range (original key kept so saved specs still load).
export type PatternRange = 'kids-0-11' | 'adult-xs-3xl' | 'men-s-3xl';

// Credit printed on every generated PDF (blank fields fall back to these defaults on the server too).
export interface Attribution {
  studio: string;
  creator: string;
  organization: string;
}
export const DEFAULT_ATTRIBUTION: Attribution = { studio: 'cdc.org.ge', creator: 'Mania Vashakidze', organization: 'Targo Mania' };

export interface PatternSpec {
  garment: GarmentType;
  range: PatternRange;
  sizes: string[];
  brand: string;
  title: string;
  styleNotes: string;
  seamAllowanceMm: number;
  hemAllowanceMm: number;
  attribution?: Attribution;
}

// What the admin edits (the server fills in the rest through makeSpec).
export interface PatternInput {
  garment?: GarmentType;
  sizeRange?: string;
  sizes?: string[];
  brand?: string;
  title?: string;
  styleNotes?: string;
  attribution?: Attribution;
}

export interface Bi {
  en: string;
  ka: string;
}
export interface SizeChart {
  columns: Array<{ key: string; en: string; ka: string }>;
  rows: Array<{ size: string; cm: number[] }>;
}
export interface SewingGuide {
  fabric: { recommended: Bi[]; stretch: Bi | null; widthCm: number; yardage: Array<{ size: string; metres: number; yards: number }> };
  notions: Bi[];
  cutting: Bi[];
  steps: Bi[];
}
// Everything the admin may edit before the PDFs / zip / store product are generated (mirrors services/sewingPattern/content.ts).
export interface PatternContent {
  meta: { title: string; brand: string };
  parts: Array<{ id: string; nameEn: string; nameKa: string; cutCount: number }>;
  sizeChart: SizeChart;
  guide: SewingGuide;
  listing: { titleEn: string; titleKa: string; tags: string[]; descriptionEn: string; descriptionKa: string; priceGel: number; etsyUsd: number };
}

export interface PatternPreview {
  spec: PatternSpec;
  svg: string;
  sheetMm: { w: number; h: number };
  a4: { pages: number; cols: number; rows: number };
  pieces: Array<{ id: string; nameEn: string; nameKa: string; cut: { en: string; ka: string } }>;
  content: PatternContent;
  defaults: PatternContent;
}

export const specToInput = (s: PatternSpec): PatternInput => ({
  garment: s.garment,
  sizeRange: s.range,
  sizes: s.sizes,
  brand: s.brand,
  title: s.title,
  styleNotes: s.styleNotes,
  attribution: s.attribution,
});

export async function analyzePattern(input: PatternInput, photo?: File | null): Promise<{ spec: PatternSpec; fromPhoto: boolean }> {
  const form = new FormData();
  if (photo) form.append('photo', photo);
  for (const [k, v] of Object.entries(input)) if (typeof v === 'string' && v) form.append(k, v);
  const res = await apiClient.post<{ data: { spec: PatternSpec; fromPhoto: boolean } }>('/admin/product-studio/patterns/analyze', form);
  return res.data.data;
}

export async function previewPattern(spec: PatternInput, content?: PatternContent | null): Promise<PatternPreview> {
  const res = await apiClient.post<{ data: PatternPreview }>('/admin/product-studio/patterns/preview', { spec, content: content ?? undefined });
  return res.data.data;
}

export async function downloadPatternKit(spec: PatternInput, content?: PatternContent | null): Promise<Blob> {
  const res = await apiClient.post('/admin/product-studio/patterns/kit', { spec, content: content ?? undefined }, { responseType: 'blob', timeout: 120_000 });
  return res.data as Blob;
}

export async function publishPattern(spec: PatternInput, content?: PatternContent | null): Promise<{ productId: string; a4Pages: number }> {
  const res = await apiClient.post<{ data: { productId: string; a4Pages: number } }>('/admin/product-studio/patterns/publish', { spec, content: content ?? undefined }, { timeout: 180_000 });
  return res.data.data;
}

export interface SavedPattern {
  productId: string;
  title: string;
  savedAt: string;
}
export async function listSavedPatterns(): Promise<SavedPattern[]> {
  const res = await apiClient.get<{ data: SavedPattern[] }>('/admin/product-studio/patterns/saved');
  return res.data.data;
}
export async function loadSavedPattern(productId: string): Promise<{ spec: PatternSpec; content: PatternContent }> {
  const res = await apiClient.get<{ data: { spec: PatternSpec; content: PatternContent } }>(`/admin/product-studio/patterns/saved/${productId}`);
  return res.data.data;
}

// ---- PDF import mode: existing PDF patterns → A4 tiles at exact 1:1, plotter file, assembly maps, listing ----

// Mirrors PDF_IMPORT_LIMITS in Backend/src/services/sewingPattern/tileUploadedPdf.ts (the server enforces them again).
export const PDF_IMPORT_LIMITS = { maxFiles: 8, maxFileBytes: 25 * 1024 * 1024, maxTotalBytes: 60 * 1024 * 1024 };

export interface PdfImportFields {
  margin?: number;
  overlap?: number;
  adhesiveZones?: boolean;
  title?: string;
  titleKa?: string;
  brand?: string;
  garment?: GarmentType | 'other';
  sizeRange?: string;
  notes?: string;
  attribution?: Attribution;
}

export type PdfSheetMode = 'tiled' | 'single' | 'passthrough' | 'blank';
export interface PdfImportInspection {
  files: Array<{ name: string; bytes: number; pages: number }>;
  sheets: Array<{ file: number; fileName: string; page: number; wMm: number; hMm: number; rotation: number; mode: PdfSheetMode; cols: number; rows: number; tiles: number; firstPage: number | null }>;
  margin: number;
  overlap: number;
  tilePages: number;
  mapPages: number;
  totalPages: number;
}

function pdfForm(files: File[], fields: PdfImportFields): FormData {
  const form = new FormData();
  // Text fields first, then the files (multipart order the server reads them in).
  for (const [k, v] of Object.entries(fields)) {
    if (v === undefined || v === null || v === '') continue;
    form.append(k, typeof v === 'object' ? JSON.stringify(v) : String(v));
  }
  for (const f of files) form.append('pdfs', f, f.name);
  return form;
}

export async function inspectPatternPdfs(files: File[], fields: Pick<PdfImportFields, 'margin' | 'overlap'>): Promise<PdfImportInspection> {
  const res = await apiClient.post<{ data: PdfImportInspection }>('/admin/product-studio/patterns/pdf/inspect', pdfForm(files, fields), { timeout: 120_000 });
  return res.data.data;
}

export async function downloadPdfImportKit(files: File[], fields: PdfImportFields): Promise<Blob> {
  const res = await apiClient.post('/admin/product-studio/patterns/pdf/kit', pdfForm(files, fields), { responseType: 'blob', timeout: 300_000 });
  return res.data as Blob;
}

export async function publishPdfImport(files: File[], fields: PdfImportFields): Promise<{ productId: string; a4Pages: number; totalPages: number }> {
  const res = await apiClient.post<{ data: { productId: string; a4Pages: number; totalPages: number } }>('/admin/product-studio/patterns/pdf/publish', pdfForm(files, fields), { timeout: 300_000 });
  return res.data.data;
}

/** File sizes as people read them: 812 B, 38 KB, 4.2 MB (one-decimal MB alone shows every small PDF as "0.0 MB"). */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  const mb = bytes / 1024 / 1024;
  return `${mb < 10 ? mb.toFixed(1).replace(/\.0$/, '') : Math.round(mb)} MB`;
}

/**
 * A readable reason for a failed PDF-import call: the server's own message when there is one (also inside a Blob
 * response of the ZIP download), otherwise what the HTTP status means — e.g. 404 = the API runs an older backend
 * without the PDF-import routes, which otherwise surfaced as a bare "could not read the PDF".
 */
export async function pdfImportErrorMessage(err: unknown, fallback: string): Promise<string> {
  const e = err as { code?: string; response?: { status?: number; data?: unknown } };
  if (!e?.response) {
    return e?.code === 'ECONNABORTED'
      ? 'სერვერმა დროულად ვერ უპასუხა — სცადე ნაკლები ან უფრო მცირე ფაილით.'
      : 'სერვერთან კავშირი ვერ დამყარდა — შეამოწმე ინტერნეტი და სცადე თავიდან.';
  }
  let data = e.response.data;
  if (typeof Blob !== 'undefined' && data instanceof Blob) {
    try {
      data = JSON.parse(await data.text());
    } catch {
      data = undefined;
    }
  }
  const message = (data as { message?: unknown } | undefined)?.message;
  if (typeof message === 'string' && message) return message;
  const status = e.response.status;
  if (status === 404) return 'სერვერზე PDF-იმპორტის ფუნქცია ვერ მოიძებნა (404) — API-ს ძველი ვერსია მუშაობს, backend-ს განახლება (deploy) სჭირდება.';
  if (status === 413) return `ფაილები ზედმეტად დიდია (413) — თითო ≤ ${formatBytes(PDF_IMPORT_LIMITS.maxFileBytes)}, ჯამში ≤ ${formatBytes(PDF_IMPORT_LIMITS.maxTotalBytes)}.`;
  if (status === 401 || status === 403) return `წვდომა არ გაქვს (${status}) — შედი ადმინისტრატორის ანგარიშით.`;
  return status ? `${fallback} (HTTP ${status})` : fallback;
}

export async function downloadEtsyPackage(productId: string): Promise<Blob> {
  const res = await apiClient.get(`/admin/product-studio/etsy-package/${productId}`, { responseType: 'blob', timeout: 180_000 });
  return res.data as Blob;
}

// Browser download of a Blob (object URL, revoked right after the click).
export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
