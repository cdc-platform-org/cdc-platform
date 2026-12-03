// Studio Pipeline: "Etsy ლისტინგების შემოწმება" — read-only audit of the
// connected shop's active + draft listings (files, access PDF, product link,
// portal state) and the per-listing backfill "Etsy-ზე წვდომის PDF-ის
// მიმაგრება": first click = dry run (nothing changes), second click applies.
// Manual listings need a store product picked here; at 5 files the admin
// picks the file to remove; ACTIVE listings need an extra confirmation.
// Backend: services/etsy/listingsAudit.ts via routes/admin/adminStudioPipeline.ts.
import { useState } from 'react';
import { CheckCircle2, FileText, LoaderCircle, Search, XCircle } from 'lucide-react';
import { at } from '../../../i18n/admin';
import { attachEtsyAccessPdf, AttachResult, EtsyAuditRow, getEtsyListingsAudit } from '../../../services/adminStudioPipelineService';

const errText = (err: unknown, fallback: string) => (err as { response?: { data?: { message?: string } } })?.response?.data?.message || fallback;
const LINK_LABEL: Record<EtsyAuditRow['link'], string> = { pipeline: 'Pipeline', manual: 'Manual (linked)', unmatched: 'Not linked' };

function Yes({ ok }: { ok: boolean }) {
  return ok ? <CheckCircle2 className="w-4 h-4 text-emerald-600" /> : <XCircle className="w-4 h-4 text-red-500" />;
}

