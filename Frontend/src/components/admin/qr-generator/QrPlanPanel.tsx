// Billing UI of the public LEGO QR tool: the free-code counter ("უფასო კოდები: X / 5") with the plan line (during the promo until
// 31 March 2027: "უფასო 31 მარტამდე" with today's codes left, no prices), and the paywall dialog that
// offers the monthly (29 GEL) and annual (249 GEL) plans once the 5 free codes are used. Rules and prices come from the server
// (services/qrBillingService.ts); this file only shows them. Also the upload allowance line (stored MB and this month's traffic) and the
// plan's upload limits in the paywall, which also opens when a free account picks the video tab (reason 'video') or wants more than 5
// photos in one PDF (reason 'pdf', from ImagesToPdfPanel.tsx).
import { Check, Loader2, X } from 'lucide-react';
import { QR_FREE_CODES, QR_PLAN_DAILY_LIMIT, QR_PRICE_ANNUAL_GEL, QR_PRICE_MONTHLY_GEL, QR_PROMO_LABEL, QR_UPLOAD_TIERS, QrBillingStatus, QrPlanKey } from '../../../services/qrBillingService';

const P = QR_UPLOAD_TIERS.plan;
const F = QR_UPLOAD_TIERS.free;
const MB = 1024 * 1024;
const GB = 1024 * MB;
// 0.4 MB / 12 MB / 1.3 GB: one decimal below 10, whole numbers above.
const fmt = (bytes: number, unit: number) => { const v = bytes / unit; return v >= 10 || v === 0 ? String(Math.round(v)) : v.toFixed(1); };

