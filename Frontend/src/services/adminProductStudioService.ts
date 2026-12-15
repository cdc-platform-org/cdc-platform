// API client for the Product & Etsy Studio's own endpoints (Backend/src/routes/admin/adminProductStudio.ts):
// sewing-pattern analyze / preview / kit / publish and the Etsy listing package export.
import apiClient from './apiClient';

export type GarmentType = 'tshirt' | 'dress' | 'skirt' | 'hoodie' | 'tote' | 'vest' | 'trousers' | 'shorts' | 'apron' | 'jacket' | 'shirt' | 'hat' | 'scarf' | 'sweatshirt' | 'joggers' | 'tracksuit';

// 'adult-xs-3xl' is the Women range (original key kept so saved specs still load).
export type PatternRange = 'kids-0-11' | 'adult-xs-3xl' | 'men-s-3xl';

export interface PatternSpec {
  garment: GarmentType;
  range: PatternRange;
  sizes: string[];
  brand: string;
  title: string;
  styleNotes: string;
  seamAllowanceMm: number;
  hemAllowanceMm: number;
}

// What the admin edits (the server fills in the rest through makeSpec).
export interface PatternInput {
  garment?: GarmentType;
  sizeRange?: string;
  sizes?: string[];
  brand?: string;
  title?: string;
  styleNotes?: string;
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
