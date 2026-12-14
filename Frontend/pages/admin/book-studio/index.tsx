// /admin/book-studio - the standalone Book Studio (publishing & transmedia studio), separate from the Digital Market
// product agent. Console UI: src/components/bookStudio/. API: src/services/bookStudioService.ts -> /api/admin/book-studio.
// Plan: docs/plans/AI_BOOK_AUTHOR_AGENT.md (§9B).
import Head from 'next/head';
import AdminGuard from '../../../src/components/admin/AdminGuard';
import AdminLayout from '../../../src/components/admin/AdminLayout';
import BookStudioConsole from '../../../src/components/bookStudio/BookStudioConsole';

export default function AdminBookStudioPage() {
  return (
    <AdminGuard requiredTiers={['SUPER_ADMIN', 'MANAGER']}>
      <AdminLayout responsive>
        <Head><title>Book Studio | Admin</title></Head>
        <BookStudioConsole />
      </AdminLayout>
    </AdminGuard>
  );
}
