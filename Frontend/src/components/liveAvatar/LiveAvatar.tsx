// ============================================================
// Presentational live avatar: the <video>/<audio> pair Simli renders into,
// plus the still image shown while the session is asleep (so the avatar never
// goes black). All behaviour is in useLiveAvatar.ts.
// ============================================================
import { RefObject } from 'react';
import { AvatarStatus } from './useLiveAvatar';

interface LiveAvatarProps {
  videoRef: RefObject<HTMLVideoElement>;
  audioRef: RefObject<HTMLAudioElement>;
  status: AvatarStatus;
  posterUrl: string | null;
  statusLabel: string;
  placeholderLabel: string;
  /** The teacher's brand name (Aia / აია), shown on the status chip. */
  name: string;
}

export default function LiveAvatar({ videoRef, audioRef, status, posterUrl, statusLabel, placeholderLabel, name }: LiveAvatarProps) {
  const showVideo = status === 'live' || status === 'speaking' || status === 'connecting';
  const showPoster = !showVideo && posterUrl;

  return (
    <div className="relative aspect-square w-full max-w-md mx-auto overflow-hidden rounded-2xl bg-slate-900 border border-slate-200 dark:border-slate-700">
      {/* Simli attaches its stream to these two elements. They stay mounted
          even while hidden — the SDK needs them before start(). */}
      <video ref={videoRef} autoPlay playsInline muted={false} className={`absolute inset-0 h-full w-full object-cover ${showVideo ? '' : 'invisible'}`} />
      <audio ref={audioRef} autoPlay />

      {showPoster && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={posterUrl} alt="" className="absolute inset-0 h-full w-full object-cover" />
      )}
      {!showVideo && !showPoster && (
        <div className="absolute inset-0 flex items-center justify-center px-6 text-center text-sm text-slate-400">{placeholderLabel}</div>
      )}

      <div className="absolute bottom-3 left-3 rounded-full bg-black/60 px-3 py-1 text-xs font-semibold text-white" role="status" aria-live="polite">
        {name} · {statusLabel}
      </div>
    </div>
  );
}
