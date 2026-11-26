// Admin "წვდომის PDF-ის გენერატორი": CDC_Studio_Download_Access.pdf + portal
// link for a store product on any marketplace (Etsy, Gumroad, Creative Market,
// Shopify, Payhip, other). One link per product + platform, each with its own
// unlock mode, on/off switch, new-link button and download count.
// API: src/services/adminAccessPdfService.ts; backend routes/admin/adminAccessPdf.ts.
// Buyer page: pages/studio-download/[token].tsx (always English).
import { useCallback, useEffect, useState } from 'react';
import Head from 'next/head';
import { Check, Copy, Download, FileText, LoaderCircle, RefreshCw } from 'lucide-react';
import AdminGuard from '../../src/components/admin/AdminGuard';
import AdminLayout from '../../src/components/admin/AdminLayout';
import { at, atf } from '../../src/i18n/admin';
import {
  ACCESS_PLATFORMS,
  AccessPageView,
  AccessPlatform,
  downloadAccessPdf,
  generateAccessPage,
  listAccessPages,
  regenerateAccessLink,
  searchAccessProducts,
  updateAccessPage,
} from '../../src/services/adminAccessPdfService';

const errText = (err: unknown, fallback: string) => (err as { response?: { data?: { message?: string } } })?.response?.data?.message || fallback;

function CopyLink({ value }: { value: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        } catch {
          window.prompt(at('Copy this link'), value);
        }
      }}
      className="inline-flex items-center gap-1 rounded border border-gray-300 px-2 py-1 text-xs text-gray-700 hover:bg-gray-50"
    >
      {done ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />} {at('Copy link')}
    </button>
  );
}

