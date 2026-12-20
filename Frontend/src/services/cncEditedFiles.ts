// Photo to CNC DXF: the download set after a clean-up in the Pre-Flight editor (useContourEditor.ts). The server's
// files (Backend routes/cncDxf.ts /generate*) are paid for once; deleting stray contours costs nothing more, so the
// edited set is written here in the browser from the same geometry: DXF R2000 + R12 and SVG by the port of the server
// writers (utils/cncDxfWriter.ts), the JPG rasterised from the server's JPG markup on a canvas. Only the geometry of a
// generated file set is edited this way, never a live preview (that is not a file the user has paid for).
import type { CncFiles } from './cncDxfService';
import { editedStats, exportDrawing, type ContourModel } from '../utils/cncContours';
import { jpgSvg, toDxf, toLayerGeometry, toSvgFile } from '../utils/cncDxfWriter';
import { editedFilenames } from '../utils/cncZipFiles';

// iOS Safari refuses canvases above ~16.7 MP; a taller drawing is drawn a little smaller rather than not at all.
const MAX_CANVAS_PIXELS = 16_000_000;

/** The server's JPG picture, rendered by the browser. Undefined when the browser cannot (the .zip then has no JPG). */
async function renderJpg(svg: string, width: number, height: number): Promise<string | undefined> {
  if (typeof document === 'undefined') return undefined;
  const shrink = Math.min(1, Math.sqrt(MAX_CANVAS_PIXELS / (width * height)));
  const w = Math.max(1, Math.round(width * shrink));
  const h = Math.max(1, Math.round(height * shrink));
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('svg decode failed'));
      image.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return undefined;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92));
    if (!blob) return undefined;
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = '';
    // Chunked: String.fromCharCode(...bytes) overflows the call stack on a multi-megabyte picture.
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(binary);
  } catch {
    return undefined;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** The generated files minus the deleted contours; no deletions = the server's files, untouched. */
export async function buildEditedFiles(files: CncFiles, model: ContourModel, deleted: ReadonlySet<string>): Promise<CncFiles> {
  if (deleted.size === 0) return files;
  const drawing = exportDrawing(model, deleted);
  const picture = jpgSvg(drawing);
  const jpg = await renderJpg(picture.svg, picture.width, picture.height);
  const svg = toSvgFile(drawing);
  const filenames = editedFilenames(files.filenames);
  return {
    ...files,
    dxf: toDxf(drawing, { version: 'R2000' }),
    dxfR12: toDxf(drawing, { version: 'R12' }),
    svg,
    jpg,
    previewSvg: svg,
    geometry: toLayerGeometry(drawing),
    widthMm: drawing.widthMm,
    heightMm: drawing.heightMm,
    stats: editedStats(model, deleted, files.stats),
    // A stale server JPG must not travel with the cleaned files: no picture -> no JPG name either.
    filenames: jpg ? filenames : { dxf: filenames.dxf, dxfR12: filenames.dxfR12, svg: filenames.svg },
  };
}
