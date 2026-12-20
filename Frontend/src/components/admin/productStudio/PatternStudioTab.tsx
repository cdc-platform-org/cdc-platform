// Product & Etsy Studio — "საბეჭდი თარგები · AI Sewing Pattern Studio" tab (/admin/product-studio?tab=patterns).
// Two modes: 1) ფოტოდან თარგის აწყობა — photo → graded pattern (PatternPhotoMode.tsx); 2) PDF თარგების ატვირთვა —
// existing PDF patterns → A4 tiles at exact 1:1 + plotter file + listing (PatternPdfImportPanel.tsx).
// The brand / creator / studio credit printed on every generated PDF is edited here once and used by both modes
// (kept in localStorage so the admin's own defaults survive a reload). API: services/adminProductStudioService.ts.
import { useEffect, useState } from 'react';
import { BadgeCheck, Camera, FileUp, RotateCcw, Scissors } from 'lucide-react';
import { Attribution, DEFAULT_ATTRIBUTION } from '../../../services/adminProductStudioService';
import PatternPdfImportPanel from './PatternPdfImportPanel';
import PatternPhotoMode, { GARMENTS } from './PatternPhotoMode';

type Mode = 'photo' | 'pdf';
const STORAGE_KEY = 'cdc.patternStudio.attribution';

function storedAttribution(): Attribution {
  if (typeof window === 'undefined') return DEFAULT_ATTRIBUTION;
  try {
    const raw = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || 'null') as Partial<Attribution> | null;
    return raw ? { ...DEFAULT_ATTRIBUTION, ...raw } : DEFAULT_ATTRIBUTION;
  } catch {
    return DEFAULT_ATTRIBUTION;
  }
}

export default function PatternStudioTab() {
  const [mode, setMode] = useState<Mode>('photo');
  const [attribution, setAttribution] = useState<Attribution>(DEFAULT_ATTRIBUTION);
  const [creditOpen, setCreditOpen] = useState(false);

  // Read after mount (not during render) so the server-rendered HTML and the first client render match.
  useEffect(() => setAttribution(storedAttribution()), []);
  const update = (patch: Partial<Attribution>) =>
    setAttribution((cur) => {
      const next = { ...cur, ...patch };
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        // private mode / full storage: the value still applies to this session
      }
      return next;
    });

  const modes: Array<{ key: Mode; label: string; hint: string; Icon: typeof Camera }> = [
    { key: 'photo', label: 'ფოტოდან თარგის აწყობა', hint: 'Photo → graded pattern', Icon: Camera },
    { key: 'pdf', label: 'PDF თარგების ატვირთვა', hint: 'PDF upload → A4 tiles 1:1', Icon: FileUp },
  ];
  const fields: Array<{ key: keyof Attribution; label: string }> = [
    { key: 'studio', label: 'სტუდია / Produced by' },
    { key: 'creator', label: 'ავტორი / Creator, designer' },
    { key: 'organization', label: 'ორგანიზაცია / Brand' },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-bold text-gray-900 flex items-center gap-2">
          <Scissors className="w-5 h-5 text-indigo-600" /> საბეჭდი თარგები · AI Sewing Pattern Studio
        </h2>
        <div role="tablist" aria-label="Pattern Studio mode" className="mt-3 inline-flex flex-wrap gap-2 rounded-xl bg-gray-100 p-1">
          {modes.map(({ key, label, hint, Icon }) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={mode === key}
              onClick={() => setMode(key)}
              className={`inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium ${mode === key ? 'bg-white text-indigo-700 shadow-sm' : 'text-gray-600 hover:text-gray-900'}`}
            >
              <Icon className="w-4 h-4" /> {label}
              <span className="hidden sm:inline text-xs font-normal text-gray-400">· {hint}</span>
            </button>
          ))}
        </div>
      </div>

      <section className="bg-white border border-gray-200 rounded-xl">
        <button type="button" aria-expanded={creditOpen} onClick={() => setCreditOpen((o) => !o)} className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left">
          <span className="flex items-center gap-2 text-sm font-medium text-gray-900">
            <BadgeCheck className="w-4 h-4 text-indigo-600" /> ბრენდი და ავტორობა · Brand & attribution
          </span>
          <span className="text-xs text-gray-500 truncate">
            {attribution.organization} · {attribution.creator} · {attribution.studio}
          </span>
        </button>
        {creditOpen && (
          <div className="border-t border-gray-100 px-4 py-4 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {fields.map(({ key, label }) => (
                <label key={key} className="block text-sm">
                  <span className="block text-xs text-gray-500 mb-1">{label}</span>
                  <input value={attribution[key]} onChange={(e) => update({ [key]: e.target.value })} maxLength={60} placeholder={DEFAULT_ATTRIBUTION[key]} className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm" />
                </label>
              ))}
            </div>
            <p className="text-xs text-gray-500">
              იბეჭდება ყველა PDF-ის კიდეზე (A4 გვერდები, ასაწყობი რუკა, პლოტერის ყდა, EN/KA ინსტრუქცია) — თარგის ხაზებს არ ეხება. ცარიელი ველი = ნაგულისხმევი მნიშვნელობა.
            </p>
            <button type="button" onClick={() => update(DEFAULT_ATTRIBUTION)} className="inline-flex items-center gap-1.5 text-xs text-indigo-600 hover:underline">
              <RotateCcw className="w-3.5 h-3.5" /> ნაგულისხმევზე დაბრუნება · Reset to defaults
            </button>
          </div>
        )}
      </section>

      {/* Both modes stay mounted, so switching tabs never loses an upload or the edited pattern. */}
      <div role="tabpanel" hidden={mode !== 'photo'}>
        <PatternPhotoMode attribution={attribution} onAttributionLoaded={(a) => update(a)} />
      </div>
      <div role="tabpanel" hidden={mode !== 'pdf'}>
        <PatternPdfImportPanel attribution={attribution} garments={GARMENTS} />
      </div>
    </div>
  );
}
