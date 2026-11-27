// ============================================================
// Start -> answer -> submit for one exercise (listening / reading / writing):
// the shared state machine, so each tab only renders its own content. Daily
// limit answers (429) are handed to the panel through onLimit; anything else
// becomes a short error key the tab shows.
// ============================================================
import { useCallback, useState } from 'react';
import { StartedAttempt, SubmitResult, SkillId, startAttempt, submitAttempt } from '../../services/aiaTeacherService';
import { limitInfoFrom } from '../../services/liveAvatarService';
import { SkillProps } from './types';

export type ExerciseError = 'generic' | 'incomplete' | null;

export function useExercise<C>(skill: SkillId, props: SkillProps) {
  const { source, target, level, onUsage, onLimit, onProgressChanged } = props;
  const [attempt, setAttempt] = useState<StartedAttempt<C> | null>(null);
  const [result, setResult] = useState<SubmitResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<ExerciseError>(null);

  const handleFailure = useCallback(
    (err: unknown) => {
      const info = limitInfoFrom(err);
      if (info) onLimit(info);
      else setError((err as { status?: number })?.status === 400 ? 'incomplete' : 'generic');
    },
    [onLimit]
  );

  const start = useCallback(async () => {
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const res = await startAttempt<C>({ skill, sourceLanguage: source, targetLanguage: target, level });
      setAttempt(res.data);
      onUsage(res.usage);
    } catch (err) {
      setAttempt(null);
      handleFailure(err);
    } finally {
      setLoading(false);
    }
  }, [skill, source, target, level, onUsage, handleFailure]);

  const submit = useCallback(
    async (body: { answers?: Record<string, string>; text?: string }) => {
      if (!attempt) return;
      setLoading(true);
      setError(null);
      try {
        const res = await submitAttempt(attempt.attemptId, body);
        setResult(res.data);
        onUsage(res.usage);
        onProgressChanged();
      } catch (err) {
        handleFailure(err);
      } finally {
        setLoading(false);
      }
    },
    [attempt, onUsage, onProgressChanged, handleFailure]
  );

  const reset = useCallback(() => {
    setAttempt(null);
    setResult(null);
    setError(null);
  }, []);

  return { attempt, result, loading, error, start, submit, reset };
}
