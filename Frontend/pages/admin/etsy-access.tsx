// Admin: hidden pages for Etsy buyers (public page: pages/etsy/[slug].tsx).
// Each page gets a secret link to put into the Etsy download PDF / buyer
// message. Form, devices and orders live in src/components/admin/etsyAccess/.
import { useCallback, useEffect, useState } from 'react';
import Head from 'next/head';
import { Copy, Check, RefreshCw, Pencil, Trash2, MonitorSmartphone, ShieldCheck, Link2 } from 'lucide-react';
import AdminGuard from '../../src/components/admin/AdminGuard';
import AdminLayout from '../../src/components/admin/AdminLayout';
import { at, atf } from '../../src/i18n/admin';
import { SITE_URL } from '../../src/utils/seo';
import { getAdminProducts } from '../../src/services/productService';
import {
  EtsyAccessPage,
  EtsyAccessPagePayload,
  adminListEtsyPages,
  adminCreateEtsyPage,
  adminUpdateEtsyPage,
  adminDeleteEtsyPage,
  adminRegenerateEtsyLink,
} from '../../src/services/etsyAccessService';
import EtsyPageForm, { ProductOption, emptyEtsyPage } from '../../src/components/admin/etsyAccess/EtsyPageForm';
import EtsyClaimsList from '../../src/components/admin/etsyAccess/EtsyClaimsList';
import EtsyOrdersPanel from '../../src/components/admin/etsyAccess/EtsyOrdersPanel';

// Etsy buyers are mostly abroad, so the English link is the one to share.
function pageLink(slug: string, locale: 'en' | 'ka') {
  return locale === 'ka' ? `${SITE_URL}/etsy/${slug}` : `${SITE_URL}/en/etsy/${slug}`;
}

function CopyButton({ value, label }: { value: string; label: string }) {
  const [done, setDone] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setDone(true);
      setTimeout(() => setDone(false), 1600);
    } catch {
      window.prompt(at('Copy this link'), value);
    }
  };
  return (
    <button type="button" onClick={copy} className="flex items-center gap-1 rounded-lg border border-gray-300 px-2.5 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50">
      {done ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />} {label}
    </button>
  );
}

function toPayload(p: EtsyAccessPage): EtsyAccessPagePayload {
  const { title, intro, productIds, extraLinks, isActive, requireImportedOrder, maxDevicesPerOrder } = p;
  return { title, intro, productIds, extraLinks, isActive, requireImportedOrder, maxDevicesPerOrder };
}

