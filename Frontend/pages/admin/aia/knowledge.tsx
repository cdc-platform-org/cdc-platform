// Admin: AIA platform - the Aia knowledge centre, the ONE place for Aia's knowledge base (RAG). The old /admin/bot-knowledge page
// was merged in here and now redirects (next.config.mjs). Tabs:
//   tools, links, media (components/admin/aiaHub/HubEntriesPanel.tsx), knowledge sources (curator agent on any topic, the topics Aia
//   missed, upload form, document library with folders) and the platform's AI agents (aiaHub/PlatformAgentsPanel.tsx).
// Every entry has a stage - VERIFIED (Aia uses it), PENDING (waits for a human), TRASH - and is deleted for good only from the trash.
// ?tab=tools|links|sources|media|agents opens a tab directly. SUPER_ADMIN / MANAGER only; the API enforces the same.
import { useEffect, useState } from 'react';
import Head from 'next/head';
import { useRouter } from 'next/router';
import { Bot, FileText, Image as ImageIcon, Link2, Wrench } from 'lucide-react';
import AdminGuard from '../../../src/components/admin/AdminGuard';
import AdminLayout from '../../../src/components/admin/AdminLayout';
import HubEntriesPanel from '../../../src/components/admin/aiaHub/HubEntriesPanel';
import PlatformAgentsPanel from '../../../src/components/admin/aiaHub/PlatformAgentsPanel';
import KnowledgeIngestionPanel from '../../../src/components/admin/knowledgeBase/KnowledgeIngestionPanel';
import KnowledgeLibrary from '../../../src/components/admin/knowledgeBase/KnowledgeLibrary';
import KnowledgeUpload from '../../../src/components/admin/knowledgeBase/KnowledgeUpload';
import CuratorTopicRun from '../../../src/components/admin/knowledgeGaps/CuratorTopicRun';
import KnowledgeGapsPanel from '../../../src/components/admin/knowledgeGaps/KnowledgeGapsPanel';
import type { ViewKey } from '../../../src/components/admin/knowledgeBase/knowledgeLibraryLabels';
import { at } from '../../../src/i18n/admin';

type Tab = 'tools' | 'links' | 'sources' | 'media' | 'agents';

const TABS: { id: Tab; label: string; icon: typeof Wrench }[] = [
  { id: 'tools', label: 'Tools', icon: Wrench },
  { id: 'links', label: 'Links', icon: Link2 },
  { id: 'sources', label: 'Knowledge sources', icon: FileText },
  { id: 'media', label: 'Videos and photos', icon: ImageIcon },
  { id: 'agents', label: 'AI agents', icon: Bot },
];
const isTab = (value: unknown): value is Tab => typeof value === 'string' && TABS.some((t) => t.id === value);

function AiaKnowledgeCentre() {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>('tools');
  const [refreshKey, setRefreshKey] = useState(0);
  const [folderId, setFolderId] = useState<string | null>(null);
  const [viewRequest, setViewRequest] = useState<{ key: ViewKey; n: number }>();
  const refresh = () => setRefreshKey((key) => key + 1);

  // The tab in the address (?tab=sources, also where the old /admin/bot-knowledge lands) wins on load.
  useEffect(() => {
    if (router.isReady && isTab(router.query.tab)) setTab(router.query.tab);
  }, [router.isReady, router.query.tab]);

  const choose = (next: Tab) => {
    setTab(next);
    void router.replace({ pathname: router.pathname, query: { ...router.query, tab: next } }, undefined, { shallow: true });
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold text-slate-900">{at('Aia knowledge centre')}</h1>
        <p className="mt-1 max-w-3xl text-sm text-slate-600">
          {at('Everything Aia uses when she builds a course, writes a lesson or answers a learner. Only VERIFIED entries are part of her knowledge base (RAG); PENDING ones wait for a human check, and the trash is emptied only by an admin.')}
        </p>
      </div>

      <div role="tablist" aria-label={at('Aia knowledge centre')} className="flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1">
        {TABS.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => choose(id)}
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
        {tab === 'agents' && <PlatformAgentsPanel />}
        {tab === 'sources' && (
          <div className="space-y-6">
            <CuratorTopicRun
              onCurated={refresh}
              onOpenDrafts={(kind) => {
                if (kind === 'media') choose('media');
                else setViewRequest((prev) => ({ key: 'DRAFT', n: (prev?.n ?? 0) + 1 }));
              }}
            />
            <KnowledgeGapsPanel onCurated={refresh} />
            <KnowledgeIngestionPanel refreshKey={refreshKey} onChanged={refresh} onOpenDrafts={() => setViewRequest((prev) => ({ key: 'DRAFT', n: (prev?.n ?? 0) + 1 }))} />
            <KnowledgeUpload folderId={folderId} refreshKey={refreshKey} onUploaded={refresh} />
            <KnowledgeLibrary refreshKey={refreshKey} onFolderChange={setFolderId} viewRequest={viewRequest} />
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
