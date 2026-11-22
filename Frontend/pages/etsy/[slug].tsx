// Hidden page for Etsy buyers: /etsy/<secret slug>. Not linked anywhere,
// noindex (meta + X-Robots-Tag from the API), not in the sitemap. The buyer
// unlocks it with their Etsy order number + email; this browser then keeps a
// device token (src/services/etsyAccessService.ts). Admin: pages/admin/etsy-access.tsx.
import { useCallback, useEffect, useState, FormEvent } from 'react';
import { useRouter } from 'next/router';
import { Lock, Download, ExternalLink, FileText, ShieldCheck, Loader2, KeyRound } from 'lucide-react';
import SiteHeader from '../../src/components/layout/SiteHeader';
import SiteFooter from '../../src/components/layout/SiteFooter';
import SEOHead from '../../src/components/seo/SEOHead';
import { etsyCopy } from '../../src/components/etsyAccess/etsyAccessCopy';
import {
  EtsyPageView,
  EtsyPageProduct,
  getEtsyPage,
  unlockEtsyPage,
  getEtsyDownloads,
  readEtsyToken,
  saveEtsyToken,
} from '../../src/services/etsyAccessService';

const inputClass =
  'w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-4 py-3 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500';

function errorCode(err: any): string {
  const code = err?.response?.data?.code;
  if (code) return code;
  if (err?.response?.status === 429) return 'RATE_LIMIT';
  return 'GENERIC';
}

export default function EtsyAccessPage() {
  const router = useRouter();
  const t = etsyCopy(router.locale);
  const slug = typeof router.query.slug === 'string' ? router.query.slug : '';
  const [view, setView] = useState<EtsyPageView | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [orderNumber, setOrderNumber] = useState('');
  const [email, setEmail] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!slug) return;
    try {
      setView(await getEtsyPage(slug, readEtsyToken(slug)));
      setLoadError(null);
    } catch (err) {
      setLoadError(errorCode(err));
    }
  }, [slug]);

  useEffect(() => {
    if (router.isReady) load();
  }, [router.isReady, load]);

  const onUnlock = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFormError(null);
    try {
      saveEtsyToken(slug, await unlockEtsyPage(slug, orderNumber, email));
      await load();
    } catch (err) {
      setFormError(errorCode(err));
    } finally {
      setBusy(false);
    }
  };

  const lang = router.locale === 'ka' ? 'ka' : 'en';

  return (
    <>
      <SEOHead title={view?.title ?? t.seoTitle} description={t.subtitle} noIndex />
      <SiteHeader />
      <main className="min-h-screen bg-gradient-to-b from-indigo-50 via-white to-white dark:from-[#0b0f19] dark:via-[#0b0f19] dark:to-[#0b0f19]">
        <div className="mx-auto max-w-3xl px-4 py-10 sm:py-14">
          <p className="mx-auto mb-3 flex w-fit items-center gap-1.5 rounded-full border border-indigo-200 dark:border-indigo-900 bg-white/70 dark:bg-slate-900/60 px-3 py-1 text-xs font-semibold text-indigo-700 dark:text-indigo-300">
            <ShieldCheck className="h-3.5 w-3.5" /> {t.badge}
          </p>

          {loadError ? (
            <p className="mt-6 text-center text-sm text-slate-700 dark:text-slate-300">{t.errors[loadError] ?? t.errors.GENERIC}</p>
          ) : !view ? (
            <p className="mt-6 flex items-center justify-center gap-2 text-sm text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" /> {t.loading}
            </p>
          ) : view.locked ? (
            <div className="mx-auto max-w-md">
              <h1 className="text-center text-3xl font-black text-slate-900 dark:text-white">{view.title}</h1>
              <p className="mt-2 text-center text-sm text-slate-600 dark:text-slate-400">{t.subtitle}</p>
              <form onSubmit={onUnlock} className="mt-8 space-y-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-6 shadow-sm">
                <label className="block">
                  <span className="mb-1.5 block text-sm font-semibold text-slate-800 dark:text-slate-200">{t.orderLabel}</span>
                  <input
                    required
                    inputMode="numeric"
                    autoComplete="off"
                    maxLength={20}
                    value={orderNumber}
                    onChange={(e) => setOrderNumber(e.target.value)}
                    placeholder="3123456789"
                    className={`${inputClass} font-mono tracking-wider`}
                  />
                  <span className="mt-1 block text-xs text-slate-500 dark:text-slate-400">{t.orderHint}</span>
                </label>
                <label className="block">
                  <span className="mb-1.5 block text-sm font-semibold text-slate-800 dark:text-slate-200">{t.emailLabel}</span>
                  <input required type="email" autoComplete="email" maxLength={200} value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} />
                </label>
                {formError && (
                  <p role="alert" className="rounded-lg bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-sm text-rose-700 dark:text-rose-300">
                    {t.errors[formError] ?? t.errors.GENERIC}
                  </p>
                )}
                <button
                  type="submit"
                  disabled={busy}
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-3 text-sm font-bold text-white hover:bg-indigo-700 disabled:opacity-60"
                >
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
                  {busy ? t.unlocking : t.unlock}
                </button>
                <p className="flex items-start gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                  <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {t.privacy}
                </p>
              </form>
            </div>
          ) : (
            <UnlockedView slug={slug} view={view} lang={lang} />
          )}
        </div>
      </main>
      <SiteFooter />
    </>
  );
}

