// /dashboard/tools/smart-reader — the AI Smart Reader is FREE for everyone,
// guests included: no login, no trial, no purchase (Backend routes/languageTeacher.ts
// rate-limits per IP instead). The same component also lives on the homepage.
import { GetStaticProps } from 'next';
import { serverSideTranslations } from 'next-i18next/serverSideTranslations';
import { useRouter } from 'next/router';
import { BookOpen } from 'lucide-react';
import ToolShell, { ToolPageHeader } from '../../../src/components/tools/ToolShell';
import { SmartReader } from '../../../src/components/tools/SmartReader';
export default function SmartReaderPage() {
  const { locale } = useRouter();
  return <ToolShell><ToolPageHeader icon={BookOpen} accent="cyan" title={locale === 'ka' ? 'AI ჭკვიანი წამკითხველი' : 'AI Smart Reader'} /><SmartReader /></ToolShell>;
}
export const getStaticProps: GetStaticProps = async ({ locale }) => ({ props: { ...(await serverSideTranslations(locale || 'ka', ['common'])) } });
