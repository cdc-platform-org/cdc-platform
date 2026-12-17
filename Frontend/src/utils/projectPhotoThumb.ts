// Small preview copy of a project photo. The AI Project Builder stores every gallery photo as `<name>.webp` plus a
// ~400 px `<name>-thumb.webp` next to it (Backend services/content/projectAiPhotos.ts, storeProjectPhoto) — the name
// is the contract, there is no database field. Thumbnail strips and admin grids load the preview; the big viewer loads
// the full photo. Older photos have no preview: pass `fallbackToFull` as the <img> onError so they show the original.

const STORED_PROJECT_PHOTO = /\/projects\/project-[^/]+\.webp$/;

export function projectPhotoThumb(url: string): string {
  if (!STORED_PROJECT_PHOTO.test(url) || url.endsWith('-thumb.webp')) return url;
  return url.replace(/\.webp$/, '-thumb.webp');
}

/** onError handler for an <img> showing projectPhotoThumb(url): swaps in the full photo once. */
export function fallbackToFull(fullUrl: string) {
  return (e: { currentTarget: HTMLImageElement }) => {
    const img = e.currentTarget;
    if (img.dataset.fellBack) return;
    img.dataset.fellBack = '1';
    img.src = fullUrl;
  };
}
