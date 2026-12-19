/**
 * Personal Mentor (student) — one practice task / test / homework item:
 * shows the instructions, takes the answer (option, text, code or a file),
 * submits it and shows the score + feedback from the mentor. An answered quiz
 * marks the right / chosen option and shows the stored explanation (0 AI cost). An answer sent but not graded (BASIC pass
 * over its monthly AI grades) shows "waiting for the teacher". A wrong graded answer shows that its topic joined the
 * reinforcement list (reinforcement/ReinforcementPanel.tsx); open answers show their earlier attempts (TaskAttemptsToggle).
 */
import { useState } from 'react';
import { useTranslation } from 'next-i18next';
import ReactMarkdown from 'react-markdown';
import { CheckCircle2, XCircle, Loader2, Send, Paperclip, Home, Info, Target, Bookmark } from 'lucide-react';
import TaskAttemptsToggle from './reinforcement/TaskAttemptsToggle';
import { joinedQueue } from './reinforcement/masteryLib';
import { MentorTask, GradedTask, submitMentorTask, apiErrorMessage } from '../../../../services/courseMentorService';
import { inputClass } from '../CourseForm';
import CodeWorkspace from './CodeWorkspace';
import { isCodingTask, stripRunOutput } from './codeWorkspaceLib';
import { mentorErrorKey } from '../../../../services/mentorPassService';

const FILE_TYPES = new Set(['DESIGN', 'PROJECT', 'PRACTICAL']);
const CODE_TYPES = new Set(['CODING', 'DEBUGGING']);
// Mirrors SUBMISSION_EXTENSIONS in Backend services/courseMentorAgent/submissionContent.ts
// (the server checks again; this only filters the file picker).
const ACCEPT = ['image/png', 'image/jpeg', 'image/webp', '.png', '.jpg', '.jpeg', '.webp', '.pdf', '.docx', '.doc', '.rtf', '.odt', '.pptx', '.odp', '.xlsx', '.ods', '.epub', '.zip',
  '.txt', '.md', '.csv', '.tsv', '.json', '.xml', '.yml', '.yaml', '.toml', '.ini', '.log', '.html', '.htm', '.css', '.scss', '.sass', '.less', '.js', '.jsx', '.mjs', '.cjs', '.ts', '.tsx', '.vue', '.svelte',
  '.py', '.java', '.kt', '.c', '.h', '.cpp', '.hpp', '.cc', '.cs', '.go', '.rs', '.rb', '.php', '.swift', '.dart', '.sql', '.sh', '.bat', '.ps1', '.r', '.m', '.scala', '.lua', '.pl', '.ipynb', '.gradle', '.properties'].join(',');
const MAX_FILE_BYTES = 20 * 1024 * 1024;
const FILE_RULES = ['fileRulesFormats', 'fileRulesSize', 'fileRulesOcr', 'fileRulesZip', 'fileRulesLocked'] as const;

