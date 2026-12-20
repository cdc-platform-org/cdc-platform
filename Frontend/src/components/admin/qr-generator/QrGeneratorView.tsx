// Admin -> Tools -> QR generator: a QR code in a micro-LEGO style (every module a tiny block with a stud; the three finder squares stay
// solid and standard so every scanner reads it). Source: a link, or an uploaded photo / document / video whose public URL becomes the code.
// Controls: error correction M / Q / H, size 512 / 1024 / 2048 px, colours, optional centre logo (the AIA emblem or an uploaded company logo up to 10 MB, scaled to 1024 px in the browser, qrLogo.ts; needs level Q or H), PNG / SVG download,
// copy link and a live contrast warning. Drawing + export: qrExportUtils.ts, MicroLegoQrRenderer.tsx. Upload: services/qrUploadService.ts.
// Two variants of the SAME component: 'admin' (admin language) and 'public' (the tool /tools/qr-generator for signed-in users: the page title
// comes from the tool page; texts follow the site language, Georgian or English). Both offer link / photo / document / video; uploads go through
// the per-user rate limited, byte-checked endpoint (Backend routes/qrUploads.ts), which answers with a counted short link. In the public tool a
// free account gets smaller upload limits and no video (the billing status says which; QrPlanPanel.tsx shows them). The AIA emblem is off by
// default in both and can be switched on. Fifth source, Photos -> PDF (ImagesToPdfPanel.tsx): several photos become one PDF on the server,
// free = 5 photos (more opens the plan dialog), plan/admin = 30. The panel stays mounted while another tab is open, so switching tabs keeps
// the picked photos. A photo and Photos -> PDF put the photo page link (<site>/qr/<id>, pages/qr/[id].tsx) into the code, not the file:
// a phone opens the photos at once. That page shows a CDC corner button unless a paying owner removed it (QrBrandingToggle.tsx; a removal
// paid for through the plan dialog is finished after the BOG redirect, qrBrandingAfterPlan.ts).
// Freemium (Backend qrCodeAccess.ts, owner decision 2026-12-20): each export tells the server the code's kind; only link codes are always
// free. After the promo the server lists no upload kind for a free account, so the photo / document / video / Photos -> PDF tabs show a
// plan prompt (QrUploadLocked) instead of the uploader. Every export of a free account (PNG and SVG, the preview too) carries a small
// cdc.org.ge label in a strip below the code, outside the matrix and its quiet zone (qrExportUtils.ts withCdcCornerLabel); a plan or the
// admin page exports without it. The own centre logo stays available to free accounts.
import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Check, Copy, Crown, Download, FileText, Film, ImagePlus, Images, Link2, Loader2, Upload } from 'lucide-react';
import MicroLegoQrRenderer from './MicroLegoQrRenderer';
import ImagesToPdfPanel, { type ImagesToPdfLimits } from './ImagesToPdfPanel';
import { LOGO_ACCEPT, LOGO_MAX_MB, prepareLogoFile, validateLogoFile } from './qrLogo';
import QrBrandingToggle, { useBrandingAfterPlan } from './QrBrandingToggle';
import { browserKeyStore, rememberBrandingAfterPlan } from './qrBrandingAfterPlan';
import { QR_UPLOAD_LIMITS, uploadQrFile, validateQrFile, type QrPdfResult, type QrUploadKind, type QrUploadResult } from '../../../services/qrUploadService';
import {
  analyzeContrast, buildMicroLegoQr, copyText, downloadBlob, effectiveEc, exportSizePx, isHex, serializeSvg, svgToPngBlob, validateQrUrl, withCdcCornerLabel,
  type EcLevel, type QrBuild, type QrStyle,
} from './qrExportUtils';
import { useRouter } from 'next/router';
import { at, useAdminLangValue } from '../../../i18n/admin';
import { KA } from '../../../i18n/admin/ka';
import { getQrBillingStatus, QR_UPLOAD_TIERS, QrBillingStatus, QrCodeKind, QrPlanKey, spendQrCode, startQrCheckout } from '../../../services/qrBillingService';
import { QrBillingBanner, QrPaywall, QrUploadLocked, QrUploadUsage, qrDailyLimitText, type QrPaywallReason } from './QrPlanPanel';

