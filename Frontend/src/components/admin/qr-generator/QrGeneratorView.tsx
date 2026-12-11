// Admin -> Tools -> QR generator: a QR code in a micro-LEGO style (every module a tiny block with a stud; the three finder squares stay
// solid and standard so every scanner reads it). Source: a link, or an uploaded photo / video whose public URL becomes the code.
// Controls: error correction M / Q / H, size 512 / 1024 / 2048 px, colours, optional AIA emblem (forces H), PNG / SVG download,
// copy link and a live contrast warning. Drawing + export: qrExportUtils.ts, MicroLegoQrRenderer.tsx. Upload: services/adminMediaService.ts.
// Two variants of the SAME component: 'admin' (this page's original: link + photo + video uploads, admin language) and 'public' (the free tool
// /tools/qr-generator for signed-in users: LINK ONLY, so nobody can fill the public storage, and the page title comes from the tool page;
// texts follow the site language, Georgian or English). The AIA emblem is off by default in both and can be switched on.
import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Check, Copy, Download, Film, ImagePlus, Link2, Loader2, Upload } from 'lucide-react';
import MicroLegoQrRenderer from './MicroLegoQrRenderer';
import { MEDIA_LIMITS, uploadAdminMedia, validateMediaFile, type MediaKind } from '../../../services/adminMediaService';
import {
  analyzeContrast, buildMicroLegoQr, copyText, downloadBlob, effectiveEc, isHex, serializeSvg, svgToPngBlob, validateQrUrl,
  type EcLevel, type QrStyle,
} from './qrExportUtils';

const QR_PAID_STARTS_AT = new Date('2027-04-01T00:00:00+04:00');
function qrAuthHeaders(): Record<string, string> { const h: Record<string, string> = { 'Content-Type': 'application/json' }; if (typeof window !== 'undefined') { const t = localStorage.getItem('token') || localStorage.getItem('accessToken'); if (t) h.Authorization = 'Bearer ' + t; } return h; }
import { useRouter } from 'next/router';
import { at } from '../../../i18n/admin';
import { KA } from '../../../i18n/admin/ka';

