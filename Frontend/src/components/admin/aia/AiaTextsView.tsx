// Admin -> AIA -> Settings -> "Page texts": edit the headline, subtitles, step cards, section titles and button labels of the Aia
// landing page (aia.cdc.org.ge) in Georgian and English. Stored as SiteContent page "aia-texts" (GET /api/admin/cms, PUT /api/admin/cms,
// validated by Backend services/cms/aiaTextsSchema.ts). A field left empty keeps the built-in translation (shown as the placeholder),
// so clearing a field restores the default. The page reads these texts through hooks/useAiaText.ts. Other site languages keep their own translations.
import { useCallback, useEffect, useState } from 'react';
import { Loader2, Save } from 'lucide-react';
import { getAdminSiteContent, updateSiteContent } from '../../../services/siteContentService';
import { AIA_DEFAULTS, AIA_EDITABLE_KEYS, AIA_TEXTS_PAGE, AIA_TEXT_SECTIONS, normalizeAiaTexts, type AiaTextLang, type AiaTextOverrides, type AiaTextsContent } from '../../../utils/aiaTexts';
import { at } from '../../../i18n/admin';

const SECTION_TITLES: Record<string, string> = {
  hero: 'Hero (headline, goal field, button)',
  market: 'Professions block',
  steps: 'Five steps',
  practical: 'Every lesson is practical',
  passport: 'Certificate',
};
const field = 'w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-violet-500 focus:outline-none focus:ring-1 focus:ring-violet-500';

export default function AiaTextsView() {
  const [saved, setSaved] = useState<AiaTextOverrides>({});
  const [draft, setDraft] = useState<AiaTextOverrides>({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true); setLoadError(false);
    try { const row = await getAdminSiteContent<unknown>(AIA_TEXTS_PAGE); const t = normalizeAiaTexts(row?.content); setSaved(t); setDraft(t); }
    catch { setLoadError(true); } finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  if (loading) return <p className="text-sm text-gray-500" role="status">{at('Loading…')}</p>;
  if (loadError) {
    return (
      <div role="alert" className="flex max-w-3xl items-center justify-between rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
        <span>{at('Unable to load the page texts.')}</span><button type="button" onClick={load} className="font-medium underline">{at('Retry')}</button>
      </div>
    );
  }

  const set = (key: string, lang: AiaTextLang, value: string) => { setMsg(null); setDraft({ ...draft, [key]: { ...draft[key], [lang]: value } }); };
  const dirty = JSON.stringify(normalizeAiaTexts({ texts: draft })) !== JSON.stringify(saved);
  const tooLong = AIA_EDITABLE_KEYS.some((k) => (['ka', 'en'] as const).some((l) => (draft[k]?.[l] ?? '').trim().length > 600));

  const save = async () => {
    setSaving(true); setMsg(null);
    try {
      const clean = normalizeAiaTexts({ texts: draft });
      const row = await updateSiteContent<AiaTextsContent>(AIA_TEXTS_PAGE, { schemaVersion: 1, texts: clean });
      const next = normalizeAiaTexts(row.content); setSaved(next); setDraft(next);
      setMsg({ ok: true, text: at('Saved. The page shows the new texts on the next load.') });
    } catch { setMsg({ ok: false, text: at('Saving failed. Please try again.') }); } finally { setSaving(false); }
  };

  return (
    <div className="max-w-5xl space-y-6" data-testid="aia-texts-editor">
      <header>
        <h2 className="text-xl font-black text-gray-900">{at('Page texts')}</h2>
        <p className="mt-1 text-sm text-gray-600">{at('Change the texts of the AIA landing page. An empty field keeps the default text shown in grey.')}</p>
      </header>
      {AIA_TEXT_SECTIONS.map((section) => (
        <section key={section} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm" aria-label={at(SECTION_TITLES[section])}>
          <h3 className="text-base font-bold text-gray-900">{at(SECTION_TITLES[section])}</h3>
          <div className="mt-4 space-y-5">
            {AIA_EDITABLE_KEYS.filter((k) => k.split('.')[0] === section).map((key) => (
              <div key={key}>
                <p className="font-mono text-xs text-gray-500">{key}</p>
                <div className="mt-1 grid gap-2 md:grid-cols-2">
                  {(['ka', 'en'] as const).map((lang) => (
                    <label key={lang} className="block text-xs font-semibold text-gray-600">{lang.toUpperCase()}
                      <textarea rows={AIA_DEFAULTS[lang][key].length > 90 ? 3 : 1} maxLength={600} value={draft[key]?.[lang] ?? ''} placeholder={AIA_DEFAULTS[lang][key]}
                        onChange={(e) => set(key, lang, e.target.value)} data-testid={`aia-text-${key}-${lang}`} className={`${field} mt-1 font-normal`} />
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      ))}
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={save} disabled={!dirty || tooLong || saving} data-testid="aia-texts-save" className="inline-flex items-center gap-2 rounded-lg bg-violet-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-50">
          {saving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Save className="h-4 w-4" aria-hidden />}{at('Save texts')}
        </button>
        {msg && <span role={msg.ok ? 'status' : 'alert'} className={`text-sm font-semibold ${msg.ok ? 'text-emerald-600' : 'text-red-600'}`}>{msg.text}</span>}
      </div>
    </div>
  );
}