function PageRow({ page, onChange, onError }: { page: AccessPageView; onChange: (p: AccessPageView) => void; onError: (m: string) => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const act = async (key: string, fn: () => Promise<AccessPageView | void>) => {
    setBusy(key);
    try {
      const r = await fn();
      if (r) onChange(r);
    } catch (err) {
      onError(errText(err, at('Something went wrong.')));
    } finally {
      setBusy(null);
    }
  };
  return (
    <li className="py-3 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-medium text-gray-900">
          <span className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${page.isActive ? 'bg-emerald-100 text-emerald-800' : 'bg-gray-200 text-gray-600'}`}>{page.isActive ? at('Active') : at('Off')}</span>
          {page.platformLabel}
        </div>
        <div className="text-xs text-gray-500">{atf('{0} downloads · {1} unlocked orders', page.downloadCount, page.unlockedOrders)}</div>
      </div>
      {page.url && (
        <div className="flex flex-wrap items-center gap-2">
          <code className="break-all rounded bg-gray-50 px-2 py-1 text-[11px] text-gray-700">{page.url}</code>
          <CopyLink value={page.url} />
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <label className="flex items-center gap-1.5">
          {at('Unlock')}:
          <select
            value={page.requireOrderUnlock ? 'order' : 'link'}
            disabled={!!busy}
            onChange={(e) => act('unlock', () => updateAccessPage(page.pageId, { requireOrderUnlock: e.target.value === 'order' }))}
            className="rounded border border-gray-300 px-2 py-1 text-sm"
          >
            <option value="link">{at('Link only')}</option>
            <option value="order">{at('Order number + email')}</option>
          </select>
        </label>
        <button type="button" disabled={!!busy || !page.isActive} onClick={() => act('pdf', () => downloadAccessPdf(page.pageId))} className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50">
          {busy === 'pdf' ? <LoaderCircle className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />} {at('Download PDF')}
        </button>
        <button
          type="button"
          disabled={!!busy}
          onClick={() => window.confirm(at('Make a new link for this platform? The old link and its PDF stop working; upload the new PDF afterwards.')) && act('regen', () => regenerateAccessLink(page.pageId))}
          className="inline-flex items-center gap-1.5 rounded-lg border border-gray-300 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50"
        >
          <RefreshCw className="w-4 h-4" /> {at('New link')}
        </button>
        <button type="button" disabled={!!busy} onClick={() => act('active', () => updateAccessPage(page.pageId, { isActive: !page.isActive }))} className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50">
          {page.isActive ? at('Switch off') : at('Switch on')}
        </button>
      </div>
      {page.thankYouLine && <p className="text-xs text-gray-500">“{page.thankYouLine}”</p>}
    </li>
  );
}

function Generator() {
  const [q, setQ] = useState('');
  const [products, setProducts] = useState<Array<{ id: string; title: string }>>([]);
  const [productId, setProductId] = useState('');
  const [platform, setPlatform] = useState<AccessPlatform>('GUMROAD');
  const [platformName, setPlatformName] = useState('');
  const [thankYouLine, setThankYouLine] = useState('');
  const [unlock, setUnlock] = useState<'default' | 'link' | 'order'>('default');
  const [pages, setPages] = useState<AccessPageView[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      searchAccessProducts(q)
        .then(setProducts)
        .catch(() => setError(at('Could not load the products.')));
    }, 250);
    return () => clearTimeout(t);
  }, [q]);

  const loadPages = useCallback(async (id: string) => {
    setPages(id ? await listAccessPages(id).catch(() => []) : []);
  }, []);

  useEffect(() => {
    loadPages(productId);
  }, [productId, loadPages]);

  const generate = async () => {
    setBusy(true);
    setError(null);
    try {
      const page = await generateAccessPage({
        productId,
        platform,
        platformName: platform === 'OTHER' ? platformName : undefined,
        thankYouLine: thankYouLine.trim() || undefined,
        requireOrderUnlock: unlock === 'default' ? undefined : unlock === 'order',
      });
      await loadPages(productId);
      await downloadAccessPdf(page.pageId);
    } catch (err) {
      setError(errText(err, at('Could not create the PDF.')));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
          <FileText className="w-6 h-6 text-indigo-600" /> {at('Access PDF generator')}
        </h1>
        <p className="text-sm text-gray-500">{at('Make CDC_Studio_Download_Access.pdf and a private download link for any marketplace. The buyer page is always in English.')}</p>
      </div>

      <section className="bg-white border border-gray-200 rounded-xl p-4 sm:p-5 space-y-3">
        <label className="block text-sm">
          <span className="text-gray-700">{at('Store product')}</span>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={at('Search by title')} className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm" />
          <select value={productId} onChange={(e) => setProductId(e.target.value)} className="mt-2 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm">
            <option value="">{at('— pick a product —')}</option>
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
        </label>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="block text-sm">
            <span className="text-gray-700">{at('Platform')}</span>
            <select value={platform} onChange={(e) => setPlatform(e.target.value as AccessPlatform)} className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm">
              {ACCESS_PLATFORMS.map((p) => (
                <option key={p.key} value={p.key}>
                  {p.key === 'OTHER' ? at('Other') : p.label}
                </option>
              ))}
            </select>
          </label>
          {platform === 'OTHER' && (
            <label className="block text-sm">
              <span className="text-gray-700">{at('Platform name (English)')}</span>
              <input value={platformName} onChange={(e) => setPlatformName(e.target.value)} maxLength={60} placeholder="Amazon, my-site.com…" className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm" />
            </label>
          )}
          <label className="block text-sm">
            <span className="text-gray-700">{at('Unlock')}</span>
            <select value={unlock} onChange={(e) => setUnlock(e.target.value as typeof unlock)} className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm">
              <option value="default">{at('Default (Etsy: order + email, others: link only)')}</option>
              <option value="link">{at('Link only')}</option>
              <option value="order">{at('Order number + email')}</option>
            </select>
          </label>
        </div>
        <label className="block text-sm">
          <span className="text-gray-700">{at('Thank-you line in the PDF (optional, English)')}</span>
          <input value={thankYouLine} onChange={(e) => setThankYouLine(e.target.value)} maxLength={200} placeholder="We hope these prints make your home feel cozy." className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm" />
        </label>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <button type="button" onClick={generate} disabled={busy || !productId || (platform === 'OTHER' && !platformName.trim())} className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50">
          {busy ? <LoaderCircle className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />} {at('Generate PDF')}
        </button>
      </section>

      {productId && (
        <section className="bg-white border border-gray-200 rounded-xl p-4 sm:p-5">
          <h2 className="text-base font-semibold text-gray-900">{at('Links of this product')}</h2>
          {pages.length ? (
            <ul className="divide-y divide-gray-100">
              {pages.map((p) => (
                <PageRow key={p.pageId} page={p} onChange={(np) => setPages((all) => all.map((x) => (x.pageId === np.pageId ? { ...np, unlockedOrders: x.unlockedOrders } : x)))} onError={setError} />
              ))}
            </ul>
          ) : (
            <p className="py-2 text-sm text-gray-500">{at('No links yet.')}</p>
          )}
        </section>
      )}
    </div>
  );
}

export default function AccessPdfPage() {
  return (
    <AdminGuard requiredTiers={['SUPER_ADMIN', 'MANAGER']}>
      <AdminLayout>
        <Head>
          <title>Access PDF generator — CDC Admin</title>
        </Head>
        <Generator />
      </AdminLayout>
    </AdminGuard>
  );
}
