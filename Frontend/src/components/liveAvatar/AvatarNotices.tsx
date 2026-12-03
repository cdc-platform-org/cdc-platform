// ============================================================
// The short messages under the avatar: video could not start, voice failed, a
// daily limit was reached (with what to do instead), or the video went to
// sleep (and why). Texts are in the `liveAvatar` namespace so every place that
// shows the avatar (tutor panel, language teacher, test page) says the same.
// ============================================================
import { useTranslation } from 'next-i18next';
import { LimitInfo } from '../../services/liveAvatarService';
import { AvatarError, SleepReason } from './useLiveAvatar';

interface AvatarNoticesProps {
  error: AvatarError;
  limit: LimitInfo | null;
  /** Pass the reason only while the video is asleep. */
  sleepReason: SleepReason;
  compact?: boolean;
}

export default function AvatarNotices({ error, limit, sleepReason, compact = false }: AvatarNoticesProps) {
  const { t } = useTranslation('liveAvatar');
  const base = compact ? 'text-xs text-center' : 'text-sm';

  return (
    <>
      {error === 'video' && !limit && <p className={`${base} text-amber-600`} role="alert">{t('errorVideo')}</p>}
      {error === 'speech' && <p className={`${base} text-red-600`} role="alert">{t('errorSpeech')}</p>}
      {limit && <p className={`${base} text-amber-700 dark:text-amber-400`} role="alert">{t(`limit.${limit.code}`)}</p>}
      {sleepReason === 'idle' && !limit && <p className={`${base} text-slate-500`} role="status">{t('sleepIdle')}</p>}
    </>
  );
}
