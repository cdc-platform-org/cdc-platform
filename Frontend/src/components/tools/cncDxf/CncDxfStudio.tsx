/**
 * The All-in-One CNC & laser studio (the CAM tool UI), shared by /dashboard/tools/cnc-dxf and the standalone app /dxf
 * (dxf.cdc.org.ge, see middleware.ts; there ToolChromeContext drops the CDC header and footer and the app shell shows
 * the title and credit balance). Three tabs on ONE CAM engine (Backend services/cncDxf): material presets, CUT (red)
 * / ENGRAVE (blue) layers, the Pre-Flight check with a realistic material mockup, and one .zip (DXF R2000 + R12 +
 * SVG + README):
 *   text      CncTextStudio.tsx     - lettering and signs (font library, curved text, plate / ring / cake topper)
 *   draw      CncDrawStudio.tsx     - freehand drawing board and AI sketch from a description
 *   portrait  CncPortraitStudio.tsx - photo portrait: AI stencil, brush / eraser touch-up, contour clean-up on the preview
 * The tab is kept in the URL (?tab=), so a link can open a tab. Access, the free demo (one watermarked preview) and
 * credits are enforced by Backend routes/cncDxf.ts; the pages wrap this in ToolAccessGate.
 * Shared state: useCncStudio.ts. Local file history: CncHistory.tsx. Copy: public/locales/<lang>/cncDxf.json.
 */
import Head from 'next/head';
import { useRouter } from 'next/router';
import { useTranslation } from 'next-i18next';
import { Brush, Scissors, Type, UserRound } from 'lucide-react';
import ToolShell, { ToolPageHeader, ToolTabs } from '../ToolShell';
import ToolUsageRules from '../ToolUsageRules';
import { useStandaloneChrome } from '../ToolChromeContext';
import CncHistory from './CncHistory';
import CreditBalanceBar from '../../aiCredits/CreditBalanceBar';
import CncTextStudio from './CncTextStudio';
import CncDrawStudio from './CncDrawStudio';
import CncPortraitStudio from './CncPortraitStudio';
import { useCncAccess } from './useCncStudio';

const TABS = ['text', 'draw', 'portrait'] as const;
type Tab = typeof TABS[number];

export default function CncDxfStudio() {
  const { t } = useTranslation('cncDxf');
  const router = useRouter();
  const standalone = useStandaloneChrome();
  const access = useCncAccess();
  const queryTab = typeof router.query.tab === 'string' ? router.query.tab : '';
  const tab: Tab = (TABS as readonly string[]).includes(queryTab) ? (queryTab as Tab) : 'text';
  const choose = (next: Tab) => { void router.replace({ pathname: router.pathname, query: { ...router.query, tab: next } }, undefined, { shallow: true, scroll: false }); };

  return (
    <ToolShell>
      {!standalone && <Head><title>{t('title')}</title></Head>}
      <ToolPageHeader icon={Scissors} accent="cyan" title={t('title')} subtitle={t('subtitle')} />
      {access.demo === false && !standalone && <div className="mb-5"><CreditBalanceBar status={access.credits.status} toolKey="cnc-dxf" /></div>}
      {access.demo && <p className="mb-5 rounded-xl border border-cyan-200 bg-cyan-50 dark:bg-cyan-950/30 dark:border-cyan-900 px-4 py-3 text-sm text-cyan-900 dark:text-cyan-200">{t('demoNote')}</p>}
      <ToolTabs<Tab>
        ariaLabel={t('tabsLabel')}
        active={tab}
        onChange={choose}
        tabs={[
          { key: 'text', label: t('tabText'), icon: Type },
          { key: 'draw', label: t('tabDraw'), icon: Brush },
          { key: 'portrait', label: t('tabPortrait'), icon: UserRound },
        ]}
      />
      {/* Every tab stays mounted, so switching keeps what was typed, drawn or uploaded. */}
      <div hidden={tab !== 'text'} data-testid="cnc-tab-text"><CncTextStudio access={access} active={tab === 'text'} /></div>
      <div hidden={tab !== 'draw'} data-testid="cnc-tab-draw"><CncDrawStudio access={access} active={tab === 'draw'} /></div>
      <div hidden={tab !== 'portrait'} data-testid="cnc-tab-portrait"><CncPortraitStudio access={access} /></div>
      <CncHistory className="mt-6" />
      <ToolUsageRules toolKey="cnc-dxf" className="mt-8" />
    </ToolShell>
  );
}
