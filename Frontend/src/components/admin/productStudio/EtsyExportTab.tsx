// Product & Etsy Studio — "Etsy" tab: Etsy connection + listings audit (existing cards) and a one-click Etsy listing package
// (.zip: title, 13 tags, descriptions, images, files) for any product the studio made. API: services/adminProductStudioService.ts.
import { useEffect, useState } from 'react';
import { Download, Loader2 } from 'lucide-react';
import EtsyConnectCard from '../studioPipeline/EtsyConnectCard';
import EtsyListingsAudit from '../studioPipeline/EtsyListingsAudit';
import { AgentProduct, getProductAgentOverview } from '../../../services/adminProductAgentService';
import { downloadEtsyPackage, saveBlob } from '../../../services/adminProductStudioService';

export default function EtsyExportTab() {
  const [products, setProducts] = useState<AgentProduct[] | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getProductAgentOverview()
      .then((o) => setProducts(o.products))
      .catch(() => setError('პროდუქტები ვერ ჩაიტვირთა.'));
  }, []);

  const pack = async (id: string) => {
    setBusyId(id);
    setError(null);
    try {
      saveBlob(await downloadEtsyPackage(id), `etsy-package-${id.slice(0, 8)}.zip`);
    } catch {
      setError('პაკეტის შექმნა ვერ მოხერხდა.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-8">
      <EtsyConnectCard />
      <EtsyListingsAudit />
      <section className="space-y-3">
        <h2 className="text-lg font-semibold text-gray-900">Etsy ლისტინგის პაკეტი (ერთი დაწკაპუნებით)</h2>
        <p className="text-sm text-gray-500">სათაური, 13 ტეგი, აღწერა (EN + KA), სურათები და ფაილები ერთ .zip-ში — ხელით ასატვირთად Etsy-ზე.</p>
        {error && <p className="text-sm text-red-600">{error}</p>}
        {!products && !error && <p className="text-sm text-gray-400">იტვირთება…</p>}
        <ul className="divide-y divide-gray-100 bg-white border border-gray-200 rounded-xl">
          {(products ?? []).slice(0, 40).map((p) => (
            <li key={p.id} className="flex items-center gap-3 px-4 py-2.5">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={p.imageUrl} alt="" className="w-10 h-10 rounded object-cover bg-gray-100" />
              <div className="min-w-0 flex-1">
                <div className="text-sm text-gray-900 truncate">{p.titleEn || p.title}</div>
                <div className="text-xs text-gray-500">{p.status} · {p.category}</div>
              </div>
              <button type="button" disabled={busyId === p.id} onClick={() => pack(p.id)} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-indigo-300 text-indigo-700 text-xs font-medium hover:bg-indigo-50 disabled:opacity-50">
                {busyId === p.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />} Etsy .zip
              </button>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
