// /admin/tutorials — ONE place for video guides ("ვიდეო გზამკვლევი" / Video Walkthroughs). Tab 1 is the AI walkthrough agent (AI tools, store products and
// custom platform guides: AI script, slide editor, 9-language voice-over: Georgian Gemini TTS, the rest 48 kHz Azure Neural, burned-in subtitles, music, cover PNG; no quiz). Rendered
// videos go live (under the site background music of DefaultMusicPanel unless they carry their own) on the public /tutorials page, /tutorials/<key> and the tool/product pages by themselves. Tab 2 keeps the older hand-added YouTube/Vimeo/Loom
// link guides (they feed the homepage "how it works" button and the /tutorials category sections). The old /admin/video-tutorials URL redirects here (next.config.mjs).
import { useState } from 'react';
import Head from 'next/head';
import type { GetStaticProps } from 'next';
import { serverSideTranslations } from 'next-i18next/serverSideTranslations';
import AdminGuard from '../../src/components/admin/AdminGuard';
import AdminLayout from '../../src/components/admin/AdminLayout';
import WalkthroughAgent from '../../src/components/admin/videoTutorials/WalkthroughAgent';
import DefaultMusicPanel from '../../src/components/admin/videoTutorials/DefaultMusicPanel';
import LinkTutorials from '../../src/components/admin/tutorials/LinkTutorials';

const TABS = [
  { id: 'agent', label: 'ვიდეო გზამკვლევი (AI)' },
  { id: 'links', label: 'ბმულიანი ტუტორიალები (YouTube / Vimeo)' },
] as const;

export const getStaticProps: GetStaticProps = async ({ locale }) => ({
  props: { ...(await serverSideTranslations(locale ?? 'ka', ['common', 'videoTutorial'])) },
});

export default function AdminTutorialsPage() {
  const [tab, setTab] = useState<(typeof TABS)[number]['id']>('agent');
  return (
    <AdminGuard requiredTiers={['SUPER_ADMIN', 'MANAGER']}>
      <AdminLayout responsive>
        <Head><title>ვიდეო გზამკვლევი | Admin</title></Head>
        <div role="tablist" className="flex flex-wrap gap-2 border-b border-gray-200 mb-4 sm:px-6">
          {TABS.map((t) => (
            <button key={t.id} role="tab" aria-selected={tab === t.id} onClick={() => setTab(t.id)} data-testid={`tutorials-tab-${t.id}`}
              className={`px-4 py-2 text-sm font-semibold border-b-2 -mb-px ${tab === t.id ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-gray-500 hover:text-gray-800'}`}>
              {t.label}
            </button>
          ))}
        </div>
        {tab === 'agent' ? <><DefaultMusicPanel /><WalkthroughAgent /></> : <div className="sm:px-6"><LinkTutorials /></div>}
      </AdminLayout>
    </AdminGuard>
  );
}
