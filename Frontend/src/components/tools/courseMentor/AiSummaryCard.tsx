/**
 * Personal Mentor — the "AI summary" card of the teacher's analytics (whole class) and of one student's report.
 * The teacher presses a button, so a model call happens only on purpose. The text is written by Backend analyticsSummary.ts from the
 * numbers on the page; it is plain text here (never HTML).
 */
import { useState } from 'react';
import { useTranslation } from 'next-i18next';
import { Loader2, Sparkles } from 'lucide-react';
import { AnalyticsSummary, apiErrorMessage } from '../../../services/courseMentorService';
import { MentorInline } from './MentorMarkdown';

function List({ title, items }: { title: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <div>
      <h4 className="text-sm font-extrabold text-cdc-ink mb-1">{title}</h4>
      <ul className="list-disc pl-5 space-y-1 text-sm text-cdc-ink">{items.map((x, i) => <li key={i}><MentorInline text={x} /></li>)}</ul>
    </div>
  );
}

export default function AiSummaryCard({ title, load }: { title: string; load: () => Promise<AnalyticsSummary> }) {
  const { t } = useTranslation('courseMentor');
  const [summary, setSummary] = useState<AnalyticsSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const run = async () => {
    setLoading(true);
    setError(null);
    try {
      setSummary(await load());
    } catch (err) {
      const code = (err as { response?: { data?: { code?: string } } }).response?.data?.code;
      setError(code === 'NOT_ENOUGH_DATA' ? t('aiSummary.notEnough') : apiErrorMessage(err, t('aiSummary.failed')));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="rounded-xl border border-cdc-border bg-cdc-bg p-4 space-y-3" data-testid="ai-summary">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="inline-flex items-center gap-2 font-extrabold text-cdc-ink"><Sparkles className="w-4 h-4 text-cdc-primary" aria-hidden />{title}</h3>
        <button type="button" onClick={run} disabled={loading}
          className="inline-flex items-center gap-2 rounded-xl px-3 py-1.5 text-sm font-bold text-white bg-cdc-primary cursor-pointer disabled:opacity-60">
          {loading && <Loader2 className="w-4 h-4 animate-spin" aria-hidden />}{t('aiSummary.button')}
        </button>
      </div>
      {error && <p role="alert" className="text-sm font-semibold text-red-600">{error}</p>}
      {summary && (
        <div className="space-y-3">
          <p className="text-sm font-semibold text-cdc-ink"><MentorInline text={summary.headline} /></p>
          <List title={t('aiSummary.strengths')} items={summary.strengths} />
          <List title={t('aiSummary.struggles')} items={summary.struggles} />
          <List title={t('aiSummary.actions')} items={summary.actions} />
          <p className="text-xs text-cdc-muted">{t('aiSummary.hint')}</p>
        </div>
      )}
    </div>
  );
}
