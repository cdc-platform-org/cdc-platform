// Create / edit form for a live training or workshop a trainer proposes
// (Backend routes/trainerLiveTrainings.ts). New trainings go to admin review;
// after approval only the schedule, meeting link and seats stay editable
// (the server enforces this — the form just greys the locked fields out).
// Copy: public/locales/<lang>/trainer.json. Rules box: aiToolRules key
// 'trainer-live-training'.
import { FormEvent, useState } from 'react';
import { useTranslation } from 'next-i18next';
import { CalendarClock, ImageUp, Loader2, Lock, Sparkles } from 'lucide-react';
import ToolUsageRules from '../tools/ToolUsageRules';
import {
  MyAssignedLiveTraining,
  TrainerTrainingInput,
  TrainingFormat,
  createTrainerTraining,
  updateTrainerTraining,
  uploadTrainerTrainingThumbnail,
} from '../../services/trainerWorkspaceService';

// <input type="datetime-local"> works in the browser's local time.
function toLocalInput(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function toDateInput(iso: string | null | undefined): string {
  return iso ? toLocalInput(iso).slice(0, 10) : '';
}
function fromLocalInput(value: string): string | null {
  return value ? new Date(value).toISOString() : null;
}

const inputClass = 'mt-1 w-full rounded-xl border border-cdc-border bg-cdc-surface px-3 py-2.5 text-sm text-cdc-ink placeholder:text-cdc-muted focus:outline-none focus:ring-2 focus:ring-cdc-primary/40 disabled:opacity-60 disabled:cursor-not-allowed';
const labelClass = 'block text-xs font-bold uppercase tracking-wider text-cdc-muted';

interface Props {
  initial?: MyAssignedLiveTraining;
  onSaved: (training: MyAssignedLiveTraining) => void;
}

export default function TrainerTrainingForm({ initial, onSaved }: Props) {
  const { t } = useTranslation('trainer');
  const locked = initial?.reviewStatus === 'APPROVED';
  const [form, setForm] = useState({
    title: initial?.title ?? '',
    description: initial?.description ?? '',
    category: initial?.category ?? '',
    format: (initial?.format ?? 'TRAINING') as TrainingFormat,
    language: initial?.language ?? 'GEORGIAN',
    price: initial?.price != null ? String(initial.price / 100) : '0',
    priceType: initial?.priceType ?? 'TOTAL',
    durationMonths: initial?.durationMonths != null ? String(initial.durationMonths) : '',
    scheduledAt: toLocalInput(initial?.scheduledAt),
    startDate: toDateInput(initial?.startDate),
    endDate: toDateInput(initial?.endDate),
    scheduleDays: initial?.scheduleDays ?? '',
    maxCapacity: String(initial?.maxCapacity ?? 20),
    meetingUrl: initial?.meetingUrl ?? '',
    videoUrl: initial?.videoUrl ?? '',
  });
  const [thumbnail, setThumbnail] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value }));

  const validate = (): string | null => {
    if (form.title.trim().length < 3) return t('form.errors.title');
    if (form.description.trim().length < 20) return t('form.errors.description');
    if (form.category.trim().length < 2) return t('form.errors.category');
    if (!form.scheduledAt) return t('form.errors.scheduledAt');
    const seats = Number(form.maxCapacity);
    if (!Number.isInteger(seats) || seats < 1) return t('form.errors.seats');
    const price = Number(form.price);
    if (!Number.isFinite(price) || price < 0) return t('form.errors.price');
    for (const url of [form.meetingUrl, form.videoUrl]) {
      if (url && !/^https:\/\/\S+$/i.test(url.trim())) return t('form.errors.url');
    }
    if (form.startDate && form.endDate && form.endDate < form.startDate) return t('form.errors.dates');
    return null;
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const problem = validate();
    if (problem) { setError(problem); return; }
    setError(null);
    setSaving(true);
    const logistics = {
      scheduledAt: fromLocalInput(form.scheduledAt)!,
      startDate: form.startDate ? new Date(`${form.startDate}T00:00:00`).toISOString() : null,
      endDate: form.endDate ? new Date(`${form.endDate}T23:59:00`).toISOString() : null,
      scheduleDays: form.scheduleDays.trim() || null,
      maxCapacity: Number(form.maxCapacity),
      meetingUrl: form.meetingUrl.trim(),
    };
    const content = {
      title: form.title.trim(), description: form.description.trim(), category: form.category.trim(),
      format: form.format, language: form.language as TrainerTrainingInput['language'],
      price: Math.round(Number(form.price) * 100), priceType: form.priceType as TrainerTrainingInput['priceType'],
      durationMonths: form.durationMonths ? Number(form.durationMonths) : null,
      videoUrl: form.videoUrl.trim(),
    };
    try {
      let saved = initial
        ? await updateTrainerTraining(initial.id, locked ? logistics : { ...content, ...logistics })
        : await createTrainerTraining({ ...content, ...logistics });
      if (thumbnail && !locked) {
        const url = await uploadTrainerTrainingThumbnail(saved.id, thumbnail);
        saved = { ...saved, thumbnailUrl: url };
      }
      onSaved(saved);
    } catch (err: any) {
      const status = err?.response?.status;
      setError(status === 409 ? t('form.errors.locked') : status === 413 ? t('form.errors.imageTooBig') : t('form.errors.generic'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="grid min-w-0 grid-cols-1 gap-6" noValidate>
      <ToolUsageRules toolKey="trainer-live-training" variant="compact" />

      {locked && (
        <p className="flex items-start gap-2 rounded-xl border border-amber-300/60 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
          <Lock className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />{t('form.approvedLocked')}
        </p>
      )}

      <section className="grid min-w-0 grid-cols-1 gap-4 rounded-card border border-cdc-border bg-cdc-surface p-5 shadow-card">
        <h2 className="text-base font-extrabold text-cdc-ink">{t('form.sectionAbout')}</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 [&>*]:min-w-0">
          <fieldset className="sm:col-span-2" disabled={locked}>
            <legend className={labelClass}>{t('form.format')}</legend>
            <div className="mt-2 grid grid-cols-2 gap-2">
              {(['TRAINING', 'WORKSHOP'] as TrainingFormat[]).map((value) => (
                <label key={value} className={`flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-sm font-semibold ${form.format === value ? 'border-cdc-primary bg-cdc-primary-soft text-cdc-primary-ink' : 'border-cdc-border text-cdc-ink'}`}>
                  <input type="radio" name="format" value={value} checked={form.format === value} onChange={set('format')} className="sr-only" />
                  {t(`format.${value}`)}
                </label>
              ))}
            </div>
          </fieldset>
          <label className="sm:col-span-2"><span className={labelClass}>{t('form.title')}</span>
            <input className={inputClass} value={form.title} onChange={set('title')} maxLength={200} disabled={locked} required /></label>
          <label className="sm:col-span-2"><span className={labelClass}>{t('form.description')}</span>
            <textarea className={`${inputClass} min-h-[120px]`} value={form.description} onChange={set('description')} maxLength={2000} disabled={locked} required />
            <span className="mt-1 block text-xs text-cdc-muted">{form.description.length} / 2000</span></label>
          <label><span className={labelClass}>{t('form.category')}</span>
            <input className={inputClass} value={form.category} onChange={set('category')} maxLength={100} placeholder={t('form.categoryPlaceholder')} disabled={locked} required /></label>
          <label><span className={labelClass}>{t('form.language')}</span>
            <select className={inputClass} value={form.language} onChange={set('language')} disabled={locked}>
              {(['GEORGIAN', 'ENGLISH', 'BOTH'] as const).map((value) => <option key={value} value={value}>{t(`language.${value}`)}</option>)}
            </select></label>
          <label className="sm:col-span-2"><span className={labelClass}>{t('form.thumbnail')}</span>
            <span className="mt-1 flex min-h-[44px] items-center gap-2 rounded-xl border border-dashed border-cdc-border px-3 py-2 text-sm text-cdc-muted">
              <ImageUp className="h-4 w-4 text-cdc-primary-ink" aria-hidden />
              <input type="file" accept="image/jpeg,image/png,image/webp" disabled={locked} onChange={(e) => setThumbnail(e.target.files?.[0] ?? null)} className="min-w-0 w-full text-sm" />
            </span>
            <span className="mt-1 block text-xs text-cdc-muted">{t('form.thumbnailHint')}</span></label>
          <label className="sm:col-span-2"><span className={labelClass}>{t('form.videoUrl')}</span>
            <input className={inputClass} type="url" inputMode="url" value={form.videoUrl} onChange={set('videoUrl')} placeholder="https://youtube.com/..." disabled={locked} /></label>
        </div>
      </section>

      <section className="grid min-w-0 grid-cols-1 gap-4 rounded-card border border-cdc-border bg-cdc-surface p-5 shadow-card">
        <h2 className="flex items-center gap-2 text-base font-extrabold text-cdc-ink"><CalendarClock className="h-5 w-5 text-cdc-primary-ink" aria-hidden />{t('form.sectionSchedule')}</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 [&>*]:min-w-0">
          <label><span className={labelClass}>{t('form.scheduledAt')}</span>
            <input className={inputClass} type="datetime-local" value={form.scheduledAt} onChange={set('scheduledAt')} required /></label>
          <label><span className={labelClass}>{t('form.seats')}</span>
            <input className={inputClass} type="number" min={1} max={10000} value={form.maxCapacity} onChange={set('maxCapacity')} required /></label>
          <label><span className={labelClass}>{t('form.startDate')}</span>
            <input className={inputClass} type="date" value={form.startDate} onChange={set('startDate')} /></label>
          <label><span className={labelClass}>{t('form.endDate')}</span>
            <input className={inputClass} type="date" value={form.endDate} onChange={set('endDate')} /></label>
          <label className="sm:col-span-2"><span className={labelClass}>{t('form.scheduleDays')}</span>
            <input className={inputClass} value={form.scheduleDays} onChange={set('scheduleDays')} maxLength={200} placeholder={t('form.scheduleDaysPlaceholder')} /></label>
          <label className="sm:col-span-2"><span className={labelClass}>{t('form.meetingUrl')}</span>
            <input className={inputClass} type="url" inputMode="url" value={form.meetingUrl} onChange={set('meetingUrl')} placeholder="https://meet.google.com/..." />
            <span className="mt-1 block text-xs text-cdc-muted">{t('form.meetingUrlHint')}</span></label>
        </div>
      </section>

      <section className="grid min-w-0 grid-cols-1 gap-4 rounded-card border border-cdc-border bg-cdc-surface p-5 shadow-card">
        <h2 className="text-base font-extrabold text-cdc-ink">{t('form.sectionPrice')}</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3 [&>*]:min-w-0">
          <label><span className={labelClass}>{t('form.price')}</span>
            <input className={inputClass} type="number" min={0} step="0.01" value={form.price} onChange={set('price')} disabled={locked} /></label>
          <label><span className={labelClass}>{t('form.priceType')}</span>
            <select className={inputClass} value={form.priceType} onChange={set('priceType')} disabled={locked}>
              <option value="TOTAL">{t('priceType.TOTAL')}</option>
              <option value="MONTHLY">{t('priceType.MONTHLY')}</option>
            </select></label>
          <label><span className={labelClass}>{t('form.durationMonths')}</span>
            <input className={inputClass} type="number" min={1} max={60} value={form.durationMonths} onChange={set('durationMonths')} disabled={locked} /></label>
        </div>
        <p className="text-xs text-cdc-muted">{t('form.priceHint')}</p>
      </section>

      <p className="flex items-start gap-2 rounded-xl border border-cdc-border bg-cdc-primary-soft/60 px-4 py-3 text-sm text-cdc-ink">
        <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-cdc-primary-ink" aria-hidden />{t('form.mentorNote')}
      </p>

      {error && <p role="alert" className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">{error}</p>}

      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={saving} className="learning-primary min-w-[180px] disabled:opacity-60">
          {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
          {saving ? t('form.saving') : initial ? t('form.save') : t('form.create')}
        </button>
        {!initial && <span className="text-xs text-cdc-muted">{t('form.reviewNote')}</span>}
      </div>
    </form>
  );
}
