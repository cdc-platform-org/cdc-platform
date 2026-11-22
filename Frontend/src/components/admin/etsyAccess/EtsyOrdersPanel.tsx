// Etsy orders import (Etsy Orders CSV or a pasted list) + search/block
// (used by pages/admin/etsy-access.tsx). Needed for strict-mode pages.
import { useCallback, useEffect, useState, ChangeEvent } from 'react';
import { Upload, Ban, Undo2 } from 'lucide-react';
import { adminLocale, at, atf } from '../../../i18n/admin';
import { EtsyOrder, adminListEtsyOrders, adminImportEtsyOrders, adminBlockEtsyOrder } from '../../../services/etsyAccessService';
import { inputClass } from './EtsyPageForm';

export default function EtsyOrdersPanel() {
  const [orders, setOrders] = useState<EtsyOrder[]>([]);
  const [total, setTotal] = useState(0);
  const [q, setQ] = useState('');
  const [text, setText] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const data = await adminListEtsyOrders(q).catch(() => ({ orders: [], total: 0 }));
    setOrders(data.orders);
    setTotal(data.total);
  }, [q]);
  useEffect(() => {
    load();
  }, [load]);

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) setText(await file.text());
    e.target.value = '';
  };

  const doImport = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const r = await adminImportEtsyOrders(text);
      setMessage(atf('Added {0} new orders ({1} were already there).', r.imported, r.alreadyKnown));
      setText('');
      await load();
    } catch (err: any) {
      setMessage(err?.response?.data?.message ?? at('Import failed.'));
    } finally {
      setBusy(false);
    }
  };

  const toggleBlock = async (o: EtsyOrder) => {
    await adminBlockEtsyOrder(o.orderNumber, !o.blocked);
    await load();
  };

  return (
    <div className="space-y-4 rounded-xl border border-gray-200 bg-white p-5">
      <div>
        <h2 className="text-lg font-semibold text-gray-900">{atf('Etsy orders ({0})', total)}</h2>
        <p className="mt-1 text-xs text-gray-500">
          {at('Etsy: Shop Manager → Settings → Options → Download Data → Orders → Download CSV. Upload that file here, or paste order numbers.')}
        </p>
      </div>
      <textarea rows={4} className={`${inputClass} font-mono text-xs`} value={text} onChange={(e) => setText(e.target.value)} placeholder={at('Paste the CSV or order numbers here…')} />
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-gray-300 px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">
          <Upload className="h-4 w-4" /> {at('Choose CSV file')}
          <input type="file" accept=".csv,text/csv,text/plain" className="hidden" onChange={onFile} />
        </label>
        <button type="button" disabled={busy || !text.trim()} onClick={doImport} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60">
          {busy ? at('Importing…') : at('Import orders')}
        </button>
        {message && <span className="text-sm text-gray-600">{message}</span>}
      </div>

      <input className={inputClass} value={q} onChange={(e) => setQ(e.target.value)} placeholder={at('Search by order number…')} inputMode="numeric" />
      <div className="max-h-72 divide-y divide-gray-100 overflow-y-auto text-sm">
        {orders.length === 0 && <p className="py-2 text-xs text-gray-400">{at('No orders yet.')}</p>}
        {orders.map((o) => (
          <div key={o.id} className="flex items-center justify-between gap-3 py-2">
            <div className="min-w-0">
              <span className={`font-mono ${o.blocked ? 'text-rose-600 line-through' : 'text-gray-800'}`}>{o.orderNumber}</span>
              <span className="ml-2 truncate text-xs text-gray-500">
                {[o.buyerName, o.buyerEmail].filter(Boolean).join(' · ')} · {new Date(o.createdAt).toLocaleDateString(adminLocale())}
              </span>
            </div>
            <button type="button" onClick={() => toggleBlock(o)} className="flex shrink-0 items-center gap-1 rounded border border-gray-200 px-2 py-1 text-xs hover:bg-gray-50">
              {o.blocked ? <Undo2 className="h-3.5 w-3.5" /> : <Ban className="h-3.5 w-3.5" />}
              {o.blocked ? at('Unblock order') : at('Block order')}
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
