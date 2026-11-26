/**
 * AI-led course: the banner on the course page that states the course is led by an AI teacher,
 * that its knowledge refreshes every N days, and that it can be learned in any site language.
 * Renders nothing for ordinary courses. Data: GET /api/courses/:id/agent-status.
 */
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { useTranslation } from 'next-i18next';
import { Bot, RefreshCw, Languages } from 'lucide-react';
import { AgentStatus, getAgentStatus } from '../../services/courseAgentService';

export function useAgentStatus(courseId: string | null): AgentStatus | null {
  const [status, setStatus] = useState<AgentStatus | null>(null);
  useEffect(() => {
    if (!courseId) return;
    let cancelled = false;
    getAgentStatus(courseId)
      .then((s) => !cancelled && setStatus(s))
      .catch(() => !cancelled && setStatus(null));
    return () => {
      cancelled = true;
    };
  }, [courseId]);
  return status;
}

export default function AgentStatusBanner({ courseId, status, enrolled }: { courseId: string; status: AgentStatus; enrolled: boolean }) {
  const { t } = useTranslation('courseAgent');
  const { locale } = useRouter();
  const fmt = (iso: string) => new Date(iso).toLocaleDateString(locale ?? 'ka', { year: 'numeric', month: 'long', day: 'numeric' });

  return (
    <section aria-labelledby="agent-banner-title" className="mt-6 rounded-xl border border-cdc-primary/30 bg-cdc-primary-soft/40 p-5">
      <div className="flex items-start gap-4">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-cdc-primary text-white">
          <Bot className="h-6 w-6" aria-hidden />
        </span>
        <div className="min-w-0">
          <h2 id="agent-banner-title" className="text-lg font-extrabold text-cdc-ink">{t('status.title')}</h2>
          <p className="mt-1 text-sm leading-relaxed text-cdc-ink">{t('status.body', { days: status.updateIntervalDays })}</p>
          <ul className="mt-3 flex flex-wrap gap-2 text-xs font-semibold text-cdc-primary-ink">
            <li className="cdc-chip inline-flex items-center gap-1.5">
              <RefreshCw className="h-3.5 w-3.5" aria-hidden />
              {status.knowledgeVersion !== null && status.lastUpdatedAt
                ? `${t('status.version', { version: status.knowledgeVersion })} · ${t('status.lastUpdated', { date: fmt(status.lastUpdatedAt) })}`
                : t('status.pending')}
            </li>
            {status.nextUpdateAt && <li className="cdc-chip">{t('status.nextUpdate', { date: fmt(status.nextUpdateAt) })}</li>}
            <li className="cdc-chip inline-flex items-center gap-1.5">
              <Languages className="h-3.5 w-3.5" aria-hidden />
              {t('status.anyLanguage')}
            </li>
          </ul>
          <div className="mt-4">
            {enrolled ? (
              <Link href={`/courses/${courseId}/ai-teacher`} className="inline-flex rounded-lg bg-cdc-primary px-4 py-2 text-sm font-bold text-white no-underline">
                {t('status.open')}
              </Link>
            ) : (
              <p className="text-sm font-semibold text-cdc-muted">{t('status.enrollToUse')}</p>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
