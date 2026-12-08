/**
 * @fileoverview Standalone Code & SQL Simulation Studio page in the user dashboard.
 * ?mode=code (or frontend) | sql picks the lab; ?tour=1 starts the Aia guided tour; ?lesson=<personal lesson id> keeps the
 * draft per lesson and lets the learner hand the work in to that lesson. The practice task is handed over by the lesson
 * page in localStorage (codeStudio/codeLesson.ts). Access rules: StudioWorkspaceGuard.
 */
import { useEffect, useState } from 'react';

import ToolUsageRules from '../../../src/components/tools/ToolUsageRules';
import Head from 'next/head';
import { useRouter } from 'next/router';
import ProtectedRoute from '../../../src/components/auth/ProtectedRoute';
import SiteHeader from '../../../src/components/layout/SiteHeader';
import SiteFooter from '../../../src/components/layout/SiteFooter';
import CodeSqlStudio from '../../../src/components/courses/CodeSqlStudio';
import StudioWorkspaceGuard from '../../../src/components/tools/StudioWorkspaceGuard';
import { lessonIdFromQuery, readCodeTask } from '../../../src/components/courses/codeStudio/codeLesson';

export default function CodeSqlStudioToolPage() {
  const router = useRouter();
  const lang = router.locale || 'ka';
  const isKa = lang === 'ka';
  const initialMode = router.query.mode === 'sql' ? 'sql' : 'frontend';
  const tour = router.query.tour === '1' || router.query.tour === 'true';
  const lessonId = lessonIdFromQuery(router.query.lesson);
  const [taskText, setTaskText] = useState<string | null>(null);
  useEffect(() => {
    if (!router.isReady || !tour) return;
    // Only set when found: the read removes the hand-over, so a second run finds nothing.
    const task = readCodeTask();
    if (task) setTaskText(task);
  }, [router.isReady, tour]);

  return (
    <ProtectedRoute>
      <Head>
        <title>{isKa ? 'SQL & Frontend კოდის სტუდია | CDC Platform' : 'SQL & Frontend Code Studio | CDC Platform'}</title>
      </Head>
      <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
        <SiteHeader />
        <main className="max-w-7xl mx-auto w-full px-4 sm:px-6 py-8 flex-1 space-y-5">
          <div>
            <span className="text-[11px] font-black uppercase tracking-widest text-purple-400">
              CDC INTERACTIVE DEV SANDBOX
            </span>
            <h1 className="text-2xl font-black mt-0.5">
              {isKa ? 'SQL & Frontend კოდის სიმულაციური სტუდია' : 'SQL & Frontend Code Simulation Studio'}
            </h1>
          </div>
          <StudioWorkspaceGuard studio="code" lang={lang}>
            <ToolUsageRules toolKey="code-studio" variant="compact" className="mb-4" />
            {/* Wait for the query (this page is statically optimised): mode, tour and lesson are read once, on mount. */}
            {router.isReady && (
              <CodeSqlStudio key={`${initialMode}-${tour}-${lessonId ?? ''}`} lang={lang} initialMode={initialMode} tour={tour} lessonId={lessonId} taskText={taskText} />
            )}
          </StudioWorkspaceGuard>
        </main>
        <SiteFooter />
      </div>
    </ProtectedRoute>
  );
}