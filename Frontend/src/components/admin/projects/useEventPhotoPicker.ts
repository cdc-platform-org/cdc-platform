// Photo selection state of the admin AI Project Builder (pages/admin/projects/ai-builder.tsx): up to 150 photos, each
// with a small preview made in the background. A grid of 150 full phone photos would make the browser decode
// ~1.8 gigapixels; the ~240 px previews keep the page light. Upload itself lives in ./uploadEventPhotos.ts.

import { useCallback, useEffect, useRef, useState } from 'react';
import { downscaleImage } from '../../../utils/downscaleImage';
import { AI_BUILDER_MAX_GALLERY } from '../../../services/adminProjectsService';

/** Originals above this are refused at selection; below it the browser shrinks them under the server's 10 MB cap. */
export const MAX_ORIGINAL_MB = 40;
const PREVIEW_SIDE_PX = 240;
/** Same list as the server's upload filter (PROJECT_PHOTO_MIME_TYPES): one GIF/SVG would make its whole batch fail. */
export const PHOTO_ACCEPT = 'image/jpeg,image/png,image/webp,image/heic,image/heif';
const ACCEPTED = new Set(PHOTO_ACCEPT.split(',').concat('image/jpg'));

export interface PickedPhoto {
  id: string;
  file: File;
  preview: string | null;
}

let seq = 0;

export function useEventPhotoPicker() {
  const [photos, setPhotos] = useState<PickedPhoto[]>([]);
  const previews = useRef(new Map<string, string>());
  const queue = useRef<PickedPhoto[]>([]);
  const running = useRef(false);
  const unmounted = useRef(false);

  // One preview at a time: decoding many 12 MP photos in parallel would stall the tab.
  const drain = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    try {
      while (queue.current.length > 0 && !unmounted.current) {
        const item = queue.current.shift()!;
        let url: string;
        try {
          url = URL.createObjectURL(await downscaleImage(item.file, PREVIEW_SIDE_PX));
        } catch {
          continue; // no preview for this one; the tile stays grey, the photo is still uploaded
        }
        if (unmounted.current) {
          URL.revokeObjectURL(url);
          break;
        }
        previews.current.set(item.id, url);
        setPhotos((prev) => {
          if (!prev.some((p) => p.id === item.id)) {
            URL.revokeObjectURL(url); // removed while its preview was being made
            previews.current.delete(item.id);
            return prev;
          }
          return prev.map((p) => (p.id === item.id ? { ...p, preview: url } : p));
        });
      }
    } finally {
      running.current = false;
    }
  }, []);

  useEffect(() => {
    const map = previews.current;
    unmounted.current = false;
    return () => {
      unmounted.current = true;
      queue.current = [];
      map.forEach((url) => URL.revokeObjectURL(url));
    };
  }, []);

  /** Adds picked files; returns a Georgian note about the ones left out, or null. */
  const add = useCallback(
    (picked: File[], currentCount: number): string | null => {
      const wrongType = picked.filter((f) => !ACCEPTED.has(f.type.toLowerCase()));
      const photosOnly = picked.filter((f) => ACCEPTED.has(f.type.toLowerCase()));
      const tooBig = photosOnly.filter((f) => f.size > MAX_ORIGINAL_MB * 1024 * 1024);
      const fitting = photosOnly.filter((f) => f.size <= MAX_ORIGINAL_MB * 1024 * 1024);
      const room = Math.max(AI_BUILDER_MAX_GALLERY - currentCount, 0);
      const accepted = fitting.slice(0, room).map((file) => ({ id: `p${++seq}`, file, preview: null }));
      const dropped = fitting.length - accepted.length;
      if (accepted.length > 0) {
        setPhotos((prev) => [...prev, ...accepted]);
        queue.current.push(...accepted);
        void drain();
      }
      const reasons = [
        wrongType.length > 0 ? `${wrongType.length} ფაილი არ არის JPG/PNG/WebP/HEIC ფოტო` : '',
        tooBig.length > 0 ? `${tooBig.length} ფოტო ${MAX_ORIGINAL_MB} MB-ზე დიდია` : '',
        dropped > 0 ? `ერთ პროექტში მაქსიმუმ ${AI_BUILDER_MAX_GALLERY} ფოტოა შესაძლებელი` : '',
      ].filter(Boolean);
      return reasons.length > 0 ? `ზოგი ფოტო არ დაემატა: ${reasons.join('; ')}.` : null;
    },
    [drain]
  );

  const remove = useCallback((id: string) => {
    queue.current = queue.current.filter((p) => p.id !== id);
    const url = previews.current.get(id);
    if (url) {
      URL.revokeObjectURL(url);
      previews.current.delete(id);
    }
    setPhotos((prev) => prev.filter((p) => p.id !== id));
  }, []);

  return { photos, add, remove };
}
