/**
 * /dashboard/tools/cnc-dxf: Photo to CNC DXF (CAM tool).
 * A portrait photo becomes CAM-ready vectors on the CUT (red) and ENGRAVE (blue) layers for four materials (wood /
 * plywood, leather / acrylic, metal / plasma, CNC V-carve), with outer cut offset, mirror mode, dust filter and node
 * optimisation; live server-traced preview, a Pre-Flight view over plywood / walnut / black acrylic with CAM
 * statistics, and DXF R2000 + DXF R12 + SVG downloads. AI portrait mode redraws the photo first (credits).
 * The UI is src/components/tools/cncDxf/CncDxfStudio.tsx (also used by the standalone app, pages/dxf/index.tsx).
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
