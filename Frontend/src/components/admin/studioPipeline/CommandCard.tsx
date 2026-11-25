// Studio Pipeline: command box -> "Preview" shows the parsed plan (one
// cheap AI call) -> "Run" creates the job with exactly that plan.
import { useEffect, useRef, useState } from 'react';
import { Eye, LoaderCircle, Play } from 'lucide-react';
import { at, atf } from '../../../i18n/admin';
import type { PipelinePlan, PlanEstimate } from '../../../services/adminStudioPipelineService';
import type { AgentCategory } from '../../../services/adminProductAgentService';

interface Props {
  categories: AgentCategory[];
  onPreview: (command: string) => Promise<{ plan: PipelinePlan; estimate?: PlanEstimate }>;
  onRun: (command: string, plan: PipelinePlan) => Promise<void>;
  // A command composed from a trend (TrendsPanel): fills the box, shows its
  // notes, scrolls to and focuses it. `nonce` changes on every new seed.
  seed?: { command: string; notes: string[]; nonce: number } | null;
}

export default function CommandCard({ categories, onPreview, onRun, seed }: Props) {
  const [command, setCommand] = useState('');
  const [notes, setNotes] = useState<string[]>([]);
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!seed) return;
    setCommand(seed.command);
    setNotes(seed.notes);
    setPlan(null);
    setEstimate(null);
    box.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    box.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seed?.nonce]);
  const [plan, setPlan] = useState<PipelinePlan | null>(null);
  const [estimate, setEstimate] = useState<PlanEstimate | null>(null);
  const [busy, setBusy] = useState<'preview' | 'run' | null>(null);
  const label = (key: string) => categories.find((c) => c.key === key)?.labelKa ?? key;

  const preview = async () => {
    setBusy('preview');
    try {
      const res = await onPreview(command);
      setPlan(res.plan);
      setEstimate(res.estimate ?? null);
    } finally {
      setBusy(null);
    }
  };

  const run = async () => {
    if (!plan) return;
    setBusy('run');
    try {
      await onRun(command, plan);
      setPlan(null);
      setCommand('');
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="bg-white border border-gray-200 rounded-xl p-4 sm:p-5 space-y-4">
      <div>
        <label htmlFor="studio-command" className="text-sm font-medium text-gray-800">
          {at('Command')}
        </label>
        <textarea
          ref={box}
          id="studio-command"
          value={command}
          onChange={(e) => {
            setCommand(e.target.value);
            setPlan(null);
          }}
          rows={notes.length || command.length > 200 ? 8 : 3}
          maxLength={2000}
          placeholder="შექმენი 5 ახალი ზამთრის თემატიკის პრინტი და გაუშვი სრულ ციკლზე"
          className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500"
        />
        {notes.length > 0 && (
          <ul className="mt-2 space-y-1 text-xs text-amber-800">
            {notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={preview}
          disabled={command.trim().length < 3 || busy !== null}
          className="inline-flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50"
        >
          {busy === 'preview' ? <LoaderCircle className="w-4 h-4 animate-spin" /> : <Eye className="w-4 h-4" />}
          {at('Preview')}
        </button>
        <button
          type="button"
          onClick={run}
          disabled={!plan || busy !== null}
          className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
        >
          {busy === 'run' ? <LoaderCircle className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
          {at('Run')}
        </button>
      </div>
      {plan && (
        <dl className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-lg bg-indigo-50/60 border border-indigo-100 p-3 text-sm">
          <div>
            <dt className="text-xs text-gray-500">{at('Products')}</dt>
            <dd className="font-semibold text-gray-900">{plan.count}</dd>
            {plan.pageCount && <dd className="text-xs text-gray-500">{atf('{0} pages each', plan.pageCount)}</dd>}
          </div>
          <div>
            <dt className="text-xs text-gray-500">{at('Category')}</dt>
            <dd className="font-semibold text-gray-900">{label(plan.category)}</dd>
          </div>
          <div>
            <dt className="text-xs text-gray-500">{at('Theme')}</dt>
            <dd className="font-semibold text-gray-900">{plan.theme.ka}</dd>
            <dd className="text-xs text-gray-500">{plan.theme.en}</dd>
          </div>
          {plan.notes && <div className="sm:col-span-3 text-xs text-gray-600">{atf('Notes: {0}', plan.notes)}</div>}
          {estimate && (
            <div className="sm:col-span-3 flex flex-wrap gap-x-4 gap-y-1 border-t border-indigo-100 pt-2 text-xs text-gray-700">
              <span>{atf('Images: {0}', estimate.images)}</span>
              <span>{atf('About {0} min', estimate.minutes)}</span>
              {typeof estimate.usd === 'number' && <span>{atf('Estimated cost: ${0}', estimate.usd.toFixed(2))}</span>}
            </div>
          )}
        </dl>
      )}
    </section>
  );
}
