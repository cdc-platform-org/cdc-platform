// "Find with the agent" on ANY topic, at the top of the Aia knowledge centre's sources tab (/admin/aia/knowledge): the admin types a
// topic, the curator agent reads only official, allow-listed sources, checks every link and writes its notes into the library.
// Built purely from the Verified Source Registry -> VERIFIED (Aia uses it at once); anything else (e.g. a search result) ->
// PENDING for a human check (Backend services/knowledgeCurator/curatorAgent.ts, lifecycle.ts). Topics Aia herself missed are
// curated from KnowledgeGapsPanel.tsx just below. API: services/adminKnowledgeService.ts runKnowledgeCurator.
import { FormEvent, useState } from 'react';
import { Loader2, Sparkles } from 'lucide-react';
import { CuratorRunResult, runKnowledgeCurator } from '../../../services/adminKnowledgeService';

interface Props {
  /** Called after a run that wrote something, so the library reloads. */
  onCurated?: () => void;
}

function errorText(err: unknown): string {
  const data = (err as { response?: { status?: number; data?: { message?: string; code?: string } } })?.response;
  if (data?.data?.code === 'DAILY_CAP' || data?.status === 429) return 'დღევანდელი ლიმიტი ამოიწურა - სცადეთ ხვალ.';
  return data?.data?.message ? `აგენტმა ვერ იმუშავა (${data.data.message}).` : 'აგენტმა ვერ იმუშავა. სცადეთ მოგვიანებით.';
}

export default function CuratorTopicRun({ onCurated }: Props) {
  const [topic, setTopic] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<CuratorRunResult | null>(null);

  const run = async (e: FormEvent) => {
    e.preventDefault();
    const clean = topic.trim();
    if (!clean) return;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const r = await runKnowledgeCurator({ topic: clean });
      setResult(r);
      if (r.created.length > 0) onCurated?.();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section data-testid="curator-topic-run" className="rounded-xl border border-violet-200 bg-violet-50/40 p-4">
      <h3 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
        <Sparkles className="h-4 w-4 text-violet-600" aria-hidden="true" />
        მოძებნე აგენტით - ნებისმიერ თემაზე
      </h3>
      <p className="mt-1 text-xs leading-relaxed text-slate-600">
        კურატორი აგენტი კითხულობს მხოლოდ ოფიციალურ, საჯარო წყაროებს და ყველა ბმულს რეალურად ამოწმებს. ოფიციალური წყაროების რეესტრიდან აწყობილი მასალა პირდაპირ <strong>VERIFIED</strong> სტატუსით ჩადის შესაბამის საქაღალდეში; დანარჩენი <strong>PENDING</strong>-ში ელოდება თქვენს შემოწმებას.
      </p>
      <form onSubmit={run} className="mt-3 flex flex-wrap gap-2">
        <input
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          maxLength={200}
          placeholder="მაგ.: HTML და CSS, Python, Figma, Git"
          aria-label="თემა აგენტისთვის"
          className="min-w-[220px] flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-violet-500 focus:outline-none"
        />
        <button type="submit" disabled={busy || !topic.trim()} data-testid="curator-topic-submit" className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-4 py-2 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-50">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Sparkles className="h-4 w-4" aria-hidden="true" />}
          {busy ? 'აგენტი ეძებს…' : 'მოძებნე აგენტით'}
        </button>
      </form>
      {error && <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}
      {result && (
        <div role="status" className="mt-3 space-y-1 rounded-lg bg-white px-3 py-2 text-xs text-slate-700">
          {result.created.length === 0 ? (
            <p>ახალი მასალა არ დაემატა.</p>
          ) : (
            <ul className="space-y-0.5">
              {result.created.map((c) => (
                <li key={c.sourceFilename}>
                  <span className={`mr-1.5 rounded px-1.5 py-0.5 text-[10px] font-semibold ${c.stage === 'VERIFIED' ? 'bg-green-50 text-green-700' : 'bg-amber-100 text-amber-800'}`}>{c.stage ?? 'PENDING'}</span>
                  {c.title}
                </li>
              ))}
            </ul>
          )}
          {result.skipped.length > 0 && <p className="text-slate-500">გამოტოვდა: {result.skipped.map((s) => `${s.source} (${s.reason})`).join('; ')}</p>}
          {result.failed.length > 0 && <p className="text-amber-700">ვერ წაიკითხა: {result.failed.map((f) => `${f.source} (${f.reason})`).join('; ')}</p>}
        </div>
      )}
    </section>
  );
}
