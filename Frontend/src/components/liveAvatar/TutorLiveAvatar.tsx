// ============================================================
// Aia live avatar beside the English tutor dialogue. Closed test: renders only
// for SUPER_ADMIN / MANAGER (Simli + Azure Speech bill per use; the backend is
// the real gate). The avatar is opt-in per visit; once on, every new tutor
// reply is spoken in English, and the user can replay the last line.
// ============================================================
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'next-i18next';
import { Play, Square, Video } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import LiveAvatar from './LiveAvatar';
import { AvatarMode, useLiveAvatar } from './useLiveAvatar';

export function canUseLiveAvatar(adminRole?: string | null): boolean {
  return adminRole === 'SUPER_ADMIN' || adminRole === 'MANAGER';
}

function TutorLiveAvatarInner({ latestTutorText, autoSpeakKey }: { latestTutorText: string; autoSpeakKey: number }) {
  const { t } = useTranslation('liveAvatar');
  const [mode, setMode] = useState<AvatarMode>('video');
  const avatar = useLiveAvatar(mode);
  const { speak, stopSpeaking } = avatar;
  const lastSpokenKey = useRef(0);

  // Speak only replies that arrive after the avatar was switched on
  // (autoSpeakKey 0 = the opening line, spoken via the Replay button).
  useEffect(() => {
    if (autoSpeakKey === 0 || autoSpeakKey === lastSpokenKey.current) return;
    lastSpokenKey.current = autoSpeakKey;
    void speak(latestTutorText, 'en');
  }, [autoSpeakKey, latestTutorText, speak]);

  return (
    <div className="flex flex-col gap-2">
      <div className="max-w-[220px] mx-auto w-full">
        <LiveAvatar
          videoRef={avatar.videoRef}
          audioRef={avatar.audioRef}
          status={avatar.status}
          posterUrl={avatar.posterUrl}
          statusLabel={t(`status.${avatar.status}`)}
          placeholderLabel={t('placeholder')}
          name={t('avatarName')}
        />
      </div>
      {avatar.error === 'video' && <p className="text-xs text-amber-600 text-center" role="alert">{t('errorVideo')}</p>}
      {avatar.error === 'speech' && <p className="text-xs text-red-600 text-center" role="alert">{t('errorSpeech')}</p>}
      <div className="flex flex-wrap justify-center gap-2">
        <button type="button" onClick={() => void speak(latestTutorText, 'en')} className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-bold">
          <Play className="w-3.5 h-3.5" aria-hidden="true" />{t('replay')}
        </button>
        <button type="button" onClick={stopSpeaking} className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-bold">
          <Square className="w-3.5 h-3.5" aria-hidden="true" />{t('stop')}
        </button>
        <button type="button" onClick={() => setMode(mode === 'video' ? 'light' : 'video')} aria-pressed={mode === 'light'} className="rounded-full border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-bold">
          {t(mode === 'video' ? 'modeLight' : 'modeVideo')}
        </button>
      </div>
    </div>
  );
}

/** Shows an "Aia" toggle for admins; mounts the avatar (and Simli session logic) only when switched on. */
export default function TutorLiveAvatar({ latestTutorText, replyCount }: { latestTutorText: string; replyCount: number }) {
  const { t } = useTranslation('liveAvatar');
  const { user } = useAuth();
  const [enabled, setEnabled] = useState(false);
  const [baseline, setBaseline] = useState(0);

  if (!canUseLiveAvatar(user?.adminRole)) return null;

  return (
    <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 p-3 flex flex-col gap-3">
      <button
        type="button"
        onClick={() => { setBaseline(replyCount); setEnabled((v) => !v); }}
        aria-pressed={enabled}
        className="self-start inline-flex items-center gap-1.5 rounded-full bg-purple-600 text-white px-3 py-1.5 text-xs font-bold"
      >
        <Video className="w-3.5 h-3.5" aria-hidden="true" />{t(enabled ? 'tutorDisable' : 'tutorEnable')}
      </button>
      {enabled && (
        <TutorLiveAvatarInner latestTutorText={latestTutorText} autoSpeakKey={replyCount > baseline ? replyCount : 0} />
      )}
    </div>
  );
}
