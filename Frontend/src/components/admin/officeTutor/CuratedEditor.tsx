/**
 * Modal editor for one curated answer (ka + en text and optional "Show me" steps). A step names the
 * on-screen button by its exact English aria-label (what the extension's resolver looks for) and
 * explains the click in both languages. Saved via POST/PUT /admin/office-tutor/curated.
 */
import { FormEvent, useState } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import { at } from '../../../i18n/admin';
import { createCurated, OfficeApp, ShowMeStep, updateCurated } from '../../../services/officeTutorAdminService';
import { INPUT } from './StatusAndKnowledge';

export interface CuratedDraft {
  id?: string;
  app: OfficeApp;
  question: string;
  answerKa: string;
  answerEn: string;
  showMe: ShowMeStep[];
  approved: boolean;
  sourceLogId: string | null;
}

interface StepRow {
  label: string;
  ka: string;
  en: string;
  shortcut: string;
}

const toRow = (s: ShowMeStep): StepRow => {
  const aria = s.target.strategies.find((x) => x.kind === 'ariaLabel') as { value?: { en?: string } } | undefined;
  return { label: aria?.value?.en ?? '', ka: s.text.ka, en: s.text.en, shortcut: s.shortcut ?? '' };
};
const toStep = (r: StepRow): ShowMeStep => ({
  target: { strategies: [{ kind: 'ariaLabel', value: { en: r.label.trim() } }] },
  text: { ka: r.ka.trim(), en: r.en.trim() },
  ...(r.shortcut.trim() ? { shortcut: r.shortcut.trim() } : {}),
});

export default function CuratedEditor({ draft, onClose, onSaved }: { draft: CuratedDraft; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState(draft);
  const [steps, setSteps] = useState<StepRow[]>(draft.showMe.map(toRow));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const set = <K extends keyof CuratedDraft>(k: K, v: CuratedDraft[K]) => setForm((f) => ({ ...f, [k]: v }));
  const setStep = (i: number, patch: Partial<StepRow>) => setSteps((rows) => rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const filled = steps.filter((s) => s.label.trim() || s.ka.trim() || s.en.trim());
    if (filled.some((s) => !s.label.trim() || !s.ka.trim() || !s.en.trim())) {
      setError(at('Each step needs the button label and the text in both languages.'));
      return;
    }
    setSaving(true);
    const payload = {
      app: form.app,
      question: form.question.trim(),
      answerKa: form.answerKa.trim(),
      answerEn: form.answerEn.trim(),
      showMe: filled.length ? filled.map(toStep) : null,
      approved: form.approved,
    };
    try {
      if (form.id) await updateCurated(form.id, payload);
      else await createCurated({ ...payload, sourceLogId: form.sourceLogId });
      onSaved();
    } catch {
      setError(at('Saving failed.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-gray-900/40 p-4" role="dialog" aria-modal="true" aria-labelledby="curated-title">
      <form onSubmit={submit} className="max-h-[90vh] w-full max-w-2xl space-y-4 overflow-y-auto rounded-xl bg-white p-6 shadow-xl">
        <div className="flex items-center justify-between">
          <h2 id="curated-title" className="text-base font-semibold text-gray-900">{form.id ? at('Edit curated answer') : at('New curated answer')}</h2>
          <button type="button" onClick={onClose} className="rounded p-1 text-gray-500 hover:bg-gray-100" aria-label={at('Close')}>
            <X className="h-5 w-5" aria-hidden />
          </button>
        </div>
        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

        <div className="grid gap-4 sm:grid-cols-[10rem_1fr]">
          <label className="block text-sm">
            <span className="mb-1.5 block font-medium text-gray-700">{at('App')}</span>
            <select className={INPUT} value={form.app} onChange={(e) => set('app', e.target.value as OfficeApp)}>
              <option value="excel">Excel</option>
              <option value="word">Word</option>
              <option value="powerpoint">PowerPoint</option>
              <option value="other">{at('Any app')}</option>
            </select>
          </label>
          <label className="block text-sm">
            <span className="mb-1.5 block font-medium text-gray-700">{at('Question (as learners ask it)')}</span>
            <input className={INPUT} value={form.question} onChange={(e) => set('question', e.target.value)} required minLength={2} maxLength={600} />
          </label>
        </div>
        <label className="block text-sm">
          <span className="mb-1.5 block font-medium text-gray-700">{at('Answer (Georgian)')}</span>
          <textarea className={INPUT} rows={4} value={form.answerKa} onChange={(e) => set('answerKa', e.target.value)} required maxLength={2000} />
        </label>
        <label className="block text-sm">
          <span className="mb-1.5 block font-medium text-gray-700">{at('Answer (English)')}</span>
          <textarea className={INPUT} rows={4} value={form.answerEn} onChange={(e) => set('answerEn', e.target.value)} required maxLength={2000} />
        </label>

        <div>
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-gray-700">{at('"Show me" steps (optional)')}</span>
            <button type="button" disabled={steps.length >= 8} onClick={() => setSteps((s) => [...s, { label: '', ka: '', en: '', shortcut: '' }])} className="inline-flex items-center gap-1 text-sm font-medium text-indigo-600 hover:underline disabled:opacity-40">
              <Plus className="h-4 w-4" aria-hidden />
              {at('Add step')}
            </button>
          </div>
          <p className="mt-1 text-xs text-gray-500">{at('Button label = the exact English name the button has on screen (its tooltip), e.g. AutoSum, Bold, Sort & Filter.')}</p>
          <ol className="mt-2 space-y-3">
            {steps.map((s, i) => (
              <li key={i} className="grid gap-2 rounded-lg border border-gray-100 p-3 sm:grid-cols-2">
                <input className={INPUT} placeholder={at('Button label (English)')} value={s.label} onChange={(e) => setStep(i, { label: e.target.value })} maxLength={120} />
                <div className="flex gap-2">
                  <input className={INPUT} placeholder={at('Shortcut (optional)')} value={s.shortcut} onChange={(e) => setStep(i, { shortcut: e.target.value })} maxLength={40} />
                  <button type="button" onClick={() => setSteps((rows) => rows.filter((_, j) => j !== i))} className="rounded p-2 text-gray-500 hover:bg-red-50 hover:text-red-600" aria-label={at('Delete')}>
                    <Trash2 className="h-4 w-4" aria-hidden />
                  </button>
                </div>
                <input className={INPUT} placeholder={at('What to do (Georgian)')} value={s.ka} onChange={(e) => setStep(i, { ka: e.target.value })} maxLength={400} />
                <input className={INPUT} placeholder={at('What to do (English)')} value={s.en} onChange={(e) => setStep(i, { en: e.target.value })} maxLength={400} />
              </li>
            ))}
          </ol>
        </div>

        <label className="flex items-center gap-2 text-sm text-gray-700">
          <input type="checkbox" checked={form.approved} onChange={(e) => set('approved', e.target.checked)} />
          {at('Approved (served to learners)')}
        </label>

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-lg border border-gray-200 px-4 py-2 text-sm">{at('Cancel')}</button>
          <button type="submit" disabled={saving} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50">{at('Save')}</button>
        </div>
      </form>
    </div>
  );
}