function EtsyAccessDashboard() {
  const [pages, setPages] = useState<EtsyAccessPage[]>([]);
  const [products, setProducts] = useState<ProductOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [openClaims, setOpenClaims] = useState<string | null>(null);
  const [formKey, setFormKey] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [list, prods] = await Promise.all([adminListEtsyPages(), getAdminProducts().catch(() => [])]);
      setPages(list);
      setProducts(
        prods
          .filter((p) => p.status !== 'REJECTED' && p.status !== 'ARCHIVED')
          .map((p) => ({ id: p.id, name: p.title, imageUrl: p.imageUrl }))
      );
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const productName = (id: string) => products.find((p) => p.id === id)?.name ?? id;

  const save = async (payload: EtsyAccessPagePayload, id?: string) => {
    setSaving(true);
    setError(null);
    try {
      if (id) await adminUpdateEtsyPage(id, payload);
      else await adminCreateEtsyPage(payload);
      setEditingId(null);
      setFormKey((k) => k + 1);
      await load();
    } catch (err: any) {
      setError(err?.response?.data?.message ?? at('Could not save the page. Check the links start with https://.'));
    } finally {
      setSaving(false);
    }
  };

  const regenerate = async (p: EtsyAccessPage) => {
    if (!window.confirm(at('Make a new link? The old link stops working. Buyers who already unlocked keep access.'))) return;
    await adminRegenerateEtsyLink(p.id);
    await load();
  };

  const remove = async (p: EtsyAccessPage) => {
    if (!window.confirm(atf('Delete "{0}"? Buyers will lose access.', p.title))) return;
    await adminDeleteEtsyPage(p.id);
    await load();
  };

  return (
    <>
      <Head>
        <title>{at('Etsy buyer pages | Admin')}</title>
      </Head>
      <div className="max-w-4xl space-y-8">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">{at('Etsy buyer pages')}</h1>
          <p className="mt-1 text-sm text-gray-500">
            {at('Hidden pages only Etsy buyers can open. They are not in the menu, the sitemap or Google.')}
          </p>
          <ol className="mt-3 grid gap-2 text-xs text-gray-600 sm:grid-cols-3">
            <li className="rounded-lg border border-gray-200 bg-white p-3">
              <span className="font-semibold text-gray-800">1. </span>
              {at('Create a page and pick the store products whose files buyers get.')}
            </li>
            <li className="rounded-lg border border-gray-200 bg-white p-3">
              <span className="font-semibold text-gray-800">2. </span>
              {at('Copy the link into the PDF you upload to Etsy as the digital file.')}
            </li>
            <li className="rounded-lg border border-gray-200 bg-white p-3">
              <span className="font-semibold text-gray-800">3. </span>
              {at('The buyer opens it, types their Etsy order number and email, and downloads.')}
            </li>
          </ol>
        </div>

        <div>
          <h2 className="mb-3 text-lg font-semibold text-gray-900">{at('New page')}</h2>
          <EtsyPageForm key={formKey} initial={emptyEtsyPage} products={products} saving={saving && !editingId} submitLabel={at('Create page')} onSubmit={(p) => save(p)} />
          {error && <p className="mt-2 text-sm text-rose-600">{error}</p>}
        </div>

        <div>
          <h2 className="mb-3 text-lg font-semibold text-gray-900">{atf('Pages ({0})', pages.length)}</h2>
          {loading ? (
            <p className="text-sm text-gray-400">{at('Loading…')}</p>
          ) : pages.length === 0 ? (
            <p className="text-sm text-gray-500">{at('No pages yet.')}</p>
          ) : (
            <div className="space-y-4">
              {pages.map((p) =>
                editingId === p.id ? (
                  <EtsyPageForm key={p.id} initial={toPayload(p)} products={products} saving={saving} submitLabel={at('Save changes')} onSubmit={(payload) => save(payload, p.id)} onCancel={() => setEditingId(null)} />
                ) : (
                  <div key={p.id} className="rounded-xl border border-gray-200 bg-white p-5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-semibold text-gray-900">{p.title}</h3>
                          <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${p.isActive ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-500'}`}>
                            {p.isActive ? at('Active') : at('Inactive')}
                          </span>
                          {p.requireImportedOrder && (
                            <span className="flex items-center gap-1 rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-bold uppercase text-indigo-700">
                              <ShieldCheck className="h-3 w-3" /> {at('Strict')}
                            </span>
                          )}
                        </div>
                        <p className="mt-1 text-xs text-gray-500">
                          {atf('{0} products · {1} devices per order · unlocked {2} times', p.productIds.length, p.maxDevicesPerOrder, p.claimsCount ?? 0)}
                        </p>
                        {p.productIds.length > 0 && <p className="mt-1 truncate text-xs text-gray-600">{p.productIds.map(productName).join(', ')}</p>}
                      </div>
                      <div className="flex gap-1">
                        <button type="button" onClick={() => setEditingId(p.id)} className="rounded-lg border border-gray-300 p-2 text-gray-600 hover:bg-gray-50" aria-label={at('Edit')}>
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button type="button" onClick={() => remove(p)} className="rounded-lg border border-gray-300 p-2 text-gray-600 hover:text-rose-600" aria-label={at('Delete')}>
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    <div className="mt-3 rounded-lg bg-gray-50 p-3">
                      <p className="flex items-center gap-1.5 break-all font-mono text-xs text-gray-700">
                        <Link2 className="h-3.5 w-3.5 shrink-0" /> {pageLink(p.slug, 'en')}
                      </p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        <CopyButton value={pageLink(p.slug, 'en')} label={at('Copy link (English)')} />
                        <CopyButton value={pageLink(p.slug, 'ka')} label={at('Copy link (Georgian)')} />
                        <button type="button" onClick={() => regenerate(p)} className="flex items-center gap-1 rounded-lg border border-gray-300 px-2.5 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50">
                          <RefreshCw className="h-3.5 w-3.5" /> {at('New link')}
                        </button>
                        <button type="button" onClick={() => setOpenClaims(openClaims === p.id ? null : p.id)} className="flex items-center gap-1 rounded-lg border border-gray-300 px-2.5 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50">
                          <MonitorSmartphone className="h-3.5 w-3.5" /> {at('Who unlocked')}
                        </button>
                      </div>
                    </div>
                    {openClaims === p.id && (
                      <div className="mt-3">
                        <EtsyClaimsList pageId={p.id} />
                      </div>
                    )}
                  </div>
                )
              )}
            </div>
          )}
        </div>

        <EtsyOrdersPanel />
      </div>
    </>
  );
}

export default function AdminEtsyAccessPage() {
  return (
    <AdminGuard requiredTiers={['SUPER_ADMIN', 'MANAGER']}>
      <AdminLayout>
        <EtsyAccessDashboard />
      </AdminLayout>
    </AdminGuard>
  );
}
