// One tab of the Aia knowledge centre (/admin/aia/knowledge): the tools, links or media Aia knows about.
// List + add / edit form + switch on/off + delete. Data: services/adminAiaHubService.ts (Backend routes/admin/adminAiaHub.ts).
// An entry that is ON is published to the knowledge base, so Aia finds it when it builds a course or answers a learner.
import { FormEvent, useCallback, useEffect, useState } from 'react';
import { ExternalLink, Image as ImageIcon, Pencil, Plus, Trash2, Video, Wrench, Link2 } from 'lucide-react';
import { at } from '../../../i18n/admin';
import {
  HubCategory, HubEntry, HubEntryInput, MediaKind, createHubEntry, deleteHubEntry, hubErrorMessage, listHubEntries, setHubEntryEnabled, updateHubEntry,
} from '../../../services/adminAiaHubService';

interface Props {
  category: HubCategory;
}

const EMPTY: HubEntryInput = { title: '', url: '', description: '', topics: '', mediaKind: 'video' };

const HINTS: Record<HubCategory, { intro: string; urlPlaceholder: string }> = {
  tools: { intro: 'Platform workspaces Aia offers learners instead of an external program: name, address, what it is for and which topics it fits.', urlPlaceholder: '/dashboard/tools/design-studio?mode=vector&tour=1' },
  links: { intro: 'Learning and work links Aia may point learners to.', urlPlaceholder: 'https://… or /courses/…' },
  media: { intro: 'Videos and photos attached to Aia: tutorials, examples, illustrations.', urlPlaceholder: 'https://… (video or image address)' },
};

function entryIcon(entry: HubEntry) {
  if (entry.category === 'tools') return Wrench;
  if (entry.category === 'links') return Link2;
  return entry.mediaKind === 'image' ? ImageIcon : Video;
}

export default function HubEntriesPanel({ category }: Props) {
  const [entries, setEntries] = useState<HubEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const [form, setForm] = useState<HubEntryInput>(EMPTY);
  const [saving, setSaving] = useState(false);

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
    void load();
  }, [load]);

  function startNew() {
    setForm(EMPTY);
    setEditing('new');
  }

  function startEdit(entry: HubEntry) {
    setForm({ title: entry.title, url: entry.url, description: entry.description, topics: entry.topics, mediaKind: entry.mediaKind ?? 'video' });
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

  async function toggle(entry: HubEntry) {
    setError(null);
    try {
      await setHubEntryEnabled(entry.id, !entry.enabled);
      await load();
    } catch (err) {
      setError(hubErrorMessage(err) ?? at('Could not save. Check the fields and try again.'));
    }
  }

  async function remove(entry: HubEntry) {
    if (!window.confirm(`${at('Delete this entry? Aia will no longer know about it.')}\n\n${entry.title}`)) return;
    setError(null);
    try {
      await deleteHubEntry(entry.id);
      await load();
    } catch (err) {
      setError(hubErrorMessage(err) ?? at('Could not delete.'));
    }
  }

  const input = 'w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-violet-500 focus:outline-none';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-2xl text-sm text-slate-600">{at(HINTS[category].intro)}</p>
        <button type="button" onClick={startNew} className="inline-flex items-center gap-1.5 rounded-lg bg-violet-600 px-3 py-2 text-sm font-semibold text-white hover:bg-violet-500">
          <Plus className="h-4 w-4" aria-hidden />
          {at('Add')}
        </button>
      </div>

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
      ) : entries.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">{at('Nothing here yet.')}</p>
      ) : (
        <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
          {entries.map((entry) => {
            const Icon = entryIcon(entry);
            return (
              <li key={entry.id} className={`flex flex-wrap items-start gap-3 p-4 ${entry.enabled ? '' : 'opacity-60'}`}>
                <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-violet-100 text-violet-700">
                  <Icon className="h-4 w-4" aria-hidden />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-slate-900">{entry.title}</p>
                  <a href={entry.url} target="_blank" rel="noopener noreferrer" className="inline-flex max-w-full items-center gap-1 break-all text-xs text-violet-700 hover:underline">
                    {entry.url}
                    <ExternalLink className="h-3 w-3 shrink-0" aria-hidden />
                  </a>
                  <p className="mt-1 line-clamp-3 whitespace-pre-wrap text-sm text-slate-600">{entry.description}</p>
                  {entry.topics && <p className="mt-1 text-xs text-slate-500"><span className="font-semibold">{at('Topics')}:</span> {entry.topics}</p>}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-slate-600" title={at('On: Aia uses it. Off: kept, but Aia does not see it.')}>
                    <input type="checkbox" checked={entry.enabled} onChange={() => void toggle(entry)} />
                    {entry.enabled ? at('On') : at('Off')}
                  </label>
                  <button type="button" onClick={() => startEdit(entry)} aria-label={at('Edit')} title={at('Edit')} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-800">
                    <Pencil className="h-4 w-4" aria-hidden />
                  </button>
                  <button type="button" onClick={() => void remove(entry)} aria-label={at('Delete')} title={at('Delete')} className="rounded-lg p-2 text-slate-500 hover:bg-red-50 hover:text-red-600">
                    <Trash2 className="h-4 w-4" aria-hidden />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
