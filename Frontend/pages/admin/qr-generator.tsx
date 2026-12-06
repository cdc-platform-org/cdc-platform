// Admin: QR generator (micro-LEGO style; link, photo or video source). SUPER_ADMIN / MANAGER only; uploads are checked by the API too.
// Logic: components/admin/qr-generator/.
import Head from 'next/head';
import AdminGuard from '../../src/components/admin/AdminGuard';
import AdminLayout from '../../src/components/admin/AdminLayout';
import QrGeneratorView from '../../src/components/admin/qr-generator/QrGeneratorView';
import { at } from '../../src/i18n/admin';

export default function AdminQrGeneratorPage() {
  return (
    <AdminGuard requiredTiers={['SUPER_ADMIN', 'MANAGER']}>
      <AdminLayout>
        <Head>
          <title>{`${at('QR generator')} | Admin`}</title>
          <meta name="robots" content="noindex, nofollow" />
        </Head>
        <QrGeneratorView />
      </AdminLayout>
    </AdminGuard>
  );
}
