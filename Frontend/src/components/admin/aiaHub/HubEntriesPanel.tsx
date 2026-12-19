// One tab of the Aia knowledge centre (/admin/aia/knowledge): the tools, links or media Aia knows about.
// List with stage badges + filter (all / verified / pending) + a separate trash view; add / edit form (with stage), move to
// another category (its folder), verify / send back to pending / move to the trash, restore, and - only in the trash and only
// after a confirmation - delete for good (the server refuses it anywhere else). Data: services/adminAiaHubService.ts
// (Backend routes/admin/adminAiaHub.ts). A VERIFIED entry is in the knowledge base, so Aia finds it for courses and learners.
// The media tab takes CDC's own media only, and no tab takes a third-party video link (the server refuses both, mediaPolicy.ts).
import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { ArchiveRestore, CheckCircle2, Clock3, ExternalLink, Image as ImageIcon, Link2, Pencil, Plus, Trash2, Video, Wrench } from 'lucide-react';
import { at } from '../../../i18n/admin';
import {
  HubCategory, HubEntry, HubEntryInput, KnowledgeStage, MediaKind, createHubEntry, deleteHubEntry, hubErrorMessage, listHubEntries, moveHubEntry, setHubEntryStage, updateHubEntry,
} from '../../../services/adminAiaHubService';
import StageBadge from './StageBadge';

interface Props {
  category: HubCategory;
}

type View = 'ALL' | 'VERIFIED' | 'PENDING' | 'TRASH';

const EMPTY: HubEntryInput = { title: '', url: '', description: '', topics: '', mediaKind: 'video', stage: 'VERIFIED' };

const HINTS: Record<HubCategory, { intro: string; urlPlaceholder: string }> = {
  tools: { intro: 'Platform workspaces Aia offers learners instead of an external program: name, address, what it is for and which topics it fits.', urlPlaceholder: '/dashboard/tools/design-studio?mode=vector&tour=1' },
  links: { intro: 'Learning and work links Aia may point learners to. Links to video platforms (YouTube, Vimeo, TikTok…) are not accepted.', urlPlaceholder: 'https://… or /courses/…' },
  // CDC's own media only (Backend services/knowledgeBase/mediaPolicy.ts): no video, thumbnail or video link of another site.
  media: { intro: "CDC's own videos and photos only: lessons, examples and illustrations on the platform. Another site's video is never shown - paste its transcript under Knowledge sources and its content becomes a note.", urlPlaceholder: '/… or https://cdc.org.ge/… (video or image on CDC)' },
};
const CATEGORY_LABEL: Record<HubCategory, string> = { tools: 'Tools', links: 'Links', media: 'Videos and photos' };

function entryIcon(entry: HubEntry) {
  if (entry.category === 'tools') return Wrench;
  if (entry.category === 'links') return Link2;
  return entry.mediaKind === 'image' ? ImageIcon : Video;
}

const BTN = 'inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-xs font-medium transition-colors disabled:opacity-50';

