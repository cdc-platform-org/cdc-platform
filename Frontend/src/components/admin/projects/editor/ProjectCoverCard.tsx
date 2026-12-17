// Cover photo of the admin project editor: preview, "change" (upload a new photo or pick one from the gallery) and "delete"
// (the first gallery photo takes its place: a project always has a cover). The cover rules are in useProjectEditor.ts.
import { useRef, useState } from 'react';
import { ImagePlus, Images, Trash2, Upload, Loader2 } from 'lucide-react';
import { projectPhotoThumb, fallbackToFull } from '../../../../utils/projectPhotoThumb';
import { at, atf } from '../../../../i18n/admin';
import type { ProjectEditor, ProjectForm } from './useProjectEditor';
import { PHOTO_ACCEPT, usePhotoUpload } from './usePhotoUpload';

const buttonClass = 'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold border-none cursor-pointer disabled:opacity-60 disabled:cursor-default';

export default function ProjectCoverCard({ form, gallery }: { form: ProjectForm; gallery: ProjectEditor['gallery'] }) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [menu, setMenu] = useState(false);
  const [picking, setPicking] = useState(false);
  const { upload, progress, problem } = usePhotoUpload();

  const onFile = async (files: FileList | null) => {
    setMenu(false);
    const [url] = await upload(Array.from(files ?? []).slice(0, 1), 1);
    if (url) gallery.replaceCover(url);
    if (fileInput.current) fileInput.current.value = '';
  };

  return (
    <section className="bg-white border border-gray-200 rounded-2xl p-5 flex flex-col">
      <h2 className="text-sm font-bold text-gray-900 mb-3">{at('Cover photo')}</h2>
      <div className="relative aspect-video rounded-xl overflow-hidden bg-gray-100 border border-gray-200">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={form.coverImage} alt="" className="w-full h-full object-cover" />
        {progress && (
          <div className="absolute inset-0 bg-black/50 flex items-center justify-center text-white text-xs gap-2">
            <Loader2 className="w-4 h-4 animate-spin" /> {at('Uploading…')}
          </div>
        )}
        <div className="absolute inset-x-0 bottom-0 p-2 flex flex-wrap gap-2 bg-gradient-to-t from-black/70 to-transparent">
          <div className="relative">
            <button type="button" disabled={!!progress} onClick={() => setMenu(!menu)} className={`${buttonClass} bg-white text-gray-900 hover:bg-gray-100`}>
              <ImagePlus className="w-3.5 h-3.5" /> {at('Change cover photo')}
            </button>
            {menu && (
              <div className="absolute bottom-full left-0 mb-1 w-56 rounded-lg bg-white shadow-lg border border-gray-200 py-1 z-10">
                <button type="button" onClick={() => fileInput.current?.click()} className="w-full flex items-center gap-2 px-3 py-2 text-xs text-gray-700 hover:bg-gray-50 bg-transparent border-none cursor-pointer text-left">
                  <Upload className="w-3.5 h-3.5" /> {at('Upload a new photo')}
                </button>
                <button
                  type="button"
                  disabled={!form.galleryImages.length}
                  onClick={() => { setMenu(false); setPicking(true); }}
                  className="w-full flex items-center gap-2 px-3 py-2 text-xs text-gray-700 hover:bg-gray-50 bg-transparent border-none cursor-pointer text-left disabled:opacity-50"
                >
                  <Images className="w-3.5 h-3.5" /> {at('Choose from the gallery')}
                </button>
              </div>
            )}
          </div>
          <button
            type="button"
            disabled={!form.galleryImages.length || !!progress}
            title={form.galleryImages.length ? at('The first gallery photo becomes the cover.') : at('A project needs a cover: add gallery photos first.')}
            onClick={gallery.removeCover}
            className={`${buttonClass} bg-red-600 text-white hover:bg-red-700`}
          >
            <Trash2 className="w-3.5 h-3.5" /> {at('Delete')}
          </button>
        </div>
      </div>
      <input ref={fileInput} type="file" accept={PHOTO_ACCEPT} className="hidden" onChange={(e) => onFile(e.target.files)} />
      <p className="text-[11px] text-gray-400 mt-2">{at('Recommended: 1600×900 px (16:9) or larger, JPG, PNG or WebP. The previous cover stays in the gallery.')}</p>
      {problem && <p className="text-xs text-red-600 mt-1">{problem}</p>}

      {picking && (
        <div className="mt-3 rounded-xl border border-indigo-200 bg-indigo-50/40 p-2">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-gray-700">{atf('Pick the new cover ({0} photos)', form.galleryImages.length)}</span>
            <button type="button" onClick={() => setPicking(false)} className="text-xs text-gray-500 bg-transparent border-none cursor-pointer">{at('Close')}</button>
          </div>
          <div className="grid grid-cols-5 gap-1.5 max-h-56 overflow-y-auto">
            {form.galleryImages.map((url) => (
              <button key={url} type="button" onClick={() => { gallery.makeCover(url); setPicking(false); }} className="aspect-square rounded-md overflow-hidden border-2 border-transparent hover:border-indigo-500 p-0 cursor-pointer bg-gray-100">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={projectPhotoThumb(url)} onError={fallbackToFull(url)} alt="" loading="lazy" className="w-full h-full object-cover" />
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
