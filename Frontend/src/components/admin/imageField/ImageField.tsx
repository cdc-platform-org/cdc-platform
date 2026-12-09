/**
 * Admin image field: upload / paste a link / remove, with the exact size to prepare and live previews in the
 * same proportions (object-cover) as the public cards. Specs per place are in imageSpecs.ts.
 */
import { ChangeEvent, useEffect, useState } from 'react';
import { isImageTooLarge, IMAGE_SIZE_ERROR } from '../../../utils/imageUpload';
import { L, type ImageSpec } from './imageSpecs';

interface Props {
  label: string;
  spec: ImageSpec;
  value: string;
  onChange: (url: string) => void;
  /** Stores the file and returns its URL. Omit when the record does not exist yet (link only). */
  onUpload?: (file: File) => Promise<string>;
  /** Turns a stored value into the address the public page loads it from. */
  resolveSrc?: (url: string) => string;
}

export default function ImageField({ label, spec, value, onChange, onUpload, resolveSrc = (u) => u }: Props) {
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [broken, setBroken] = useState(false);
  const url = value.trim();
  useEffect(() => setBroken(false), [url]);

  const handleFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const file = input.files?.[0];
    if (!file || !onUpload) return;
    setError(null);
    if (isImageTooLarge(file)) {
      setError(IMAGE_SIZE_ERROR.ka);
      input.value = '';
      return;
    }
    setUploading(true);
    try {
      onChange(await onUpload(file));
    } catch (err: any) {
      setError(err?.response?.data?.message ?? L('სურათის ატვირთვა ვერ მოხერხდა.', 'Upload failed. Please try again.'));
    } finally {
      setUploading(false);
      input.value = '';
    }
  };

  return (
    <div className="space-y-2">
      <p className="text-sm font-medium text-gray-700">{label}</p>
      <ul className="space-y-0.5 text-xs text-gray-500">
        <li><b className="text-gray-700">{spec.size}</b> · JPG, PNG, WebP — {L('მაქს. 10 MB', 'max 10 MB')}</li>
        <li>{spec.safeZone}</li>
      </ul>
      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          type="text"
          inputMode="url"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="https://…"
          aria-label={`${label}: ${L('სურათის ბმული', 'Image link (URL)')}`}
          className="w-full min-w-0 flex-1 rounded-lg border border-gray-300 px-3.5 py-2 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
        />
        {onUpload && (
          <label className="inline-flex shrink-0 cursor-pointer items-center justify-center rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-sm font-medium text-indigo-600 hover:bg-indigo-100">
            {uploading ? L('იტვირთება…', 'Uploading…') : L('ფაილის ატვირთვა', 'Upload file')}
            <input type="file" accept="image/jpeg,image/png,image/webp" onChange={handleFile} disabled={uploading} className="hidden" />
          </label>
        )}
      </div>
      {error && <p role="alert" className="text-xs text-red-600">{error}</p>}
      {url && (
        <>
          <button type="button" onClick={() => onChange('')} className="cursor-pointer border-none bg-transparent p-0 text-xs font-medium text-rose-600 hover:underline">
            {L('სურათის წაშლა', 'Remove image')}
          </button>
          {broken ? (
            <p role="alert" className="text-xs text-red-600">{L('ამ ბმულიდან სურათი არ იტვირთება.', 'No image loads from this link.')}</p>
          ) : (
            <div className="flex flex-wrap gap-3">
              {spec.previews.map((preview) => (
                <figure key={preview.label} className="m-0 w-60 max-w-full">
                  <div data-testid="image-preview" className={`relative w-full overflow-hidden rounded-lg border border-gray-200 bg-slate-100 ${preview.aspectClass}`}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={resolveSrc(url)} alt="" onError={() => setBroken(true)} className="h-full w-full object-cover" />
                    {preview.courseCardOverlay && <CourseCardOverlay />}
                  </div>
                  <figcaption className="mt-1 text-[11px] text-gray-500">{preview.label}</figcaption>
                </figure>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

// Where CourseCard.tsx draws on top of the picture: badges top-left, bookmark top-right, category and language along the bottom.
function CourseCardOverlay() {
  return (
    <div aria-hidden="true">
      <span className="absolute left-2 top-2 rounded bg-amber-400 px-1.5 py-0.5 text-[8px] font-extrabold text-amber-950">{L('ბეჯი', 'Badge')}</span>
      <span className="absolute right-2 top-2 h-5 w-5 rounded-full bg-white shadow" />
      <div className="absolute inset-x-0 bottom-0 flex justify-between bg-gradient-to-t from-black/75 to-transparent px-2 pb-1 pt-5 text-[9px] text-white">
        <span>{L('კატეგორია', 'Category')}</span>
        <span>{L('ენა', 'Language')}</span>
      </div>
    </div>
  );
}
