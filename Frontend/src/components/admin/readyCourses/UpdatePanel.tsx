// "Update with new knowledge" panel of one ready-made course (admin -> /admin/course-agent): shows what changed in the
// knowledge hub and which modules are outdated, then asks the agent to re-plan ONLY those modules as a DRAFT version.
// The draft is reviewed and published on /admin/course-agent/[courseId] (Before / After). API: services/readyCourseService.ts.
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { RefreshCw } from 'lucide-react';
import { apiError, createUpdateDraft, getUpdatePreview, type UpdatePreview } from '../../../services/readyCourseService';

const CODE_TEXT: Record<string, string> = {
  NO_SOURCES_LEFT: 'არჩეულ საქაღალდეებსა და დოკუმენტებში ვერიფიცირებული მასალა აღარ დარჩა.',
  UP_TO_DATE: 'კურსი უკვე ემთხვევა ვერიფიცირებულ ცოდნას.',
  DRAFT_OPEN: 'წინა განახლება ჯერ გადასახედია: გამოაქვეყნე ან უარყავი.',
};

export default function UpdatePanel({ courseId, onDone }: { courseId: string; onDone: () => void }) {
  const [preview, setPreview] = useState<UpdatePreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [draftId, setDraftId] = useState<string | null>(null);

  useEffect(() => {
    getUpdatePreview(courseId).then(setPreview).catch((err) => setError(apiError(err, 'შედარება ვერ მოხერხდა.').message));
  }, [courseId]);

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      const { versionId } = await createUpdateDraft(courseId);
      setDraftId(versionId);
      onDone();
    } catch (err) {
      const { message, code } = apiError(err, 'განახლება ვერ შეიქმნა.');
      setError((code && CODE_TEXT[code]) || message);
    } finally {
      setBusy(false);
    }
  };

  const reviewHref = `/admin/course-agent/${courseId}`;
  return (
    <div className="mt-3 rounded-lg border border-indigo-100 bg-indigo-50/50 p-3 text-xs text-gray-700 space-y-2">
      {error && <p className="text-red-600">{error}</p>}
      {!preview && !error && <p className="text-gray-400">ვადარებ ცოდნის ცენტრს…</p>}
      {preview && preview.upToDate && <p>კურსი ემთხვევა ვერიფიცირებულ ცოდნას: ახალი ან შეცვლილი მასალა არ არის.</p>}
      {preview && !preview.upToDate && (
        <>
          {preview.changed.length > 0 && <p><b>შეცვლილი მასალა:</b> {preview.changed.map((d) => d.title).join(', ')}</p>}
          {preview.added.length > 0 && <p><b>ახალი მასალა:</b> {preview.added.map((d) => d.title + (d.modulePosition ? ` (მოდული ${d.modulePosition})` : ' (მოდულს არ ერგება, AI მასწავლებელი წყაროდ გამოიყენებს)')).join(', ')}</p>}
          {preview.removed.length > 0 && <p><b>ამოღებული მასალა:</b> {preview.removed.map((d) => d.title).join(', ')}</p>}
          <p><b>მოძველებული მოდულები:</b> {preview.outdatedModules.length ? preview.outdatedModules.map((m) => `${m.position}. ${m.title}`).join('; ') : 'არცერთი'}</p>
          <p className="text-gray-500">გადაეწყობა მხოლოდ ეს მოდულები, იგივე რაოდენობის გაკვეთილებით. დანარჩენი კურსი არ იცვლება. სტუდენტების პროგრესი და სერტიფიკატები რჩება.</p>
        </>
      )}
      {(draftId || preview?.openDraftVersionId) ? (
        <Link href={reviewHref} className="inline-flex items-center gap-1 font-semibold text-indigo-700 no-underline">ახალი ვერსია მზადაა: გადახედე (ადრე / ახლა) და გამოაქვეყნე</Link>
      ) : (
        preview && !preview.upToDate && (
          <button type="button" disabled={busy} onClick={run} className="inline-flex items-center gap-1 rounded-md bg-indigo-600 px-3 py-1.5 font-semibold text-white disabled:opacity-50">
            <RefreshCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} /> {busy ? 'აგენტი ახლებს მოდულებს…' : 'მოძველებული მოდულების განახლება'}
          </button>
        )
      )}
    </div>
  );
}
