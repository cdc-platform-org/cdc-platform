// Photo uploads of the admin project editor (cover and gallery). Same pipeline as the AI Project Builder
// (../uploadEventPhotos.ts): downscaled in the browser, stored in batches with a small preview copy, URLs back in order.
// The URLs only enter the project when the admin saves (useProjectEditor.ts).
import { useState } from 'react';
import { uploadEventPhotos } from '../uploadEventPhotos';
import { MAX_ORIGINAL_MB, PHOTO_ACCEPT } from '../useEventPhotoPicker';
import { at, atf } from '../../../../i18n/admin';
import { apiErrorText } from './useProjectEditor';

export { PHOTO_ACCEPT };
const ACCEPTED = new Set(PHOTO_ACCEPT.split(',').concat('image/jpg'));

export function usePhotoUpload() {
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  /** Uploads up to `room` photos; returns their URLs ([] when nothing could be stored). */
  const upload = async (picked: File[], room: number): Promise<string[]> => {
    setProblem(null);
    const usable = picked.filter((f) => ACCEPTED.has(f.type.toLowerCase()) && f.size <= MAX_ORIGINAL_MB * 1024 * 1024);
    const refused = picked.length - usable.length;
    const files = usable.slice(0, Math.max(0, room));
    const notes: string[] = [];
    if (refused) notes.push(atf('{0} file(s) skipped: only JPG, PNG, WebP or HEIC photos up to {1} MB.', refused, MAX_ORIGINAL_MB));
    if (usable.length > files.length) notes.push(atf('{0} photo(s) skipped: the project is full (150 photos).', usable.length - files.length));
    if (!files.length) {
      setProblem(notes.join(' ') || null);
      return [];
    }
    setProgress({ done: 0, total: files.length });
    try {
      const { urls, skipped } = await uploadEventPhotos(files, (done) => setProgress({ done, total: files.length }));
      if (skipped.length) notes.push(atf('{0} photo(s) stayed too large after resizing and were skipped.', skipped.length));
      setProblem(notes.join(' ') || null);
      return urls;
    } catch (err) {
      setProblem(apiErrorText(err, at('The upload failed. Please try again.')));
      return [];
    } finally {
      setProgress(null);
    }
  };

  return { upload, progress, problem, busy: progress !== null };
}
