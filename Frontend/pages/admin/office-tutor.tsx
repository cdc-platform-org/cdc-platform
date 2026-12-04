/**
 * Admin page for the CDC Office Tutor browser extension (SUPER_ADMIN only): on/off switch and daily
 * limits, the knowledge base ("Update now"), the question log with curated answers, the lessons and
 * usage/cost. Components: src/components/admin/officeTutor/. Backend: routes/admin/adminOfficeTutor.ts.
 * While a knowledge update runs, the page re-reads the status every 5 seconds.
 */
import { useCallback, useEffect, useState } from 'react';
import Head from 'next/head';
import AdminGuard from '../../src/components/admin/AdminGuard';
import AdminLayout from '../../src/components/admin/AdminLayout';
import { at } from '../../src/i18n/admin';
import { getDocs, getLessons, getStatus, getUsage, KnowledgeDoc, LessonInfo, OfficeTutorStatus, UsageDay } from '../../src/services/officeTutorAdminService';
import { KnowledgeCard, StatusCard } from '../../src/components/admin/officeTutor/StatusAndKnowledge';
import QuestionsPanel from '../../src/components/admin/officeTutor/QuestionsPanel';
import { LessonsCard, UsageCard } from '../../src/components/admin/officeTutor/LessonsAndUsage';

export default function AdminOfficeTutorPage() {
  const [status, setStatus] = useState<OfficeTutorStatus | null>(null);
  const [docs, setDocs] = useState<KnowledgeDoc[]>([]);
  const [lessons, setLessons] = useState<LessonInfo[]>([]);
  const [usage, setUsage] = useState<{ days: UsageDay[]; totalCostGel: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    try {
      const [s, d] = await Promise.all([getStatus(), getDocs()]);
      setStatus(s);
      setDocs(d);
    } catch {
      setError(at('Could not load the Office Tutor status.'));
    }
  }, []);

  useEffect(() => {
    void loadStatus();
    getLessons().then(setLessons).catch(() => undefined);
    getUsage(30).then(setUsage).catch(() => undefined);
  }, [loadStatus]);

  const running = status?.runs[0]?.status === 'running';
  useEffect(() => {
    if (!running) return undefined;
    const t = window.setInterval(() => void loadStatus(), 5000);
    return () => window.clearInterval(t);
  }, [running, loadStatus]);

  return (
    <AdminGuard requiredTiers={['SUPER_ADMIN']}>
      <AdminLayout>
        <Head><title>{at('Office Tutor')} | CDC Admin</title></Head>
        <div className="max-w-5xl space-y-6">
          <div>
            <h1 className="text-lg font-semibold text-gray-900">{at('Office Tutor')}</h1>
            <p className="mt-1 text-sm text-gray-500">{at('Browser extension that teaches Excel, Word and PowerPoint on the web: lessons with a pointing hand, practice checks and a help chat.')}</p>
          </div>
          {error && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>}
          {status && (
            <>
              <StatusCard key={status.settings.updatedAt ?? 'new'} status={status} onChanged={() => void loadStatus()} />
              <KnowledgeCard status={status} docs={docs} onChanged={() => void loadStatus()} />
            </>
          )}
          <QuestionsPanel />
          {usage && <UsageCard usage={usage} />}
          <LessonsCard lessons={lessons} />
        </div>
      </AdminLayout>
    </AdminGuard>
  );
}
