// One finished tutorial video (any language): the interactive player (Aia checkpoints, as visitors will see it), MP4 link, .srt
// download, the public link, and an editor for the quiz that saves without a new render (the server moves the questions by the stored
// slide timing).
import { useState } from 'react';
import { Download, FileText, Link2, Loader2, Pencil } from 'lucide-react';
import InteractiveVideoPlayer from '../../videoTutorials/InteractiveVideoPlayer';
import type { VideoCheckpoint } from '../../videoTutorials/checkpointFlow';
import CheckpointEditor, { checkpointComplete } from './CheckpointEditor';
import { LanguageResult, TutorialCheckpoint, TutorialLanguage, saveCheckpoints } from '../../../services/adminVideoTutorialService';

interface Props { itemKey: string; language: TutorialLanguage; languageName: string; result: LanguageResult; title: string; onSaved: () => void }

function downloadSrt(srt: string, name: string) {
  const url = URL.createObjectURL(new Blob([srt], { type: 'application/x-subrip;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

export default function ResultCard({ itemKey, language, languageName, result, title, onSaved }: Props) {
  const base = `${title.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 60) || 'tutorial'}-${language}`;
  const mins = Math.floor(result.seconds / 60);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<TutorialCheckpoint[]>([]);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const checkpoints: VideoCheckpoint[] = (result.plan?.checkpoints ?? []).flatMap((c) => (typeof c.timestampSec === 'number' ? [{ ...c, timestampSec: c.timestampSec }] : []));
  const canEdit = !!result.plan && !!result.slideTimings?.length;

  const save = async () => {
    setSaving(true);
    setMessage(null);
    try {
      await saveCheckpoints(itemKey, language, draft);
      setEditing(false);
      onSaved();
    } catch (err) {
      setMessage((err as { response?: { data?: { message?: string } } })?.response?.data?.message || 'შენახვა ვერ მოხერხდა.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="border border-gray-200 rounded-xl bg-white p-4 space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold text-gray-900">{languageName} ({language.toUpperCase()})</h3>
        <span className="text-xs text-gray-500">{mins}:{String(result.seconds % 60).padStart(2, '0')} · {checkpoints.length} კითხვა · {new Date(result.renderedAt).toLocaleString()}</span>
      </div>
      <InteractiveVideoPlayer key={`${result.mp4Url}-${JSON.stringify(checkpoints.map((c) => [c.timestampSec, c.question, c.correctIndex]))}`} src={result.mp4Url} title={title} checkpoints={checkpoints} music={result.music ?? null} />
      <div className="flex flex-wrap gap-2">
        <a href={result.mp4Url} download={`${base}.mp4`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700">
          <Download className="w-4 h-4" /> MP4
        </a>
        <button type="button" onClick={() => downloadSrt(result.srt, `${base}.srt`)} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-gray-300 text-sm font-medium text-gray-700 hover:bg-gray-50">
          <FileText className="w-4 h-4" /> .srt
        </button>
        <a href={`/${language}/tutorials/${encodeURIComponent(itemKey)}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-gray-300 text-sm font-medium text-gray-700 hover:bg-gray-50">
          <Link2 className="w-4 h-4" /> საჯარო გვერდი
        </a>
        {canEdit && !editing && (
          <button type="button" onClick={() => { setDraft(result.plan!.checkpoints); setEditing(true); setMessage(null); }} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-gray-300 text-sm font-medium text-gray-700 hover:bg-gray-50">
            <Pencil className="w-4 h-4" /> კითხვების რედაქტირება
          </button>
        )}
      </div>
      {!canEdit && <p className="text-xs text-gray-400">ეს ვიდეო ძველი ვერსიითაა შექმნილი (კითხვების გარეშე). ხელახლა დააგენერირე, რომ ინტერაქტიული გახდეს.</p>}
      {editing && result.plan && (
        <div className="border-t border-gray-100 pt-3 space-y-3">
          <CheckpointEditor checkpoints={draft} slides={result.plan.slides} onChange={setDraft} disabled={saving} />
          {message && <p className="text-sm text-red-600">{message}</p>}
          <div className="flex gap-2">
            <button type="button" onClick={save} disabled={saving || !draft.every(checkpointComplete)} className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm font-semibold disabled:opacity-50">
              {saving && <Loader2 className="w-4 h-4 animate-spin" />} შენახვა (ხელახალი რენდერის გარეშე)
            </button>
            <button type="button" onClick={() => setEditing(false)} disabled={saving} className="px-4 py-2 rounded-lg border border-gray-300 text-sm">გაუქმება</button>
          </div>
        </div>
      )}
    </div>
  );
}
