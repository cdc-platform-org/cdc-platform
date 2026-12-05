// /en/studio-download/<token> — the always-English buyer download page for
// CDC Studio bundles sold on Etsy or other marketplaces (the
// CDC_Studio_Download_Access.pdf links here; admin: pages/admin/access-pdf.tsx). No site navigation, no Georgian, noindex (meta + X-Robots-Tag).
// The buyer unlocks once with the Etsy order number + email (unless an
// admin switched that off for this page). API: src/services/studioDownloadService.ts;
// backend: Backend/src/routes/studioDownload.ts.
import { FormEvent, useCallback, useEffect, useState } from 'react';
import Head from 'next/head';
import type { GetServerSideProps } from 'next';
import { useRouter } from 'next/router';
import { Download, FileArchive, FileText, Loader2, Lock, Printer } from 'lucide-react';
import { bundleLink, fileLink, getPortal, PortalView, unlockPortal } from '../../src/services/studioDownloadService';

const mb = (b?: number) => (b ? `${(b / 1048576).toFixed(b > 10 * 1048576 ? 0 : 1)} MB` : '');

const ERRORS: Record<string, string> = {
  INVALID_ORDER: 'Please enter your order number as shown in your order confirmation.',
  INVALID_EMAIL: 'Please enter a valid email address.',
  ORDER_NOT_FOUND: 'We could not find this order yet. Please try again in a few minutes or message us.',
  ORDER_BLOCKED: 'This order cannot unlock the files. Please message us.',
  DEVICE_LIMIT: 'This order has been used on the maximum number of devices. Please message us.',
};

export const getServerSideProps: GetServerSideProps = async ({ res }) => {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
  return { props: {} };
};

