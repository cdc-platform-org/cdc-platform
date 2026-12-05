/**
 * /dashboard/tools/cnc-dxf: the All-in-One CNC & laser studio (CAM tool). Three tabs on one CAM engine: text & signs
 * (font library, curved text, plate / keychain ring / cake topper, letter bridges, Auto-Weld), drawing & AI sketch,
 * and portrait & logo (AI stencil or direct trace). Shared: four material presets, CUT (red) / ENGRAVE (blue) layers,
 * the Pre-Flight check (CAM lines or a realistic material mockup) and one .zip (DXF R2000 + R12 + SVG + README).
 * The UI is src/components/tools/cncDxf/CncDxfStudio.tsx (tab in ?tab=text|draw|portrait) (also used by the standalone app, pages/dxf/index.tsx).
 * Access, the free trial and credits are enforced by Backend routes/cncDxf.ts; ToolAccessGate starts the ecosystem
 * auto-trial (services/toolAccess) and keeps the local file history usable after it ends.
 */
import { GetStaticProps } from 'next';
import { serverSideTranslations } from 'next-i18next/serverSideTranslations';
import ProtectedRoute from '../../../src/components/auth/ProtectedRoute';
import ToolErrorBoundary from '../../../src/components/common/ToolErrorBoundary';
import ToolAccessGate from '../../../src/components/tools/ToolAccessGate';
import CncHistory from '../../../src/components/tools/cncDxf/CncHistory';
import CncDxfStudio from '../../../src/components/tools/cncDxf/CncDxfStudio';

export default function CncDxfPage() {
  return (
    <ProtectedRoute>
      <ToolErrorBoundary>
        {/* ProtectedRoute already requires sign-in, so the landing is never shown here; the gate starts the free trial. */}
        <ToolAccessGate toolKey="cnc-dxf" landing={() => null} history={<CncHistory />}><CncDxfStudio /></ToolAccessGate>
      </ToolErrorBoundary>
    </ProtectedRoute>
  );
}

export const getStaticProps: GetStaticProps = async ({ locale }) => ({
  props: { ...(await serverSideTranslations(locale ?? 'ka', ['common', 'cncDxf', 'aiCredits', 'toolAccess'])) },
});
