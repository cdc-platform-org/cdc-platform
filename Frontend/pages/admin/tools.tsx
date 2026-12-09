/**
 * /admin/tools: the AI tool catalog CMS (site content "tool-catalog") as a filterable list with quick editing.
 * Row and field components live in src/components/admin/toolCatalog/.
 */
import { useState, useEffect, useCallback, useRef } from 'react';
import Head from 'next/head';
import { useRouter } from 'next/router';
import AdminGuard from '../../src/components/admin/AdminGuard';
import AdminLayout from '../../src/components/admin/AdminLayout';
import ToolRow from '../../src/components/admin/toolCatalog/ToolRow';
import { KNOWN_TOOLS, L, STATUS_OPTIONS, TOOL_GROUPS, ToolGroup, emptyEntry, inputClass } from '../../src/components/admin/toolCatalog/catalogData';
import { ToolCatalogContent, ToolCatalogEntry, ToolCatalogStatus } from '../../src/types/siteContent';
import { getAdminSiteContent, updateSiteContent } from '../../src/services/siteContentService';
import { at } from '../../src/i18n/admin';
import { findToolEntry } from '../../src/utils/toolCatalog';

function ToolsCmsDashboard() {
  const router = useRouter();
  const [content, setContent] = useState<ToolCatalogContent>({});
  // Stable React keys kept parallel to content.tools, so adding an entry at
  // the top doesn't hand every editor below it another entry's local state.
  const [keys, setKeys] = useState<number[]>([]);
  const nextKey = useRef(0);
  // The one row open for editing (by React key, not slug: the slug itself is editable).
  const [openKey, setOpenKey] = useState<number | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'' | ToolCatalogStatus>('');
  const [groupFilter, setGroupFilter] = useState<'' | ToolGroup>('');
  const makeKeys = (n: number) => Array.from({ length: n }, () => nextKey.current++);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const row = await getAdminSiteContent<ToolCatalogContent>('tool-catalog');
      const loaded = row?.content?.tools ?? [];
      const existing = loaded.map(entry => entry.slug === 'english-tutor' ? findToolEntry(loaded, entry.slug)! : entry);
      // Seed any known tool slug that isn't in the saved content yet so an
      // admin always sees every live tool, even before this CMS has ever
      // been saved — the seeded rows are pure defaults (ACTIVE, no text
      // overrides) so saving immediately is a no-op for pages that read it.
      const missing = KNOWN_TOOLS.filter((k) => !existing.some((e) => e.slug === k.slug)).map((k) => emptyEntry(k.slug));
      setContent({ tools: [...existing, ...missing] });
      setKeys(makeKeys(existing.length + missing.length));
    } catch {
      setError(at("Could not load the tool catalog."));
      setContent({ tools: KNOWN_TOOLS.map((k) => emptyEntry(k.slug)) });
      setKeys(makeKeys(KNOWN_TOOLS.length));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Deep link /admin/tools?tool=<slug> opens that row.
  useEffect(() => {
    if (loading || typeof router.query.tool !== 'string') return;
    const i = (content.tools ?? []).findIndex((e) => e.slug === router.query.tool);
    if (i < 0) return;
    setOpenKey(keys[i]);
    requestAnimationFrame(() => document.getElementById(`tool-${router.query.tool}`)?.scrollIntoView({ block: 'start' }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per deep link, not on every keystroke
  }, [loading, router.query.tool]);

  const handleSave = async () => {
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      await updateSiteContent('tool-catalog', content);
      setSaved(true);
    } catch {
      setError(at("Could not save changes."));
    } finally {
      setSaving(false);
    }
  };

  // New entries go to the TOP of the list (the list is long, so an entry
  // appended at the bottom looked like the button did nothing) and get a
  // unique slug so /tools can render them as their own card.
  const addEntry = () => {
    const key = nextKey.current++;
    const entry = emptyEntry(`tool-${Date.now().toString(36)}`);
    setContent({ ...content, tools: [entry, ...(content.tools ?? [])] });
    setKeys([key, ...keys]);
    setOpenKey(key);
    setSearch('');
    setStatusFilter('');
    setGroupFilter('');
  };

  const removeEntry = (i: number) => {
    setContent({ ...content, tools: (content.tools ?? []).filter((_, idx) => idx !== i) });
    setKeys(keys.filter((_, idx) => idx !== i));
  };

  // By row key and from the latest state: a cover upload reports back seconds later, after other edits.
  const keysRef = useRef<number[]>([]);
  keysRef.current = keys;
  const updateEntry = (key: number, patch: Partial<ToolCatalogEntry>) => {
    setContent((current) => ({ ...current, tools: (current.tools ?? []).map((entry, i) => (keysRef.current[i] === key ? { ...entry, ...patch } : entry)) }));
  };

  const q = search.trim().toLowerCase();
  // The open row stays listed while it is being edited, even when the edit stops matching the filters.
  const visible = (content.tools ?? [])
    .map((entry, i) => ({ entry, i, key: keys[i] }))
    .filter(({ entry, key }) => {
      if (key === openKey) return true;
      const known = KNOWN_TOOLS.find((k) => k.slug === entry.slug);
      if (statusFilter && entry.status !== statusFilter) return false;
      if (groupFilter && (known?.group ?? 'custom') !== groupFilter) return false;
      return !q || [entry.slug, entry.adminLabel, known?.name, known?.route, entry.linkUrl, entry.titleKa, entry.titleEn, entry.descriptionKa, entry.descriptionEn]
        .some((v) => v?.toLowerCase().includes(q));
    });

  if (loading) {
    return <p className="text-sm text-gray-400">{at("Loading…")}</p>;
  }

  return (
    <>
      <Head>
        <title>{at('AI Tools | Admin')}</title>
      </Head>
      <div className="max-w-4xl">
        <div className="sticky top-14 z-[5] mb-4 flex flex-wrap items-center justify-between gap-4 bg-gray-50 py-3 dark:bg-[#0b0f19]">
          <div>
            <h1 className="text-2xl font-semibold text-gray-900">{at('AI Tools')}</h1>
            <p className="text-sm text-gray-500 mt-1">
              {L('იპოვე ხელსაწყო, შეცვალე და შეინახე ცვლილებები.', 'Find a tool, change it, then save the changes.')}
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            {saved && <span className="text-xs font-medium text-emerald-600">{at("Saved ✓")}</span>}
            {error && <span className="text-xs font-medium text-red-600">{error}</span>}
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
            >
              {saving ? at("Saving…") : at("Save Changes")}
            </button>
          </div>
        </div>

        <div className="bg-white border border-gray-200 rounded-xl p-6">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-semibold text-sm text-gray-900">{at("Tools")}</h2>
            <button
              type="button"
              onClick={addEntry}
              className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
            >
              + ახალი ხელსაწყოს დამატება
            </button>
          </div>
          <div className="mb-4 flex flex-wrap gap-2">
            <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={L('ძებნა: სახელი, აღწერა, ბმული…', 'Search: name, description, link…')} aria-label={L('ხელსაწყოს ძებნა', 'Search tools')} className={`${inputClass} min-w-[200px] flex-1`} />
            <select aria-label={L('სტატუსის ფილტრი', 'Status filter')} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as '' | ToolCatalogStatus)} className="rounded-lg border border-gray-300 px-3 py-2 text-sm">
              <option value="">{L('ყველა სტატუსი', 'All statuses')}</option>
              {STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
            <select aria-label={L('კატეგორიის ფილტრი', 'Category filter')} value={groupFilter} onChange={(e) => setGroupFilter(e.target.value as '' | ToolGroup)} className="rounded-lg border border-gray-300 px-3 py-2 text-sm">
              <option value="">{L('ყველა კატეგორია', 'All categories')}</option>
              {TOOL_GROUPS.map((g) => <option key={g.value} value={g.value}>{g.label}</option>)}
            </select>
          </div>
          <p role="status" className="mb-3 text-xs text-gray-500">{visible.length} / {content.tools?.length ?? 0}</p>
          <div className="space-y-2">
            {visible.map(({ entry, i, key }) => (
              <ToolRow
                key={key ?? `i-${i}`}
                entry={entry}
                open={key === openKey}
                onToggle={() => setOpenKey(key === openKey ? null : key)}
                onChange={(patch) => updateEntry(key, patch)}
                onRemove={() => removeEntry(i)}
              />
            ))}
          </div>
        </div>
      </div>
    </>
  );
}

export default function ToolsCmsPage() {
  return (
    <AdminGuard requiredTiers={['SUPER_ADMIN', 'MANAGER']}>
      <AdminLayout>
        <ToolsCmsDashboard />
      </AdminLayout>
    </AdminGuard>
  );
}
