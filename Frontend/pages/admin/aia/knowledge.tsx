// Admin: AIA platform - the Aia knowledge centre. Everything Aia knows about, in one place and four tabs:
//   tools (platform workspaces), links, knowledge sources (the RAG document library + "resources to add"), media.
// SUPER_ADMIN / MANAGER only; the API enforces the same. Tools / links / media: components/admin/aiaHub/HubEntriesPanel.tsx.
// Documents are uploaded on /admin/bot-knowledge (upload form + bot agents); the library itself is shown here too.
import { useState } from 'react';
import Head from 'next/head';
import Link from 'next/link';
import { FileText, Image as ImageIcon, Link2, UploadCloud, Wrench } from 'lucide-react';
import AdminGuard from '../../../src/components/admin/AdminGuard';
import AdminLayout from '../../../src/components/admin/AdminLayout';
import HubEntriesPanel from '../../../src/components/admin/aiaHub/HubEntriesPanel';
import KnowledgeLibrary from '../../../src/components/admin/knowledgeBase/KnowledgeLibrary';
import KnowledgeGapsPanel from '../../../src/components/admin/knowledgeGaps/KnowledgeGapsPanel';
import { at } from '../../../src/i18n/admin';

type Tab = 'tools' | 'links' | 'sources' | 'media';

const TABS: { id: Tab; label: string; icon: typeof Wrench }[] = [
  { id: 'tools', label: 'Tools', icon: Wrench },
  { id: 'links', label: 'Links', icon: Link2 },
  { id: 'sources', label: 'Knowledge sources', icon: FileText },
  { id: 'media', label: 'Videos and photos', icon: ImageIcon },
];

function AiaKnowledgeCentre() {
  const [tab, setTab] = useState<Tab>('tools');
  const [refreshKey, setRefreshKey] = useState(0);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900">{at('Aia knowledge centre')}</h1>
        <p className="mt-1 max-w-3xl text-sm text-slate-600">
          {at('Everything Aia uses when she builds a course, writes a lesson or answers a learner. What is switched on here is part of her knowledge base (RAG).')}
        </p>
      </div>

      <div role="tablist" aria-label={at('Aia knowledge centre')} className="flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1">
        {TABS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${tab === id ? 'bg-white text-violet-700 shadow-sm' : 'text-slate-600 hover:text-slate-900'}`}
          >
            <Icon className="h-4 w-4" aria-hidden />
            {at(label)}
          </button>
        ))}
      </div>

      <div role="tabpanel">
        {tab === 'tools' && <HubEntriesPanel category="tools" />}
        {tab === 'links' && <HubEntriesPanel category="links" />}
        {tab === 'media' && <HubEntriesPanel category="media" />}
        {tab === 'sources' && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4">
              <p className="max-w-2xl text-sm text-slate-600">{at('Documents, rules, profession descriptions and other texts. Upload new files and manage the bot agents on the RAG knowledge base page.')}</p>
              <Link href="/admin/bot-knowledge" className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-3 py-2 text-sm font-semibold text-white no-underline hover:bg-violet-500">
                <UploadCloud className="h-4 w-4" aria-hidden />
                {at('Upload documents')}
              </Link>
            </div>
            <KnowledgeGapsPanel onCurated={() => setRefreshKey((key) => key + 1)} />
            <KnowledgeLibrary refreshKey={refreshKey} />
          </div>
        )}
      </div>
    </div>
  );
}

export default function AdminAiaKnowledgePage() {
  return (
    <AdminGuard requiredTiers={['SUPER_ADMIN', 'MANAGER']}>
      <AdminLayout>
        <Head>
          <title>{`${at('Aia knowledge centre')} | Admin`}</title>
          <meta name="robots" content="noindex, nofollow" />
        </Head>
        <AiaKnowledgeCentre />
      </AdminLayout>
    </AdminGuard>
  );
}
