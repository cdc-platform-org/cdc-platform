// The language switcher in the top right corner of InteractiveVideoPlayer.tsx: a small "globe KA" pill that opens the list of languages the
// video exists in. The pill only draws the short code; the real control is a native <select> stretched over it, so the list never covers the
// video or its burned-in captions, works in fullscreen and with the keyboard, and is the system picker on phones. Hidden for one language.
import { useTranslation } from 'next-i18next';
import { ChevronDown, Globe } from 'lucide-react';
import { LANGUAGE_NATIVE_NAMES } from '../../services/tutorialVideoService';

interface Props { languages: string[]; language?: string; disabled: boolean; /** Stay clickable above the "watch again" button. */ onTop: boolean; onChange: (code: string) => void }

export default function PlayerLanguageSelect({ languages, language, disabled, onTop, onChange }: Props) {
  const { t } = useTranslation('videoTutorial');
  if (languages.length < 2) return null;
  return (
    <div className={`absolute right-2 top-2 flex items-center gap-1 rounded-full bg-black/60 px-2.5 py-1.5 text-xs font-bold uppercase text-white backdrop-blur hover:bg-black/80 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-white ${onTop ? 'z-30' : 'z-10'} ${disabled ? 'opacity-50' : ''}`}>
      <Globe className="h-3.5 w-3.5" aria-hidden />
      <span aria-hidden>{language}</span>
      <ChevronDown className="h-3 w-3" aria-hidden />
      <select value={language} disabled={disabled} aria-label={t('sectionLanguage')} title={t('sectionLanguage')} data-testid="player-language-select"
        onChange={(e) => { if (e.target.value !== language) onChange(e.target.value); }}
        className="absolute inset-0 h-full w-full cursor-pointer appearance-none opacity-0 disabled:cursor-not-allowed">
        {languages.map((code) => <option key={code} value={code} className="bg-white text-slate-900">{LANGUAGE_NATIVE_NAMES[code] ?? code.toUpperCase()}</option>)}
      </select>
    </div>
  );
}
