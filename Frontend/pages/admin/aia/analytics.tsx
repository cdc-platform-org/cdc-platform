// Admin: AIA platform - AIA analytics. SUPER_ADMIN / MANAGER only; the API enforces the same. Logic: components/admin/aia/AiaAnalyticsView.tsx.
import Head from 'next/head';
import AdminGuard from '../../../src/components/admin/AdminGuard';
import AdminLayout from '../../../src/components/admin/AdminLayout';
import AiaAnalyticsView from '../../../src/components/admin/aia/AiaAnalyticsView';
import { at } from '../../../src/i18n/admin';

export default function AdminAiaAnalyticsPage() {
  return (
    <AdminGuard requiredTiers={['SUPER_ADMIN', 'MANAGER']}>
      <AdminLayout>
        <Head>
          <title>{`${at('AIA analytics')} | Admin`}</title>
          <meta name="robots" content="noindex, nofollow" />
        </Head>
        <AiaAnalyticsView />
      </AdminLayout>
    </AdminGuard>
  );
}
