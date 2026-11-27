// ============================================================
// Push-to-talk microphone button: records a short clip, sends it to the
// backend (Azure Speech-to-text, metered per second in the daily ledger) and
// hands the transcript to the parent. The clip length is capped by the
// server's limit; a daily-limit answer (429) goes to the parent via onLimit.
// ============================================================
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'next-i18next';
import { Loader2, Mic, Square } from 'lucide-react';
import { LimitInfo, limitInfoFrom, recognizeSpeech } from '../../services/liveAvatarService';
import { toolSecondaryButton } from '../tools/ToolShell';
import { WavRecording, startWavRecording } from './wavRecorder';

type MicState = 'idle' | 'recording' | 'processing';

interface MicButtonProps {
  /** Language spoken into the microphone (STT locale is derived from it on the server). */
  lang: string;
  maxSeconds: number;
  disabled?: boolean;
  onTranscript: (text: string) => void;
  onLimit: (info: LimitInfo) => void;
  /** The clip was billed (seconds of speech-to-text): refresh the usage bar. */
  onBilled: () => void;
}

export default function MicButton({ lang, maxSeconds, disabled, onTranscript, onLimit, onBilled }: MicButtonProps) {
  const { t } = useTranslation('languageTeacher');
  const [state, setState] = useState<MicState>('idle');
  const [problem, setProblem] = useState<'denied' | 'noSpeech' | 'failed' | null>(null);
  const recordingRef = useRef<WavRecording | null>(null);
  const unmountedRef = useRef(false);

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      void recordingRef.current?.stop().catch(() => undefined);
    };
  }, []);

  const finish = async () => {
    const recording = recordingRef.current;
    recordingRef.current = null;
    if (!recording) return;
    setState('processing');
    try {
      const wav = await recording.stop();
      const text = await recognizeSpeech(wav, lang);
      onBilled();
      if (unmountedRef.current) return;
      if (text) onTranscript(text);
      else setProblem('noSpeech');
    } catch (err) {
      const info = limitInfoFrom(err);
      if (info) onLimit(info);
      else if (!unmountedRef.current) setProblem('failed');
    } finally {
      if (!unmountedRef.current) setState('idle');
    }
  };

  const toggle = async () => {
    setProblem(null);
    if (state === 'recording') return void finish();
    try {
      recordingRef.current = await startWavRecording(maxSeconds, () => void finish());
      setState('recording');
    } catch {
      setProblem('denied');
    }
  };

  return (
    <div className="flex flex-col items-start gap-1">
      <button type="button" onClick={toggle} disabled={disabled || state === 'processing'} aria-pressed={state === 'recording'} className={toolSecondaryButton}>
        {state === 'processing' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : state === 'recording' ? <Square className="h-4 w-4 text-red-600" aria-hidden="true" /> : <Mic className="h-4 w-4" aria-hidden="true" />}
        {state === 'recording' ? t('mic.stop') : state === 'processing' ? t('mic.recognising') : t('mic.speak')}
      </button>
      {problem && <p className="text-xs text-amber-700" role="alert">{t(`mic.${problem}`)}</p>}
    </div>
  );
}
