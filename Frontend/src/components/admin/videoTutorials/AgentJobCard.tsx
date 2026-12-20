// One recording of the agent recording panel on /admin/tutorials (stage 2): its state, each finished language's video with the
// site background music under it, "publish" per language after the admin watched it, and "start again" / "withdraw" / "close".
// The panel (AgentRecordingPanel.tsx) owns the API calls; this card only shows the job and reports clicks.
import { Loader2 } from 'lucide-react';
import InteractiveVideoPlayer from '../../videoTutorials/InteractiveVideoPlayer';
import type { DefaultMusic, TutorialLanguage } from '../../../services/adminVideoTutorialService';
import type { RecorderJob } from '../../../services/adminTutorialRecorderService';

interface Props {
  job: RecorderJob;
  storyboardName: string;
  title: string;
  music: DefaultMusic | null;
  busy: boolean;
  name: (code: TutorialLanguage) => string;
  onPublish: (code: TutorialLanguage) => void;
  onRelaunch: () => void;
  onClose: () => void;
}

const STATUS: Record<RecorderJob['status'], string> = {
  queued: 'რიგშია — აგენტი მალე დაიწყებს',
  recording: 'იწერება… (ერთ ენას 1–3 წუთი სჭირდება)',
  review: 'მზადაა — ნახე და გამოაქვეყნე',
  failed: 'ვერ ჩაიწერა',
  closed: 'დახურულია',
};

export default function AgentJobCard({ job, storyboardName, title, music, busy, name, onPublish, onRelaunch, onClose }: Props) {
  const working = job.status === 'recording' || (job.status === 'queued' && job.launch === 'started');
  return (
    <div className="border border-gray-200 rounded-lg p-4 space-y-3" data-testid="agent-job">
      <div className="flex items-center justify-between gap-3 flex-wrap text-sm">
        <span className="font-medium text-gray-800">
          {storyboardName} · {job.languages.map(name).join(', ')}
          {job.scripts && <span className="ml-2 text-xs font-normal px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700">დამტკიცებული სცენარით</span>}
        </span>
        <span className={job.status === 'failed' ? 'text-red-600' : job.status === 'review' ? 'text-emerald-700' : 'text-indigo-700'}>
          {working && <Loader2 className="inline w-3 h-3 mr-1 animate-spin" />}{STATUS[job.status]}
        </span>
      </div>
      {job.error && <p className="text-sm text-red-600">{job.error}</p>}
      {(Object.keys(job.results) as TutorialLanguage[]).map((code) => {
        const r = job.results[code]!;
        return (
          <div key={code} className="space-y-2">
            <div className="text-sm text-gray-700">{name(code)} · {r.seconds} წმ</div>
            <InteractiveVideoPlayer key={r.mp4Url} src={r.mp4Url} title={title} music={music?.enabled ? { url: music.url, volume: music.volume } : null} />
            {r.publishedAt
              ? <p className="text-sm text-emerald-700">გამოქვეყნებულია ✓</p>
              : job.status === 'review' && (
                <button type="button" disabled={busy} onClick={() => onPublish(code)}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-sm font-semibold hover:bg-emerald-700 disabled:opacity-50">
                  გამოქვეყნება ({name(code)})
                </button>
              )}
          </div>
        );
      })}
      {job.status === 'queued' && job.launch !== 'started' && (
        <p className="text-sm text-amber-800">ჩამწერი ვერ ჩაირთო — სცადე ხელახლა ან გააუქმე მოთხოვნა.</p>
      )}
      <div className="flex gap-4">
        {job.status === 'queued' && (
          <button type="button" disabled={busy} onClick={onRelaunch} className="text-sm text-indigo-700 hover:underline disabled:opacity-50">ხელახლა ჩართვა</button>
        )}
        {job.status !== 'recording' && (
          <button type="button" disabled={busy} onClick={onClose} className="text-sm text-gray-500 hover:underline disabled:opacity-50">{job.status === 'queued' ? 'გაუქმება' : 'დახურვა'}</button>
        )}
      </div>
    </div>
  );
}
