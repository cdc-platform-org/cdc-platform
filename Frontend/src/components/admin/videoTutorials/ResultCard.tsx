// One finished tutorial video (any language): the player (slides, voice-over, burned-in captions, music mute toggle; no quiz, as visitors
// will see it), MP4 link, .srt download and the public page link.
import { Download, FileText, Image as ImageIcon, Link2 } from 'lucide-react';
import InteractiveVideoPlayer from '../../videoTutorials/InteractiveVideoPlayer';
import { LanguageResult, TutorialLanguage } from '../../../services/adminVideoTutorialService';

interface Props { itemKey: string; language: TutorialLanguage; languageName: string; result: LanguageResult; title: string }

function downloadSrt(srt: string, name: string) {
  const url = URL.createObjectURL(new Blob([srt], { type: 'application/x-subrip;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

export default function ResultCard({ itemKey, language, languageName, result, title }: Props) {
  const base = `${title.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 60) || 'tutorial'}-${language}`;
  const mins = Math.floor(result.seconds / 60);
  return (
    <div className="border border-gray-200 rounded-xl bg-white p-4 space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold text-gray-900">{languageName} ({language.toUpperCase()})</h3>
        <span className="text-xs text-gray-500">{mins}:{String(result.seconds % 60).padStart(2, '0')} · {new Date(result.renderedAt).toLocaleString()}</span>
      </div>
      {result.source === 'screen-recording' && <span className="inline-block rounded-full bg-indigo-50 px-2 py-0.5 text-xs font-semibold text-indigo-700">ეკრანის ჩანაწერი (ცოცხალი ინტერფეისი)</span>}
      {result.voice && (result.voice.engine === 'edge' || result.voice.fallbackVoice) && (
        <p role="alert" className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900" data-testid="voice-warning">
          {result.voice.engine === 'edge'
            ? 'გაფრთხილება: ეს ვიდეო გახმოვანდა უფასო Edge ხმით (24 kHz), არა პრემიუმ Azure Neural-ით. ხარისხი დაბალია — გადაამოწმეთ Azure Speech-ის გასაღები და ხელახლა დაარენდერეთ.'
            : `გაფრთხილება: Azure-მა მთავარი ხმა ვერ მიიღო და ვიდეო გახმოვანდა სარეზერვო ხმით (${result.voice.voice}).`}
        </p>
      )}
      <InteractiveVideoPlayer key={result.mp4Url} src={result.mp4Url} title={title} music={result.music ?? null} />
      <div className="flex flex-wrap gap-2">
        <a href={result.mp4Url} download={`${base}.mp4`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700">
          <Download className="w-4 h-4" /> MP4
        </a>
        <button type="button" onClick={() => downloadSrt(result.srt, `${base}.srt`)} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-gray-300 text-sm font-medium text-gray-700 hover:bg-gray-50">
          <FileText className="w-4 h-4" /> .srt
        </button>
        {result.coverUrl && (
          <a href={result.coverUrl} download={`${base}-cover.png`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-gray-300 text-sm font-medium text-gray-700 hover:bg-gray-50">
            <ImageIcon className="w-4 h-4" /> გარეკანი (PNG)
          </a>
        )}
        <a href={`/${language}/tutorials/${encodeURIComponent(itemKey)}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-gray-300 text-sm font-medium text-gray-700 hover:bg-gray-50">
          <Link2 className="w-4 h-4" /> საჯარო გვერდი
        </a>
      </div>
    </div>
  );
}
