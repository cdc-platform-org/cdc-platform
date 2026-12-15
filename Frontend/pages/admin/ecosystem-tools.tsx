/**
 * /admin/ecosystem-tools: trial settings of every ecosystem tool (automatic trial on/off, days, trial credits).
 * Per-user access (+days, unlimited, revoke, test credits) is on /admin/users/[id].
 * UI: src/components/admin/toolAccess/ToolTrialSettings.tsx. SUPER_ADMIN / MANAGER.
 */
import Head from 'next/head';
import AdminGuard from '../../src/components/admin/AdminGuard';
import AdminLayout from '../../src/components/admin/AdminLayout';
import ToolTrialSettings from '../../src/components/admin/toolAccess/ToolTrialSettings';
import { TOOL_ACCESS_DICT } from '../../src/components/admin/toolAccess/toolAccessDict';
import { useAdminLang } from '../../src/context/AdminLangContext';

function EcosystemTools() {
  const { lang } = useAdminLang();
  const l = lang === 'ka' ? 'ka' : 'en';
  return (
    <>
      <Head><title>{TOOL_ACCESS_DICT[l].settingsTitle}</title></Head>
      <ToolTrialSettings lang={l} />
    </>
  );
}

export default function EcosystemToolsPage() {
  return (
    <AdminGuard>
      <AdminLayout>
        <EcosystemTools />
      </AdminLayout>
    </AdminGuard>
  );
}
