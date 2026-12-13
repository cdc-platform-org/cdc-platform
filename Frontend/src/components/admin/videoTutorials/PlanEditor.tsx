// Edits the plan of ONE language before rendering: the slides (kind, title, bullets, spoken text, with a live preview) and the quiz
// checkpoints (CheckpointEditor). Changing the slide order keeps every question attached to the slide it followed.
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import type { SlideKind, TutorialCheckpoint, TutorialPlan, TutorialSlide } from '../../../services/adminVideoTutorialService';
import CheckpointEditor from './CheckpointEditor';
import SlidePreview from './SlidePreview';

interface Props { plan: TutorialPlan; onChange: (plan: TutorialPlan) => void; disabled?: boolean }

const KINDS: { value: SlideKind; label: string }[] = [
  { value: 'title', label: 'სათაურის ბარათი' }, { value: 'bullets', label: 'მთავარი პუნქტები' },
  { value: 'steps', label: 'ნაბიჯები' }, { value: 'callout', label: 'რჩევა / განმარტება' },
];
const MAX_SLIDES = 12;

/** Re-points the checkpoints after slides moved: `map(oldIndex)` gives the new index, or -1 when the slide is gone. */
const remap = (cps: TutorialCheckpoint[], map: (i: number) => number) =>
  cps.map((c) => ({ ...c, afterSlide: map(c.afterSlide), timestampSec: undefined })).filter((c) => c.afterSlide >= 0);

export default function PlanEditor({ plan, onChange, disabled }: Props) {
  const { slides, checkpoints } = plan;
  const setSlide = (i: number, patch: Partial<TutorialSlide>) => onChange({ ...plan, slides: slides.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
  const move = (i: number, to: number) => {
    if (to < 0 || to >= slides.length) return;
    const next = [...slides];
    [next[i], next[to]] = [next[to], next[i]];
    onChange({ slides: next, checkpoints: remap(checkpoints, (k) => (k === i ? to : k === to ? i : k)) });
  };
  const remove = (i: number) => onChange({ slides: slides.filter((_, j) => j !== i), checkpoints: remap(checkpoints, (k) => (k === i ? -1 : k > i ? k - 1 : k)) });

  return (
    <div className="space-y-6">
      <div className="space-y-4">
        {slides.map((s, i) => (
          <div key={i} className="grid lg:grid-cols-[1fr_280px] gap-4 border border-gray-200 rounded-xl p-4 bg-white">
            <div className="space-y-3 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-sm font-semibold text-gray-800">სლაიდი {i + 1}</span>
                <select value={s.kind} disabled={disabled} onChange={(e) => setSlide(i, { kind: e.target.value as SlideKind })} className="border border-gray-300 rounded-lg px-2 py-1 text-sm">
                  {KINDS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}
                </select>
                <span className="ml-auto flex items-center">
                  <button type="button" disabled={disabled || i === 0} onClick={() => move(i, i - 1)} className="p-1.5 rounded hover:bg-gray-100 disabled:opacity-30" aria-label="ზემოთ"><ArrowUp className="w-4 h-4" /></button>
                  <button type="button" disabled={disabled || i === slides.length - 1} onClick={() => move(i, i + 1)} className="p-1.5 rounded hover:bg-gray-100 disabled:opacity-30" aria-label="ქვემოთ"><ArrowDown className="w-4 h-4" /></button>
                  <button type="button" disabled={disabled || slides.length <= 1} onClick={() => remove(i)} className="p-1.5 rounded text-red-600 hover:bg-red-50 disabled:opacity-30" aria-label="წაშლა"><Trash2 className="w-4 h-4" /></button>
                </span>
              </div>
              <label className="block text-xs font-medium text-gray-600">სათაური
                <input value={s.title} maxLength={120} disabled={disabled} onChange={(e) => setSlide(i, { title: e.target.value })} className="mt-1 w-full border border-gray-300 rounded-lg px-3 py-1.5 text-sm" />
              </label>
              <label className="block text-xs font-medium text-gray-600">პუნქტები (თითო ხაზზე, მაქს. 4)
                <textarea value={s.bullets.join('\n')} rows={3} disabled={disabled} onChange={(e) => setSlide(i, { bullets: e.target.value.split('\n').slice(0, 4).map((b) => b.slice(0, 110)) })} className="mt-1 w-full border border-gray-300 rounded-lg px-3 py-1.5 text-sm" />
              </label>
              <label className="block text-xs font-medium text-gray-600">გახმოვანებული ტექსტი (თითო წინადადება ცალკე სუბტიტრია)
                <textarea value={s.narration} rows={3} maxLength={900} disabled={disabled} onChange={(e) => setSlide(i, { narration: e.target.value })} className="mt-1 w-full border border-gray-300 rounded-lg px-3 py-1.5 text-sm" />
              </label>
            </div>
            <SlidePreview slide={{ ...s, bullets: s.bullets.filter((b) => b.trim()) }} index={i} count={slides.length} />
          </div>
        ))}
        {slides.length < MAX_SLIDES && (
          <button type="button" disabled={disabled} onClick={() => onChange({ ...plan, slides: [...slides, { kind: 'bullets', title: '', bullets: [], narration: '' }] })} className="inline-flex items-center gap-1.5 text-sm px-3 py-1.5 rounded-lg border border-gray-300 hover:bg-gray-50">
            <Plus className="w-4 h-4" /> სლაიდის დამატება
          </button>
        )}
      </div>
      <div className="space-y-3">
        <h3 className="font-semibold text-gray-900">AIA-ს კითხვები ვიდეოში</h3>
        <CheckpointEditor checkpoints={checkpoints} slides={slides} disabled={disabled} onChange={(next) => onChange({ ...plan, checkpoints: next })} />
      </div>
    </div>
  );
}