export default function StudioDownloadPage() {
  const router = useRouter();
  const token = typeof router.query.token === 'string' ? router.query.token : '';
  const [view, setView] = useState<PortalView | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [order, setOrder] = useState('');
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const shop = view?.platformName || 'Etsy';

  const load = useCallback(async () => {
    if (!token) return;
    try {
      setView(await getPortal(token));
    } catch (err) {
      if ((err as { response?: { status?: number } })?.response?.status === 404) setNotFound(true);
      else setError('Something went wrong. Please refresh the page.');
    }
  }, [token]);

  useEffect(() => {
    if (router.isReady) load();
  }, [router.isReady, load]);

  const unlock = async (e: FormEvent) => {
    e.preventDefault();
    setBusy('unlock');
    setError(null);
    try {
      await unlockPortal(token, order, email);
      await load();
    } catch (err) {
      const code = (err as { response?: { data?: { code?: string } } })?.response?.data?.code ?? '';
      setError(ERRORS[code] ?? 'Could not unlock. Please check the order number and email.');
    } finally {
      setBusy(null);
    }
  };

  const download = async (key: string, getUrl: () => Promise<string>) => {
    setBusy(key);
    setError(null);
    try {
      window.location.href = await getUrl();
    } catch {
      setError('The download link could not be created. Please try again.');
    } finally {
      setTimeout(() => setBusy(null), 1500);
    }
  };

  return (
    <div className="min-h-screen bg-[#f7f5f0] text-slate-900">
      <Head>
        <title>{view ? `${view.title} — CDC Studio Digital Delivery` : 'CDC Studio Digital Delivery'}</title>
        <meta name="robots" content="noindex, nofollow, noarchive" />
      </Head>
      <header className="bg-slate-900 text-white">
        <div className="mx-auto max-w-3xl px-5 py-5">
          <div className="text-xs font-semibold tracking-[0.2em] text-indigo-200">CDC STUDIO</div>
          <div className="text-lg font-bold">Digital Delivery</div>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-5 py-8 space-y-6">
        {notFound && <p className="rounded-xl bg-white p-6 text-center">This download link is not valid. Please check the link in your download PDF.</p>}
        {!view && !notFound && !error && (
          <p className="flex items-center gap-2 text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin" /> Loading…
          </p>
        )}
        {error && <p className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}

        {view && (
          <>
            <section className="overflow-hidden rounded-2xl bg-white shadow-sm">
              {view.imageUrl && <img src={view.imageUrl} alt={view.title} className="w-full aspect-[4/3] object-cover" />}
              <div className="p-6 space-y-2">
                <h1 className="text-2xl font-bold">{view.title}</h1>
                {view.description && <p className="whitespace-pre-line text-sm text-slate-600">{view.description}</p>}
              </div>
            </section>

            {!view.unlocked && (
              <form onSubmit={unlock} className="rounded-2xl bg-white p-6 shadow-sm space-y-4">
                <h2 className="flex items-center gap-2 text-lg font-semibold">
                  <Lock className="w-5 h-5 text-indigo-600" /> Unlock your files
                </h2>
                <p className="text-sm text-slate-600">Enter your {shop} order number and the email you used on {shop}. You only need to do this once on this device.</p>
                <input value={order} onChange={(e) => setOrder(e.target.value)} placeholder={`${shop} order number`} inputMode={shop === 'Etsy' ? 'numeric' : 'text'} className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm" required />
                <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email" type="email" className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm" required />
                <button type="submit" disabled={busy === 'unlock'} className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-60">
                  {busy === 'unlock' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Lock className="w-4 h-4" />} Unlock downloads
                </button>
              </form>
            )}

            {view.unlocked && view.files && (
              <section className="rounded-2xl bg-white p-6 shadow-sm space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-lg font-semibold">Your files</h2>
                  <button type="button" onClick={() => download('zip', () => bundleLink(token))} disabled={busy === 'zip'} className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-3 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60">
                    {busy === 'zip' ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileArchive className="w-4 h-4" />} Download Complete Bundle (ZIP){view.totalBytes ? ` · ${mb(view.totalBytes)}` : ''}
                  </button>
                </div>
                <ul className="divide-y divide-slate-100">
                  {view.files.map((f) => (
                    <li key={f.index} className="flex flex-wrap items-center justify-between gap-3 py-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-sm font-medium break-all">
                          <FileText className="w-4 h-4 shrink-0 text-slate-400" /> {f.name}
                        </div>
                        <div className="text-xs text-slate-500">
                          {[f.format, f.widthPx && f.heightPx ? `${f.widthPx} × ${f.heightPx} px` : '', f.dpi ? `${f.dpi} DPI` : '', mb(f.bytes)].filter(Boolean).join(' · ')}
                        </div>
                      </div>
                      <button type="button" onClick={() => download(`f${f.index}`, () => fileLink(token, f.index))} disabled={busy === `f${f.index}`} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-sm hover:bg-slate-50 disabled:opacity-60">
                        {busy === `f${f.index}` ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />} Download
                      </button>
                    </li>
                  ))}
                </ul>
                <p className="text-xs text-slate-500">Original quality, no compression. Download on a computer for the best experience.</p>
              </section>
            )}

            <section className="rounded-2xl bg-white p-6 shadow-sm space-y-2">
              <h2 className="flex items-center gap-2 text-lg font-semibold">
                <Printer className="w-5 h-5 text-indigo-600" /> Printing &amp; Scale Guide
              </h2>
              <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-700">
                <li>Open the file on a computer and choose Print.</li>
                <li>Set the scale to 100% / &quot;Actual size&quot; — turn off &quot;Fit to page&quot;.</li>
                <li>Choose the paper size that matches the file and the highest print quality.</li>
                <li>For large prints, send the file as it is to a local print shop or an online photo lab.</li>
              </ol>
            </section>
          </>
        )}
      </main>

      <footer className="border-t border-slate-200 py-6 text-center text-xs text-slate-500">CDC Studio · Digital download · Personal use licence</footer>
    </div>
  );
}