type Locale = 'ka' | 'en';
const T = {
  ka: {
    free: (used: number) => `უფასო კოდები: ${Math.max(0, QR_FREE_CODES - used)} / ${QR_FREE_CODES}`,
    freeEmpty: `უფასო კოდები: 0 / ${QR_FREE_CODES} — აირჩიე გეგმა`,
    plan: (key: QrPlanKey, until: string) => `${key === 'annual' ? 'წლიური' : 'თვიური'} გეგმა აქტიურია ${until}-მდე • დღეს დარჩა ${'{n}'} კოდი`,
    promo: (left: number) => `${QR_PROMO_LABEL.ka} • დღეს დარჩა ${left} კოდი`,
    monthly: `${QR_PRICE_MONTHLY_GEL} ₾ / თვე`,
    annual: `${QR_PRICE_ANNUAL_GEL} ₾ / წელი`,
    title: 'უფასო კოდები ამოიწურა',
    body: 'აირჩიე გეგმა და შექმენი მეტი QR კოდი. ბმულის კოდები სამუდამოდ მუშაობს, ატვირთული ფაილის კოდები — შენი პაკეტის თვიური ტრაფიკის ფარგლებში.',
    monthlyPerks: `დღეში ${QR_PLAN_DAILY_LIMIT}-მდე უვადო QR კოდი`,
    annualPerks: `დღეში ${QR_PLAN_DAILY_LIMIT}-მდე უვადო QR კოდი • ბმულის კოდები სამუდამოდ მუშაობს`,
    pay: 'გადახდა',
    close: 'დახურვა',
    daily: `დღევანდელი ლიმიტი (${QR_PLAN_DAILY_LIMIT} კოდი) ამოიწურა. სცადე ხვალ.`,
    planLimits: `ფოტო ${P.maxMb.image} MB · დოკუმენტი ${P.maxMb.document} MB · ვიდეო ${P.maxMb.video} MB · ${P.pdfImages.maxImages} ფოტო ერთ PDF-ში · ${P.storageMb} MB საცავი · ${P.trafficGb} GB ტრაფიკი თვეში`,
    videoTitle: 'ვიდეოს ატვირთვა ფასიან გეგმაშია',
    videoBody: `უფასოდ შეგიძლია ატვირთო ფოტო ან დოკუმენტი ${F.maxMb.document} MB-მდე (ჯამში ${F.storageMb} MB). ვიდეოსთვის აირჩიე გეგმა.`,
    videoLocked: `ვიდეოს ატვირთვა (${P.maxMb.video} MB-მდე) ფასიან გეგმაშია.`,
    pdfTitle: `${F.pdfImages.maxImages}-ზე მეტი ფოტო ერთ PDF-ში ფასიან გეგმაშია`,
    pdfBody: `უფასოდ ერთ PDF-ში ${F.pdfImages.maxImages} ფოტომდე შეგიძლია გააერთიანო. გეგმით — ${P.pdfImages.maxImages}-მდე. ამას ემატება ვიდეოს ატვირთვა და მეტი საცავი.`,
    choosePlan: 'გეგმის არჩევა',
    usage: (stored: string, quota: string, used: string, cap: string | null) => `საცავი: ${stored} / ${quota} MB${cap ? ` · ტრაფიკი ამ თვეში: ${used} / ${cap} GB` : ''}`,
  },
  en: {
    free: (used: number) => `Free codes: ${Math.max(0, QR_FREE_CODES - used)} / ${QR_FREE_CODES}`,
    freeEmpty: `Free codes: 0 / ${QR_FREE_CODES} — choose a plan`,
    plan: (key: QrPlanKey, until: string) => `${key === 'annual' ? 'Annual' : 'Monthly'} plan active until ${until} • {n} codes left today`,
    promo: (left: number) => `${QR_PROMO_LABEL.en} • ${left} codes left today`,
    monthly: `${QR_PRICE_MONTHLY_GEL} GEL / month`,
    annual: `${QR_PRICE_ANNUAL_GEL} GEL / year`,
    title: 'Your free codes are used up',
    body: 'Choose a plan to make more QR codes. Link codes keep working forever; codes for uploaded files are served within your monthly traffic.',
    monthlyPerks: `Up to ${QR_PLAN_DAILY_LIMIT} permanent QR codes per day`,
    annualPerks: `Up to ${QR_PLAN_DAILY_LIMIT} permanent QR codes per day • link codes keep working forever`,
    pay: 'Pay',
    close: 'Close',
    daily: `Today's limit (${QR_PLAN_DAILY_LIMIT} codes) is used. Try again tomorrow.`,
    planLimits: `Photo ${P.maxMb.image} MB · document ${P.maxMb.document} MB · video ${P.maxMb.video} MB · ${P.pdfImages.maxImages} photos per PDF · ${P.storageMb} MB storage · ${P.trafficGb} GB traffic a month`,
    videoTitle: 'Video upload is part of the paid plan',
    videoBody: `Free accounts can upload a photo or a document up to ${F.maxMb.document} MB (${F.storageMb} MB in total). Choose a plan for video.`,
    videoLocked: `Video upload (up to ${P.maxMb.video} MB) is part of the paid plan.`,
    pdfTitle: `More than ${F.pdfImages.maxImages} photos in one PDF is part of the paid plan`,
    pdfBody: `Free accounts can combine up to ${F.pdfImages.maxImages} photos into one PDF. A plan allows up to ${P.pdfImages.maxImages}, plus video uploads and more storage.`,
    choosePlan: 'Choose a plan',
    usage: (stored: string, quota: string, used: string, cap: string | null) => `Storage: ${stored} / ${quota} MB${cap ? ` · traffic this month: ${used} / ${cap} GB` : ''}`,
  },
} as const;

export const qrDailyLimitText = (locale: Locale) => T[locale].daily;

/** "Storage: 3.2 / 20 MB · traffic this month: 0.4 / 2 GB" under the uploader; nothing for admins or an older backend. */
export function QrUploadUsage({ status, locale }: { status: QrBillingStatus | null; locale: Locale }) {
  if (!status?.uploads || !status.traffic || status.isAdmin) return null;
  const { uploads, traffic } = status;
  const cap = traffic.limitBytes === null ? null : fmt(traffic.limitBytes, GB);
  return (
    <p className="mt-2 text-xs text-slate-400" data-testid="qr-upload-usage">
      {T[locale].usage(fmt(uploads.usedBytes, MB), fmt(uploads.quotaBytes, MB), fmt(traffic.usedBytes, GB), cap)}
    </p>
  );
}

