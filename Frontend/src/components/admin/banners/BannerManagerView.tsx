// Admin -> Content -> Main banner: the Aia landing banner in two independent slots (Georgian site / every other language), each with an
// image upload (PNG, JPG, WebP), an optional title + slogan overlay behind a switch, a KA / EN preview that uses the public component,
// and one Save. Stored as SiteContent page "aia-banner" (GET /api/site-content, PUT /api/admin/cms). States: loading, error + retry,
// empty slot, uploading with progress, saved.
import { useCallback, useEffect, useRef, useState } from 'react';
import { ImagePlus, Loader2, Save, Sparkles, Trash2 } from 'lucide-react';
import AiaBannerView from '../../aia/AiaBannerView';
import { getAdminSiteContent, updateSiteContent } from '../../../services/siteContentService';
import { bannerErrorMessage, localizeBanner } from '../../../services/bannerLocalizeService';
import { MEDIA_LIMITS, uploadAdminMedia, validateMediaFile } from '../../../services/adminMediaService';
import { EMPTY_BANNER, bannerCandidates, isBannerActive, normalizeBanner, type AiaBannerContent, type AiaBannerLang, type AiaBannerSlot } from '../../../utils/aiaBanner';
import { at } from '../../../i18n/admin';
import PrintedTextInput, { canGenerate, printedTextToInput, type PrintedText } from '../imageField/PrintedTextInput';

const PAGE = 'aia-banner';
const card = 'rounded-2xl border border-slate-700/70 bg-slate-900 p-5 text-slate-100 shadow-lg shadow-black/20';
const input = 'w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none focus:ring-1 focus:ring-cyan-400 disabled:opacity-50';

