// Create/edit form for one hidden Etsy page (used by pages/admin/etsy-access.tsx).
// Products come from the Digital Store; their files are what the buyer downloads.
import { useMemo, useState, FormEvent } from 'react';
import { Plus, Trash2, Search } from 'lucide-react';
import { at, atf } from '../../../i18n/admin';
import { EtsyAccessPagePayload } from '../../../services/etsyAccessService';

export const inputClass = 'w-full rounded-lg border border-gray-300 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500';

export interface ProductOption {
  id: string;
  name: string;
  imageUrl: string;
}

export const emptyEtsyPage: EtsyAccessPagePayload = {
  title: '',
  intro: '',
  productIds: [],
  extraLinks: [],
  isActive: true,
  requireImportedOrder: false,
  maxDevicesPerOrder: 3,
};

export default function EtsyPageForm({
  initial,
  products,
  saving,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  initial: EtsyAccessPagePayload;
  products: ProductOption[];
  saving: boolean;
  submitLabel: string;
  onSubmit: (payload: EtsyAccessPagePayload) => void;
  onCancel?: () => void;
}) {
  const [form, setForm] = useState<EtsyAccessPagePayload>(initial);
  const [query, setQuery] = useState('');
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? products.filter((p) => p.name.toLowerCase().includes(q)) : products;
  }, [products, query]);

  const toggleProduct = (id: string) =>
    setForm((f) => ({ ...f, productIds: f.productIds.includes(id) ? f.productIds.filter((x) => x !== id) : [...f.productIds, id] }));

  const setLink = (i: number, key: 'label' | 'url', value: string) =>
    setForm((f) => ({ ...f, extraLinks: f.extraLinks.map((l, idx) => (idx === i ? { ...l, [key]: value } : l)) }));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSubmit({ ...form, extraLinks: form.extraLinks.filter((l) => l.label.trim() && l.url.trim()) });
  };

  return (
    <form onSubmit={submit} className="space-y-4 rounded-xl border border-gray-200 bg-white p-5">
      <label className="block">
        <span className="mb-1 block text-sm font-medium text-gray-700">{at('Page title (buyers see it)')}</span>
        <input required maxLength={200} className={inputClass} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder={at('e.g. Botanical wall art set')} />
      </label>
      <label className="block">
        <span className="mb-1 block text-sm font-medium text-gray-700">{at('Short text for buyers (optional)')}</span>
        <textarea rows={3} maxLength={5000} className={inputClass} value={form.intro} onChange={(e) => setForm({ ...form, intro: e.target.value })} placeholder={at('Thank you for your purchase! Download your files below.')} />
      </label>

      <div>
        <span className="mb-1 block text-sm font-medium text-gray-700">
          {atf('Store products on this page ({0} selected)', form.productIds.length)}
        </span>
        <p className="mb-2 text-xs text-gray-500">{at('The buyer downloads the files you uploaded to these products in the Digital Store.')}</p>
        <div className="relative mb-2">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <input className={`${inputClass} pl-9`} value={query} onChange={(e) => setQuery(e.target.value)} placeholder={at('Search products…')} />
        </div>
        <div className="max-h-56 divide-y divide-gray-100 overflow-y-auto rounded-lg border border-gray-300">
          {filtered.length === 0 && <p className="px-3 py-2 text-xs text-gray-400">{at('No products found.')}</p>}
          {filtered.map((p) => (
            <label key={p.id} className="flex cursor-pointer items-center gap-2.5 px-3 py-2 text-sm hover:bg-gray-50">
              <input type="checkbox" checked={form.productIds.includes(p.id)} onChange={() => toggleProduct(p.id)} className="shrink-0" />
              {p.imageUrl && <img src={p.imageUrl} alt="" className="h-8 w-8 shrink-0 rounded object-cover" />}
              <span className="truncate">{p.name}</span>
            </label>
          ))}
        </div>
      </div>

      <div>
        <span className="mb-1 block text-sm font-medium text-gray-700">{at('Extra links (optional)')}</span>
        <div className="space-y-2">
          {form.extraLinks.map((l, i) => (
            <div key={i} className="flex gap-2">
              <input className={inputClass} value={l.label} onChange={(e) => setLink(i, 'label', e.target.value)} placeholder={at('Button text')} maxLength={120} />
              <input className={inputClass} value={l.url} onChange={(e) => setLink(i, 'url', e.target.value)} placeholder="https://…" type="url" />
              <button type="button" onClick={() => setForm({ ...form, extraLinks: form.extraLinks.filter((_, idx) => idx !== i) })} className="rounded-lg border border-gray-300 px-3 text-gray-500 hover:text-rose-600" aria-label={at('Remove')}>
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
          <button type="button" onClick={() => setForm({ ...form, extraLinks: [...form.extraLinks, { label: '', url: '' }] })} className="flex items-center gap-1.5 text-sm font-medium text-indigo-600 hover:underline">
            <Plus className="h-4 w-4" /> {at('Add link')}
          </button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex items-start gap-2.5 rounded-lg border border-gray-200 p-3 text-sm">
          <input type="checkbox" className="mt-0.5" checked={form.requireImportedOrder} onChange={(e) => setForm({ ...form, requireImportedOrder: e.target.checked })} />
          <span>
            <span className="block font-medium text-gray-800">{at('Strict mode')}</span>
            <span className="text-xs text-gray-500">{at('Only order numbers imported from the Etsy Orders CSV can unlock. Off: any valid order number unlocks, and you can block it.')}</span>
          </span>
        </label>
        <label className="block rounded-lg border border-gray-200 p-3 text-sm">
          <span className="block font-medium text-gray-800">{at('Devices per order')}</span>
          <input type="number" min={1} max={20} className={`${inputClass} mt-1`} value={form.maxDevicesPerOrder} onChange={(e) => setForm({ ...form, maxDevicesPerOrder: Math.max(1, Math.min(20, Number(e.target.value) || 1)) })} />
          <span className="mt-1 block text-xs text-gray-500">{at('How many browsers one order number can unlock.')}</span>
        </label>
      </div>
      <label className="flex items-center gap-2 text-sm text-gray-700">
        <input type="checkbox" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} /> {at('Page is active')}
      </label>

      <div className="flex gap-2">
        <button type="submit" disabled={saving} className="rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60">
          {saving ? at('Saving…') : submitLabel}
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel} className="rounded-lg border border-gray-300 px-5 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50">
            {at('Cancel')}
          </button>
        )}
      </div>
    </form>
  );
}