export default function TaskCard({ task, disabled, onUpdated }: { task: MentorTask; disabled: boolean; onUpdated: (t: GradedTask) => void }) {
  const { t } = useTranslation('courseMentor');
  const [answer, setAnswer] = useState(task.answer !== null && isCodingTask(task.type) ? stripRunOutput(task.answer) : task.answer ?? task.content.starterCode ?? '');
  const [choice, setChoice] = useState<number | null>(task.answer !== null && task.type === 'QUIZ' ? Number(task.answer) : null);
  const [file, setFile] = useState<File | undefined>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const graded = task.gradedAt !== null;
  const locked = disabled || (graded && task.type === 'QUIZ');

  // A coding task is answered inside the embedded workspace: it hands over the code plus the output of the last run.
  const submit = async (override?: string) => {
    setBusy(true);
    setError(null);
    try {
      onUpdated(await submitMentorTask(task.id, task.type === 'QUIZ' ? String(choice) : override ?? answer, file));
    } catch (err) {
      const key = mentorErrorKey(err);
      setError(key ? t(key) : apiErrorMessage(err, t('errors.generic')));
    } finally {
      setBusy(false);
    }
  };

  // Over-size files are refused here so the student is not left waiting for
  // a 20 MB upload that the server will reject anyway.
  const pickFile = (f: File | undefined) => {
    if (f && f.size > MAX_FILE_BYTES) {
      setFile(undefined);
      setError(t('learn.fileRulesSize'));
      return;
    }
    setError(null);
    setFile(f);
  };

  const canSubmit = task.type === 'QUIZ' ? choice !== null : answer.trim().length > 0 || !!file;
  // Answered quiz: the server sends which option was right (from the stored key, no AI call).
  const review = task.type === 'QUIZ' ? task.review ?? null : null;
  const optionClass = (i: number) => {
    if (review?.correctOption === i) return 'border-emerald-400 bg-emerald-50 dark:bg-emerald-500/10';
    if (review && review.chosenOption === i) return 'border-red-400 bg-red-50 dark:bg-red-500/10';
    return choice === i ? 'border-cdc-primary bg-cdc-primary-soft' : 'border-cdc-border bg-cdc-surface';
  };

  const taskText = (
    <>
      <h4 className="font-bold text-cdc-ink">{task.content.title}</h4>
      <div className="prose prose-sm max-w-none text-cdc-ink dark:prose-invert"><ReactMarkdown>{task.content.instructions}</ReactMarkdown></div>
    </>
  );
  const workspace = isCodingTask(task.type);

  return (
    <li className="rounded-xl border border-cdc-border bg-cdc-bg p-4 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {task.isHomework && <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 dark:bg-amber-500/10 px-2 py-0.5 text-[11px] font-bold text-amber-700 dark:text-amber-300"><Home className="w-3 h-3" aria-hidden />{t('learn.homework')}</span>}
        {task.isRemedial && <span className="inline-flex items-center gap-1 rounded-md bg-violet-50 dark:bg-violet-500/10 px-2 py-0.5 text-[11px] font-bold text-violet-700 dark:text-violet-300"><Target className="w-3 h-3" aria-hidden />{t('learn.remedialBadge')}</span>}
        <span className="rounded-md bg-cdc-primary-soft px-2 py-0.5 text-[11px] font-bold text-cdc-primary-ink">{t(`practiceType.${task.type}`)}</span>
        <span className="text-[11px] text-cdc-muted">{t(`difficulty.${task.difficulty}`)}</span>
        {graded && task.score !== null && (
          <span className={`ml-auto inline-flex items-center gap-1 text-sm font-extrabold ${task.score >= 80 ? 'text-emerald-600' : 'text-red-600'}`}>
            {task.score >= 80 ? <CheckCircle2 className="w-4 h-4" aria-hidden /> : <XCircle className="w-4 h-4" aria-hidden />}
            {Math.round(task.score)}/100
          </span>
        )}
      </div>
      {taskText}

      {task.type === 'QUIZ' && task.content.options ? (
        <div className="grid gap-2" role="radiogroup">
          {task.content.options.map((o, i) => (
            <label key={i} className={`flex items-start gap-2 rounded-lg border p-2.5 text-sm cursor-pointer ${optionClass(i)}`}>
              <input type="radio" name={`q-${task.id}`} checked={choice === i} disabled={locked} onChange={() => setChoice(i)} className="mt-0.5" />
              <span className="flex-1">{o}</span>
              {review?.correctOption === i && <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" aria-label={t('learn.correctAnswer')} />}
              {review && !review.correct && review.chosenOption === i && <XCircle className="w-4 h-4 shrink-0 text-red-600" aria-label={t('learn.yourAnswer')} />}
            </label>
          ))}
        </div>
      ) : workspace ? (
        <CodeWorkspace code={answer} onChange={setAnswer} starter={task.content.starterCode ?? ''} language={task.content.language}
          readOnly={disabled} busy={busy} submitLabel={graded ? t('learn.code.recheck') : t('learn.code.check')} onSubmit={(a) => void submit(a)}
          taskPanel={<div className="space-y-2">{taskText}</div>} />
      ) : (
        <textarea className={`${inputClass} ${CODE_TYPES.has(task.type) ? 'font-mono text-xs' : ''}`} rows={CODE_TYPES.has(task.type) ? 10 : 5}
          value={answer} disabled={disabled} onChange={(e) => setAnswer(e.target.value)} placeholder={t('learn.answerPlaceholder')} aria-label={t('learn.answerPlaceholder')} spellCheck={!CODE_TYPES.has(task.type)} />
      )}

      {FILE_TYPES.has(task.type) && !disabled && (
        <div className="space-y-2">
          <label className="inline-flex items-center gap-2 text-sm text-cdc-muted cursor-pointer">
            <Paperclip className="w-4 h-4" aria-hidden />
            <span>{file ? file.name : t('learn.attachFile')}</span>
            <input type="file" accept={ACCEPT} className="hidden" onChange={(e) => pickFile(e.target.files?.[0])} />
          </label>
          <div className="rounded-lg border border-cdc-border bg-cdc-surface p-2.5 text-xs text-cdc-muted">
            <p className="flex items-center gap-1.5 font-bold text-cdc-ink mb-1"><Info className="w-3.5 h-3.5" aria-hidden />{t('learn.fileRulesTitle')}</p>
            <ul className="list-disc pl-5 space-y-0.5">
              {FILE_RULES.map((k) => <li key={k}>{t(`learn.${k}`)}</li>)}
            </ul>
          </div>
        </div>
      )}

      {review && (
        <div role="status" className={`rounded-lg border p-3 text-sm ${review.correct ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-200' : 'border-red-300 bg-red-50 text-red-800 dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-200'}`}>
          <p className="font-bold">{review.correct ? t('learn.answerCorrect') : t('learn.answerWrong')}</p>
          {!review.correct && task.content.options?.[review.correctOption] && (
            <p className="mt-1">{t('learn.correctAnswer')}: <strong>{task.content.options[review.correctOption]}</strong></p>
          )}
        </div>
      )}
      {task.feedback && (
        <div className="rounded-lg bg-cdc-surface border border-cdc-border p-3 text-sm text-cdc-ink">
          <p className="font-bold mb-1">{review ? t('learn.explanation') : t('learn.feedback')}</p>
          <div className="prose prose-sm max-w-none dark:prose-invert"><ReactMarkdown>{task.feedback}</ReactMarkdown></div>
          {review && <p className="mt-2 text-xs text-cdc-muted">{t('learn.explanationFree')}</p>}
        </div>
      )}
      {joinedQueue(task.score, (task as GradedTask).weakSpot) && (
        <p role="status" className="inline-flex items-center gap-1.5 rounded-lg bg-violet-50 dark:bg-violet-500/10 px-2.5 py-1.5 text-xs font-bold text-violet-800 dark:text-violet-200">
          <Bookmark className="w-3.5 h-3.5" aria-hidden />{t('learn.reinforce.addedChip', { topic: (task as GradedTask).weakSpot!.topic })}
        </p>
      )}
      {/* Open answers can be resubmitted: every earlier answer stays in the history (before vs after). */}
      {task.submittedAt && task.type !== 'QUIZ' && <TaskAttemptsToggle taskId={task.id} />}
      {!graded && task.submittedAt && task.type !== 'QUIZ' && (
        <p role="status" className="rounded-lg border border-amber-300 bg-amber-50 dark:border-amber-500/40 dark:bg-amber-500/10 p-3 text-sm text-amber-900 dark:text-amber-100">{t('pass.keptForTeacher')}</p>
      )}
      {error && <p role="alert" className="text-sm font-semibold text-red-600">{error}</p>}
      {!locked && !workspace && (
        <button type="button" onClick={() => void submit()} disabled={busy || !canSubmit}
          className="inline-flex items-center gap-2 rounded-xl bg-cdc-primary px-4 py-2 text-sm font-bold text-white border-none cursor-pointer disabled:opacity-60">
          {busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden /> : <Send className="w-4 h-4" aria-hidden />}
          {graded ? t('learn.resubmit') : t('learn.submit')}
        </button>
      )}
    </li>
  );
}
