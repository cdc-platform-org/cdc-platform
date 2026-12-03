/**
 * /admin/office-tutor, top half: the on/off switch with limits and models (StatusCard) and the
 * knowledge base with sources, last update and "Update now" (KnowledgeCard).
 * Data comes from GET /admin/office-tutor/status; the page owns loading and passes it down.
 */
import { useState } from 'react';
import { BookOpen, CircleAlert, CircleCheck, ExternalLink, Power, RefreshCw } from 'lucide-react';
import { at, atf } from '../../../i18n/admin';
import { KnowledgeDoc, OfficeTutorStatus, startIngest, updateSettings } from '../../../services/officeTutorAdminService';

export const CARD = 'bg-white rounded-xl border border-gray-200 p-5';
export const INPUT = 'w-full rounded-lg border border-gray-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500';
const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : '—');

export function StatusCard({ status, onChanged }: { status: OfficeTutorStatus; onChanged: () => void }) {
  const [limit, setLimit] = useState(String(status.settings.dailyFreeLimit));
  const [cap, setCap] = useState(String(status.settings.mainDailyCap));
  const [kaModel, setKaModel] = useState(status.settings.kaModel);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async (patch: Parameters<typeof updateSettings>[0]) => {
    setBusy(true);
    setError(null);
    try {
      await updateSettings(patch);
      onChanged();
    } catch {
      setError(at('Saving failed.'));
    } finally {
      setBusy(false);
    }
  };

  const toggle = () => {
    const next = !status.settings.enabled;
    // Turning it on starts paid AI answers for every signed-in extension user: ask first.
    if (next && !window.confirm(at('Turn the help chat on? Signed-in extension users will get AI answers (paid Azure calls, within the daily limits).'))) return;
    void save({ enabled: next });
  };

  return (
    <section className={CARD}>
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-gray-900">{at('Help chat')}</h2>
          <p className="mt-1 text-sm text-gray-500">{at('Answers only when the server switch AND this switch are both on.')}</p>
        </div>
        <button
          type="button"
          onClick={toggle}
          disabled={busy}
          aria-pressed={status.settings.enabled}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium ${status.settings.enabled ? 'bg-emerald-600 text-white hover:bg-emerald-700' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'} disabled:opacity-50`}
        >
          <Power className="h-4 w-4" aria-hidden />
          {status.settings.enabled ? at('On') : at('Off')}
        </button>
      </div>

      <ul className="mt-4 space-y-1.5 text-sm">
        <li className="flex items-center gap-2">
          {status.envEnabled ? <CircleCheck className="h-4 w-4 text-emerald-600" aria-hidden /> : <CircleAlert className="h-4 w-4 text-amber-500" aria-hidden />}
          {status.envEnabled ? at('Server switch OFFICE_TUTOR_CHAT_ENABLED is on.') : at('Server switch OFFICE_TUTOR_CHAT_ENABLED is off — the chat stays closed whatever this page says.')}
        </li>
        <li className="flex items-center gap-2">
          {status.live ? <CircleCheck className="h-4 w-4 text-emerald-600" aria-hidden /> : <CircleAlert className="h-4 w-4 text-gray-400" aria-hidden />}
          {status.live ? at('Live: learners get answers.') : at('Not live: the extension uses its built-in offline answers.')}
        </li>
      </ul>

      {error && <p className="mt-3 text-sm text-red-600">{error}</p>}

      <div className="mt-5 grid gap-4 sm:grid-cols-3">
        <label className="block text-sm">
          <span className="mb-1.5 block font-medium text-gray-700">{at('Free AI answers per learner per day')}</span>
          <input className={INPUT} type="number" min={0} max={500} value={limit} onChange={(e) => setLimit(e.target.value)} onBlur={() => Number(limit) !== status.settings.dailyFreeLimit && void save({ dailyFreeLimit: Number(limit) })} />
        </label>
        <label className="block text-sm">
          <span className="mb-1.5 block font-medium text-gray-700">{at('Model for Georgian answers')}</span>
          <select
            className={INPUT}
            value={kaModel}
            onChange={(e) => {
              const v = e.target.value as 'main' | 'mini';
              setKaModel(v);
              void save({ kaModel: v });
            }}
          >
            <option value="main">{at('Main (better Georgian)')}</option>
            <option value="mini">{at('Mini (cheaper)')}</option>
          </select>
        </label>
        <label className="block text-sm">
          <span className="mb-1.5 block font-medium text-gray-700">{at('Main-model answers per day (all users)')}</span>
          <input className={INPUT} type="number" min={0} max={5000} value={cap} onChange={(e) => setCap(e.target.value)} onBlur={() => Number(cap) !== status.settings.mainDailyCap && void save({ mainDailyCap: Number(cap) })} />
        </label>
      </div>
      <p className="mt-3 text-xs text-gray-500">
        {atf('Models: mini = {0}, main = {1}. Hard formula questions and Georgian answers use main until the daily cap, then mini.', status.models.mini, status.models.main ?? at('not configured'))}
        {status.settings.updatedByEmail ? ` ${atf('Last change: {0}, {1}.', status.settings.updatedByEmail, fmt(status.settings.updatedAt))}` : ''}
      </p>
    </section>
  );
}

export function KnowledgeCard({ status, docs, onChanged }: { status: OfficeTutorStatus; docs: KnowledgeDoc[]; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [showDocs, setShowDocs] = useState(false);
  const last = status.runs[0];
  const running = last?.status === 'running';

  const update = async () => {
    setBusy(true);
    setMessage(null);
    try {
      await startIngest();
      setMessage(at('Update started. It takes a minute or two; this card refreshes by itself.'));
      onChanged();
    } catch (err) {
      const code = (err as { response?: { status?: number } }).response?.status;
      setMessage(code === 409 ? at('An update is already running.') : code === 429 ? at('Please wait before the next update.') : at('Could not start the update.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={CARD}>
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="flex items-center gap-2 text-base font-semibold text-gray-900">
            <BookOpen className="h-4 w-4 text-indigo-600" aria-hidden />
            {at('Knowledge base')}
          </h2>
          <p className="mt-1 text-sm text-gray-500">{at('Official Microsoft documentation under the CC BY 4.0 licence: one page per Excel function. Answers cite these pages. Refreshed monthly; unchanged pages are skipped.')}</p>
        </div>
        <button type="button" onClick={update} disabled={busy || running} className="inline-flex shrink-0 items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50">
          <RefreshCw className={`h-4 w-4 ${running ? 'animate-spin' : ''}`} aria-hidden />
          {running ? at('Updating…') : at('Update now')}
        </button>
      </div>
      {message && <p className="mt-3 text-sm text-gray-700">{message}</p>}

      <dl className="mt-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
        <div><dt className="text-gray-500">{at('Pages')}</dt><dd className="text-lg font-semibold text-gray-900">{status.knowledge.docs}</dd></div>
        <div><dt className="text-gray-500">{at('Chunks')}</dt><dd className="text-lg font-semibold text-gray-900">{status.knowledge.chunks}</dd></div>
        <div><dt className="text-gray-500">{at('With vectors')}</dt><dd className="text-lg font-semibold text-gray-900">{status.knowledge.embedded}</dd></div>
        <div><dt className="text-gray-500">{at('Last update')}</dt><dd className="font-medium text-gray-900">{last ? fmt(last.finishedAt ?? last.startedAt) : '—'}</dd></div>
      </dl>
      {!status.embeddingsConfigured && (
        <p className="mt-3 flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
          <CircleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
          {at('No embedding deployment is set (AZURE_OPENAI_EMBEDDING_DEPLOYMENT): search uses keywords only. It still works; vectors make it smarter.')}
        </p>
      )}
      {last && (
        <p className="mt-3 text-xs text-gray-500">
          {atf('Last run ({0}): {1} — {2} pages seen, {3} changed, {4} vectors.', last.trigger, last.status, last.docsSeen, last.docsChanged, last.chunksEmbedded)}
          {last.error ? ` ${last.error}` : ''}
        </p>
      )}

      <button type="button" onClick={() => setShowDocs((v) => !v)} className="mt-4 text-sm font-medium text-indigo-600 hover:underline">
        {showDocs ? at('Hide sources') : atf('Show sources ({0})', docs.length)}
      </button>
      {showDocs && (
        <ul className="mt-2 max-h-72 divide-y divide-gray-100 overflow-y-auto rounded-lg border border-gray-100 text-sm">
          {docs.map((d) => (
            <li key={d.id} className="flex items-center justify-between gap-3 px-3 py-1.5">
              <a href={d.sourceUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-gray-800 hover:text-indigo-700">
                {d.title}
                <ExternalLink className="h-3 w-3" aria-hidden />
              </a>
              <span className="text-xs text-gray-400">{atf('{0} chunks', d.chunkCount)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