/** Shown instead of the file picker when a free account opens the video tab. */
export function QrVideoLocked({ locale, onChoosePlan }: { locale: Locale; onChoosePlan: () => void }) {
  const t = T[locale];
  return (
    <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-cyan-500/50 bg-slate-950 px-4 py-8 text-center text-sm text-slate-300" data-testid="qr-video-locked">
      <span>{t.videoLocked}</span>
      <button type="button" onClick={onChoosePlan} className="rounded-lg bg-cyan-500 px-3 py-2 text-sm font-bold text-slate-950 hover:bg-cyan-400">{t.choosePlan}</button>
    </div>
  );
}

export function QrBillingBanner({ status, locale }: { status: QrBillingStatus | null; locale: Locale }) {
  if (!status || status.isAdmin) return null;
  const t = T[locale];
  // The server's promo flag: an account with a plan keeps its plan line, the promo only replaces the free-code counter and prices.
  const promo = !status.plan.active && Boolean(status.promo?.active);
  const text = status.plan.active && status.plan.planKey
    ? t.plan(status.plan.planKey, new Date(status.plan.expiresAt!).toLocaleDateString(locale === 'ka' ? 'ka-GE' : 'en-GB')).replace('{n}', String(status.daily.remaining))
    : promo ? t.promo(status.daily.remaining)
    : status.freeCodes.remaining > 0 ? t.free(status.freeCodes.used) : t.freeEmpty;
  return (
    <p className="mt-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200" data-testid="qr-billing">
      {text}
      {!status.plan.active && !promo && <span className="ml-1 text-emerald-300/80">• {t.monthly} · {t.annual}</span>}
    </p>
  );
}

export function QrPaywall({ locale, busy, onPick, onClose, reason = 'codes' }: { locale: Locale; busy: QrPlanKey | null; onPick: (plan: QrPlanKey) => void; onClose: () => void; reason?: 'codes' | 'video' | 'pdf' }) {
  const t = T[locale];
  const title = reason === 'video' ? t.videoTitle : reason === 'pdf' ? t.pdfTitle : t.title;
  const body = reason === 'video' ? t.videoBody : reason === 'pdf' ? t.pdfBody : t.body;
  const plans: { key: QrPlanKey; price: string; perks: string; badge?: string }[] = [
    { key: 'monthly', price: t.monthly, perks: t.monthlyPerks },
    { key: 'annual', price: t.annual, perks: t.annualPerks, badge: locale === 'ka' ? '≈ 20.75 ₾ / თვე' : '≈ 20.75 GEL / month' },
  ];
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true" aria-label={title} data-testid="qr-paywall">
      <div className="w-full max-w-lg rounded-2xl border border-slate-700 bg-slate-900 p-5 text-slate-100 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold">{title}</h2>
            <p className="mt-1 text-sm text-slate-300">{body}</p>
          </div>
          <button type="button" onClick={onClose} aria-label={t.close} className="rounded p-1 text-slate-400 hover:text-white"><X className="h-5 w-5" /></button>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {plans.map((p) => (
            <div key={p.key} className={`flex flex-col rounded-xl border p-4 ${p.key === 'annual' ? 'border-cyan-400 bg-cyan-500/5' : 'border-slate-700'}`}>
              <div className="text-xl font-bold">{p.price}</div>
              {p.badge && <div className="text-xs text-cyan-300">{p.badge}</div>}
              <p className="mt-2 flex gap-2 text-xs text-slate-300"><Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-300" aria-hidden />{p.perks}</p>
              <p className="mt-1 flex gap-2 text-xs text-slate-300" data-testid="qr-plan-limits"><Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-300" aria-hidden />{t.planLimits}</p>
              <button type="button" disabled={busy !== null} onClick={() => onPick(p.key)} data-testid={`qr-plan-${p.key}`} className="mt-4 inline-flex items-center justify-center gap-2 rounded-lg bg-cyan-500 px-3 py-2 text-sm font-bold text-slate-950 hover:bg-cyan-400 disabled:opacity-50">
                {busy === p.key && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}{t.pay}
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