function UnlockedView({ slug, view, lang }: { slug: string; view: Extract<EtsyPageView, { locked: false }>; lang: 'ka' | 'en' }) {
  const router = useRouter();
  const t = etsyCopy(router.locale);
  return (
    <div>
      <h1 className="text-center text-3xl font-black text-slate-900 dark:text-white">{view.title}</h1>
      {view.intro && <p className="mx-auto mt-3 max-w-2xl whitespace-pre-line text-center text-sm text-slate-600 dark:text-slate-400">{view.intro}</p>}

      <h2 className="mt-10 mb-4 text-lg font-bold text-slate-900 dark:text-white">{t.files}</h2>
      {view.products.length === 0 ? (
        <p className="text-sm text-slate-500">{t.empty}</p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {view.products.map((p) => (
            <ProductCard key={p.id} slug={slug} product={p} lang={lang} />
          ))}
        </div>
      )}

      {view.extraLinks.length > 0 && (
        <>
          <h2 className="mt-10 mb-4 text-lg font-bold text-slate-900 dark:text-white">{t.links}</h2>
          <div className="space-y-2">
            {view.extraLinks.map((l) => (
              <a
                key={l.url}
                href={l.url}
                target="_blank"
                rel="noopener noreferrer nofollow"
                className="flex items-center justify-between rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 px-4 py-3 text-sm font-semibold text-slate-800 dark:text-slate-200 no-underline hover:border-indigo-400"
              >
                {l.label} <ExternalLink className="h-4 w-4 text-indigo-600" />
              </a>
            ))}
          </div>
        </>
      )}

      <p className="mt-10 text-center text-xs text-slate-500 dark:text-slate-400">{t.license}</p>
    </div>
  );
}

function ProductCard({ slug, product, lang }: { slug: string; product: EtsyPageProduct; lang: 'ka' | 'en' }) {
  const router = useRouter();
  const t = etsyCopy(router.locale);
  const [files, setFiles] = useState<{ name: string; url: string }[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const title = lang === 'ka' ? product.title : product.titleEn || product.title;

  // Links are signed for a few minutes only, so they're fetched on click.
  const prepare = async () => {
    setBusy(true);
    setError(null);
    try {
      const fresh = await getEtsyDownloads(slug, readEtsyToken(slug), product.id);
      setFiles(fresh);
      if (fresh.length === 1) window.location.href = fresh[0].url;
    } catch (err) {
      setError(errorCode(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 shadow-sm">
      {product.imageUrl && <img src={product.imageUrl} alt={title} className="aspect-[4/3] w-full object-cover" loading="lazy" />}
      <div className="p-4">
        <h3 className="font-bold text-slate-900 dark:text-white">{title}</h3>
        <ul className="mt-2 space-y-1">
          {(files ?? product.fileNames.map((name) => ({ name, url: '' }))).map((f, i) => (
            <li key={`${f.name}-${i}`} className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400">
              <FileText className="h-3.5 w-3.5 shrink-0" />
              {f.url ? (
                <a href={f.url} className="truncate font-semibold text-indigo-600 hover:underline" rel="noopener noreferrer">
                  {f.name}
                </a>
              ) : (
                <span className="truncate">{f.name}</span>
              )}
            </li>
          ))}
        </ul>
        {error && <p className="mt-2 text-xs text-rose-600">{t.errors[error] ?? t.errors.GENERIC}</p>}
        <button
          type="button"
          onClick={prepare}
          disabled={busy}
          className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-indigo-700 disabled:opacity-60"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
          {busy ? t.preparing : t.download}
        </button>
      </div>
    </div>
  );
}
