// /admin/product-studio — ONE Product & Etsy Studio. It replaces the two separate creators (/admin/product-agent and
// /admin/studio-pipeline, both redirect here, see next.config.mjs): every product it makes is a complete bundle for the CDC
// Digital Market and Etsy (titles, tags, descriptions, mockups, files). Tabs: fresh ideas + agent settings, command pipeline,
// sewing-pattern studio, Etsy connection/export. Tab bodies live in src/components/admin/productStudio/.
import Head from 'next/head';
import { useRouter } from 'next/router';
import { Boxes, Lightbulb, Scissors, Store, Workflow } from 'lucide-react';
import AdminGuard from '../../src/components/admin/AdminGuard';
import AdminLayout from '../../src/components/admin/AdminLayout';
import AgentTab from '../../src/components/admin/productStudio/AgentTab';
import PipelineTab from '../../src/components/admin/productStudio/PipelineTab';
import PatternStudioTab from '../../src/components/admin/productStudio/PatternStudioTab';
import EtsyExportTab from '../../src/components/admin/productStudio/EtsyExportTab';

const TABS = [
  { key: 'agent', label: 'ახალი იდეები და აგენტი', icon: Lightbulb },
  { key: 'create', label: 'ბრძანებით შექმნა', icon: Workflow },
  { key: 'patterns', label: 'საბეჭდი თარგები', icon: Scissors },
  { key: 'etsy', label: 'Etsy', icon: Store },
] as const;
type TabKey = (typeof TABS)[number]['key'];

function ProductStudio() {
  const router = useRouter();
  const q = Array.isArray(router.query.tab) ? router.query.tab[0] : router.query.tab;
  const tab: TabKey = TABS.some((t) => t.key === q) ? (q as TabKey) : 'agent';
  const go = (key: TabKey) => router.replace({ pathname: router.pathname, query: { tab: key } }, undefined, { shallow: true });

  return (
    <>
      <Head>
        <title>პროდუქტების AI სტუდია | Admin</title>
      </Head>
      <div className="sm:p-6 max-w-6xl mx-auto space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2">
            <Boxes className="w-6 h-6 text-indigo-600" /> პროდუქტების AI სტუდია · Product &amp; Etsy Studio
          </h1>
          <p className="text-sm text-gray-500 mt-1">ერთი გენერაცია = სრული კომპლექტი CDC ციფრული მარკეტისა და Etsy-სთვის: სათაური, ტეგები, აღწერა, ფასი, მოკაპები და ფაილები.</p>
        </div>
        <div className="flex flex-wrap gap-1 border-b border-gray-200" role="tablist">
          {TABS.map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              onClick={() => go(key)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-sm -mb-px border-b-2 ${tab === key ? 'border-indigo-600 text-indigo-700 font-medium' : 'border-transparent text-gray-500 hover:text-gray-700'}`}
            >
              <Icon className="w-4 h-4" /> {label}
            </button>
          ))}
        </div>
        {tab === 'agent' && <AgentTab />}
        {tab === 'create' && <PipelineTab />}
        {tab === 'patterns' && <PatternStudioTab />}
        {tab === 'etsy' && <EtsyExportTab />}
      </div>
    </>
  );
}

export default function AdminProductStudioPage() {
  return (
    <AdminGuard requiredTiers={['SUPER_ADMIN', 'MANAGER']}>
      <AdminLayout responsive>
        <ProductStudio />
      </AdminLayout>
    </AdminGuard>
  );
}
