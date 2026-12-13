// Edits the quiz checkpoints of one language: which slide a question follows, the question, 2-4 answers with the right one marked,
// Aia's praise and her explanation of the right answer. Used before rendering (inside PlanEditor) and after (ResultCard, where only
// the questions change and timestamps are recalculated by the server without a new render).
import { Plus, Trash2 } from 'lucide-react';
import type { TutorialCheckpoint, TutorialSlide } from '../../../services/adminVideoTutorialService';

interface Props {
  checkpoints: TutorialCheckpoint[];
  slides: TutorialSlide[];
  onChange: (next: TutorialCheckpoint[]) => void;
  disabled?: boolean;
}

const MAX_CHECKPOINTS = 8;
const input = 'mt-1 w-full border border-gray-300 rounded-lg px-3 py-1.5 text-sm disabled:bg-gray-50';

export const blankCheckpoint = (afterSlide: number): TutorialCheckpoint => ({
  afterSlide, question: '', options: ['', '', ''], correctIndex: 0, praiseText: '', explanationText: '',
});

export default function CheckpointEditor({ checkpoints, slides, onChange, disabled }: Props) {
  const set = (i: number, patch: Partial<TutorialCheckpoint>) => onChange(checkpoints.map((c, j) => (j === i ? { ...c, ...patch } : c)));
  const setOption = (i: number, k: number, value: string) => set(i, { options: checkpoints[i].options.map((o, j) => (j === k ? value : o)) });
  const removeOption = (i: number, k: number) => {
    const c = checkpoints[i];
    set(i, { options: c.options.filter((_, j) => j !== k), correctIndex: c.correctIndex === k ? 0 : c.correctIndex > k ? c.correctIndex - 1 : c.correctIndex });
  };
  return (
    <div className="space-y-3">
      {checkpoints.length === 0 && <p className="text-sm text-gray-500">კითხვები არ არის — ვიდეო უბრალოდ ითამაშებს, AIA არაფერს ჰკითხავს.</p>}
      {checkpoints.map((c, i) => (
        <div key={i} className="border border-gray-200 rounded-xl p-4 space-y-3 bg-gray-50/60">
          <div className="flex items-center gap-3 flex-wrap">
            <span className="text-sm font-semibold text-gray-800">კითხვა {i + 1}</span>
            <label className="text-xs text-gray-600 flex items-center gap-1.5">
              გამოჩნდება სლაიდის შემდეგ:
              <select value={c.afterSlide} disabled={disabled} onChange={(e) => set(i, { afterSlide: Number(e.target.value) })} className="border border-gray-300 rounded-lg px-2 py-1 text-sm bg-white">
                {slides.map((s, k) => <option key={k} value={k}>{k + 1}. {s.title.slice(0, 40)}</option>)}
              </select>
            </label>
            {c.timestampSec !== undefined && <span className="text-xs text-gray-500">≈ {Math.floor(c.timestampSec / 60)}:{String(Math.floor(c.timestampSec % 60)).padStart(2, '0')}</span>}
            <button type="button" disabled={disabled} onClick={() => onChange(checkpoints.filter((_, j) => j !== i))} className="ml-auto text-red-600 hover:bg-red-50 rounded p-1.5" aria-label="წაშლა"><Trash2 className="w-4 h-4" /></button>
          </div>
          <label className="block text-xs font-medium text-gray-600">კითხვა
            <input value={c.question} maxLength={220} disabled={disabled} onChange={(e) => set(i, { question: e.target.value })} className={input} />
          </label>
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-gray-600">პასუხები (მონიშნე სწორი)</p>
            {c.options.map((o, k) => (
              <div key={k} className="flex items-center gap-2">
                <input type="radio" name={`correct-${i}`} checked={c.correctIndex === k} disabled={disabled} onChange={() => set(i, { correctIndex: k })} aria-label={`სწორი პასუხი ${k + 1}`} />
                <input value={o} maxLength={140} disabled={disabled} onChange={(e) => setOption(i, k, e.target.value)} className="flex-1 border border-gray-300 rounded-lg px-3 py-1.5 text-sm disabled:bg-gray-50" />
                {c.options.length > 2 && <button type="button" disabled={disabled} onClick={() => removeOption(i, k)} className="text-gray-400 hover:text-red-600 p-1" aria-label="პასუხის წაშლა"><Trash2 className="w-3.5 h-3.5" /></button>}
              </div>
            ))}
            {c.options.length < 4 && <button type="button" disabled={disabled} onClick={() => set(i, { options: [...c.options, ''] })} className="text-xs text-indigo-600 hover:underline">+ პასუხის დამატება</button>}
          </div>
          <div className="grid md:grid-cols-2 gap-3">
            <label className="block text-xs font-medium text-gray-600">AIA-ს ქება (სწორი პასუხისას)
              <textarea value={c.praiseText} rows={2} maxLength={300} disabled={disabled} onChange={(e) => set(i, { praiseText: e.target.value })} className={input} />
            </label>
            <label className="block text-xs font-medium text-gray-600">AIA-ს ახსნა (არასწორი პასუხისას)
              <textarea value={c.explanationText} rows={2} maxLength={400} disabled={disabled} onChange={(e) => set(i, { explanationText: e.target.value })} className={input} />
            </label>
          </div>
        </div>
      ))}
      {checkpoints.length < MAX_CHECKPOINTS && (
        <button type="button" disabled={disabled || slides.length === 0} onClick={() => onChange([...checkpoints, blankCheckpoint(Math.min(1, slides.length - 1))])} className="inline-flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-lg border border-gray-300 hover:bg-white">
          <Plus className="w-4 h-4" /> კითხვის დამატება
        </button>
      )}
    </div>
  );
}

/** A checkpoint is usable when its text fields and every answer are filled in. */
export const checkpointComplete = (c: TutorialCheckpoint) =>
  [c.question, c.praiseText, c.explanationText, ...c.options].every((v) => v.trim().length > 0) && c.correctIndex < c.options.length;