function SlotEditor({ lang, slot, onChange, kaSlot }: { lang: AiaBannerLang; slot: AiaBannerSlot; onChange: (next: AiaBannerSlot) => void; kaSlot?: AiaBannerSlot }) {
  const [generating, setGenerating] = useState(false);
  // Until edited, the box offers the Georgian banner's own overlay text (when it has any).
  const [typed, setTyped] = useState<PrintedText | null>(null);
  const printed: PrintedText = typed ?? { text: kaSlot?.showText ? [kaSlot.title, kaSlot.slogan].filter(Boolean).join('\n') : '', noText: false };
  const fileRef = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const uploading = progress !== null;

  const pick = async (file: File | undefined) => {
    if (!file) return;
    const problem = validateMediaFile(file, 'image');
    if (problem) { setError(at(problem)); return; }
    setError(null);
    setProgress(0);
    try {
      const url = await uploadAdminMedia(file, 'image', setProgress);
      onChange({ ...slot, imageUrl: url });
    } catch (e) {
      const message = (e as { response?: { data?: { message?: string } } })?.response?.data?.message;
      setError(message ? at(message) : at('Upload failed. Please try again.'));
    } finally {
      setProgress(null);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  // EN slot only: draw the English banner from the Georgian one (same look, English text). The admin reviews it before saving.
  const generateEn = async () => {
    if (!kaSlot?.imageUrl || generating || !canGenerate(printed)) return;
    setError(null);
    setGenerating(true);
    try {
      const out = await localizeBanner({ sourceUrl: kaSlot.imageUrl, ...printedTextToInput(printed) });
      onChange({ ...slot, imageUrl: out.url, ...(kaSlot.showText && !slot.title && !slot.slogan ? { showText: true, title: out.titleEn, slogan: out.descriptionEn } : {}) });
    } catch (e) {
      setError(at(bannerErrorMessage(e, 'English banner generation failed. Please try again.')));
    } finally {
      setGenerating(false);
    }
  };

  const title = lang === 'ka' ? at('Georgian banner (ka)') : at('International / English banner (en, fallback)');
  const hint = lang === 'ka' ? at('Shown when the site language is Georgian.') : at('Shown in every other language, and when the Georgian banner is empty.');
  return (
    <section className={card} aria-label={title} data-testid={`banner-slot-${lang}`}>
      <h2 className="text-base font-bold text-white">{title}</h2>
      <p className="mt-0.5 text-xs text-slate-400">{hint}</p>

      <div className="mt-4 overflow-hidden rounded-xl border border-dashed border-slate-600 bg-slate-950">
        {slot.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- admin preview of a CDN upload
          <img src={slot.imageUrl} alt="" className="block max-h-44 w-full object-cover" />
        ) : (
          <div className="flex h-32 items-center justify-center px-4 text-center text-sm text-slate-500">{at('No image yet. This slot falls back to the other banner.')}</div>
        )}
      </div>

      {lang === 'en' && kaSlot?.imageUrl && (
        <div className="mt-3"><PrintedTextInput dark value={printed} onChange={setTyped} /></div>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <input ref={fileRef} type="file" accept={MEDIA_LIMITS.image.accept} className="sr-only" id={`banner-file-${lang}`} onChange={(e) => pick(e.target.files?.[0])} disabled={uploading} />
        <label htmlFor={`banner-file-${lang}`} className={`inline-flex cursor-pointer items-center gap-2 rounded-lg bg-cyan-500 px-3.5 py-2 text-sm font-bold text-slate-950 hover:bg-cyan-400 ${uploading ? 'pointer-events-none opacity-60' : ''}`}>
          {uploading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <ImagePlus className="h-4 w-4" aria-hidden />}
          {slot.imageUrl ? at('Replace image') : at('Upload image')}
        </label>
        {slot.imageUrl && !uploading && (
          <button type="button" onClick={() => onChange({ ...slot, imageUrl: '' })} className="inline-flex items-center gap-2 rounded-lg border border-slate-600 px-3 py-2 text-sm font-semibold text-slate-200 hover:border-red-400 hover:text-red-300">
            <Trash2 className="h-4 w-4" aria-hidden />{at('Remove')}
          </button>
        )}
        {lang === 'en' && kaSlot?.imageUrl && !uploading && (
          <button type="button" onClick={generateEn} disabled={generating || !canGenerate(printed)} className="inline-flex items-center gap-2 rounded-lg border border-cyan-500/60 px-3 py-2 text-sm font-semibold text-cyan-200 hover:bg-cyan-500/10 disabled:opacity-60">
            {generating ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Sparkles className="h-4 w-4" aria-hidden />}
            {generating ? at('Generating…') : at('Generate English banner from the Georgian one')}
          </button>
        )}
        <span className="text-xs text-slate-500">PNG, JPG, WebP · {at('max')} {MEDIA_LIMITS.image.maxMb} MB</span>
      </div>
      {uploading && (
        <div className="mt-3" role="progressbar" aria-valuenow={progress ?? 0} aria-valuemin={0} aria-valuemax={100}>
          <div className="h-1.5 overflow-hidden rounded-full bg-slate-800"><div className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-fuchsia-500 transition-all" style={{ width: `${progress}%` }} /></div>
          <p className="mt-1 text-xs text-slate-400">{at('Uploading…')} {progress}%</p>
        </div>
      )}
      {error && <p role="alert" className="mt-3 text-sm text-red-300">{error}</p>}

      <label className="mt-5 flex cursor-pointer items-center gap-3 text-sm font-semibold text-slate-100">
        <input type="checkbox" role="switch" checked={slot.showText} onChange={(e) => onChange({ ...slot, showText: e.target.checked })} className="h-4 w-4 accent-cyan-400" />
        {at('Show title and slogan on the banner')}
      </label>
      <div className="mt-3 grid gap-3">
        <div>
          <label htmlFor={`banner-title-${lang}`} className="mb-1 block text-xs font-semibold text-slate-300">{at('Title')}</label>
          <input id={`banner-title-${lang}`} className={input} maxLength={120} disabled={!slot.showText} value={slot.title} onChange={(e) => onChange({ ...slot, title: e.target.value })}
            placeholder={lang === 'ka' ? 'AIA: თქვენი პერსონალური ციფრული მენტორი' : 'AIA: Your Personal Digital Mentor'} />
        </div>
        <div>
          <label htmlFor={`banner-slogan-${lang}`} className="mb-1 block text-xs font-semibold text-slate-300">{at('Slogan')}</label>
          <input id={`banner-slogan-${lang}`} className={input} maxLength={200} disabled={!slot.showText} value={slot.slogan} onChange={(e) => onChange({ ...slot, slogan: e.target.value })}
            placeholder={lang === 'ka' ? 'ააწყვე პრაქტიკული უნარები მოდულურად.' : 'Build practical skills module by module.'} />
        </div>
      </div>

      <div className="mt-5 border-t border-slate-700/70 pt-4">
        <h3 className="text-sm font-bold text-white">{at('Button on the banner')}</h3>
        <p className="mt-0.5 text-xs text-slate-400">{at('Shown only when both the text and the link are filled.')}</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor={`banner-cta-label-${lang}`} className="mb-1 block text-xs font-semibold text-slate-300">{at('Button text')}</label>
            <input id={`banner-cta-label-${lang}`} className={input} maxLength={40} value={slot.ctaLabel} onChange={(e) => onChange({ ...slot, ctaLabel: e.target.value })}
              placeholder={lang === 'ka' ? 'დაიწყე უფასოდ' : 'Start for free'} />
          </div>
          <div>
            <label htmlFor={`banner-cta-url-${lang}`} className="mb-1 block text-xs font-semibold text-slate-300">{at('Button link')}</label>
            <input id={`banner-cta-url-${lang}`} className={input} maxLength={2048} value={slot.ctaUrl} onChange={(e) => onChange({ ...slot, ctaUrl: e.target.value })} placeholder="/skill-test" inputMode="url" spellCheck={false} />
          </div>
        </div>
      </div>
    </section>
  );
}

export default function BannerManagerView() {
  const [draft, setDraft] = useState<AiaBannerContent>(EMPTY_BANNER);
  const [saved, setSaved] = useState<AiaBannerContent>(EMPTY_BANNER);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [previewLang, setPreviewLang] = useState<AiaBannerLang>('ka');
  const [broken, setBroken] = useState<string[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(false);
    try {
      const row = await getAdminSiteContent<unknown>(PAGE);
      const content = normalizeBanner(row?.content);
      setDraft(content);
      setSaved(content);
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  const active = isBannerActive(draft);
  const invalidWindow = !!draft.activeFrom && !!draft.activeTo && draft.activeTo < draft.activeFrom;
  const patch = (lang: AiaBannerLang) => (next: AiaBannerSlot) => { setSaveMsg(null); setDraft((d) => ({ ...d, [lang]: next })); };

  const save = async () => {
    setSaving(true);
    setSaveMsg(null);
    try {
      await updateSiteContent(PAGE, draft);
      setSaved(draft);
      setSaveMsg({ ok: true, text: at('Saved. The new banner is live on the site.') });
    } catch (e) {
      const data = (e as { response?: { data?: { message?: string; errors?: { message?: string }[] } } })?.response?.data;
      setSaveMsg({ ok: false, text: data?.message ? at(data.message) : data?.errors?.[0]?.message ?? at('Saving failed. Please try again.') });
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <p className="text-sm text-gray-500" role="status">{at('Loading…')}</p>;
  if (loadError) {
    return (
      <div role="alert" className="flex max-w-3xl items-center justify-between rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
        <span>{at('Unable to load the banner settings.')}</span>
        <button type="button" onClick={load} className="font-medium underline">{at('Retry')}</button>
      </div>
    );
  }

  // The preview reuses the public selection rule, so "KA" shows what a Georgian visitor gets and "EN" what everyone else gets.
  const shown = bannerCandidates(draft, previewLang).find((c) => !broken.includes(c.slot.imageUrl));

  return (
    <div className="max-w-6xl space-y-6">
      <header>
        <h1 className="text-2xl font-black text-gray-900">{at('Main banner')}</h1>
        <p className="mt-1 text-sm text-gray-600">{at('The cover image above the Aia landing page. Upload one for Georgian and one for every other language.')}</p>
      </header>

      <div className="grid gap-5 lg:grid-cols-2">
        <SlotEditor lang="ka" slot={draft.ka} onChange={patch('ka')} />
        <SlotEditor lang="en" slot={draft.en} onChange={patch('en')} kaSlot={draft.ka} />
      </div>

      <section className={card} aria-label={at('Active period')}>
        <h2 className="text-base font-bold text-white">{at('Active period')}</h2>
        <p className="mt-0.5 text-xs text-slate-400">{at('The banner is shown only between these days (UTC, both included). Leave empty for no limit.')}</p>
        <div className="mt-3 grid gap-3 sm:max-w-md sm:grid-cols-2">
          <div>
            <label htmlFor="banner-from" className="mb-1 block text-xs font-semibold text-slate-300">{at('Start date')}</label>
            <input id="banner-from" type="date" className={input} value={draft.activeFrom} onChange={(e) => { setSaveMsg(null); setDraft((d) => ({ ...d, activeFrom: e.target.value })); }} />
          </div>
          <div>
            <label htmlFor="banner-to" className="mb-1 block text-xs font-semibold text-slate-300">{at('End date')}</label>
            <input id="banner-to" type="date" className={input} value={draft.activeTo} min={draft.activeFrom || undefined} onChange={(e) => { setSaveMsg(null); setDraft((d) => ({ ...d, activeTo: e.target.value })); }} />
          </div>
        </div>
        <p className={`mt-3 text-xs font-semibold ${active ? 'text-emerald-300' : 'text-amber-300'}`} data-testid="banner-active-status">
          {active ? at('Active today.') : at('Not active today: the landing page shows no banner.')}
        </p>
        {invalidWindow && <p role="alert" className="mt-2 text-sm text-red-300">{at('The end date must not precede the start date.')}</p>}
      </section>

      <section className={card} aria-label={at('Preview')}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-bold text-white">{at('Preview')}</h2>
          <div role="tablist" aria-label={at('Preview language')} className="flex gap-1 rounded-lg bg-slate-950 p-1">
            {(['ka', 'en'] as const).map((lang) => (
              <button key={lang} role="tab" type="button" aria-selected={previewLang === lang} onClick={() => setPreviewLang(lang)}
                className={`rounded-md px-3 py-1 text-xs font-bold ${previewLang === lang ? 'bg-violet-600 text-white' : 'text-slate-400 hover:text-white'}`}>
                {lang === 'ka' ? at('Georgian site') : at('Other languages')}
              </button>
            ))}
          </div>
        </div>
        <div className="mt-4 overflow-hidden rounded-xl border border-slate-700">
          {shown ? <AiaBannerView slot={shown.slot} alt="Aia" onBroken={() => setBroken((b) => [...b, shown.slot.imageUrl])} /> : (
            <div className="flex h-32 items-center justify-center text-sm text-slate-500">{at('No banner. The landing page shows no banner at all.')}</div>
          )}
        </div>
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={save} disabled={!dirty || saving || invalidWindow} data-testid="banner-save"
          className="inline-flex items-center gap-2 rounded-lg bg-violet-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-50">
          {saving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Save className="h-4 w-4" aria-hidden />}{at('Save')}
        </button>
        {dirty && !saving && <span className="text-xs text-amber-600">{at('Unsaved changes')}</span>}
        {saveMsg && <span role={saveMsg.ok ? 'status' : 'alert'} className={`text-sm font-semibold ${saveMsg.ok ? 'text-emerald-600' : 'text-red-600'}`}>{saveMsg.text}</span>}
      </div>
    </div>
  );
}