type Source = 'url' | 'image' | 'video';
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
  const [source, setSource] = useState<Source>('url');
  const [urlText, setUrlText] = useState('');
  const [uploaded, setUploaded] = useState<{ image: string; video: string }>({ image: '', video: '' });
  const [progress, setProgress] = useState<number | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [ec, setEc] = useState<EcLevel>('H');
  const [size, setSize] = useState<(typeof SIZES)[number]>(1024);
  const [style, setStyle] = useState<QrStyle>({ ...PRESETS[0].style, transparentBg: false, logo: false });
  const [busy, setBusy] = useState<null | 'png' | 'svg'>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [qrBilling, setQrBilling] = useState({ isFreePeriod: Date.now() < QR_PAID_STARTS_AT.getTime(), availableCredits: 0 });
  const [unlockedTargets,setUnlockedTargets]=useState<Record<string,true>>({});
  useEffect(()=>{let a=true;fetch('/api/payments/qr-code/status',{credentials:'include',headers:qrAuthHeaders()}).then(r=>r.ok?r.json():null).then(d=>{if(a&&d)setQrBilling({isFreePeriod:Boolean(d.isFreePeriod),availableCredits:Number(d.availableCredits||0)});}).catch(()=>{});return()=>{a=false;};},[]);
  const fileRef = useRef<HTMLInputElement>(null);

  // The text that goes into the code: the typed link, or the public URL of the upload for the current tab.
  const check = source === 'url' ? (urlText.trim() ? validateQrUrl(urlText) : null) : uploaded[source] ? ({ ok: true, url: uploaded[source] } as const) : null;
  const target = check && check.ok ? check.url : '';
  const urlError = source === 'url' && check && !check.ok ? check.error : null;

  const built = useMemo(() => {
    if (!target) return { build: null, error: null as string | null };
    try { return { build: buildMicroLegoQr(target, ec, style), error: null }; } catch { return { build: null, error: 'The link is too long for this error correction level. Use a shorter link or a lower level.' }; }
  }, [target, ec, style]);

  const contrast = analyzeContrast(style);
  const usedEc = effectiveEc(ec, style.logo);

  const upload = async (file: File | undefined) => {
    if (!file || source === 'url') return;
    const kind: MediaKind = source;
    const problem = validateMediaFile(file, kind);
    if (problem) { setUploadError(tx(problem)); return; }
    setUploadError(null);
    setProgress(0);
    try {
      const url = await uploadAdminMedia(file, kind, setProgress);
      setUploaded((u) => ({ ...u, [kind]: url }));
    } catch (e) {
      const message = (e as { response?: { data?: { message?: string } } })?.response?.data?.message;
      setUploadError(message ? tx(message) : tx('Upload failed. Please try again.'));
    } finally {
      setProgress(null);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const exportAs = async (format: 'png' | 'svg') => {
    if (!built.build) return;
    setBusy(format);
    setExportError(null);
    try {
      const alreadyUnlocked = Boolean(target && unlockedTargets[target]); if (!qrBilling.isFreePeriod && !alreadyUnlocked) { const cRes = await fetch('/api/payments/qr-code/consume', { method: 'POST', credentials: 'include', headers: qrAuthHeaders() }); if (cRes.status === 402) { const bRes = await fetch('/api/payments/qr-code/checkout', { method: 'POST', credentials: 'include', headers: qrAuthHeaders() }); const bData = await bRes.json().catch(() => null); if (bRes.ok && bData?.redirectUrl) { window.location.href = bData.redirectUrl; return; } setExportError(locale === 'ka' ? 'გადახდის დაწყება ვერ მოხერხდა (1 ₾).' : 'Could not start 1 GEL payment.'); return; } if (!cRes.ok) { setExportError(tx('Export failed. Please try again.')); return; } const cData = await cRes.json().catch(() => ({})); if (target) setUnlockedTargets(prev => ({ ...prev, [target]: true })); if (typeof cData.remaining === 'number') setQrBilling(prev => ({ ...prev, availableCredits: cData.remaining })); }
      const name = `aia-qr-${usedEc}-${size}`;
      if (format === 'svg') downloadBlob(new Blob([serializeSvg(built.build.root, size)], { type: 'image/svg+xml' }), `${name}.svg`);
      else downloadBlob(await svgToPngBlob(serializeSvg(built.build.root, size), size), `${name}.png`);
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
    { id: 'url', label: tx('Link'), icon: Link2 }, { id: 'image', label: tx('Photo'), icon: ImagePlus }, { id: 'video', label: tx('Video'), icon: Film },
  ];
  const uploading = progress !== null;
  const bgPreview = style.transparentBg ? 'repeating-conic-gradient(#334155 0% 25%, #1e293b 0% 50%) 50% / 20px 20px' : undefined;

  return (
    <div className="max-w-6xl space-y-6">
      {!isPublic && (
        <header>
          <h1 className="text-2xl font-black text-gray-900">{tx('QR generator')}</h1>
          <p className="mt-1 text-sm text-gray-600">{tx('Micro-LEGO QR codes from a link, a photo or a video.')}</p>
        </header>
      )}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
        <div className="space-y-5">
          <section className={panel} aria-label={tx('Source')}>
            {!isPublic && <div role="tablist" aria-label={tx('Source')} className="flex gap-1 rounded-lg bg-slate-950 p-1">
              {tabs.map(({ id, label, icon: Icon }) => (
                <button key={id} role="tab" type="button" aria-selected={source === id} onClick={() => { setSource(id); setUploadError(null); }} data-testid={`qr-tab-${id}`}
                  className={`flex flex-1 items-center justify-center gap-2 rounded-md px-3 py-2 text-sm font-bold ${source === id ? 'bg-gradient-to-r from-cyan-500 to-violet-600 text-white' : 'text-slate-400 hover:text-white'}`}>
                  <Icon className="h-4 w-4" aria-hidden />{label}
                </button>
              ))}
            </div>}

            {source === 'url' ? (
              <div className="mt-4">
                <label htmlFor="qr-url" className="mb-1 block text-xs font-semibold text-slate-300">{tx('Link (URL)')}</label>
                <input id="qr-url" className={field} value={urlText} onChange={(e) => setUrlText(e.target.value)} placeholder="https://aia.cdc.org.ge/en" inputMode="url" autoComplete="off" spellCheck={false} data-testid="qr-url" />
                {urlError && <p role="alert" className="mt-2 text-sm text-red-300">{tx(urlError)}</p>}
              </div>
            ) : (
              <div className="mt-4">
                <input ref={fileRef} type="file" id="qr-file" accept={MEDIA_LIMITS[source].accept} className="sr-only" onChange={(e) => upload(e.target.files?.[0])} disabled={uploading} />
                <label htmlFor="qr-file" className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-600 bg-slate-950 px-4 py-8 text-center text-sm text-slate-300 hover:border-cyan-400 ${uploading ? 'pointer-events-none opacity-60' : ''}`}>
                  {uploading ? <Loader2 className="h-6 w-6 animate-spin text-cyan-300" aria-hidden /> : <Upload className="h-6 w-6 text-cyan-300" aria-hidden />}
                  <span className="font-bold">{source === 'image' ? tx('Choose a photo') : tx('Choose a video')}</span>
                  <span className="text-xs text-slate-500">{source === 'image' ? 'PNG, JPG, WebP' : 'MP4, WebM'} · {tx('max')} {MEDIA_LIMITS[source].maxMb} MB</span>
                </label>
                {uploading && (
                  <div className="mt-3" role="progressbar" aria-valuenow={progress ?? 0} aria-valuemin={0} aria-valuemax={100}>
                    <div className="h-1.5 overflow-hidden rounded-full bg-slate-800"><div className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-fuchsia-500 transition-all" style={{ width: `${progress}%` }} /></div>
                    <p className="mt-1 text-xs text-slate-400">{tx('Uploading…')} {progress}%</p>
                  </div>
                )}
                {uploadError && <p role="alert" className="mt-2 text-sm text-red-300">{uploadError}</p>}
                {uploaded[source] && !uploading && <p className="mt-2 break-all text-xs text-emerald-300" data-testid="qr-uploaded-url">{tx('Uploaded')}: {uploaded[source]}</p>}
              </div>
            )}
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
              <label className="flex cursor-pointer items-center gap-2"><input type="checkbox" role="switch" className="h-4 w-4 accent-cyan-400" checked={style.logo} onChange={(e) => setStyle((s) => ({ ...s, logo: e.target.checked }))} data-testid="qr-logo" />{tx('AIA emblem in the centre')}</label>
            </div>

            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <div>
                <p className="mb-1.5 text-xs font-semibold text-slate-300">{tx('Error correction')}</p>
                <div className="flex gap-1.5" role="group" aria-label={tx('Error correction')}>
                  {EC_LEVELS.map((l) => <button key={l} type="button" className={chip(usedEc === l)} aria-pressed={usedEc === l} disabled={style.logo && l !== 'H'} onClick={() => setEc(l)}>{l}</button>)}
                </div>
                {style.logo && <p className="mt-1.5 text-xs text-slate-500">{tx('The emblem needs level H.')}</p>}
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
                {built.error ? <span role="alert" className="text-red-300">{tx(built.error)}</span> : source === 'url' ? tx('Enter a link and the QR code appears here.') : tx('Upload a file and the QR code appears here.')}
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

          {isPublic && (
            <p className="mt-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200" data-testid="qr-billing">
              {qrBilling.isFreePeriod
                ? (locale === 'ka' ? '2027 წლის 31 მარტის ჩათვლით უფასოა • 1 აპრილიდან: 1 ₾ ერთ უვადო QR კოდზე' : 'Free until Mar 31, 2027 • From April 1: 1 GEL per lifetime QR code')
                : (locale === 'ka' ? 'ფასი: 1 ₾ ერთ უვადო QR კოდზე' : 'Price: 1 GEL per lifetime QR code')}
            </p>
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