function ListingRow({ row, products, onDone }: { row: EtsyAuditRow; products: Array<{ id: string; title: string }>; onDone: () => void }) {
  const [productId, setProductId] = useState(row.product?.id ?? row.suggestedProductId ?? '');
  const [removeFileId, setRemoveFileId] = useState<number | ''>('');
  const [confirmActive, setConfirmActive] = useState(false);
  const [preview, setPreview] = useState<AttachResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const active = row.state === 'active';

  const body = (apply: boolean) => ({
    productId: row.product ? undefined : productId || undefined,
    removeFileId: removeFileId === '' ? undefined : removeFileId,
    confirmActive: active ? confirmActive : undefined,
    apply,
  });

  const run = async (apply: boolean) => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await attachEtsyAccessPdf(row.listingId, body(apply));
      if (!apply) setPreview(r);
      else {
        setPreview(null);
        setMsg({ ok: true, text: r.applied ? at('Attached.') : at('Nothing to do — the access PDF is already there.') });
        onDone();
      }
    } catch (err) {
      setMsg({ ok: false, text: errText(err, 'Error') });
    } finally {
      setBusy(false);
    }
  };

  const plan = preview?.plan ?? row.plan;
  const canApply = !!preview && plan.action !== 'none' && plan.action !== 'needs-product' && (plan.action !== 'needs-removal' || removeFileId !== '') && (!active || confirmActive);

  return (
    <li className="py-3 space-y-2">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className={`rounded px-1.5 py-0.5 text-[11px] font-semibold uppercase ${active ? 'bg-emerald-100 text-emerald-800' : 'bg-gray-100 text-gray-700'}`}>{row.state}</span>
        {row.url ? (
          <a href={row.url} target="_blank" rel="noreferrer" className="font-medium text-gray-900 hover:underline">
            {row.title}
          </a>
        ) : (
          <span className="font-medium text-gray-900">{row.title}</span>
        )}
        <span className="text-xs text-gray-500">#{row.listingId}</span>
      </div>
      <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-gray-600">
        <span>
          {at(LINK_LABEL[row.link])}
          {row.product ? `: ${row.product.title}` : ''}
        </span>
        <span className="inline-flex items-center gap-1">
          {at('Access PDF')} <Yes ok={row.hasAccessPdf} />
        </span>
        <span className="inline-flex items-center gap-1">
          {at('Portal')}: {row.portal.status}
          {row.portal.url && (
            <a href={row.portal.url} target="_blank" rel="noreferrer" className="text-indigo-600 hover:underline">
              ↗
            </a>
          )}
        </span>
      </div>
      <div className="text-xs text-gray-600">
        {at('Files')}:{' '}
        {row.files.length
          ? row.files.map((f) => (
              <span key={f.id} className="mr-2 inline-flex items-center gap-0.5">
                <FileText className="w-3 h-3" /> {f.name}
              </span>
            ))
          : '—'}
      </div>

      {!row.hasAccessPdf && (
        <div className="rounded-lg border border-orange-200 bg-orange-50/60 p-3 space-y-2 text-sm">
          {!row.product && (
            <label className="flex flex-wrap items-center gap-2">
              {at('Store product')}
              <select value={productId} onChange={(e) => (setProductId(e.target.value), setPreview(null))} className="max-w-full rounded border border-gray-300 px-2 py-1 text-sm">
                <option value="">{at('— pick a product —')}</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
              </select>
            </label>
          )}
          {plan.action === 'needs-removal' && (
            <label className="flex flex-wrap items-center gap-2">
              {at('File to remove (Etsy allows 5 files)')}
              <select value={removeFileId} onChange={(e) => setRemoveFileId(e.target.value ? Number(e.target.value) : '')} className="rounded border border-gray-300 px-2 py-1 text-sm">
                <option value="">—</option>
                {plan.removable.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {preview && <p className="text-xs text-gray-700">{plan.action === 'add' ? at('Existing files stay; the access PDF is added as file 1.') : plan.reason}</p>}
          {preview && active && (
            <label className="flex items-start gap-2 text-xs font-medium text-red-700">
              <input type="checkbox" checked={confirmActive} onChange={(e) => setConfirmActive(e.target.checked)} className="mt-0.5" />
              {at('This listing is ACTIVE — buyers see the change immediately. I confirm.')}
            </label>
          )}
          <div className="flex flex-wrap gap-2">
            {!preview ? (
              <button type="button" disabled={busy || (!row.product && !productId)} onClick={() => run(false)} className="inline-flex items-center gap-1.5 rounded-lg border border-orange-300 bg-white px-3 py-1.5 text-sm text-orange-800 hover:bg-orange-50 disabled:opacity-50">
                {busy && <LoaderCircle className="w-4 h-4 animate-spin" />} {at('Attach access PDF on Etsy')} · {at('Preview (dry run)')}
              </button>
            ) : (
              <>
                <button type="button" disabled={busy || !canApply} onClick={() => run(true)} className="inline-flex items-center gap-1.5 rounded-lg bg-orange-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-orange-700 disabled:opacity-50">
                  {busy && <LoaderCircle className="w-4 h-4 animate-spin" />} {at('Confirm and attach')}
                </button>
                <button type="button" disabled={busy} onClick={() => setPreview(null)} className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50">
                  {at('Cancel')}
                </button>
              </>
            )}
          </div>
        </div>
      )}
      {msg && <p className={`text-xs ${msg.ok ? 'text-emerald-700' : 'text-red-600'}`}>{msg.text}</p>}
    </li>
  );
}

export default function EtsyListingsAudit() {
  const [data, setData] = useState<{ rows: EtsyAuditRow[]; products: Array<{ id: string; title: string }> } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setBusy(true);
    setError(null);
    try {
      setData(await getEtsyListingsAudit());
    } catch (err) {
      setError(errText(err, at('Could not load the Etsy listings.')));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="bg-white border border-gray-200 rounded-xl p-4 sm:p-5 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-gray-900">{at('Etsy listings check')}</h2>
          <p className="text-xs text-gray-500">{at('Read-only: shows every active and draft listing, its files and whether the access PDF is attached. Nothing changes on Etsy until you confirm.')}</p>
        </div>
        <button type="button" onClick={load} disabled={busy} className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 px-3 py-2 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50">
          {busy ? <LoaderCircle className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />} {at('Run check')}
        </button>
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {data && (
        <ul className="divide-y divide-gray-100">
          {data.rows.map((r) => (
            <ListingRow key={r.listingId} row={r} products={data.products} onDone={load} />
          ))}
          {!data.rows.length && <li className="py-3 text-sm text-gray-500">—</li>}
        </ul>
      )}
    </section>
  );
}
