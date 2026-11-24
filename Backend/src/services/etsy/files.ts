/**
 * Etsy digital files: pack a product's files into ZIP parts that respect
 * Etsy's limits — at most 5 files per listing, 20 MB each.
 * Exports: ETSY_MAX_FILES, ETSY_MAX_FILE_BYTES, packFilesForEtsy, PackedFile.
 *
 * Files are first-fit packed (largest first) into as few ZIPs as possible;
 * a ZIP that still ends up over 20 MB, or a bundle that would need more
 * than 5 parts, is an error — the limits are never exceeded.
 */
import JSZip from 'jszip';

export const ETSY_MAX_FILES = 5;
export const ETSY_MAX_FILE_BYTES = 20 * 1024 * 1024;

export interface PackedFile {
  name: string;
  buffer: Buffer;
}

async function zipOf(files: PackedFile[]): Promise<Buffer> {
  const zip = new JSZip();
  for (const f of files) zip.file(f.name, f.buffer);
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 6 } });
}

export async function packFilesForEtsy(files: PackedFile[], baseName: string, limit = ETSY_MAX_FILE_BYTES): Promise<PackedFile[]> {
  if (!files.length) throw new Error('The product has no files to upload.');
  // Leave room for ZIP headers; PDFs/PNGs barely compress.
  const budget = Math.floor(limit * 0.97);
  for (const f of files) if (f.buffer.length > budget) throw new Error(`"${f.name}" is ${(f.buffer.length / 1048576).toFixed(1)} MB — over Etsy's 20 MB file limit.`);
  const bins: PackedFile[][] = [];
  const sizes: number[] = [];
  for (const f of [...files].sort((a, b) => b.buffer.length - a.buffer.length)) {
    const i = sizes.findIndex((s) => s + f.buffer.length <= budget);
    if (i >= 0) {
      bins[i].push(f);
      sizes[i] += f.buffer.length;
    } else {
      bins.push([f]);
      sizes.push(f.buffer.length);
    }
  }
  if (bins.length > ETSY_MAX_FILES) throw new Error(`The files need ${bins.length} parts of 20 MB; Etsy allows ${ETSY_MAX_FILES} files per listing.`);
  const parts: PackedFile[] = [];
  for (let i = 0; i < bins.length; i++) {
    const buffer = await zipOf(bins[i]);
    if (buffer.length > limit) throw new Error(`ZIP part ${i + 1} is over 20 MB.`);
    parts.push({ name: bins.length === 1 ? `${baseName}.zip` : `${baseName}_part-${i + 1}-of-${bins.length}.zip`, buffer });
  }
  return parts;
}
