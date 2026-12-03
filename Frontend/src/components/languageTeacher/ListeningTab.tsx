// ============================================================
// Listening: Aia generates a short dialogue/monologue in the target language,
// the learner hears it (Azure Neural TTS, normal or slow tempo) and answers
// comprehension questions. The text is hidden until the answers are checked.
// No video session here — audio only, played straight through the browser.
// ============================================================
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'next-i18next';
import { Loader2, Play, Turtle } from 'lucide-react';
import { ListeningContent, QuestionResult } from '../../services/aiaTeacherService';
import { AvatarSpeed, limitInfoFrom, synthesizeAvatarSpeech } from '../../services/liveAvatarService';
import { PcmPlayer, createPcmPlayer } from '../liveAvatar/pcmPlayer';
import { toolPrimaryButton, toolSecondaryButton } from '../tools/ToolShell';
import McqQuestions from './McqQuestions';
import { SkillProps } from './types';
import { useExercise } from './useExercise';

export default function ListeningTab(props: SkillProps) {
  const { t } = useTranslation('languageTeacher');
  const { target, speechAvailable, onLimit, refreshUsage } = props;
  const { attempt, result, loading, error, start, submit } = useExercise<ListeningContent>('listening', props);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [playing, setPlaying] = useState<AvatarSpeed | null>(null);
  const [audioError, setAudioError] = useState(false);
  const [textOnly, setTextOnly] = useState(false);
  const playerRef = useRef<PcmPlayer | null>(null);
  // Replays cost nothing: each tempo of one exercise is synthesised once.
  const pcmCache = useRef(new Map<string, Uint8Array>());

  useEffect(() => () => playerRef.current?.dispose(), []);

  const content = attempt?.content;
  const results = (result?.feedback.results as QuestionResult[] | undefined) ?? null;

  const begin = async () => {
    setAnswers({});
    setTextOnly(false);
    setAudioError(false);
    pcmCache.current.clear();
    await start();
  };

  const play = async (speed: AvatarSpeed) => {
    if (!content) return;
    setAudioError(false);
    setPlaying(speed);
    try {
      let pcm = pcmCache.current.get(speed);
      if (!pcm) {
        pcm = await synthesizeAvatarSpeech(content.script, target, speed);
        pcmCache.current.set(speed, pcm);
        refreshUsage();
      }
      await (playerRef.current ??= createPcmPlayer()).play(pcm);
    } catch (err) {
      const info = limitInfoFrom(err);
      if (info) {
        // Voice budget used up: the exercise continues as a reading task.
        onLimit(info);
        setTextOnly(true);
      } else {
        setAudioError(true);
      }
    } finally {
      setPlaying(null);
    }
  };

  const showText = Boolean(result) || textOnly;

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-cdc-muted">{t('listening.intro')}</p>
      {!content && (
        <button type="button" onClick={begin} disabled={loading} className={`${toolPrimaryButton} self-start`}>
          {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          {loading ? t('preparing') : t('listening.start')}
        </button>
      )}
      {error && <p className="text-sm text-red-600" role="alert">{t(`errors.${error}`)}</p>}

      {content && (
        <>
          <h3 className="text-base font-bold text-cdc-ink">{content.title}</h3>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => play('normal')} disabled={!speechAvailable || playing !== null} className={toolPrimaryButton}>
              {playing === 'normal' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Play className="h-4 w-4" aria-hidden="true" />}
              {t('listening.play')}
            </button>
            <button type="button" onClick={() => play('slow')} disabled={!speechAvailable || playing !== null} className={toolSecondaryButton}>
              {playing === 'slow' ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Turtle className="h-4 w-4" aria-hidden="true" />}
              {t('listening.playSlow')}
            </button>
            {!showText && (
              <button type="button" onClick={() => setTextOnly(true)} className={toolSecondaryButton}>
                {t('listening.showText')}
              </button>
            )}
          </div>
          {audioError && <p className="text-sm text-red-600" role="alert">{t('listening.audioFailed')}</p>}

          {showText && (
            <div className="rounded-xl border border-cdc-border bg-cdc-surface p-4 text-sm">
              <p className="whitespace-pre-wrap font-medium text-cdc-ink">{content.script}</p>
              {content.romanization && <p className="mt-1 whitespace-pre-wrap text-cdc-muted">{content.romanization}</p>}
              <p className="mt-2 whitespace-pre-wrap text-cdc-muted">{content.translation}</p>
            </div>
          )}

          <McqQuestions questions={content.questions} answers={answers} onAnswer={(i, key) => setAnswers((a) => ({ ...a, [String(i)]: key }))} results={results} idPrefix={attempt.attemptId} />

          {!result ? (
            <button type="button" onClick={() => submit({ answers })} disabled={loading || Object.keys(answers).length < content.questions.length} className={`${toolPrimaryButton} self-start`}>
              {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {t('check')}
            </button>
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <p className="text-sm font-bold text-cdc-ink">{t('score', { score: result.score })}</p>
              <button type="button" onClick={begin} disabled={loading} className={toolPrimaryButton}>
                {t('listening.another')}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
