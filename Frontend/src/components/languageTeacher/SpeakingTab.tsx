// ============================================================
// Speaking — the ONLY place the live video avatar exists. This component owns
// the avatar (useLiveAvatar), so leaving the Speaking tab unmounts it and the
// hook hangs up the Simli session at once (and tells the backend, which stops
// metering). Video is off until the learner turns it on; it also hangs up by
// itself after the idle window, with a clear hint. If the daily video minutes
// run out, Aia carries on voice-only; if voice or the daily budget runs out,
// text-only (notices come from AvatarNotices).
// Two sections share the avatar: language practice, and the presentation demo.
// ============================================================
import { useEffect, useState } from 'react';
import { useTranslation } from 'next-i18next';
import { Mic, Square, Type, Video } from 'lucide-react';
import LiveAvatar from '../liveAvatar/LiveAvatar';
import AvatarNotices from '../liveAvatar/AvatarNotices';
import { AvatarMode, useLiveAvatar } from '../liveAvatar/useLiveAvatar';
import { toolPrimaryButton, toolSecondaryButton } from '../tools/ToolShell';
import DemoPanel from './DemoPanel';
import SpeakingPractice from './SpeakingPractice';
import { SkillProps } from './types';

type Section = 'practice' | 'demo';

export default function SpeakingTab(props: SkillProps & { videoAvailable: boolean; onDemoOpen: () => void; replyLanguages: string[]; presentationSignal: number }) {
  const { t } = useTranslation(['languageTeacher', 'liveAvatar']);
  const { videoAvailable, onDemoOpen, replyLanguages, presentationSignal, ...skillProps } = props;
  // Voice only until the learner asks for video: no Simli minute is spent by default.
  const [mode, setMode] = useState<AvatarMode>('light');
  // The panel's "Presentation mode" button (or ?mode=presentation) opens the demo, also when Speaking was not the open tab.
  const [section, setSection] = useState<Section>(presentationSignal > 0 ? 'demo' : 'practice');
  useEffect(() => {
    if (presentationSignal > 0) {
      setSection('demo');
      onDemoOpen();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presentationSignal]);
  const avatar = useLiveAvatar(mode);

  const modes: { id: AvatarMode; icon: typeof Video; label: string }[] = [
    ...(videoAvailable ? [{ id: 'video' as const, icon: Video, label: t('languageTeacher:mode.video') }] : []),
    { id: 'light', icon: Mic, label: t('languageTeacher:mode.light') },
    { id: 'text', icon: Type, label: t('languageTeacher:mode.text') },
  ];

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,17rem)_minmax(0,1fr)]">
      <div className="flex flex-col gap-3">
        <LiveAvatar
          videoRef={avatar.videoRef}
          audioRef={avatar.audioRef}
          status={avatar.status}
          posterUrl={avatar.posterUrl}
          statusLabel={t(`liveAvatar:status.${avatar.status}`)}
          placeholderLabel={t('languageTeacher:speaking.avatarPlaceholder')}
          name={t('liveAvatar:avatarName')}
        />
        <AvatarNotices error={avatar.error} limit={avatar.limit} sleepReason={avatar.status === 'sleeping' ? avatar.sleepReason : null} compact />
        <div className="flex flex-wrap justify-center gap-2" role="group" aria-label={t('languageTeacher:mode.label')}>
          {modes.map(({ id, icon: Icon, label }) => (
            <button key={id} type="button" onClick={() => setMode(id)} aria-pressed={avatar.effectiveMode === id} className={avatar.effectiveMode === id ? toolPrimaryButton : toolSecondaryButton}>
              <Icon className="h-4 w-4" aria-hidden="true" />
              {label}
            </button>
          ))}
          <button type="button" onClick={avatar.stopSpeaking} className={toolSecondaryButton}>
            <Square className="h-4 w-4" aria-hidden="true" />
            {t('liveAvatar:stop')}
          </button>
        </div>
        {videoAvailable && <p className="text-center text-xs text-cdc-muted">{t('languageTeacher:mode.videoHint')}</p>}
      </div>

      <div className="flex min-w-0 flex-col gap-4">
        <div className="flex gap-2" role="group" aria-label={t('languageTeacher:speaking.sections')}>
          {(['practice', 'demo'] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => {
                setSection(s);
                if (s === 'demo') onDemoOpen();
              }}
              aria-pressed={section === s} className={section === s ? toolPrimaryButton : toolSecondaryButton}>
              {t(`languageTeacher:speaking.section.${s}`)}
            </button>
          ))}
        </div>
        {section === 'practice' ? <SpeakingPractice avatar={avatar} {...skillProps} /> : <DemoPanel avatar={avatar} replyLanguages={replyLanguages} {...skillProps} />}
      </div>
    </div>
  );
}
