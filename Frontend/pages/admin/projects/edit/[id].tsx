// Admin project editor (/admin/projects/edit/[id]), opened from the pencil on /admin/projects. Two columns: basic information
// on the left; cover, videos and the photo gallery on the right. Everything is saved together with "Save"
// (state + save: src/components/admin/projects/editor/useProjectEditor.ts; API: Backend routes/admin/adminProjects.ts PUT /:id).
import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { ArrowLeft, Check, Loader2, Save } from 'lucide-react';
import AdminGuard from '../../../../src/components/admin/AdminGuard';
import AdminLayout from '../../../../src/components/admin/AdminLayout';
import { useProjectEditor } from '../../../../src/components/admin/projects/editor/useProjectEditor';
import ProjectInfoCard from '../../../../src/components/admin/projects/editor/ProjectInfoCard';
import ProjectCoverCard from '../../../../src/components/admin/projects/editor/ProjectCoverCard';
import ProjectVideosCard from '../../../../src/components/admin/projects/editor/ProjectVideosCard';
import ProjectGalleryCard from '../../../../src/components/admin/projects/editor/ProjectGalleryCard';
import type { ProjectStatus } from '../../../../src/types/project';
import { at } from '../../../../src/i18n/admin';

// Own keys: the shared "Published" key has two Georgian forms in the admin dictionary (learning.ts / studioFormats.ts).
const STATUSES: { value: ProjectStatus; label: string; on: string }[] = [
  { value: 'PUBLISHED', label: 'Published on the site', on: 'bg-emerald-600 text-white' },
  { value: 'DRAFT', label: 'Draft (hidden)', on: 'bg-gray-700 text-white' },
];

function ProjectEditorPage() {
  const router = useRouter();
  const id = typeof router.query.id === 'string' ? router.query.id : null;
  const editor = useProjectEditor(id);
  const { form, saved, dirty, saving } = editor;

  const leave = () => {
    if (dirty && !window.confirm(at('Discard the unsaved changes?'))) return;
    router.push('/admin/projects');
  };

  if (editor.loadError) {
    return (
      <div className="max-w-xl bg-white border border-gray-200 rounded-2xl p-8 text-center">
        <p className="text-sm text-gray-600 mb-4">{editor.loadError}</p>
        <Link href="/admin/projects" className="text-sm font-semibold text-indigo-600 no-underline">{at('← Back to projects')}</Link>
      </div>
    );
  }
  if (!form || !saved) return <p className="text-sm text-gray-400 flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> {at('Loading…')}</p>;

  const saveButtons = (
    <>
      <button type="button" onClick={leave} disabled={saving} className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 cursor-pointer disabled:opacity-60">
        {at('Cancel')}
      </button>
      <button type="button" onClick={() => void editor.save()} disabled={saving || !dirty} className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 border-none cursor-pointer disabled:opacity-60 disabled:cursor-default">
        {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} {at('Save')}
      </button>
    </>
  );

  return (
    <>
      <Head>
        <title>{`${saved.title} | ${at('Projects | Admin')}`}</title>
      </Head>
      <div className="max-w-7xl">
        <button type="button" onClick={leave} className="inline-flex items-center gap-1.5 text-sm text-gray-500 hover:text-indigo-600 bg-transparent border-none cursor-pointer p-0 mb-4">
          <ArrowLeft className="w-4 h-4" /> {at('Back to projects')}
        </button>

        <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
          <div className="min-w-0">
            <p className="text-xs font-semibold uppercase tracking-wide text-gray-400">{at('Editing project:')}</p>
            <div className="flex flex-wrap items-center gap-3 mt-1">
              <h1 className="text-2xl font-semibold text-gray-900 break-words">{form.title || saved.title}</h1>
              <div role="radiogroup" aria-label={at('Status')} className="inline-flex rounded-full border border-gray-200 bg-gray-50 p-0.5">
                {STATUSES.map((s) => (
                  <button
                    key={s.value}
                    type="button"
                    role="radio"
                    aria-checked={form.status === s.value}
                    onClick={() => editor.update('status', s.value)}
                    className={`rounded-full px-3 py-1 text-[11px] font-bold uppercase tracking-wide border-none cursor-pointer ${form.status === s.value ? s.on : 'bg-transparent text-gray-500 hover:text-gray-800'}`}
                  >
                    {at(s.label)}
                  </button>
                ))}
              </div>
              {dirty && <span className="text-xs font-medium text-amber-600">{at('Unsaved changes')}</span>}
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">{saveButtons}</div>
        </div>

        {editor.error && <div role="alert" className="mb-4 rounded-lg bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700">{editor.error}</div>}
        {editor.notice && !dirty && (
          <div role="status" className="mb-4 rounded-lg bg-emerald-50 border border-emerald-200 px-4 py-3 text-sm text-emerald-700 flex items-center gap-2">
            <Check className="w-4 h-4" /> {editor.notice}
            {saved.status === 'PUBLISHED' && <Link href="/projects" target="_blank" className="ml-auto font-semibold text-emerald-700">{at('View on the site')}</Link>}
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-5">
            <ProjectInfoCard form={form} update={editor.update} />
          </div>
          <div className="lg:col-span-7 space-y-5">
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 items-start">
              <ProjectCoverCard form={form} gallery={editor.gallery} />
              <ProjectVideosCard videos={form.videos} onChange={(videos) => editor.update('videos', videos)} />
            </div>
            <ProjectGalleryCard form={form} gallery={editor.gallery} photoRoom={editor.photoRoom} />
          </div>
        </div>

        {/* Always in reach on a long page: the same Save / Cancel as at the top. Buttons on the left: the site's floating chat
            button sits in the bottom-right corner. */}
        <div className="sticky bottom-0 z-30 mt-6 rounded-xl border border-gray-200 bg-white/95 backdrop-blur px-4 py-3 shadow-sm">
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => void editor.save()} disabled={saving || !dirty} className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-5 py-2 text-sm font-semibold text-white hover:bg-indigo-700 border-none cursor-pointer disabled:opacity-60 disabled:cursor-default">
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} {at('Save - save the changes')}
            </button>
            <button type="button" onClick={leave} disabled={saving} className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 cursor-pointer disabled:opacity-60">
              {at('Cancel')}
            </button>
            {dirty && <span className="text-xs text-amber-600">{at('Unsaved changes')}</span>}
          </div>
        </div>
      </div>
    </>
  );
}

export default function AdminProjectEditPage() {
  return (
    <AdminGuard requiredTiers={['SUPER_ADMIN', 'MANAGER']}>
      <AdminLayout>
        <ProjectEditorPage />
      </AdminLayout>
    </AdminGuard>
  );
}
