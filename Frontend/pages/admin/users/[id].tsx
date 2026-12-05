/**
 * /admin/users/[id]: one user's admin page. Today it holds the "Ecosystem tool access" section
 * (src/components/admin/toolAccess/UserToolAccessSection.tsx); the user list with its row actions stays in
 * pages/admin/users.tsx, which links here. SUPER_ADMIN / MANAGER (the Backend refuses everyone else).
 */
import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { ArrowLeft } from 'lucide-react';
import AdminGuard from '../../../src/components/admin/AdminGuard';
import AdminLayout from '../../../src/components/admin/AdminLayout';
import UserToolAccessSection from '../../../src/components/admin/toolAccess/UserToolAccessSection';
import { TOOL_ACCESS_DICT } from '../../../src/components/admin/toolAccess/toolAccessDict';
import { useAdminLang } from '../../../src/context/AdminLangContext';

function AdminUserDetail() {
  const { query, isReady } = useRouter();
  const { lang } = useAdminLang();
  const l = lang === 'ka' ? 'ka' : 'en';
  const id = typeof query.id === 'string' ? query.id : null;
  return (
    <div className="space-y-6">
      <Head><title>{TOOL_ACCESS_DICT[l].sectionTitle}</title></Head>
      <Link href="/admin/users" className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white">
        <ArrowLeft className="h-4 w-4" aria-hidden />{TOOL_ACCESS_DICT[l].back}
      </Link>
      {isReady && id && <UserToolAccessSection userId={id} lang={l} />}
    </div>
  );
}

export default function AdminUserDetailPage() {
  return (
    <AdminGuard>
      <AdminLayout>
        <AdminUserDetail />
      </AdminLayout>
    </AdminGuard>
  );
}
