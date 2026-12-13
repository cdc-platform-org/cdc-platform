// "Real screen recording" publisher: the walkthroughs that show the live app (cursor, clicks, typing) are made on the admin's computer with
// scripts/tutorial-agent (node scripts/tutorial-agent/run.mjs --tool <slug> --lang all) and published here: pick the language and the files the agent wrote
// (tutorial-<lang>-16x9.mp4, subtitles-<lang>.srt, cover-<lang>.png). The upload replaces that language's video of the item. API: uploadRecording.
import { FormEvent, useState } from 'react';
import { Loader2, Upload } from 'lucide-react';
import { ItemRecord, LanguageInfo, TutorialLanguage, uploadRecording } from '../../../services/adminVideoTutorialService';

interface Props { itemKey: string; languages: LanguageInfo[]; disabled?: boolean; onUploaded: (record: ItemRecord) => void }

export default function RecordingUpload({ itemKey, languages, disabled, onUploaded }: Props) {
  const [language, setLanguage] = useState<TutorialLanguage>('ka');
  const [video, setVideo] = useState<File | null>(null);
  const [srt, setSrt] = useState<File | null>(null);
  const [cover, setCover] = useState<File | null>(null);
  const [pct, setPct] = useState<number | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!video) { setMessage({ ok: false, text: 'აირჩიე MP4 ფაილი.' }); return; }
    setPct(0);
    setMessage(null);
    try {
      onUploaded(await uploadRecording({ itemKey, language, video, srt, cover, onProgress: setPct }));
      setMessage({ ok: true, text: 'ეკრანის ჩანაწერი გამოქვეყნდა.' });
      setVideo(null); setSrt(null); setCover(null);
    } catch (err) {
      setMessage({ ok: false, text: (err as { response?: { data?: { message?: string } } })?.response?.data?.message || 'ატვირთვა ვერ მოხერხდა.' });
    } finally {
      setPct(null);
    }
  };

  const pick = (set: (f: File | null) => void) => (e: { target: { files: FileList | null } }) => set(e.target.files?.[0] ?? null);
  const uploading = pct !== null;
  return (
    <form onSubmit={submit} className="bg-white border border-gray-200 rounded-xl p-5 space-y-3" data-testid="recording-upload">
      <h2 className="font-semibold text-gray-900">ეკრანის ჩანაწერი (რეალური ინტერფეისი)</h2>
      <p className="text-sm text-gray-500">
        ვიდეო, რომელიც აჩვენებს ცოცხალ აპლიკაციას კურსორით, დაწკაპუნებებით და შეყვანით, იქმნება შენს კომპიუტერზე:{' '}
        <code className="rounded bg-gray-100 px-1 text-xs">node scripts/tutorial-agent/run.mjs --tool &lt;slug&gt; --lang all</code>. ატვირთე აქ ენის მიხედვით.
      </p>
      <div className="grid sm:grid-cols-4 gap-3 text-sm">
        <label className="space-y-1"><span className="text-gray-600">ენა</span>
          <select value={language} onChange={(e) => setLanguage(e.target.value as TutorialLanguage)} disabled={disabled || uploading} className="w-full rounded-lg border border-gray-300 px-2 py-2">
            {languages.map((l) => <option key={l.code} value={l.code}>{l.native}</option>)}
          </select>
        </label>
        <label className="space-y-1"><span className="text-gray-600">MP4 *</span><input type="file" accept="video/mp4" onChange={pick(setVideo)} disabled={disabled || uploading} className="block w-full text-xs" /></label>
        <label className="space-y-1"><span className="text-gray-600">.srt (არასავალდებულო)</span><input type="file" accept=".srt" onChange={pick(setSrt)} disabled={disabled || uploading} className="block w-full text-xs" /></label>
        <label className="space-y-1"><span className="text-gray-600">გარეკანი PNG (არასავალდებულო)</span><input type="file" accept="image/png,image/jpeg,image/webp" onChange={pick(setCover)} disabled={disabled || uploading} className="block w-full text-xs" /></label>
      </div>
      <button type="submit" disabled={disabled || uploading || !video} className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50">
        {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
        {uploading ? `იტვირთება ${pct}%` : 'გამოქვეყნება'}
      </button>
      {message && <p role={message.ok ? 'status' : 'alert'} className={`text-sm ${message.ok ? 'text-emerald-700' : 'text-red-600'}`}>{message.text}</p>}
    </form>
  );
}
