// The glass top bar of the Aia stage page: the Aia logo with the "CDC / Aia" wordmark (back to the
// dashboard), the teaching-language pill (the nine site languages, Georgian by default), a voice
// on/off switch, "new demo", and - behind one small quiet icon - today's usage. No admin banner,
// no counters: everything about cost stays inside that popover. Round pill buttons, like a player's chrome.
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useTranslation } from 'next-i18next';
import { Check, ChevronDown, Globe, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import { DEMO_LANGUAGES, DemoLanguage } from '../../services/aiaDemoService';
import type { UsageSnapshot } from '../../services/liveAvatarService';
import AiaLogo from '../aia/AiaLogo';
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
  'flex h-9 w-9 items-center justify-center rounded-full border border-white/[0.09] bg-white/[0.05] text-aia-silver transition hover:bg-white/[0.11] hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-aia-cyan/70';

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
    <header className="sticky top-0 z-40 h-16 border-b border-white/[0.07] bg-aia-base/70 backdrop-blur-2xl">
      <div className="mx-auto flex h-full max-w-[1320px] items-center justify-between gap-3 px-4 sm:px-6">
        <Link href="/dashboard" aria-label={t('header.back')} title={t('header.back')} className="group flex items-center gap-3 rounded-xl no-underline focus:outline-none focus-visible:ring-2 focus-visible:ring-aia-cyan/70">
          {/* The logo is dark violet-blue on a transparent background, so on this dark bar it sits on a small white tile. */}
          <span className="flex h-9 items-center rounded-xl bg-white px-2 transition group-hover:scale-105"><AiaLogo alt="" className="h-7 w-auto" /></span>
          <span className="flex items-center gap-2.5 text-sm">
            <span className="text-[13px] font-semibold tracking-[0.22em] text-aia-silver">CDC</span>
            <span aria-hidden="true" className="h-4 w-px bg-white/15" />
            <span className="bg-gradient-to-r from-aia-cyan-soft via-aia-violet-soft to-aia-magenta bg-clip-text text-[15px] font-bold text-transparent">{t('subtitles.aia')}</span>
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
              className="flex h-9 items-center gap-1.5 rounded-full border border-white/[0.09] bg-white/[0.05] px-3 text-[11px] font-semibold tracking-wide text-aia-ink transition hover:bg-white/[0.11] focus:outline-none focus-visible:ring-2 focus-visible:ring-aia-cyan/70"
            >
              <Globe className="h-3.5 w-3.5 text-aia-cyan-soft" aria-hidden="true" />
              {language.toUpperCase()}
              <ChevronDown className={`h-3 w-3 text-aia-mute transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
            </button>
            {open && (
              <ul role="listbox" aria-label={t('header.language')} data-testid="lang-list" className="aia-in absolute right-0 z-50 mt-2 w-52 rounded-2xl border border-white/[0.1] bg-aia-panel/95 p-1.5 shadow-[0_24px_60px_-12px_rgba(0,0,0,0.7)] backdrop-blur-2xl">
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
                      className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs transition hover:bg-white/[0.07] focus:outline-none focus-visible:bg-white/[0.1] ${code === language ? 'bg-white/[0.06] text-white' : 'text-aia-ink'}`}
                    >
                      <span>
                        <span className="mr-2 inline-block w-5 font-semibold text-aia-mute">{code.toUpperCase()}</span>
                        {native}
                      </span>
                      {code === language && <Check className="h-3.5 w-3.5 text-aia-cyan" aria-hidden="true" />}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <button type="button" onClick={onToggleSound} aria-pressed={soundOn} aria-label={soundOn ? t('header.soundOff') : t('header.soundOn')} title={soundOn ? t('header.soundOff') : t('header.soundOn')} data-testid="sound-toggle" className={ICON_BUTTON}>
            {soundOn ? <Volume2 className="h-4 w-4" aria-hidden="true" /> : <VolumeX className="h-4 w-4 text-aia-faint" aria-hidden="true" />}
          </button>
          <button type="button" onClick={onReset} aria-label={t('voice.reset')} title={t('voice.reset')} data-testid="reset-demo" className={ICON_BUTTON}>
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
          </button>
          <UsageInfo usage={usage} fallbackUsed={fallbackUsed} onOpen={onUsageOpen} />
        </div>
      </div>
    </header>
  );
}
