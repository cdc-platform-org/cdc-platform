// Book Studio "Projects" tab: create a project (language selector first) and manage the list.
// Plan §9A.1: EN = Amazon KDP + Etsy, KA = cdc.org.ge + Etsy with a visible "KDP does not support Georgian" note.
import { useState } from 'react';
import { createProject, setProjectStatus, StudioLanguage, StudioOverview, StudioProject, PaperType, TrimPreset } from '../../services/bookStudioService';
import type { StudioCopy } from './copy';

const TRIMS: TrimPreset[] = ['6x9', '5.5x8.5', '8.5x8.5', '8.5x11'];
const PAPERS: PaperType[] = ['white', 'cream', 'premiumColor'];

interface Props {
  copy: StudioCopy;
  overview: StudioOverview;
  onChanged: () => Promise<void>;
}

export default function ProjectsTab({ copy, overview, onChanged }: Props) {
  const [title, setTitle] = useState('');
  const [genre, setGenre] = useState('');
  const [language, setLanguage] = useState<StudioLanguage>('EN');
  const [trim, setTrim] = useState<TrimPreset>('6x9');
  const [paper, setPaper] = useState<PaperType>('white');
  const [bleed, setBleed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const cap = language === 'KA' ? overview.settings.projectCapKaUsd : overview.settings.projectCapEnUsd;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await createProject({ title, genre, language, trimPreset: trim, paperType: paper, bleed, modules: ['book-engine'] });
      setTitle('');
      setGenre('');
      await onChanged();
    } catch {
      setError(copy.saveFailed);
    } finally {
      setBusy(false);
    }
  }

  async function changeStatus(project: StudioProject, status: StudioProject['status']) {
    await setProjectStatus(project.id, status);
    await onChanged();
  }

  const input = 'w-full rounded-lg border border-gray-300 px-3 py-2 text-sm';
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
      <form onSubmit={submit} className="space-y-4 rounded-xl border border-gray-200 bg-white p-4">
        <h2 className="text-lg font-semibold text-gray-900">{copy.create.heading}</h2>
        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold text-gray-700">{copy.create.language}</legend>
          <div className="flex gap-2" role="radiogroup" aria-label={copy.create.language}>
            {(['EN', 'KA'] as StudioLanguage[]).map((l) => (
              <label key={l} className={`flex-1 cursor-pointer rounded-lg border px-3 py-2 text-sm font-semibold ${language === l ? 'border-indigo-600 bg-indigo-50 text-indigo-700' : 'border-gray-300 text-gray-600'}`}>
                <input type="radio" name="language" value={l} checked={language === l} onChange={() => setLanguage(l)} className="mr-2" />
                {l === 'EN' ? copy.create.langEn : copy.create.langKa}
              </label>
            ))}
          </div>
          <p className="text-xs text-gray-600">{language === 'EN' ? copy.create.channelsEn : copy.create.channelsKa}</p>
          {language === 'KA' && <p role="note" className="rounded-lg bg-amber-50 p-2 text-xs text-amber-800">{copy.create.kdpWarning}</p>}
          <p className="text-xs text-gray-500">{copy.create.lockNote}</p>
        </fieldset>
        <label className="block text-sm"><span className="mb-1 block font-medium text-gray-700">{copy.create.title}</span>
          <input className={input} value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={200} /></label>
        <label className="block text-sm"><span className="mb-1 block font-medium text-gray-700">{copy.create.genre}</span>
          <input className={input} value={genre} onChange={(e) => setGenre(e.target.value)} required maxLength={80} /></label>
        <div className="grid grid-cols-2 gap-3">
          <label className="block text-sm"><span className="mb-1 block font-medium text-gray-700">{copy.create.trim}</span>
            <select className={input} value={trim} onChange={(e) => setTrim(e.target.value as TrimPreset)}>{TRIMS.map((t) => <option key={t}>{t}</option>)}</select></label>
          <label className="block text-sm"><span className="mb-1 block font-medium text-gray-700">{copy.create.paper}</span>
            <select className={input} value={paper} onChange={(e) => setPaper(e.target.value as PaperType)}>{PAPERS.map((p) => <option key={p}>{p}</option>)}</select></label>
        </div>
        <label className="flex items-center gap-2 text-sm text-gray-700"><input type="checkbox" checked={bleed} onChange={(e) => setBleed(e.target.checked)} />{copy.create.bleed}</label>
        <p className="text-xs text-gray-500">{copy.create.cap(cap)}</p>
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        <button type="submit" disabled={busy} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50">{copy.create.submit}</button>
      </form>

      <div className="space-y-2">
        {overview.projects.length === 0 && <p className="text-sm text-gray-500">{copy.list.empty}</p>}
        {overview.projects.map((p) => (
          <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-gray-200 bg-white p-3">
            <div>
              <div className="font-semibold text-gray-900">{p.title}</div>
              <div className="text-xs text-gray-500">{p.genre} · {p.language} · {p.trimPreset} · {p.paperType}{p.bleed ? ' · bleed' : ''} · ${p.spendCapUsd}</div>
            </div>
            <div className="flex items-center gap-2">
              <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-semibold text-gray-700">{copy.list.status[p.status]}</span>
              {p.status === 'ARCHIVED'
                ? <button type="button" onClick={() => changeStatus(p, 'DRAFT')} className="text-xs font-semibold text-indigo-600">{copy.list.activate}</button>
                : <button type="button" onClick={() => changeStatus(p, 'ARCHIVED')} className="text-xs font-semibold text-gray-500 hover:text-red-600">{copy.list.archive}</button>}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
