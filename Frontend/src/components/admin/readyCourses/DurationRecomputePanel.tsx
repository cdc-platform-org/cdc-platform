/**
 * "Lesson lengths" of one agent-built course on the /admin/course-agent list: lessons that still show the old fixed 35:00 get a
 * real length - their AI video's when one exists, otherwise the estimate from the lesson's kind and content volume
 * (Backend services/readyCourseAgent/lessonDurations.ts). Opens with a preview; nothing changes until "save".
 */
import { useCallback, useEffect, useState } from 'react';
import { Clock, Loader2 } from 'lucide-react';
import { apiError, recomputeLessonDurations, type DurationRecompute } from '../../../services/readyCourseService';
import { clockOf } from '../courses/lessonDurationInput';

export default function DurationRecomputePanel({ courseId }: { courseId: string }) {
  const [preview, setPreview] = useState<DurationRecompute | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const loadPreview = useCallback(async () => {
    try {
      setPreview(await recomputeLessonDurations(courseId, true));
    } catch (err) {
      setMessage(apiError(err, 'გადათვლის შედეგი ვერ ჩაიტვირთა.').message);
    }
  }, [courseId]);

  useEffect(() => {
    void loadPreview();
  }, [loadPreview]);

  const apply = async () => {
    setBusy(true);
    setMessage('');
    try {
      const result = await recomputeLessonDurations(courseId, false);
      setMessage(`განახლდა ${result.changes.length} გაკვეთილის ხანგრძლივობა.`);
      await loadPreview();
    } catch (err) {
      setMessage(apiError(err, 'შენახვა ვერ მოხერხდა.').message);
    } finally {
      setBusy(false);
    }
  };

  if (!preview) return <p className="mt-3 text-xs text-gray-500">{message || 'იტვირთება…'}</p>;

  return (
    <div className="mt-3 rounded-lg border border-gray-200 bg-gray-50 p-3 text-xs" data-testid="duration-recompute">
      <p className="flex items-center gap-1.5 font-semibold text-gray-800"><Clock className="h-3.5 w-3.5" /> გაკვეთილების ხანგრძლივობა</p>
      {preview.candidates === 0 ? (
        <p className="mt-1 text-gray-600">ძველი ფიქსირებული 35:00 არცერთ გაკვეთილს აღარ აქვს.</p>
      ) : (
        <>
          <p className="mt-1 text-gray-600">
            35:00-ზე დარჩენილია {preview.candidates} გაკვეთილი. ახალი დრო მოდის AI ვიდეოს რეალური ხანგრძლივობიდან ან გაკვეთილის ტიპისა და მოცულობის შეფასებიდან.
            {preview.skipped > 0 && ` ${preview.skipped} გაკვეთილისთვის შეფასება ვერ მოიძებნა და ის უცვლელი დარჩება.`}
          </p>
          {preview.changes.length > 0 && (
            <>
              <ul className="mt-2 max-h-56 space-y-0.5 overflow-y-auto">
                {preview.changes.map((c) => (
                  <li key={c.lessonId} className="flex justify-between gap-3">
                    <span className="truncate text-gray-700">{c.title}</span>
                    <span className="shrink-0 tabular-nums text-gray-500">
                      {clockOf(c.fromSeconds)} → <strong className="text-gray-900">{clockOf(c.toSeconds)}</strong> {c.source === 'VIDEO' ? '(ვიდეო)' : '(შეფასება)'}
                    </span>
                  </li>
                ))}
              </ul>
              <button type="button" onClick={() => void apply()} disabled={busy} className="mt-2 inline-flex items-center gap-1 rounded-md bg-indigo-600 px-3 py-1.5 font-semibold text-white disabled:opacity-50">
                {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />} ახალი დროების შენახვა ({preview.changes.length})
              </button>
            </>
          )}
        </>
      )}
      {message && <p className="mt-2 text-gray-700">{message}</p>}
    </div>
  );
}
