// The calm 64px top bar of the Aia stage page: the CDC monogram with the Aia name (back to the
// dashboard), the teaching-language pill (the nine site languages, Georgian by default), a voice
// on/off switch, "new demo", and - behind one small quiet icon - today's usage. No admin banner,
// no counters: everything about cost stays inside that popover.
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useTranslation } from 'next-i18next';
import { Check, ChevronDown, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import { DEMO_LANGUAGES, DemoLanguage } from '../../services/aiaDemoService';
import type { UsageSnapshot } from '../../services/liveAvatarService';
import UsageInfo from './UsageInfo';

interface Props {
  language: DemoLanguage;
  onLanguage: (code: DemoLanguage) => void;
  soundOn: boolean;
  onToggleSound: () => void;
  onReset: () => void;
  usage: UsageSnapshot | null;
  fallbackUsed: boolean;
  onUsageOpen: () => void;
}

const ICON_BUTTON =
  'flex h-8 w-8 items-center justify-center rounded-full border border-white/[0.08] bg-white/[0.03] text-slate-300 transition hover:bg-white/[0.07] hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-400/60';

export default function AiaDemoHeader({ language, onLanguage, soundOn, onToggleSound, onReset, usage, fallbackUsed, onUsageOpen }: Props) {
  const { t } = useTranslation('aiaDemo');
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => !rootRef.current?.contains(event.target as Node) && setOpen(false);
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <header className="sticky top-0 z-40 h-16 border-b border-white/[0.06] bg-[#090C12]/80 backdrop-blur-xl">
      <div className="mx-auto flex h-full max-w-[1240px] items-center justify-between gap-3 px-4 sm:px-6">
        <Link href="/dashboard" aria-label={t('header.back')} title={t('header.back')} className="group flex items-center gap-2.5 no-underline focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-400/60 rounded-xl">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl border border-white/[0.1] bg-white/[0.04] transition group-hover:border-teal-400/40">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <rect x="3" y="3" width="8" height="8" rx="2.2" stroke="#14B8A6" strokeWidth="2" />
              <rect x="13" y="3" width="8" height="8" rx="2.2" stroke="#6366F1" strokeWidth="2" />
              <rect x="3" y="13" width="8" height="8" rx="2.2" stroke="#94A3B8" strokeWidth="2" />
              <circle cx="17" cy="17" r="3.5" fill="#14B8A6" />
            </svg>
          </span>
          <span className="flex items-center gap-2 text-sm">
            <span className="font-semibold tracking-tight text-white">CDC</span>
            <span className="text-xs text-white/20">/</span>
            <span className="font-medium text-slate-300">{t('subtitles.aia')}</span>
          </span>
        </Link>

        <div className="flex items-center gap-1.5 sm:gap-2">
          <div ref={rootRef} className="relative">
            <button
              type="button"
              onClick={() => setOpen((v) => !v)}
              aria-haspopup="listbox"
              aria-expanded={open}
              aria-label={`${t('header.language')}: ${language.toUpperCase()}`}
              title={t('header.language')}
              data-testid="lang-trigger"
              className="flex h-8 items-center gap-1.5 rounded-full border border-white/[0.08] bg-white/[0.03] px-2.5 text-[11px] font-semibold tracking-wide text-slate-200 transition hover:bg-white/[0.07] focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-400/60"
            >
              {language.toUpperCase()}
              <ChevronDown className="h-3 w-3 text-slate-400" aria-hidden="true" />
            </button>
            {open && (
              <ul role="listbox" aria-label={t('header.language')} data-testid="lang-list" className="absolute right-0 z-50 mt-2 w-44 rounded-2xl border border-white/[0.1] bg-[#0E131D]/95 p-1.5 shadow-2xl backdrop-blur-xl">
                {DEMO_LANGUAGES.map(({ code, native }) => (
                  <li key={code}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={code === language}
                      data-testid={`lang-option-${code}`}
                      onClick={() => {
                        setOpen(false);
                        onLanguage(code);
                      }}
                      className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs text-slate-200 transition hover:bg-white/[0.06] focus:outline-none focus-visible:bg-white/[0.08]"
                    >
                      <span>
                        <span className="mr-1.5 font-semibold text-slate-400">{code.toUpperCase()}</span>
                        {native}
                      </span>
                      {code === language && <Check className="h-3.5 w-3.5 text-teal-400" aria-hidden="true" />}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <button type="button" onClick={onToggleSound} aria-pressed={soundOn} aria-label={soundOn ? t('header.soundOff') : t('header.soundOn')} title={soundOn ? t('header.soundOff') : t('header.soundOn')} data-testid="sound-toggle" className={ICON_BUTTON}>
            {soundOn ? <Volume2 className="h-3.5 w-3.5" aria-hidden="true" /> : <VolumeX className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />}
          </button>
          <button type="button" onClick={onReset} aria-label={t('voice.reset')} title={t('voice.reset')} data-testid="reset-demo" className={ICON_BUTTON}>
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <UsageInfo usage={usage} fallbackUsed={fallbackUsed} onOpen={onUsageOpen} />
        </div>
      </div>
    </header>
  );
}
