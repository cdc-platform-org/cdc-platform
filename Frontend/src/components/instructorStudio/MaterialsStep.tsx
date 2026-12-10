// Instructor Studio: the trainer's private material for one course. Upload needs a confirmation of rights; sharing it
// with other courses' assistants is a separate box, off by default, that can be switched off again at any time.
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import { useTranslation } from 'next-i18next';
import { FileText, Loader2, Lock, Trash2 } from 'lucide-react';
import {
  addCourseMaterialLink,
  CourseMaterialList,
  deleteCourseMaterial,
  getCourseMaterials,
  setCourseMaterialSharing,
  uploadCourseMaterial,
} from '../../services/instructorMaterialService';

const CARD = 'rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4';
const FIELD = 'rounded-lg border border-slate-300 dark:border-slate-700 dark:bg-slate-800 px-3 py-2 text-sm disabled:opacity-60';

// ownerOnly: shown to an owner without the trainer role - nothing to add, and silent for anyone who owns nothing here.
export default function MaterialsStep({ courseId, ownerOnly = false }: { courseId: string; ownerOnly?: boolean }) {
  const { t } = useTranslation('teacherToolkit');
  const locale = useRouter().locale ?? 'ka';
  const [data, setData] = useState<CourseMaterialList | null>(null);
  const [rights, setRights] = useState(false);
  const [share, setShare] = useState(false);
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(
    () => getCourseMaterials(courseId, locale).then(setData).catch(() => setError(t('loadError'))),
    [courseId, locale, t]
  );
  useEffect(() => {
    load();
  }, [load]);

  // The text of a document is read in the background: refresh until none is still processing.
  const processing = data?.documents.some((d) => d.status === 'PROCESSING');
  useEffect(() => {
    if (!processing) return;
    const timer = setInterval(load, 3000);
    return () => clearInterval(timer);
  }, [processing, load]);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await action();
      await load();
    } catch (err) {
      setError((err as { response?: { data?: { message?: string } } }).response?.data?.message ?? t('actionError'));
    } finally {
      setBusy(false);
    }
  };

  if (!data) return error && !ownerOnly ? <p className="text-xs text-red-500">{error}</p> : null;
  if (ownerOnly && data.documents.length === 0) return null;
  const disabled = !rights || busy;

  return (
    <section className={CARD} aria-labelledby="materials-title">
      <div>
        <h2 id="materials-title" className="text-sm font-bold flex items-center gap-2">
          <Lock className="h-4 w-4" aria-hidden="true" />
          {t('title')}
        </h2>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{t('subtitle')}</p>
        <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">{data.terms.notice}</p>
      </div>

      {!ownerOnly && (
      <>
      <label className="flex items-start gap-2 text-xs">
        <input type="checkbox" checked={rights} onChange={(e) => setRights(e.target.checked)} className="mt-0.5" />
        <span>{data.terms.rights}</span>
      </label>
      <label className="flex items-start gap-2 text-xs">
        <input type="checkbox" checked={share} onChange={(e) => setShare(e.target.checked)} className="mt-0.5" />
        <span>
          <span className="font-semibold">{t('optional')}</span> {data.terms.share}
        </span>
      </label>

      <div className="flex flex-wrap items-center gap-2">
        <label className={`inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white ${disabled ? 'opacity-40' : 'cursor-pointer'}`}>
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <FileText className="h-3.5 w-3.5" aria-hidden="true" />}
          {t('upload')}
          <input
            type="file"
            className="sr-only"
            disabled={disabled}
            accept={data.extensions.map((e) => `.${e}`).join(',')}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) run(() => uploadCourseMaterial(courseId, file, { share, locale }));
            }}
          />
        </label>
        <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder={t('linkPlaceholder')} aria-label={t('linkPlaceholder')} className={`${FIELD} flex-1 min-w-[180px]`} />
        <button
          type="button"
          disabled={disabled || !url.trim()}
          onClick={() => run(async () => { await addCourseMaterialLink(courseId, url.trim(), { share, locale }); setUrl(''); })}
          className={`${FIELD} font-semibold cursor-pointer`}
        >
          {t('addLink')}
        </button>
      </div>
      {!rights && <p className="text-[11px] text-slate-400">{t('confirmFirst')}</p>}
      </>
      )}
      {error && <p role="alert" className="text-xs text-red-500">{error}</p>}

      {data.documents.length === 0 ? (
        <p className="text-xs text-slate-400">{t('empty')}</p>
      ) : (
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {data.documents.map((doc) => (
            <li key={doc.id} className="flex flex-wrap items-center gap-3 py-2.5 text-xs">
              <span className="flex-1 min-w-[160px] break-all">{doc.filename}</span>
              <span className={doc.status === 'FAILED' ? 'text-red-500' : 'text-slate-400'} title={doc.error ?? undefined}>
                {t(`status.${doc.status}`)}
              </span>
              <label className="inline-flex items-center gap-1.5">
                <input type="checkbox" checked={doc.shared} disabled={busy || (ownerOnly && !doc.shared)} onChange={(e) => run(() => setCourseMaterialSharing(courseId, doc.id, e.target.checked, locale))} />
                {t('sharedLabel')}
              </label>
              <button
                type="button"
                disabled={busy}
                aria-label={t('delete')}
                title={t('delete')}
                onClick={() => window.confirm(t('deleteConfirm', { name: doc.filename })) && run(() => deleteCourseMaterial(courseId, doc.id))}
                className="border-none bg-transparent p-1 text-red-500 cursor-pointer disabled:opacity-40"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
