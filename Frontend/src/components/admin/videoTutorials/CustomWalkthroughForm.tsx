// Small form to create a custom walkthrough (a general platform guide that is not an AI tool or product, e.g. "How to register as a business"):
// Georgian + English title and a short description the script drafter works from. Creating selects it in the agent (WalkthroughAgent.tsx).
import { FormEvent, useState } from 'react';
import { Loader2, Plus, X } from 'lucide-react';
import { TutorialItemSummary, createCustomItem } from '../../../services/adminVideoTutorialService';

export default function CustomWalkthroughForm({ onCreated, disabled }: { onCreated: (item: TutorialItemSummary) => void; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ titleKa: '', titleEn: '', descriptionKa: '', descriptionEn: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!form.titleKa.trim()) { setError('ქართული სათაური სავალდებულოა.'); return; }
    setBusy(true);
    setError(null);
    try {
      onCreated(await createCustomItem(form));
      setForm({ titleKa: '', titleEn: '', descriptionKa: '', descriptionEn: '' });
      setOpen(false);
    } catch (err) {
      setError((err as { response?: { data?: { message?: string } } })?.response?.data?.message || 'შექმნა ვერ მოხერხდა.');
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <button type="button" disabled={disabled} onClick={() => setOpen(true)} data-testid="custom-walkthrough-open" className="inline-flex items-center gap-1.5 text-sm font-medium text-indigo-700 hover:text-indigo-900 disabled:opacity-50">
        <Plus className="w-4 h-4" /> ახალი გზამკვლევი (ზოგადი პლატფორმის ინსტრუქცია)
      </button>
    );
  }
  const input = 'w-full rounded-lg border border-gray-300 px-3 py-2 text-sm';
  return (
    <form onSubmit={submit} className="rounded-lg border border-indigo-200 bg-indigo-50/40 p-4 space-y-3" data-testid="custom-walkthrough-form">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-gray-900">ახალი გზამკვლევი</h3>
        <button type="button" onClick={() => setOpen(false)} aria-label="დახურვა" className="text-gray-400 hover:text-gray-700"><X className="w-4 h-4" /></button>
      </div>
      <div className="grid sm:grid-cols-2 gap-3">
        <input className={input} placeholder="სათაური (ქართულად) *" value={form.titleKa} onChange={set('titleKa')} maxLength={160} />
        <input className={input} placeholder="Title (English)" value={form.titleEn} onChange={set('titleEn')} maxLength={160} />
        <textarea className={input} rows={3} placeholder="რა უნდა აჩვენოს ვიდეომ? (ქართულად)" value={form.descriptionKa} onChange={set('descriptionKa')} maxLength={1200} />
        <textarea className={input} rows={3} placeholder="What should the video show? (English)" value={form.descriptionEn} onChange={set('descriptionEn')} maxLength={1200} />
      </div>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      <button type="submit" disabled={busy} className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60">
        {busy && <Loader2 className="w-4 h-4 animate-spin" />} შექმნა და არჩევა
      </button>
    </form>
  );
}
