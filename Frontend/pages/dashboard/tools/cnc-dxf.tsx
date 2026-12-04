/**
 * /dashboard/tools/cnc-dxf: Photo to CNC DXF (CAM tool).
 * A portrait photo becomes CAM-ready vectors on the CUT (red) and ENGRAVE (blue) layers for four materials (wood /
 * plywood, leather / acrylic, metal / plasma, CNC V-carve), with outer cut offset, mirror mode, dust filter and node
 * optimisation; live server-traced preview, a Pre-Flight view over plywood / walnut / black acrylic with CAM
 * statistics, and DXF R2000 + DXF R12 + SVG downloads. AI portrait mode redraws the photo first (credits).
 * The UI is src/components/tools/cncDxf/CncDxfStudio.tsx (also used by the standalone app, pages/dxf/index.tsx).
 * Access, the free demo (one watermarked preview) and credits are enforced by Backend routes/cncDxf.ts.
 */
import { GetStaticProps } from 'next';
import { serverSideTranslations } from 'next-i18next/serverSideTranslations';
import ProtectedRoute from '../../../src/components/auth/ProtectedRoute';
import ToolErrorBoundary from '../../../src/components/common/ToolErrorBoundary';
import DigitalToolAccessGate from '../../../src/components/tools/DigitalToolAccessGate';
import CncDxfStudio from '../../../src/components/tools/cncDxf/CncDxfStudio';

export default function CncDxfPage() {
  return (
    <ProtectedRoute>
      <ToolErrorBoundary>
        <DigitalToolAccessGate toolKey="cnc-dxf"><CncDxfStudio /></DigitalToolAccessGate>
      </ToolErrorBoundary>
    </ProtectedRoute>
  );
}

export const getStaticProps: GetStaticProps = async ({ locale }) => ({
  props: { ...(await serverSideTranslations(locale ?? 'ka', ['common', 'cncDxf', 'aiCredits'])) },
});
