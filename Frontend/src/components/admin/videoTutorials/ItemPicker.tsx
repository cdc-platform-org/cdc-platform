// Searchable selector of AI tools and store products for the video tutorial agent (/admin/video-tutorials).
// The list comes from the API (adminVideoTutorialService.searchItems); typing re-queries after a short pause.
import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Search } from 'lucide-react';
import { TutorialItemSummary, searchItems } from '../../../services/adminVideoTutorialService';

interface Props {
  selected: TutorialItemSummary | null;
  onSelect: (item: TutorialItemSummary) => void;
  disabled?: boolean;
}

export default function ItemPicker({ selected, onSelect, disabled }: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [items, setItems] = useState<TutorialItemSummary[]>([]);
  const [failed, setFailed] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const t = setTimeout(async () => {
      try {
        const found = await searchItems(query);
        if (!cancelled) { setItems(found); setFailed(false); }
      } catch {
        if (!cancelled) setFailed(true);
      }
    }, 250);
    return () => { cancelled = true; clearTimeout(t); };
  }, [open, query]);

  useEffect(() => {
    const close = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const group = (kind: 'tool' | 'product', label: string) => {
    const rows = items.filter((i) => i.kind === kind);
    if (!rows.length) return null;
    return (
      <div key={kind}>
        <div className="px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-gray-400 bg-gray-50">{label}</div>
        {rows.map((i) => (
          <button
            key={i.key}
            type="button"
            onClick={() => { onSelect(i); setOpen(false); }}
            className="w-full text-left px-3 py-2 text-sm hover:bg-indigo-50 flex items-center gap-2"
          >
            <span className="flex-1 min-w-0">
              <span className="block truncate text-gray-900">{i.title}</span>
              {i.subtitle && <span className="block truncate text-xs text-gray-500">{i.subtitle}</span>}
            </span>
            {i.hasKa && <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700">KA</span>}
            {i.hasEn && <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700">EN</span>}
            {selected?.key === i.key && <Check className="w-4 h-4 text-indigo-600" />}
          </button>
        ))}
      </div>
    );
  };

  return (
    <div className="relative" ref={box}>
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        className="w-full flex items-center justify-between gap-2 border border-gray-300 rounded-lg px-3 py-2.5 bg-white text-left text-sm disabled:opacity-60"
      >
        <span className={selected ? 'text-gray-900 truncate' : 'text-gray-400'}>{selected ? selected.title : 'აირჩიე AI ინსტრუმენტი ან პროდუქტი…'}</span>
        <ChevronDown className="w-4 h-4 text-gray-400 shrink-0" />
      </button>
      {open && (
        <div className="absolute z-20 mt-1 w-full bg-white border border-gray-200 rounded-lg shadow-lg">
          <div className="p-2 border-b border-gray-100 relative">
            <Search className="w-4 h-4 text-gray-400 absolute left-4 top-4" />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="ძიება სახელით…"
              className="w-full pl-8 pr-3 py-1.5 border border-gray-200 rounded-md text-sm"
            />
          </div>
          <div className="max-h-80 overflow-auto">
            {failed && <p className="p-3 text-sm text-red-600">სია ვერ ჩაიტვირთა.</p>}
            {!failed && !items.length && <p className="p-3 text-sm text-gray-500">ვერაფერი მოიძებნა.</p>}
            {group('tool', 'AI ინსტრუმენტები')}
            {group('product', 'ციფრული პროდუქტები')}
          </div>
        </div>
      )}
    </div>
  );
}
