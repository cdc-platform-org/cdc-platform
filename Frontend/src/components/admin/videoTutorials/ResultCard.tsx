// One finished tutorial video (KA or EN): player, MP4 link and an .srt download built from the saved subtitle text.
import { Download, FileText } from 'lucide-react';
import { LanguageResult, TutorialLanguage } from '../../../services/adminVideoTutorialService';

interface Props { language: TutorialLanguage; result: LanguageResult; title: string }

function downloadSrt(srt: string, name: string) {
  const url = URL.createObjectURL(new Blob([srt], { type: 'application/x-subrip;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

export default function ResultCard({ language, result, title }: Props) {
  const label = language === 'ka' ? 'ქართული (KA)' : 'English (EN)';
  const base = `${title.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 60) || 'tutorial'}-${language}`;
  const mins = Math.floor(result.seconds / 60);
  return (
    <div className="border border-gray-200 rounded-xl bg-white p-4 space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold text-gray-900">{label}</h3>
        <span className="text-xs text-gray-500">{mins}:{String(result.seconds % 60).padStart(2, '0')} · {new Date(result.renderedAt).toLocaleString()}</span>
      </div>
      <video src={result.mp4Url} controls preload="metadata" className="w-full rounded-lg bg-black aspect-video" />
      <div className="flex flex-wrap gap-2">
        <a href={result.mp4Url} download={`${base}.mp4`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700">
          <Download className="w-4 h-4" /> MP4 ჩამოტვირთვა
        </a>
        <button type="button" onClick={() => downloadSrt(result.srt, `${base}.srt`)} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-gray-300 text-sm font-medium text-gray-700 hover:bg-gray-50">
          <FileText className="w-4 h-4" /> .srt სუბტიტრები
        </button>
      </div>
    </div>
  );
}
