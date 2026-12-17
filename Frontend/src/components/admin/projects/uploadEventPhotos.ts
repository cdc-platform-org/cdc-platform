// Upload pipeline of the admin AI Project Builder (pages/admin/projects/ai-builder.tsx) for up to 150 event photos.
// Every photo is downscaled in the browser first (utils/downscaleImage: <= 2048 px JPEG q0.9 — the same size the server
// stores, so no visible quality is lost) and sent in batches of 10, two batches at a time. A phone photo of 4-12 MB
// becomes ~0.5-1.5 MB, so 150 photos travel as ~100-200 MB in small requests instead of 1+ GB in one.

import { downscaleImage } from '../../../utils/downscaleImage';
import { AI_BUILDER_BATCH_PHOTOS, AI_BUILDER_MAX_PHOTO_MB, AI_BUILDER_MODEL_PHOTOS, uploadProjectPhotoBatch } from '../../../services/adminProjectsService';

const PARALLEL_BATCHES = 2;

export interface UploadedEventPhotos {
  /** Stored URLs in the admin's order (cover first); photos that could not be sent are left out. */
  urls: string[];
  /** Downscaled copies of the first photos, for the AI to look at. */
  samples: File[];
  /** Original names of photos skipped because they stayed over the size cap after downscaling. */
  skipped: string[];
}

// Only a network error or a 5xx is worth one more try; a 4xx (too big, wrong type, signed out) would fail again.
async function withOneRetry<T>(task: () => Promise<T>): Promise<T> {
  try {
    return await task();
  } catch (err: any) {
    const status: number | undefined = err?.response?.status;
    if (status !== undefined && status < 500) throw err;
    await new Promise((r) => setTimeout(r, 1500));
    return task();
  }
}

export async function uploadEventPhotos(files: File[], onProgress: (uploaded: number) => void): Promise<UploadedEventPhotos> {
  const batches: File[][] = [];
  for (let i = 0; i < files.length; i += AI_BUILDER_BATCH_PHOTOS) batches.push(files.slice(i, i + AI_BUILDER_BATCH_PHOTOS));

  const urlsPerBatch: string[][] = new Array(batches.length);
  const samples: (File | undefined)[] = new Array(Math.min(AI_BUILDER_MODEL_PHOTOS, files.length));
  const skipped: string[] = [];
  let uploaded = 0;
  let next = 0;
  // One failed batch stops the others: nothing more is uploaded (or reported as progress) for a run that already failed.
  let failed = false;

  const worker = async () => {
    while (!failed && next < batches.length) {
      const b = next++;
      const ready: File[] = [];
      for (const [j, original] of batches[b].entries()) {
        const small = await downscaleImage(original);
        if (small.size > AI_BUILDER_MAX_PHOTO_MB * 1024 * 1024) {
          skipped.push(original.name);
          continue;
        }
        ready.push(small);
        const index = b * AI_BUILDER_BATCH_PHOTOS + j;
        if (index < samples.length) samples[index] = small;
      }
      try {
        urlsPerBatch[b] = ready.length > 0 ? await withOneRetry(() => uploadProjectPhotoBatch(ready)) : [];
      } catch (err) {
        failed = true;
        throw err;
      }
      if (failed) return;
      uploaded += batches[b].length;
      onProgress(uploaded);
    }
  };
  await Promise.all(Array.from({ length: Math.min(PARALLEL_BATCHES, batches.length) }, worker));

  return { urls: urlsPerBatch.flat(), samples: samples.filter((f): f is File => !!f), skipped };
}
