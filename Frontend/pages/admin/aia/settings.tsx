// Admin: AIA platform - AIA settings. SUPER_ADMIN / MANAGER only; the API enforces the same. Logic: components/admin/aia/AiaSettingsView.tsx.
import Head from 'next/head';
import AdminGuard from '../../../src/components/admin/AdminGuard';
import AdminLayout from '../../../src/components/admin/AdminLayout';
import AiaSettingsView from '../../../src/components/admin/aia/AiaSettingsView';
import AiaTextsView from '../../../src/components/admin/aia/AiaTextsView';
import { at } from '../../../src/i18n/admin';

export default function AdminAiaSettingsPage() {
  return (
    <AdminGuard requiredTiers={['SUPER_ADMIN', 'MANAGER']}>
      <AdminLayout>
        <Head>
          <title>{`${at('AIA settings')} | Admin`}</title>
          <meta name="robots" content="noindex, nofollow" />
        </Head>
        <AiaSettingsView />
        <div className="mt-10 border-t border-slate-200 pt-8"><AiaTextsView /></div>
      </AdminLayout>
    </AdminGuard>
  );
}
