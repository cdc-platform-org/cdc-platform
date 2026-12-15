/**
 * "Lego Aia" - "+ Add a new module" at the end of a course's module list. The learner names a topic or skill; Aia writes ONE new module
 * (2-5 lessons with practice) that continues THIS course, and the server appends it after the last module (POST /api/personal-courses/:id/modules).
 * Finished lessons, scores and the progress so far stay untouched. The call takes about half a minute, so the form shows a waiting line;
 * a refusal (daily limit, monthly budget, course full, no pass) comes as a code and gets its own sentence (shared.errorText).
 */
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'next-i18next';
import { CourseDetail, addModule } from '../../services/personalCourseService';
import { errorText } from './shared';

interface Props {
  courseId: string;
  onAdded: (detail: CourseDetail) => void;
}

export default function AddModuleForm({ courseId, onAdded }: Props) {
  const { t } = useTranslation('personalCourses');
  const [open, setOpen] = useState(false);
  const [topic, setTopic] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || topic.trim().length < 3) return;
    setBusy(true);
    setError(null);
    setDone(false);
    try {
      onAdded(await addModule(courseId, topic.trim()));
      setTopic('');
      setOpen(false);
      setDone(true);
    } catch (err) {
      setError(errorText(t, err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-4" data-testid="add-module">
      {done && <p role="status" className="mb-2 rounded-xl bg-cdc-primary-soft p-3 text-sm text-cdc-primary-ink">{t('overview.addDone')}</p>}
      {!open ? (
        <button type="button" onClick={() => { setOpen(true); setDone(false); }} data-testid="add-module-open" className="vip-btn-secondary cursor-pointer">{t('overview.addModule')}</button>
      ) : (
        <form onSubmit={submit} className="space-y-2 rounded-xl border border-dashed border-cdc-border p-4">
          <label htmlFor="add-module-topic" className="block text-sm font-bold text-cdc-ink">{t('overview.addTopic')}</label>
          <input
            id="add-module-topic"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            maxLength={300}
            disabled={busy}
            placeholder={t('overview.addPlaceholder')}
            data-testid="add-module-topic"
            className="min-h-[44px] w-full rounded-xl border border-cdc-border bg-cdc-bg px-3 text-sm text-cdc-ink focus:outline-none focus:ring-2 focus:ring-violet-500"
          />
          {busy && <p role="status" className="text-xs text-cdc-muted">{t('overview.addBusy')}</p>}
          {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={busy || topic.trim().length < 3} data-testid="add-module-submit" className="vip-btn-primary cursor-pointer disabled:cursor-not-allowed disabled:opacity-60">{t('overview.addSubmit')}</button>
            <button type="button" onClick={() => { setOpen(false); setError(null); }} disabled={busy} className="vip-btn-secondary cursor-pointer disabled:opacity-60">{t('cancel')}</button>
          </div>
        </form>
      )}
    </div>
  );
}
