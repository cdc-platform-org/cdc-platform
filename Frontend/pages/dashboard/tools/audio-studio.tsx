// /dashboard/tools/audio-studio — the free Audio Studio: edit, pitch / speed, EQ, vocal remover and export, entirely in the
// browser (the audio never leaves the tab; no backend, no credits). Signed-in users only, like the other studios.
// The workspace is loaded client-side only (Web Audio / AudioWorklet / WASM need the browser).
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { GetStaticProps } from 'next';
import { useTranslation } from 'next-i18next';
import { serverSideTranslations } from 'next-i18next/serverSideTranslations';
import { AudioLines } from 'lucide-react';
import ProtectedRoute from '../../../src/components/auth/ProtectedRoute';
import ToolErrorBoundary from '../../../src/components/common/ToolErrorBoundary';
import SEOHead from '../../../src/components/seo/SEOHead';
import AdminOnlyToolGate from '../../../src/components/tools/AdminOnlyToolGate';
import ToolShell, { ToolChip, ToolPageHeader } from '../../../src/components/tools/ToolShell';

const StudioWorkspace = dynamic(() => import('../../../src/components/audioStudio/StudioWorkspace'), { ssr: false });

export default function AudioStudioPage() {
  const { t } = useTranslation('audioStudio');
  return (
    <ProtectedRoute>
      <SEOHead title={t('title')} description={t('subtitle')} noIndex />
      <ToolErrorBoundary>
        <AdminOnlyToolGate slug="audio-studio">
          <ToolShell>
            <ToolPageHeader
              icon={AudioLines}
              accent="pink"
              title={t('title')}
              subtitle={t('subtitle')}
              chips={<><ToolChip tone="success">{t('chips.free')}</ToolChip><ToolChip tone="brand">{t('chips.browser')}</ToolChip></>}
            />
            <StudioWorkspace />
            {/* LAME (MP3 export) is LGPL and Mediabunny is MPL-2.0: both ask for a visible notice. */}
            <p className="mt-8 text-center text-xs text-cdc-muted">
              <Link href="/open-source-notices" className="underline hover:text-cdc-ink" data-testid="licenses-link">{t('licenses')}</Link>
            </p>
          </ToolShell>
        </AdminOnlyToolGate>
      </ToolErrorBoundary>
    </ProtectedRoute>
  );
}

export const getStaticProps: GetStaticProps = async ({ locale }) => ({
  props: { ...(await serverSideTranslations(locale ?? 'ka', ['common', 'audioStudio', 'audioStudioPro'])) },
});