type Source = 'url' | QrUploadKind | 'pdf';
const CODE_KIND: Record<Source, QrCodeKind> = { url: 'link', image: 'image', pdf: 'pdf', document: 'document', video: 'video' };
/** The photo page of an upload (photo, Photos -> PDF): its id for the CDC-button switch and the switch's state. */
type ViewerState = { publicId: string; brandingRemoved: boolean };
const viewerOf = (r: QrUploadResult | null): ViewerState | null => (r?.viewerUrl && r.publicId ? { publicId: r.publicId, brandingRemoved: Boolean(r.brandingRemoved) } : null);
const SIZES = [512, 1024, 2048] as const;
const EC_LEVELS: EcLevel[] = ['M', 'Q', 'H'];

const PRESETS: { id: string; label: string; style: Pick<QrStyle, 'blockColor' | 'bgColor' | 'accent'> }[] = [
  { id: 'cyan', label: 'Slate + cyan', style: { blockColor: '#67e8f9', bgColor: '#0f172a', accent: 'solid' } },
  { id: 'silver', label: 'Charcoal + silver', style: { blockColor: '#e5e7eb', bgColor: '#18181b', accent: 'solid' } },
  { id: 'gradient', label: 'Slate + cyan/violet', style: { blockColor: '#67e8f9', bgColor: '#0f172a', accent: 'gradient' } },
  { id: 'indigo', label: 'Light + indigo', style: { blockColor: '#1e1b4b', bgColor: '#ffffff', accent: 'solid' } },
  { id: 'violet', label: 'Light + violet', style: { blockColor: '#5b21b6', bgColor: '#f8fafc', accent: 'solid' } },
];

const panel = 'rounded-2xl border border-slate-700/70 bg-slate-900 p-5 text-slate-100 shadow-lg shadow-black/20';
const field = 'w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none focus:ring-1 focus:ring-cyan-400';
const chip = (on: boolean) => `rounded-md px-3 py-1.5 text-xs font-bold ${on ? 'bg-violet-600 text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'}`;

