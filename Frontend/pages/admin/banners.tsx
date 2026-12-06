// Admin: main banner of the Aia landing page (Georgian + international slot, optional title / slogan overlay).
// SUPER_ADMIN / MANAGER only; the API enforces the same. Logic: components/admin/banners/.
import Head from 'next/head';
import AdminGuard from '../../src/components/admin/AdminGuard';
import AdminLayout from '../../src/components/admin/AdminLayout';
import BannerManagerView from '../../src/components/admin/banners/BannerManagerView';
import { at } from '../../src/i18n/admin';

export default function AdminBannersPage() {
  return (
    <AdminGuard requiredTiers={['SUPER_ADMIN', 'MANAGER']}>
      <AdminLayout>
        <Head>
          <title>{`${at('Main banner')} | Admin`}</title>
          <meta name="robots" content="noindex, nofollow" />
        </Head>
        <BannerManagerView />
      </AdminLayout>
    </AdminGuard>
  );
}
