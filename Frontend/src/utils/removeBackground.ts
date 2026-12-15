// Whitens the background of a portrait photo in the browser, before Photo to CNC DXF traces it (CncDxfStudio).
// Walls, furniture and people behind the subject would otherwise become contours in the 1-credit DXF; the AI portrait
// mode already draws on white. Runs MediaPipe's selfie segmenter (Apache-2.0) on the user's device: the photo is
// not sent anywhere for this step and the server gets no extra AI cost. The runtime (~15 MB WASM, ~3.5 MB compressed, cached by the
// browser after the first use) and the 0.25 MB model are loaded from public CDNs only when the switch is on.
// Only the largest person is kept, so a second face in the background is whitened too.

const VISION_VERSION = '1.3.0';
const VISION_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VISION_VERSION}/vision_bundle.mjs`;
const WASM_URL = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VISION_VERSION}/wasm`;
const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite';
/** Below this share of the picture the "person" is probably a misdetection: the photo is left as it is. */
const MIN_SUBJECT_SHARE = 0.03;

// The few parts of the tasks-vision API used here (loaded at runtime, so no package types).
interface MPMask { width: number; height: number; getAsFloat32Array(): Float32Array; close(): void }
interface MPResult { confidenceMasks?: MPMask[]; close(): void }
interface MPSegmenter { segment(image: HTMLCanvasElement): MPResult }
interface VisionModule {
  FilesetResolver: { forVisionTasks(path: string): Promise<unknown> };
  ImageSegmenter: { createFromOptions(fileset: unknown, options: Record<string, unknown>): Promise<MPSegmenter> };
}

let segmenterPromise: Promise<MPSegmenter> | null = null;

function loadSegmenter(): Promise<MPSegmenter> {
  if (!segmenterPromise) {
    segmenterPromise = (async () => {
      const vision = (await import(/* webpackIgnore: true */ VISION_URL)) as VisionModule;
      const fileset = await vision.FilesetResolver.forVisionTasks(WASM_URL);
      return vision.ImageSegmenter.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: MODEL_URL, delegate: 'CPU' },
        runningMode: 'IMAGE',
        outputConfidenceMasks: true,
        outputCategoryMask: false,
      });
    })();
    // A failed load (offline, blocked CDN) may be retried on the next photo.
    segmenterPromise.catch(() => { segmenterPromise = null; });
  }
  return segmenterPromise;
}

function loadImage(file: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('decode failed')); };
    img.src = url;
  });
}

/** Keeps only the largest 4-connected blob of `inside` (the main person); returns its pixel count. */
function keepLargestBlob(inside: Uint8Array, w: number, h: number): number {
  const label = new Int32Array(w * h);
  const queue = new Int32Array(w * h);
  let best = 0;
  let bestSize = 0;
  let next = 0;
  for (let start = 0; start < inside.length; start += 1) {
    if (!inside[start] || label[start]) continue;
    next += 1;
    let head = 0;
    let tail = 0;
    queue[tail++] = start;
    label[start] = next;
    while (head < tail) {
      const i = queue[head++];
      const x = i % w;
      const neighbours = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w];
      for (const j of neighbours) {
        if (j >= 0 && j < inside.length && inside[j] && !label[j]) { label[j] = next; queue[tail++] = j; }
      }
    }
    if (tail > bestSize) { bestSize = tail; best = next; }
  }
  for (let i = 0; i < inside.length; i += 1) inside[i] = label[i] === best ? 1 : 0;
  return bestSize;
}

export interface BackgroundResult { file: File; found: boolean }

/**
 * Returns the photo with everything except the main person painted white (soft edge from the model's confidence).
 * found=false: no clear person (a pet, an object) or the model could not load; the original file comes back.
 */
export async function whitenBackground(file: File): Promise<BackgroundResult> {
  if (typeof document === 'undefined') return { file, found: false };
  const [segmenter, img] = await Promise.all([loadSegmenter(), loadImage(file)]);
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth;
  canvas.height = img.naturalHeight;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return { file, found: false };
  ctx.drawImage(img, 0, 0);

  const result = segmenter.segment(canvas);
  const mask = result.confidenceMasks?.[0];
  if (!mask) { result.close(); return { file, found: false }; }
  const conf = mask.getAsFloat32Array().slice();
  const mw = mask.width;
  const mh = mask.height;
  result.close();

  const inside = new Uint8Array(mw * mh);
  for (let i = 0; i < conf.length; i += 1) inside[i] = conf[i] > 0.5 ? 1 : 0;
  const size = keepLargestBlob(inside, mw, mh);
  if (size < conf.length * MIN_SUBJECT_SHARE) return { file, found: false };

  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const { data } = pixels;
  const sx = mw / canvas.width;
  const sy = mh / canvas.height;
  for (let y = 0; y < canvas.height; y += 1) {
    const my = Math.min(mh - 1, Math.floor(y * sy));
    for (let x = 0; x < canvas.width; x += 1) {
      const m = my * mw + Math.min(mw - 1, Math.floor(x * sx));
      // Everything outside the kept person goes white; inside, low confidence near the edge fades softly.
      const keep = inside[m] ? Math.min(1, conf[m] * 1.4) : 0;
      const p = (y * canvas.width + x) * 4;
      data[p] = data[p] * keep + 255 * (1 - keep);
      data[p + 1] = data[p + 1] * keep + 255 * (1 - keep);
      data[p + 2] = data[p + 2] * keep + 255 * (1 - keep);
    }
  }
  ctx.putImageData(pixels, 0, 0);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92));
  if (!blob) return { file, found: false };
  const name = file.name.replace(/\.[^.]+$/, '') || 'photo';
  return { file: new File([blob], `${name}-white.jpg`, { type: 'image/jpeg', lastModified: Date.now() }), found: true };
}
