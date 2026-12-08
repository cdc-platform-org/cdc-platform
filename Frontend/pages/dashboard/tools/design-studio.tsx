/**
 * /dashboard/tools/design-studio: the Photo + Vector Design Studio as a tool page.
 * ?mode=photo|vector picks the editor to open first; ?tour=1 starts the Aia
 * guided tour, with the lesson's practice task handed over by LessonView
 * (tour/designLesson.ts). Access rules: StudioWorkspaceGuard.
 */
import { useEffect, useState } from 'react';
import ToolUsageRules from '../../../src/components/tools/ToolUsageRules';
import dynamic from 'next/dynamic';
import Head from 'next/head';
import { useRouter } from 'next/router';
import { GetServerSideProps } from 'next';
import { serverSideTranslations } from 'next-i18next/serverSideTranslations';
import { Palette } from 'lucide-react';
import ProtectedRoute from '../../../src/components/auth/ProtectedRoute';
import ToolErrorBoundary from '../../../src/components/common/ToolErrorBoundary';
import StudioWorkspaceGuard from '../../../src/components/tools/StudioWorkspaceGuard';
import ToolShell, { ToolPageHeader } from '../../../src/components/tools/ToolShell';
import { readStudioTask } from '../../../src/components/studio/DesignStudio/tour/designLesson';

const DesignStudio2in1 = dynamic(() => import('../../../src/components/courses/DesignStudio2in1'), { ssr: false });

export default function DesignStudioToolPage() {
  const router = useRouter();
  const lang = router.locale || 'ka';
  const isKa = lang === 'ka';
  const initialMode = router.query.mode === 'vector' ? 'vector' : 'photo';
  const tour = router.query.tour === '1' || router.query.tour === 'true';
  const [taskText, setTaskText] = useState<string | null>(null);
  useEffect(() => {
    if (!tour) return;
    // Only set when found: the read removes the hand-over, so a second run finds nothing.
    const task = readStudioTask();
    if (task) setTaskText(task);
  }, [tour]);

  const title = isKa ? 'Ps + Ai დიზაინის სტუდია (2-in-1)' : 'Ps + Ai Design Studio (2-in-1)';
  const subtitle = isKa
    ? 'პროფესიონალური რასტრული და ვექტორული გრაფიკული რედაქტორი ბრაუზერში — ფენები, ფილტრები, ტიპოგრაფია და PNG/SVG ექსპორტი.'
    : 'Professional Raster & Vector graphic design workspace in your browser — layers, filters, typography, and PNG/SVG export.';

  return (
    <ProtectedRoute>
      <Head>
        <title>{`${title} | CDC Platform`}</title>
      </Head>
      <ToolErrorBoundary>
        <StudioWorkspaceGuard studio="design" lang={lang}>
            <ToolUsageRules toolKey="design-studio" variant="compact" className="mb-4" />
          <ToolShell>
            <ToolPageHeader
              icon={Palette}
              accent="cyan"
              title={title}
              subtitle={subtitle}
            />
            <DesignStudio2in1 key={`${initialMode}-${tour}`} lang={lang} initialMode={initialMode} tour={tour} taskText={taskText} />
          </ToolShell>
        </StudioWorkspaceGuard>
      </ToolErrorBoundary>
    </ProtectedRoute>
  );
}

export const getServerSideProps: GetServerSideProps = async ({ locale }) => ({
  props: { ...(await serverSideTranslations(locale ?? 'ka', ['common'])) },
});