export default function QrGeneratorView({ variant = 'admin' }: { variant?: 'admin' | 'public' }) {
  const isPublic = variant === 'public';
  const { locale } = useRouter();
  // The admin panel has its own language switch (at()); the public tool follows the site language (Georgian dictionary, else the English source text).
  const tx = (text: string): string => (isPublic ? (locale === 'ka' ? KA[text] ?? text : text) : at(text));
  // Same rule for the components with their own ka/en texts (the Photos -> PDF panel): site language in public, admin language in admin.
  const adminLang = useAdminLangValue();
  const lang: 'ka' | 'en' = (isPublic ? locale : adminLang) === 'ka' ? 'ka' : 'en';
  const [source, setSource] = useState<Source>('url');
  const [urlText, setUrlText] = useState('');
  // What goes into the code per upload tab: the photo page link when the server gave one (photo, Photos -> PDF), else the file's short link.
  const [uploaded, setUploaded] = useState<Record<Exclude<Source, 'url'>, string>>({ image: '', document: '', video: '', pdf: '' });
  const [viewer, setViewer] = useState<{ image: ViewerState | null; pdf: ViewerState | null }>({ image: null, pdf: null });
  const [pdfResult, setPdfResult] = useState<QrPdfResult | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [ec, setEc] = useState<EcLevel>('H');
  const [size, setSize] = useState<(typeof SIZES)[number]>(1024);
  const [style, setStyle] = useState<QrStyle>({ ...PRESETS[0].style, transparentBg: false, logo: false, logoImage: null });
  const [busy, setBusy] = useState<null | 'png' | 'svg'>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  // Billing applies to the public tool only. The admin page is behind the admin gate and never charges.
  const [billing, setBilling] = useState<QrBillingStatus | null>(null);
  const [paywall, setPaywall] = useState<false | QrPaywallReason>(false);
  const [checkoutBusy, setCheckoutBusy] = useState<QrPlanKey | null>(null);
  const [unlockedTargets, setUnlockedTargets] = useState<Record<string, true>>({});
  // billingFailed: the status could not be read; the Photos -> PDF panel then works with the free limits (the server decides anyway).
  const [billingFailed, setBillingFailed] = useState(false);
  const refreshBilling = () => getQrBillingStatus().then(setBilling).catch(() => setBillingFailed(true));
  // Paying (plan or admin): no Premium marks. The admin page never charges. The server decides every paid action anyway.
  const premium = !isPublic || Boolean(billing?.isAdmin || billing?.plan.active);
  // Free-tier exports carry the cdc.org.ge corner label (also while the status is loading or could not be read: never unbranded by mistake).
  const cornerLabel = !premium;
  // The photo QR whose CDC-button removal opened the plan dialog: kept across the BOG redirect (qrBrandingAfterPlan.ts), applied on return.
  const brandingPending = useRef<string | null>(null);
  const brandingAfterPlanNote = useBrandingAfterPlan(billing, isPublic, lang);
  useEffect(() => {
    if (isPublic) void refreshBilling();
  }, [isPublic]);
  // Largest file for a kind on this account; undefined = not allowed (a free account and video). The admin page and an older backend use the plan sizes.
  const maxMbFor = (kind: QrUploadKind): number | undefined => (isPublic && billing?.uploads ? billing.uploads.maxMb[kind] : QR_UPLOAD_LIMITS[kind].maxMb);
  // Photos -> PDF: the account's tier from the billing status (free until it arrives); the admin page has the plan's limits.
  const pdfIsFree = isPublic && (billing?.uploads?.tier ?? 'free') === 'free';
  // Photos -> PDF is a photo upload: locked whenever the account may not upload photos (a free account after the promo).
  const pdfLocked = isPublic && !maxMbFor('image');
  const pdfLimits: ImagesToPdfLimits = {
    ...(isPublic ? billing?.uploads?.pdfImages ?? QR_UPLOAD_TIERS.free.pdfImages : QR_UPLOAD_TIERS.plan.pdfImages),
    maxImageMb: maxMbFor('image') ?? QR_UPLOAD_LIMITS.image.maxMb,
    planMaxImages: QR_UPLOAD_TIERS.plan.pdfImages.maxImages,
  };
  const fileRef = useRef<HTMLInputElement>(null);
  const logoRef = useRef<HTMLInputElement>(null);
  const [logoError, setLogoError] = useState<string | null>(null);

  // The text that goes into the code: the typed link, or the public URL of the upload for the current tab.
  const check = source === 'url' ? (urlText.trim() ? validateQrUrl(urlText) : null) : uploaded[source] ? ({ ok: true, url: uploaded[source] } as const) : null;
  const target = check && check.ok ? check.url : '';
  const urlError = source === 'url' && check && !check.ok ? check.error : null;

  const built = useMemo(() => {
    if (!target) return { build: null, error: null as string | null };
    let build: QrBuild;
    try { build = buildMicroLegoQr(target, ec, style); } catch { return { build: null, error: 'The link is too long for this error correction level. Use a shorter link or a lower level.' }; }
    return { build: cornerLabel ? { ...build, root: withCdcCornerLabel(build.root, style) } : build, error: null };
  }, [target, ec, style, cornerLabel]);

  const contrast = analyzeContrast(style);
  const usedEc = effectiveEc(ec, style.logo);

  const upload = async (file: File | undefined) => {
    if (!file || source === 'url' || source === 'pdf') return;
    const kind: QrUploadKind = source;
    const maxMb = maxMbFor(kind);
    if (!maxMb) { setPaywall(kind === 'video' ? 'video' : 'upload'); return; }
    const problem = validateQrFile(file, kind, maxMb);
    if (problem) { setUploadError(tx(problem)); return; }
    setUploadError(null);
    setProgress(0);
    try {
      const result = await uploadQrFile(file, kind, setProgress);
      setUploaded((u) => ({ ...u, [kind]: result.viewerUrl || result.url }));
      if (kind === 'image') setViewer((v) => ({ ...v, image: viewerOf(result) }));
      if (isPublic) void refreshBilling();
    } catch (e) {
      const response = (e as { response?: { status?: number; data?: { message?: string } } })?.response;
      if (response?.status === 402) { setPaywall(kind === 'video' ? 'video' : 'upload'); void refreshBilling(); return; }
      const message = response?.data?.message;
      setUploadError(message ? tx(message) : tx('Upload failed. Please try again.'));
    } finally {
      setProgress(null);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  // Centre logo: the AIA emblem (default badge), an uploaded company logo (read in the browser, never sent to the server), or none.
  const pickLogo = async (file: File | undefined) => {
    if (!file) return;
    const problem = validateLogoFile(file);
    if (problem) { setLogoError(tx(problem)); return; }
    try {
      const logoImage = await prepareLogoFile(file);
      setLogoError(null);
      setStyle((s) => ({ ...s, logo: true, logoImage }));
    } catch { setLogoError(tx('The logo could not be read.')); }
    finally { if (logoRef.current) logoRef.current.value = ''; }
  };

  const exportAs = async (format: 'png' | 'svg') => {
    if (!built.build) return;
    setBusy(format);
    setExportError(null);
    try {
      // Render before paying, so a failed export never spends a credit.
      const name = `aia-qr-${usedEc}-${size}`;
      const render = async (root: QrBuild['root']): Promise<Blob> => {
        const svg = serializeSvg(root, size);
        return format === 'svg' ? new Blob([svg], { type: 'image/svg+xml' }) : svgToPngBlob(svg, size, exportSizePx(root, size).height);
      };
      let blob = await render(built.build.root);
      // One code (a free one or one of the plan's) unlocks this link in both formats until the page is closed.
      if (isPublic && !unlockedTargets[target]) {
        const spent = await spendQrCode(CODE_KIND[source]);
        if (spent === 'payment') { setPaywall('codes'); void refreshBilling(); return; }
        if (spent === 'daily') { setExportError(qrDailyLimitText(locale === 'ka' ? 'ka' : 'en')); return; }
        // The server spent a free code although the page drew a paid (unlabelled) code: the plan ended while the page was open.
        if (spent === 'free' && !cornerLabel) blob = await render(withCdcCornerLabel(built.build.root, style));
        setUnlockedTargets((prev) => ({ ...prev, [target]: true }));
        void refreshBilling();
      }
      downloadBlob(blob, `${name}.${format}`);
    } catch {
      setExportError(tx('Export failed. Please try again.'));
    } finally {
      setBusy(null);
    }
  };

  const copy = async () => {
    if (!target) return;
    setCopied(await copyText(target));
    setTimeout(() => setCopied(false), 1800);
  };

  const setColor = (key: 'blockColor' | 'bgColor') => (value: string) => { if (isHex(value)) setStyle((s) => ({ ...s, [key]: value, accent: key === 'blockColor' ? 'solid' : s.accent })); };
  const tabs: { id: Source; label: string; icon: typeof Link2 }[] = [
    { id: 'url', label: tx('Link'), icon: Link2 }, { id: 'image', label: tx('Photo'), icon: ImagePlus },
    { id: 'document', label: tx('Document'), icon: FileText }, { id: 'video', label: tx('Video'), icon: Film },
    { id: 'pdf', label: tx('Images → PDF'), icon: Images },
  ];
  const uploading = progress !== null;
  // Crown on the tabs a free account cannot use: video always, every upload tab once the server lists no upload kind (after the promo).
  const tabLocked = (id: Source): boolean => id !== 'url' && !premium && (id === 'video' || !maxMbFor(id === 'pdf' ? 'image' : id));
  // The CDC-button switch of the current photo tab's upload (none for links, documents and videos: they have no photo page).
  const viewerNow = source === 'image' || source === 'pdf' ? viewer[source] : null;
  const brandingToggle = viewerNow && (
    <QrBrandingToggle
      lang={lang}
      publicId={viewerNow.publicId}
      removed={viewerNow.brandingRemoved}
      premium={premium}
      onChange={(removed) => setViewer((v) => ({ ...v, [source]: { ...viewerNow, brandingRemoved: removed } }))}
      onPremiumRequired={() => { brandingPending.current = viewerNow.publicId; setPaywall('branding'); if (isPublic) void refreshBilling(); }}
    />
  );
  const bgPreview = style.transparentBg ? 'repeating-conic-gradient(#334155 0% 25%, #1e293b 0% 50%) 50% / 20px 20px' : undefined;

  return (
    <div className="max-w-6xl space-y-6">
      {!isPublic && (
        <header>
          <h1 className="text-2xl font-black text-gray-900">{tx('QR generator')}</h1>
          <p className="mt-1 text-sm text-gray-600">{tx('Micro-LEGO QR codes from a link, a photo, a document or a video.')}</p>
        </header>
      )}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
        <div className="space-y-5">
          <section className={panel} aria-label={tx('Source')}>
            <div role="tablist" aria-label={tx('Source')} className="grid grid-cols-3 gap-1 rounded-lg bg-slate-950 p-1 sm:grid-cols-5">
              {tabs.map(({ id, label, icon: Icon }) => (
                <button key={id} role="tab" type="button" aria-selected={source === id} onClick={() => { setSource(id); setUploadError(null); }} data-testid={`qr-tab-${id}`}
                  className={`flex items-center justify-center gap-1.5 rounded-md px-2 py-2 text-sm font-bold ${id === 'pdf' ? 'col-span-2 sm:col-span-1' : ''} ${source === id ? 'bg-gradient-to-r from-cyan-500 to-violet-600 text-white' : 'text-slate-400 hover:text-white'}`}>
                  <Icon className="h-4 w-4" aria-hidden />{label}
                  {tabLocked(id) && <Crown className="h-3.5 w-3.5 text-amber-300" aria-label="Premium" data-testid={`qr-tab-${id}-premium`} />}
                </button>
              ))}
            </div>

            {source === 'url' ? (
              <div className="mt-4">
                <label htmlFor="qr-url" className="mb-1 block text-xs font-semibold text-slate-300">{tx('Link (URL)')}</label>
                <input id="qr-url" className={field} value={urlText} onChange={(e) => setUrlText(e.target.value)} placeholder="https://aia.cdc.org.ge/en" inputMode="url" autoComplete="off" spellCheck={false} data-testid="qr-url" />
                {urlError && <p role="alert" className="mt-2 text-sm text-red-300">{tx(urlError)}</p>}
              </div>
            ) : source === 'pdf' ? null : !maxMbFor(source) ? (
              <div className="mt-4"><QrUploadLocked kind={source} locale={locale === 'ka' ? 'ka' : 'en'} onChoosePlan={() => setPaywall(source === 'video' ? 'video' : 'upload')} /></div>
            ) : (
              <div className="mt-4">
                <input ref={fileRef} type="file" id="qr-file" accept={QR_UPLOAD_LIMITS[source].accept} className="sr-only" onChange={(e) => upload(e.target.files?.[0])} disabled={uploading} />
                <label htmlFor="qr-file" className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-600 bg-slate-950 px-4 py-8 text-center text-sm text-slate-300 hover:border-cyan-400 ${uploading ? 'pointer-events-none opacity-60' : ''}`}>
                  {uploading ? <Loader2 className="h-6 w-6 animate-spin text-cyan-300" aria-hidden /> : <Upload className="h-6 w-6 text-cyan-300" aria-hidden />}
                  <span className="font-bold">{source === 'image' ? tx('Choose a photo') : source === 'document' ? tx('Choose a document') : tx('Choose a video')}</span>
                  <span className="text-xs text-slate-500">{QR_UPLOAD_LIMITS[source].formats} · {tx('max')} {maxMbFor(source)} MB</span>
                </label>
                {uploading && (
                  <div className="mt-3" role="progressbar" aria-valuenow={progress ?? 0} aria-valuemin={0} aria-valuemax={100}>
                    <div className="h-1.5 overflow-hidden rounded-full bg-slate-800"><div className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-fuchsia-500 transition-all" style={{ width: `${progress}%` }} /></div>
                    <p className="mt-1 text-xs text-slate-400">{tx('Uploading…')} {progress}%</p>
                  </div>
                )}
                {uploadError && <p role="alert" className="mt-2 text-sm text-red-300">{uploadError}</p>}
                {uploaded[source] && !uploading && <p className="mt-2 break-all text-xs text-emerald-300" data-testid="qr-uploaded-url">{tx('Uploaded')}: {uploaded[source]}</p>}
                {!uploading && brandingToggle}
                {isPublic && <QrUploadUsage status={billing} locale={locale === 'ka' ? 'ka' : 'en'} />}
              </div>
            )}
            <div hidden={source !== 'pdf'}>
              {pdfLocked ? (
                <div className="mt-4"><QrUploadLocked kind="pdf" locale={locale === 'ka' ? 'ka' : 'en'} onChoosePlan={() => setPaywall('upload')} /></div>
              ) : (
              <ImagesToPdfPanel
                lang={lang}
                limits={pdfLimits}
                isFree={pdfIsFree}
                ready={!isPublic || billing !== null || billingFailed}
                result={pdfResult}
                onResult={(result) => {
                  setPdfResult(result);
                  setUploaded((u) => ({ ...u, pdf: result ? result.viewerUrl || result.url : '' }));
                  setViewer((v) => ({ ...v, pdf: viewerOf(result) }));
                  if (result && isPublic) void refreshBilling();
                }}
                onChoosePlan={() => setPaywall('pdf')}
                onPlanLimit={() => { if (isPublic) void refreshBilling(); }}
                onPlanRequired={() => { setPaywall('upload'); if (isPublic) void refreshBilling(); }}
              />
              )}
              {/* This block stays mounted (hidden) on other tabs: render the switch only here on the PDF tab, never twice. */}
              {source === 'pdf' && brandingToggle}
              {isPublic && <QrUploadUsage status={billing} locale={locale === 'ka' ? 'ka' : 'en'} />}
            </div>
          </section>

          <section className={panel} aria-label={tx('Style')}>
            <h2 className="text-sm font-bold text-white">{tx('Colours')}</h2>
            <div className="mt-3 flex flex-wrap gap-2">
              {PRESETS.map((p) => {
                const on = style.blockColor === p.style.blockColor && style.bgColor === p.style.bgColor && style.accent === p.style.accent;
                return <button key={p.id} type="button" className={chip(on)} aria-pressed={on} onClick={() => setStyle((s) => ({ ...s, ...p.style }))}>{tx(p.label)}</button>;
              })}
            </div>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              {([['blockColor', tx('Block colour')], ['bgColor', tx('Background colour')]] as const).map(([key, label]) => (
                <label key={key} className="flex items-center gap-3 text-sm text-slate-200">
                  <input type="color" value={style[key]} onChange={(e) => setColor(key)(e.target.value)} className="h-9 w-12 cursor-pointer rounded border border-slate-600 bg-transparent" aria-label={label} />
                  <span>{label}<span className="ml-2 font-mono text-xs text-slate-500">{style[key]}</span></span>
                </label>
              ))}
            </div>
            <div className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm text-slate-200">
              <label className="flex cursor-pointer items-center gap-2"><input type="checkbox" className="h-4 w-4 accent-cyan-400" checked={style.transparentBg} onChange={(e) => setStyle((s) => ({ ...s, transparentBg: e.target.checked }))} />{tx('Transparent background')}</label>
            </div>

            <div className="mt-4" role="group" aria-label={tx('Centre logo')}>
              <p className="mb-1.5 text-xs font-semibold text-slate-300">{tx('Centre logo')}</p>
              <div className="flex flex-wrap items-center gap-1.5">
                <button type="button" className={chip(style.logo && !style.logoImage)} aria-pressed={style.logo && !style.logoImage} onClick={() => { setLogoError(null); setStyle((s) => ({ ...s, logo: true, logoImage: null })); }} data-testid="qr-logo">{tx('AIA logo')}</button>
                <input ref={logoRef} type="file" id="qr-logo-file" accept={LOGO_ACCEPT} className="sr-only" onChange={(e) => pickLogo(e.target.files?.[0])} data-testid="qr-logo-file" />
                <label htmlFor="qr-logo-file" className={`inline-flex cursor-pointer items-center gap-1.5 ${chip(Boolean(style.logoImage))}`}><Upload className="h-3.5 w-3.5" aria-hidden />{tx('Upload logo')}</label>
                <button type="button" className={chip(false)} disabled={!style.logo} onClick={() => { setLogoError(null); setStyle((s) => ({ ...s, logo: false, logoImage: null })); }} data-testid="qr-logo-remove">{tx('Remove logo')}</button>
                {style.logoImage && <img src={style.logoImage} alt={tx('Your logo')} className="ml-1 h-8 w-8 rounded bg-white object-contain p-0.5" />}
              </div>
              <p className="mt-1.5 text-xs text-slate-500">PNG, JPG, WebP, SVG · {tx('max')} {LOGO_MAX_MB} MB · {tx('The logo stays in your browser.')}</p>
              {logoError && <p role="alert" className="mt-1.5 text-sm text-red-300">{logoError}</p>}
            </div>

            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <div>
                <p className="mb-1.5 text-xs font-semibold text-slate-300">{tx('Error correction')}</p>
                <div className="flex gap-1.5" role="group" aria-label={tx('Error correction')}>
                  {EC_LEVELS.map((l) => <button key={l} type="button" className={chip(usedEc === l)} aria-pressed={usedEc === l} disabled={style.logo && l === 'M'} onClick={() => setEc(l)}>{l}</button>)}
                </div>
                {style.logo && <p className="mt-1.5 text-xs text-slate-500">{tx('With a centre logo use level Q or H (H is recommended).')}</p>}
              </div>
              <div>
                <p className="mb-1.5 text-xs font-semibold text-slate-300">{tx('Size')}</p>
                <div className="flex gap-1.5" role="group" aria-label={tx('Size')}>
                  {SIZES.map((s) => <button key={s} type="button" className={chip(size === s)} aria-pressed={size === s} onClick={() => setSize(s)}>{s}px</button>)}
                </div>
              </div>
            </div>
          </section>
        </div>

        <aside className={`${panel} h-fit lg:sticky lg:top-4`} aria-label={tx('Preview')}>
          <div className="aspect-square w-full overflow-hidden rounded-xl border border-slate-700" style={{ background: bgPreview ?? '#020617' }} data-testid="qr-preview">
            {built.build ? (
              <MicroLegoQrRenderer root={built.build.root} label={tx('QR code')} />
            ) : (
              <div className="flex h-full items-center justify-center px-6 text-center text-sm text-slate-500">
                {built.error ? <span role="alert" className="text-red-300">{tx(built.error)}</span> : source === 'url' ? tx('Enter a link and the QR code appears here.') : source === 'pdf' ? tx('Create the PDF and the QR code appears here.') : tx('Upload a file and the QR code appears here.')}
              </div>
            )}
          </div>

          {built.build && (contrast.level === 'fail' || contrast.level === 'low') && (
            <p role="alert" className="mt-3 flex gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-200" data-testid="qr-contrast-warning">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              {contrast.level === 'fail' ? tx('Contrast is too low. This code will probably not scan. Pick colours that differ more.') : tx('Contrast is low. Some scanners may struggle. Pick colours that differ more.')} ({contrast.ratio?.toFixed(1)}:1)
            </p>
          )}
          {built.build && contrast.level === 'unknown' && <p className="mt-3 text-xs text-slate-400">{tx('Transparent background: place the code on a surface that contrasts with the blocks.')}</p>}
          {built.build && contrast.inverted && contrast.level !== 'fail' && <p className="mt-3 text-xs text-slate-400">{tx('Light blocks on a dark background scan on phones, but some older scanners need a dark code on a light background.')}</p>}

          {built.build && <p className="mt-3 text-xs text-slate-500">{built.build.modules}×{built.build.modules} · {tx('level')} {usedEc}</p>}
          {exportError && <p role="alert" className="mt-3 text-sm text-red-300">{exportError}</p>}

          {isPublic && <QrBillingBanner status={billing} locale={locale === 'ka' ? 'ka' : 'en'} />}
          {brandingAfterPlanNote && <p role="status" className="mt-3 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200" data-testid="qr-branding-after-plan">{brandingAfterPlanNote}</p>}
          {paywall && (
            <QrPaywall
              reason={paywall}
              locale={locale === 'ka' ? 'ka' : 'en'}
              busy={checkoutBusy}
              onClose={() => setPaywall(false)}
              onPick={async (plan) => {
                setCheckoutBusy(plan);
                try {
                  const redirectUrl = await startQrCheckout(plan, locale);
                  const store = browserKeyStore();
                  if (paywall === 'branding' && brandingPending.current && store) rememberBrandingAfterPlan(store, brandingPending.current);
                  window.location.href = redirectUrl;
                }
                catch { setExportError(locale === 'ka' ? 'გადახდის დაწყება ვერ მოხერხდა.' : 'Could not start the payment.'); setPaywall(false); }
                finally { setCheckoutBusy(null); }
              }}
            />
          )}
          <div className="mt-4 grid grid-cols-2 gap-2">
            <button type="button" disabled={!built.build || busy !== null} onClick={() => exportAs('png')} data-testid="qr-download-png" className="inline-flex items-center justify-center gap-2 rounded-lg bg-cyan-500 px-3 py-2 text-sm font-bold text-slate-950 hover:bg-cyan-400 disabled:cursor-not-allowed disabled:opacity-40">
              {busy === 'png' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Download className="h-4 w-4" aria-hidden />}PNG
            </button>
            <button type="button" disabled={!built.build || busy !== null} onClick={() => exportAs('svg')} data-testid="qr-download-svg" className="inline-flex items-center justify-center gap-2 rounded-lg bg-violet-600 px-3 py-2 text-sm font-bold text-white hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-40">
              {busy === 'svg' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Download className="h-4 w-4" aria-hidden />}SVG
            </button>
            <button type="button" disabled={!target} onClick={copy} data-testid="qr-copy" className="col-span-2 inline-flex items-center justify-center gap-2 rounded-lg border border-slate-600 px-3 py-2 text-sm font-semibold text-slate-100 hover:border-cyan-400 disabled:cursor-not-allowed disabled:opacity-40">
              {copied ? <Check className="h-4 w-4 text-emerald-300" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}{copied ? tx('Copied') : tx('Copy link')}
            </button>
          </div>
        </aside>
      </div>
    </div>
  );
}
