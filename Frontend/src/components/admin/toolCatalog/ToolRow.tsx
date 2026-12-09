/** One compact line of the tool list: name and status are editable in place, the rest opens underneath. */
import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { ToolCatalogEntry, ToolCatalogStatus } from '../../../types/siteContent';
import { resolveBlogImageUrl } from '../../../services/blogService';
import { KNOWN_TOOLS, L, STATUS_OPTIONS, TOOL_GROUPS } from './catalogData';
import ToolQuickEdit from './ToolQuickEdit';
import ToolEntryEditor from './ToolEntryEditor';

interface Props {
  entry: ToolCatalogEntry;
  open: boolean;
  onToggle: () => void;
  onChange: (patch: Partial<ToolCatalogEntry>) => void;
  onRemove: () => void;
}

export default function ToolRow({ entry, open, onToggle, onChange, onRemove }: Props) {
  const [allFields, setAllFields] = useState(false);
  const known = KNOWN_TOOLS.find((k) => k.slug === entry.slug);
  const name = entry.titleKa || known?.name || entry.adminLabel || entry.titleEn || '';
  const group = TOOL_GROUPS.find((g) => g.value === (known?.group ?? 'custom'))!.label;
  const statusIgnored = !!known && !known.statusWired;

  return (
    <div id={`tool-${entry.slug}`} className={`scroll-mt-32 rounded-xl border bg-white ${open ? 'border-indigo-400 ring-2 ring-indigo-100' : 'border-gray-200'}`}>
      <div className="flex flex-wrap items-center gap-3 p-3">
        <div className="h-10 w-14 shrink-0 overflow-hidden rounded-md bg-gray-100">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {entry.imageUrl && <img src={resolveBlogImageUrl(entry.imageUrl)} alt="" className="h-full w-full object-cover" />}
        </div>
        <div className="min-w-0 flex-1 basis-48">
          {/* Inline public name (KA); empty falls back to the built-in name shown as the placeholder. */}
          <input
            value={entry.titleKa ?? ''}
            onChange={(e) => onChange({ titleKa: e.target.value })}
            placeholder={name || L('ახალი ხელსაწყო', 'New tool')}
            aria-label={`${L('სახელი საიტზე', 'Public name')}: ${name}`}
            className="w-full rounded-md border border-transparent bg-transparent px-1.5 py-0.5 text-sm font-semibold text-gray-900 placeholder:text-gray-900 hover:border-gray-300 focus:border-indigo-400 focus:outline-none"
          />
          <p className="truncate px-1.5 text-[11px] text-gray-500">{group} · {known?.route ?? entry.linkUrl ?? entry.slug}</p>
        </div>
        <select
          aria-label={`${L('სტატუსი', 'Status')}: ${name}`}
          value={entry.status}
          onChange={(e) => onChange({ status: e.target.value as ToolCatalogStatus })}
          title={statusIgnored ? 'სტატუსი ამ ბარათზე ჯერ არ მოქმედებს' : undefined}
          disabled={statusIgnored}
          className="max-w-[11rem] rounded-lg border border-gray-300 px-2 py-1.5 text-xs disabled:opacity-50"
        >
          {STATUS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <button type="button" onClick={onToggle} aria-expanded={open} className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100">
          {L('რედაქტირება', 'Edit')} <ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
        </button>
      </div>
      {open && (
        <div className="space-y-3 border-t border-gray-100 p-4">
          <button type="button" onClick={() => setAllFields((v) => !v)} className="cursor-pointer border-none bg-transparent p-0 text-xs font-semibold text-indigo-600">
            {allFields ? L('← სწრაფი რედაქტირება', '← Quick edit') : L('ყველა ველი (ვიდეო, ბულეტები, თარგმნა, წაშლა) →', 'All fields (video, bullets, translate, remove) →')}
          </button>
          {allFields ? <ToolEntryEditor entry={entry} onChange={onChange} onRemove={onRemove} /> : <ToolQuickEdit entry={entry} known={known} onChange={onChange} />}
        </div>
      )}
    </div>
  );
}
