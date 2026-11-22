/**
 * Review queue on /admin/live-trainings for trainings a trainer proposed
 * (LiveTraining.reviewStatus = PENDING_REVIEW). Approve publishes it; the
 * other two actions keep it hidden and show the note on the trainer's
 * dashboard. Backend: POST /admin/live-trainings/:id/review.
 */
import { useState } from 'react';
import { CheckCircle2, MessageSquareWarning, XCircle } from 'lucide-react';
import { LiveTraining } from '../../../types/liveTraining';
import { reviewTrainerLiveTraining } from '../../../services/adminLiveTrainingService';
import { at } from '../../../i18n/admin';

interface Props {
  trainings: LiveTraining[];
  canSeeMoney: boolean;
  onReviewed: (training: LiveTraining) => void;
  startEdit: (training: LiveTraining) => void;
}

function QueueItem({ training, canSeeMoney, onReviewed, startEdit }: Omit<Props, 'trainings'> & { training: LiveTraining }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const act = async (action: 'APPROVE' | 'REQUEST_REVISION' | 'REJECT') => {
    if (action !== 'APPROVE' && !note.trim()) { setError(at('Write a note for the trainer first.')); return; }
    setBusy(true);
    setError(null);
    try {
      onReviewed(await reviewTrainerLiveTraining(training.id, action, note.trim() || undefined));
    } catch {
      setError(at('Could not save the review.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <li className="rounded-xl border border-amber-200 bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-wider text-amber-700">
            {training.format === 'WORKSHOP' ? at('Workshop') : at('Live training')} · {training.category}
          </p>
          <p className="mt-0.5 font-semibold text-gray-900">{training.title}</p>
          <p className="mt-1 text-xs text-gray-500">
            {new Date(training.scheduledAt).toLocaleString()} · {at('Seats')}: {training.maxCapacity}
            {canSeeMoney && <> · {at('Price')}: {training.price ? `${(training.price / 100).toFixed(2)} ₾` : at('Free')}</>}
          </p>
          <p className="mt-2 whitespace-pre-line text-sm text-gray-700 line-clamp-4">{training.description}</p>
        </div>
        <button type="button" onClick={() => startEdit(training)} className="text-xs font-medium text-cyan-700 px-3 py-1.5 rounded-lg hover:bg-cyan-50">{at('Edit details')}</button>
      </div>
      <label className="mt-3 block text-xs font-medium text-gray-600">
        {at('Note for the trainer (required for changes or rejection)')}
        <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} rows={2} className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500" />
      </label>
      {error && <p role="alert" className="mt-2 text-xs text-red-600">{error}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" disabled={busy} onClick={() => act('APPROVE')} className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-60"><CheckCircle2 className="h-4 w-4" aria-hidden />{at('Approve and publish')}</button>
        <button type="button" disabled={busy} onClick={() => act('REQUEST_REVISION')} className="inline-flex items-center gap-1.5 rounded-lg border border-orange-300 bg-orange-50 px-3 py-2 text-xs font-bold text-orange-800 disabled:opacity-60"><MessageSquareWarning className="h-4 w-4" aria-hidden />{at('Request changes')}</button>
        <button type="button" disabled={busy} onClick={() => act('REJECT')} className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-xs font-bold text-red-700 disabled:opacity-60"><XCircle className="h-4 w-4" aria-hidden />{at('Reject')}</button>
      </div>
    </li>
  );
}

export default function TrainerReviewQueue({ trainings, ...rest }: Props) {
  const pending = trainings.filter((t) => t.reviewStatus === 'PENDING_REVIEW');
  if (pending.length === 0) return null;
  return (
    <section className="mb-10 rounded-2xl border border-amber-300 bg-amber-50/70 p-6" data-testid="trainer-review-queue">
      <h2 className="text-base font-semibold text-gray-900">{at('Waiting for your approval')} ({pending.length})</h2>
      <p className="mt-1 mb-4 text-sm text-gray-600">{at('Live trainings and workshops trainers created. Approving publishes them on the site.')}</p>
      <ul className="grid gap-3">
        {pending.map((training) => <QueueItem key={training.id} training={training} {...rest} />)}
      </ul>
    </section>
  );
}
