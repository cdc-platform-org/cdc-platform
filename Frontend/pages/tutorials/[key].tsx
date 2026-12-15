// /tutorials/<tool:slug | product:id | custom:id> — public page of one tool/product video walkthrough (no quiz), in the visitor's language
// (switchable). The same block sits on store product pages (TutorialVideoSection). Admin makes the videos at /admin/tutorials.
import type { GetServerSideProps } from 'next';
import Head from 'next/head';
import { serverSideTranslations } from 'next-i18next/serverSideTranslations';
import TutorialVideoSection from '../../src/components/videoTutorials/TutorialVideoSection';

export default function TutorialPage({ itemKey }: { itemKey: string }) {
  return (
    <>
      <Head><title>Video walkthrough | CDC</title><meta name="robots" content="noindex" /></Head>
      <main className="mx-auto max-w-4xl px-4 py-8 sm:py-12">
        <TutorialVideoSection itemKey={itemKey} />
      </main>
    </>
  );
}

export const getServerSideProps: GetServerSideProps = async ({ locale, params }) => {
  const itemKey = typeof params?.key === 'string' ? params.key : '';
  // The key is only ever passed to the public API, which validates it; a malformed one just shows an empty page.
  if (!/^(tool|product|custom):[A-Za-z0-9_.-]{1,100}$/.test(itemKey)) return { notFound: true };
  return { props: { itemKey, ...(await serverSideTranslations(locale ?? 'ka', ['common', 'videoTutorial'])) } };
};