export default function HubEntriesPanel({ category }: Props) {
  const [entries, setEntries] = useState<HubEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View>('ALL');
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const [form, setForm] = useState<HubEntryInput>(EMPTY);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmPurge, setConfirmPurge] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setEntries(await listHubEntries(category));
      setError(null);
    } catch {
      setError(at('Could not load the list.'));
    }
  }, [category]);

  useEffect(() => {
    setEntries(null);
    setEditing(null);
    setView('ALL');
    void load();
  }, [load]);

  const counts = useMemo(() => {
    const list = entries ?? [];
    return { ALL: list.filter((e) => e.stage !== 'TRASH').length, VERIFIED: list.filter((e) => e.stage === 'VERIFIED').length, PENDING: list.filter((e) => e.stage === 'PENDING').length, TRASH: list.filter((e) => e.stage === 'TRASH').length };
  }, [entries]);
  // "All" means everything that is alive; the trash is its own view.
  const shown = (entries ?? []).filter((e) => (view === 'ALL' ? e.stage !== 'TRASH' : e.stage === view));

  function startNew() {
    setForm(EMPTY);
    setEditing('new');
  }

  function startEdit(entry: HubEntry) {
    setForm({ title: entry.title, url: entry.url, description: entry.description, topics: entry.topics, mediaKind: entry.mediaKind ?? 'video', stage: entry.stage });
    setEditing(entry.id);
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const input: HubEntryInput = { ...form, mediaKind: category === 'media' ? form.mediaKind : undefined };
    try {
      if (editing === 'new') await createHubEntry(category, input);
      else if (editing) await updateHubEntry(editing, input);
      setEditing(null);
      await load();
    } catch (err) {
      setError(hubErrorMessage(err) ?? at('Could not save. Check the fields and try again.'));
    } finally {
      setSaving(false);
    }
  }

  async function act(entry: HubEntry, fn: () => Promise<unknown>, fallback: string) {
    setBusyId(entry.id);
    setError(null);
    try {
      await fn();
      await load();
    } catch (err) {
      setError(hubErrorMessage(err) ?? at(fallback));
    } finally {
      setBusyId(null);
      setConfirmPurge(null);
    }
  }

  const stageTo = (entry: HubEntry, stage: KnowledgeStage) => act(entry, () => setHubEntryStage(entry.id, stage), 'Could not save. Check the fields and try again.');

  const input = 'w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-violet-500 focus:outline-none';
  const VIEWS: { key: View; label: string }[] = [
    { key: 'ALL', label: 'All' },
    { key: 'VERIFIED', label: 'Verified' },
    { key: 'PENDING', label: 'Pending check' },
    { key: 'TRASH', label: 'Trash' },
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-2xl text-sm text-slate-600">{at(HINTS[category].intro)}</p>
        <button type="button" onClick={startNew} className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-3 py-2 text-sm font-semibold text-white hover:bg-violet-500">
          <Plus className="h-4 w-4" aria-hidden />
          {at('Add')}
        </button>
      </div>

      <div role="tablist" aria-label={at('Filter by status')} className="flex flex-wrap gap-1.5">
        {VIEWS.map(({ key, label }) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={view === key}
            data-testid={`hub-view-${key}`}
            onClick={() => setView(key)}
            className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${view === key ? (key === 'TRASH' ? 'border-slate-700 bg-slate-700 text-white' : 'border-violet-600 bg-violet-600 text-white') : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'}`}
          >
            {key === 'TRASH' && <Trash2 className="h-3 w-3" aria-hidden />}
            {at(label)} ({counts[key]})
          </button>
        ))}
      </div>
      {view === 'TRASH' && <p className="rounded-lg bg-slate-100 p-3 text-xs text-slate-600">{at('Aia does not use anything in the trash. Restore an entry, or delete it for good: only an admin can, and only from here.')}</p>}

      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}

      {editing && (
        <form onSubmit={save} className="space-y-3 rounded-xl border border-violet-200 bg-violet-50/40 p-4">
          <p className="text-sm font-bold text-slate-800">{editing === 'new' ? at('New entry') : at('Edit entry')}</p>
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-slate-700">{at('Name')}</span>
            <input className={input} value={form.title} maxLength={120} required onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-slate-700">{at('Address (a site path or an https link)')}</span>
            <input className={input} value={form.url} maxLength={500} required placeholder={HINTS[category].urlPlaceholder} onChange={(e) => setForm({ ...form, url: e.target.value })} />
          </label>
          {category === 'media' && (
            <fieldset className="text-sm">
              <legend className="mb-1 font-medium text-slate-700">{at('Media type')}</legend>
              <div className="flex gap-4">
                {(['video', 'image'] as MediaKind[]).map((kind) => (
                  <label key={kind} className="inline-flex items-center gap-1.5">
                    <input type="radio" name="mediaKind" checked={form.mediaKind === kind} onChange={() => setForm({ ...form, mediaKind: kind })} />
                    {kind === 'video' ? at('Video') : at('Photo')}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-slate-700">{at('What it is for')}</span>
            <textarea className={`${input} min-h-[96px]`} value={form.description} maxLength={2000} required onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-slate-700">{at('Fits courses and topics (comma separated)')}</span>
            <input className={input} value={form.topics ?? ''} maxLength={400} placeholder={at('graphic design, logo, Photoshop')} onChange={(e) => setForm({ ...form, topics: e.target.value })} />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-slate-700">{at('Status')}</span>
            <select className={input} value={form.stage ?? 'VERIFIED'} onChange={(e) => setForm({ ...form, stage: e.target.value as KnowledgeStage })}>
              <option value="VERIFIED">VERIFIED · {at('Verified')}</option>
              <option value="PENDING">PENDING · {at('Pending check')}</option>
              {editing !== 'new' && <option value="TRASH">TRASH · {at('In the trash')}</option>}
            </select>
          </label>
          <div className="flex gap-2">
            <button type="submit" disabled={saving} className="rounded-lg bg-violet-600 px-4 py-2 text-sm font-semibold text-white hover:bg-violet-500 disabled:opacity-50">
              {saving ? at('Saving…') : at('Save')}
            </button>
            <button type="button" onClick={() => setEditing(null)} className="rounded-lg px-4 py-2 text-sm text-slate-600 hover:bg-slate-100">{at('Cancel')}</button>
          </div>
        </form>
      )}

      {entries === null ? (
        <p className="text-sm text-slate-500">{at('Loading…')}</p>
      ) : shown.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">{view === 'TRASH' ? at('The trash is empty.') : at('Nothing here yet.')}</p>
      ) : (
        <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
          {shown.map((entry) => {
            const Icon = entryIcon(entry);
            const busy = busyId === entry.id;
            return (
              <li key={entry.id} data-testid="hub-entry" data-stage={entry.stage} className={`flex flex-wrap items-start gap-3 p-4 ${entry.stage === 'TRASH' ? 'bg-slate-50' : ''}`}>
                <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-violet-100 text-violet-700">
                  <Icon className="h-4 w-4" aria-hidden />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-semibold text-slate-900">{entry.title}</p>
                    <StageBadge stage={entry.stage} />
                  </div>
                  <a href={entry.url} target="_blank" rel="noopener noreferrer" className="inline-flex max-w-full items-center gap-1 break-all text-xs text-violet-700 hover:underline">
                    {entry.url}
                    <ExternalLink className="h-3 w-3 shrink-0" aria-hidden />
                  </a>
                  <p className="mt-1 line-clamp-3 whitespace-pre-wrap text-sm text-slate-600">{entry.description}</p>
                  {entry.topics && <p className="mt-1 text-xs text-slate-500"><span className="font-semibold">{at('Topics')}:</span> {entry.topics}</p>}

                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    {entry.stage === 'TRASH' ? (
                      <>
                        <button type="button" disabled={busy} onClick={() => void stageTo(entry, 'PENDING')} className={`${BTN} border-slate-200 text-slate-700 hover:bg-white`}>
                          <ArchiveRestore className="h-3.5 w-3.5" aria-hidden />
                          {at('Restore to pending')}
                        </button>
                        <button type="button" disabled={busy} onClick={() => void stageTo(entry, 'VERIFIED')} className={`${BTN} border-green-200 text-green-700 hover:bg-green-50`}>
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
                          {at('Restore as verified')}
                        </button>
                        {confirmPurge === entry.id ? (
                          <span className="inline-flex items-center gap-1.5 text-xs">
                            <span className="text-red-700">{at('Delete for good? This cannot be undone.')}</span>
                            <button type="button" disabled={busy} data-testid="hub-purge-confirm" onClick={() => void act(entry, () => deleteHubEntry(entry.id), 'Could not delete.')} className={`${BTN} border-red-300 bg-red-600 text-white hover:bg-red-700`}>
                              {at('Yes, delete for good')}
                            </button>
                            <button type="button" onClick={() => setConfirmPurge(null)} className={`${BTN} border-slate-200 text-slate-600 hover:bg-white`}>{at('No')}</button>
                          </span>
                        ) : (
                          <button type="button" disabled={busy} data-testid="hub-purge" onClick={() => setConfirmPurge(entry.id)} className={`${BTN} border-red-200 text-red-600 hover:bg-red-50`}>
                            <Trash2 className="h-3.5 w-3.5" aria-hidden />
                            {at('Delete for good')}
                          </button>
                        )}
                      </>
                    ) : (
                      <>
                        {entry.stage === 'PENDING' ? (
                          <button type="button" disabled={busy} onClick={() => void stageTo(entry, 'VERIFIED')} className={`${BTN} border-green-300 bg-green-600 text-white hover:bg-green-700`}>
                            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
                            {at('Verify')}
                          </button>
                        ) : (
                          <button type="button" disabled={busy} onClick={() => void stageTo(entry, 'PENDING')} className={`${BTN} border-amber-200 text-amber-800 hover:bg-amber-50`}>
                            <Clock3 className="h-3.5 w-3.5" aria-hidden />
                            {at('Back to pending')}
                          </button>
                        )}
                        <button type="button" disabled={busy} onClick={() => startEdit(entry)} className={`${BTN} border-slate-200 text-slate-700 hover:bg-slate-50`}>
                          <Pencil className="h-3.5 w-3.5" aria-hidden />
                          {at('Edit')}
                        </button>
                        <label className="inline-flex items-center gap-1 text-xs text-slate-600">
                          {at('Folder')}
                          <select
                            value={category}
                            disabled={busy}
                            aria-label={at('Move to another folder')}
                            onChange={(e) => void act(entry, () => moveHubEntry(entry.id, e.target.value as HubCategory), 'Could not save. Check the fields and try again.')}
                            className="rounded-md border border-slate-300 px-1.5 py-1 text-xs focus:border-violet-500 focus:outline-none"
                          >
                            {(Object.keys(CATEGORY_LABEL) as HubCategory[]).map((c) => <option key={c} value={c}>{at(CATEGORY_LABEL[c])}</option>)}
                          </select>
                        </label>
                        <button type="button" disabled={busy} data-testid="hub-trash" onClick={() => void stageTo(entry, 'TRASH')} className={`${BTN} border-slate-200 text-slate-600 hover:bg-slate-100`}>
                          <Trash2 className="h-3.5 w-3.5" aria-hidden />
                          {at('Move to trash')}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
