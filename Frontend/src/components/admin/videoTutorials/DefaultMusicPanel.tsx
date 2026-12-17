// "Site background music" card on /admin/tutorials: one track, uploaded once, that the public player plays under every video walkthrough
// without music of its own (slide renders and screen recordings alike). It is never mixed into the MP4: viewers can mute it, and a new file
// here changes it everywhere at once, without re-rendering. API: get/saveDefaultMusic (Backend services/videoTutorials/defaultMusic.ts).
import { useEffect, useRef, useState } from 'react';
import { Loader2, Music } from 'lucide-react';
import { DefaultMusic, getDefaultMusic, musicFileError, saveDefaultMusic } from '../../../services/adminVideoTutorialService';

const errorText = (err: unknown, fallback: string) => (err as { response?: { data?: { message?: string } } })?.response?.data?.message || fallback;

export default function DefaultMusicPanel() {
  const [current, setCurrent] = useState<DefaultMusic | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [volume, setVolume] = useState(12);
  const [enabled, setEnabled] = useState(true);
  const [pct, setPct] = useState<number | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const [preview, setPreview] = useState<string | null>(null);

  useEffect(() => {
    getDefaultMusic()
      .then((m) => { setCurrent(m); if (m) { setVolume(Math.round(m.volume * 100)); setEnabled(m.enabled); } })
      .catch(() => setMessage({ ok: false, text: 'პარამეტრები ვერ ჩაიტვირთა.' }))
      .finally(() => setLoaded(true));
  }, []);

  // A picked file is previewed before it is saved; otherwise the saved track.
  useEffect(() => {
    if (!file) { setPreview(null); return undefined; }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  useEffect(() => { if (audio.current) audio.current.volume = volume / 100; }, [volume, preview, current]);

  const pick = (f: File | undefined) => {
    if (!f) return;
    const problem = musicFileError(f);
    if (problem) { setMessage({ ok: false, text: problem }); return; }
    setMessage(null);
    setFile(f);
  };

  const save = async () => {
    setPct(0);
    setMessage(null);
    try {
      const saved = await saveDefaultMusic({ file, volume, enabled, onProgress: setPct });
      setCurrent(saved);
      setFile(null);
      setMessage({ ok: true, text: saved.enabled ? 'შენახულია: მუსიკა ყველა გზამკვლევზე ჟღერს, რომელსაც საკუთარი არ აქვს.' : 'შენახულია: საიტის მუსიკა გამორთულია.' });
    } catch (err) {
      setMessage({ ok: false, text: errorText(err, 'შენახვა ვერ მოხერხდა.') });
    } finally {
      setPct(null);
    }
  };

  const src = preview ?? current?.url ?? null;
  const busy = pct !== null;
  const changed = !!file || (current ? Math.round(current.volume * 100) !== volume || current.enabled !== enabled : false);

  return (
    <section className="bg-white border border-gray-200 rounded-xl p-5 space-y-3 sm:mx-6 mb-4" data-testid="default-music-panel">
      <h2 className="font-semibold text-gray-900 flex items-center gap-2"><Music className="w-4 h-4" /> საიტის ფონური მუსიკა (ყველა გზამკვლევისთვის)</h2>
      <p className="text-sm text-gray-500">ჟღერს ყველა ვიდეოს ქვეშ, რომელსაც საკუთარი მუსიკა არ აქვს (ეკრანის ჩანაწერებიც). ვიდეოში არ იწერება: მაყურებელს შეუძლია გამორთოს, შეცვლა კი ხელახალ რენდერს არ საჭიროებს.</p>
      {!loaded ? <Loader2 className="w-4 h-4 animate-spin text-gray-400" /> : (
        <>
          <input ref={fileInput} type="file" accept=".mp3,.wav,.m4a,.ogg,audio/mpeg,audio/wav,audio/mp4,audio/ogg" className="hidden" onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
          <div className="flex items-center gap-3 flex-wrap">
            <button type="button" onClick={() => fileInput.current?.click()} disabled={busy} className="px-3 py-2 rounded-lg border border-gray-300 text-sm hover:bg-gray-50 disabled:opacity-50">
              {current ? 'ფაილის შეცვლა' : 'ფაილის არჩევა'}
            </button>
            <span className="text-sm text-gray-600" data-testid="default-music-name">
              {file ? `${file.name} · ${(file.size / 1048576).toFixed(1)} MB (ჯერ არ არის შენახული)` : current ? current.name : 'ჯერ არ არის ატვირთული · MP3, WAV, M4A, OGG · მაქს. 20 MB'}
            </span>
          </div>
          {src && <audio ref={audio} src={src} controls preload="none" className="w-full max-w-md" />}
          <label className="flex items-center gap-3 text-sm text-gray-700">
            ხმა
            <input type="range" min={0} max={50} value={volume} onChange={(e) => setVolume(Number(e.target.value))} className="w-56" aria-label="მუსიკის ხმა" />
            <span className="w-10 tabular-nums">{volume}%</span>
            <span className="text-xs text-gray-400">ხმის ქვეშ 10–15% კარგად ისმის და საუბარს არ ფარავს.</span>
          </label>
          <label className="flex items-center gap-2 text-sm text-gray-700">
            <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} /> ჩართულია
          </label>
          <div className="flex items-center gap-3">
            <button type="button" onClick={save} disabled={busy || (!current && !file) || !changed} data-testid="default-music-save"
              className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700 disabled:opacity-50 inline-flex items-center gap-2">
              {busy && <Loader2 className="w-4 h-4 animate-spin" />} {busy && pct !== null && pct < 100 ? `${pct}%` : 'შენახვა'}
            </button>
            {message && <span className={`text-sm ${message.ok ? 'text-green-700' : 'text-red-600'}`}>{message.text}</span>}
          </div>
        </>
      )}
    </section>
  );
}
