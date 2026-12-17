// Photo gallery of the admin project editor: every photo with delete, "make cover" and move left/right, plus a tile that
// uploads many photos at once (usePhotoUpload.ts). Tiles show the stored ~400 px preview copies (utils/projectPhotoThumb.ts),
// so a 150-photo event stays light. Removing a photo only takes it out of the project; the stored file is kept.
import { useRef } from 'react';
import { ChevronLeft, ChevronRight, Loader2, Plus, Star, Trash2 } from 'lucide-react';
import { projectPhotoThumb, fallbackToFull } from '../../../../utils/projectPhotoThumb';
import { at, atf } from '../../../../i18n/admin';
import type { ProjectEditor, ProjectForm } from './useProjectEditor';
import { PHOTO_ACCEPT, usePhotoUpload } from './usePhotoUpload';

const tileButton = 'p-1 rounded-md bg-black/60 text-white hover:bg-black/80 border-none cursor-pointer disabled:opacity-40 disabled:cursor-default';

export default function ProjectGalleryCard({ form, gallery, photoRoom }: { form: ProjectForm; gallery: ProjectEditor['gallery']; photoRoom: number }) {
  const fileInput = useRef<HTMLInputElement>(null);
  const { upload, progress, problem } = usePhotoUpload();
  const photos = form.galleryImages;

  const onFiles = async (files: FileList | null) => {
    const urls = await upload(Array.from(files ?? []), photoRoom);
    if (urls.length) gallery.add(urls);
    if (fileInput.current) fileInput.current.value = '';
  };

  return (
    <section className="bg-white border border-gray-200 rounded-2xl p-5">
      <div className="flex items-baseline justify-between mb-3">
        <h2 className="text-sm font-bold text-gray-900">{at('Photo gallery')}</h2>
        <span className="text-xs text-gray-400">{atf('{0} photos + cover', photos.length)}</span>
      </div>
      <div className="grid grid-cols-3 sm:grid-cols-4 xl:grid-cols-6 gap-2">
        {photos.map((url, i) => (
          <div key={url} className="group relative aspect-square rounded-lg overflow-hidden border border-gray-200 bg-gray-100">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={projectPhotoThumb(url)} onError={fallbackToFull(url)} alt="" loading="lazy" decoding="async" className="w-full h-full object-cover" />
            <button
              type="button"
              onClick={() => gallery.remove(url)}
              title={at('Remove from the gallery')}
              aria-label={at('Remove from the gallery')}
              className="absolute top-1 right-1 p-1.5 rounded-md bg-red-600 text-white hover:bg-red-700 border-none cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
            <div className="absolute inset-x-1 bottom-1 flex justify-between opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 transition-opacity">
              <button type="button" disabled={i === 0} onClick={() => gallery.move(url, -1)} title={at('Move left')} aria-label={at('Move left')} className={tileButton}>
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <button type="button" onClick={() => gallery.makeCover(url)} title={at('Make this the cover')} aria-label={at('Make this the cover')} className={tileButton}>
                <Star className="w-3.5 h-3.5" />
              </button>
              <button type="button" disabled={i === photos.length - 1} onClick={() => gallery.move(url, 1)} title={at('Move right')} aria-label={at('Move right')} className={tileButton}>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        ))}
        <button
          type="button"
          disabled={!!progress || photoRoom === 0}
          onClick={() => fileInput.current?.click()}
          className="aspect-square rounded-lg border-2 border-dashed border-gray-300 bg-gray-50 hover:border-indigo-400 hover:bg-indigo-50 flex flex-col items-center justify-center gap-1 text-xs font-semibold text-gray-600 cursor-pointer disabled:opacity-60 disabled:cursor-default"
        >
          {progress ? (
            <><Loader2 className="w-5 h-5 animate-spin text-indigo-500" /> {progress.done} / {progress.total}</>
          ) : (
            <><Plus className="w-5 h-5" /> {photoRoom === 0 ? at('Gallery is full') : at('Add photos')}</>
          )}
        </button>
      </div>
      <input ref={fileInput} type="file" multiple accept={PHOTO_ACCEPT} className="hidden" onChange={(e) => onFiles(e.target.files)} />
      {problem && <p className="text-xs text-red-600 mt-2">{problem}</p>}
      <p className="text-[11px] text-gray-400 mt-2">{at('You can pick many photos at once; they are resized in the browser before upload. Changes are kept only after Save.')}</p>
    </section>
  );
}
