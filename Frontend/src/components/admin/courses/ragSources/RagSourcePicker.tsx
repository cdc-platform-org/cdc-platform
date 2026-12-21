/**
 * Multi-select of knowledge sources for course generation: folders (with sub-folders, server side), single documents and
 * glossary sets. Only VERIFIED material is listed (published + public, Backend services/courseRagGeneration/sources.ts);
 * drafts, trash and internal items are only counted. A document inside a picked folder shows as included by its folder.
 * State lives in useRagCourseGeneration.ts; this file only renders it.
 */
import { useMemo, useState } from 'react';
import { at, atf, useAdminLangValue } from '../../../../i18n/admin';
import type { RagDocument, RagSourceList } from '../../../../services/courseRagService';
import { scriptLabel } from './ragCopy';

const chipClass = (on: boolean) =>
  `inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium focus-within:ring-2 focus-within:ring-indigo-400 ${
    on ? 'border-indigo-600 bg-indigo-50 text-indigo-800 dark:border-indigo-400 dark:bg-indigo-950/50 dark:text-indigo-200' : 'border-slate-300 text-slate-700 dark:border-slate-600 dark:text-slate-300'
  }`;

function DocumentList({ title, docs, docKeys, folderIds, onToggle, empty }: {
  title: string;
  docs: RagDocument[];
  docKeys: string[];
  folderIds: string[];
  onToggle: (key: string) => void;
  empty: string;
}) {
  return (
    <fieldset className="min-w-0">
      <legend className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{title} ({docs.length})</legend>
      {docs.length === 0 ? (
        <p className="text-[11px] text-slate-500 dark:text-slate-400">{empty}</p>
      ) : (
        <ul className="max-h-44 space-y-0.5 overflow-y-auto rounded-lg border border-slate-200 p-1.5 dark:border-slate-700">
          {docs.map((d) => {
            const viaFolder = Boolean(d.folderId && folderIds.includes(d.folderId));
            return (
              <li key={d.key}>
                <label className="flex cursor-pointer items-center gap-2 rounded px-1 py-0.5 text-xs text-slate-800 hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-slate-800">
                  <input type="checkbox" checked={viaFolder || docKeys.includes(d.key)} disabled={viaFolder} onChange={() => onToggle(d.key)} />
                  <span className="min-w-0 flex-1 truncate" title={d.title}>{d.title}</span>
                  {viaFolder && <span className="shrink-0 text-[10px] text-indigo-600 dark:text-indigo-300">{at('in folder')}</span>}
                  {scriptLabel(d.script) && <span className="shrink-0 rounded bg-slate-100 px-1 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">{scriptLabel(d.script)}</span>}
                </label>
              </li>
            );
          })}
        </ul>
      )}
    </fieldset>
  );
}

export function RagSourcePicker({ sources, folderIds, docKeys, onToggleFolder, onToggleDoc, disabled }: {
  sources: RagSourceList;
  folderIds: string[];
  docKeys: string[];
  onToggleFolder: (id: string) => void;
  onToggleDoc: (key: string) => void;
  disabled?: boolean;
}) {
  const lang = useAdminLangValue();
  const [query, setQuery] = useState('');
  const folders = sources.folders.filter((f) => f.verifiedCount > 0);
  const filtered = useMemo(() => {
    const q = query.trim().toLocaleLowerCase();
    return q ? sources.documents.filter((d) => d.title.toLocaleLowerCase().includes(q)) : sources.documents;
  }, [sources.documents, query]);

  return (
    <fieldset disabled={disabled} className="space-y-3 disabled:opacity-60">
      <div>
        <p className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">{at('Folders')}</p>
        {folders.length === 0 ? (
          <p className="text-[11px] text-slate-500 dark:text-slate-400">{at('No folder holds verified material yet.')}</p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {folders.map((f) => (
              <label key={f.id} className={chipClass(folderIds.includes(f.id))}>
                <input type="checkbox" className="sr-only" checked={folderIds.includes(f.id)} onChange={() => onToggleFolder(f.id)} />
                📁 {lang === 'ka' ? f.nameKa : f.nameEn} ({f.verifiedCount})
              </label>
            ))}
          </div>
        )}
      </div>

      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={at('Search documents and glossary sets…')}
        aria-label={at('Search documents and glossary sets…')}
        className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <DocumentList title={at('Documents')} docs={filtered.filter((d) => d.kind === 'document')} docKeys={docKeys} folderIds={folderIds} onToggle={onToggleDoc} empty={at('No verified documents.')} />
        <DocumentList title={at('Glossary sets')} docs={filtered.filter((d) => d.kind === 'glossary')} docKeys={docKeys} folderIds={folderIds} onToggle={onToggleDoc} empty={at('No verified glossary sets.')} />
      </div>
      {sources.unverifiedCount > 0 && (
        <p className="text-[11px] text-slate-500 dark:text-slate-400">{atf('{0} draft, trash or internal item(s) are hidden: only verified material can be used.', sources.unverifiedCount)}</p>
      )}
    </fieldset>
  );
}
