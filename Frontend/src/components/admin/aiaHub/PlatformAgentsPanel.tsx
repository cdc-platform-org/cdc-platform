// The platform's own AI agents (homepage assistant personas) of the Aia knowledge centre (/admin/aia/knowledge, "AI agents" tab):
// switch on/off, edit the persona (system prompt), pick the knowledge documents each agent may use, set the homepage default.
// Moved here unchanged from the old /admin/bot-knowledge page (now a redirect). API: services/adminAiAgentsService.ts.
import { useState, useEffect, useCallback, FormEvent } from 'react';
import { Trash2, Bot, Star } from 'lucide-react';
import { useAuth } from '../../../context/AuthContext';
import { getKnowledgeSources, KnowledgeSource } from '../../../services/adminKnowledgeService';
import {
  getPlatformAgents,
  createPlatformAgent,
  updatePlatformAgent,
  setDefaultPlatformAgent,
  unsetDefaultPlatformAgent,
  setPlatformAgentKnowledgeSources,
  deletePlatformAgent,
  PlatformAgent,
} from '../../../services/adminAiAgentsService';
import { at, atf } from '../../../i18n/admin';

function AgentCard({
  agent,
  knowledgeSources,
  isSuperAdmin,
  onToggleActive,
  onSetDefault,
  onUnsetDefault,
  onSaveSystemPrompt,
  onSaveKnowledgeSources,
  onDelete,
}: {
  agent: PlatformAgent;
  knowledgeSources: KnowledgeSource[];
  isSuperAdmin: boolean;
  onToggleActive: (agent: PlatformAgent) => Promise<void>;
  onSetDefault: (agent: PlatformAgent) => Promise<void>;
  onUnsetDefault: (agent: PlatformAgent) => Promise<void>;
  onSaveSystemPrompt: (agent: PlatformAgent, systemPrompt: string) => Promise<void>;
  onSaveKnowledgeSources: (agent: PlatformAgent, sourceFilenames: string[]) => Promise<void>;
  onDelete: (agent: PlatformAgent) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [promptDraft, setPromptDraft] = useState(agent.systemPrompt);
  const [promptDirty, setPromptDirty] = useState(false);
  const [selectedSources, setSelectedSources] = useState<string[]>(agent.knowledgeSourceFilenames);
  const sourcesDirty = JSON.stringify([...selectedSources].sort()) !== JSON.stringify([...agent.knowledgeSourceFilenames].sort());

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };

  const toggleSource = (filename: string) => {
    setSelectedSources((prev) => (prev.includes(filename) ? prev.filter((f) => f !== filename) : [...prev, filename]));
  };

  return (
    <div className={`rounded-xl border p-5 ${agent.isDefault ? 'border-amber-300 bg-amber-50/40' : 'border-gray-200 bg-white'}`}>
      <div className="flex items-start justify-between gap-3 mb-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <Bot className="w-4 h-4 text-indigo-500 shrink-0" />
            <p className="text-sm font-semibold text-gray-900">{agent.name}</p>
            {agent.nameEn && <span className="text-xs text-gray-400">/ {agent.nameEn}</span>}
            {agent.isDefault && (
              <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-300">
                <Star className="w-3 h-3" /> {at("Homepage Default")}
              </span>
            )}
            <span
              className={`text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full border ${
                agent.isActive ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-gray-100 text-gray-500 border-gray-200'
              }`}
            >
              {agent.isActive ? at("Active") : at("Inactive")}
            </span>
          </div>
          <p className="text-xs text-gray-400 mt-0.5">/{agent.slug}</p>
        </div>
        <div className="flex items-center gap-2 shrink-0 flex-wrap justify-end">
          <button
            type="button"
            disabled={busy}
            onClick={() => run(() => onToggleActive(agent))}
            className="text-xs font-medium text-gray-600 hover:text-gray-800 bg-gray-100 hover:bg-gray-200 px-2.5 py-1 rounded-lg disabled:opacity-50"
          >
            {agent.isActive ? at("Deactivate") : at("Activate")}
          </button>
          {isSuperAdmin && !agent.isDefault && (
            <button
              type="button"
              disabled={busy || !agent.isActive}
              title={!agent.isActive ? at("Activate this agent first") : undefined}
              onClick={() => run(() => onSetDefault(agent))}
              className="text-xs font-medium text-amber-700 hover:text-amber-800 bg-amber-50 hover:bg-amber-100 px-2.5 py-1 rounded-lg disabled:opacity-50"
            >
              {at("Set as Homepage Default")}
            </button>
          )}
          {isSuperAdmin && agent.isDefault && (
            <button
              type="button"
              disabled={busy}
              onClick={() => run(() => onUnsetDefault(agent))}
              className="text-xs font-medium text-amber-700 hover:text-amber-800 bg-amber-50 hover:bg-amber-100 px-2.5 py-1 rounded-lg disabled:opacity-50"
            >
              {at("Unset Default")}
            </button>
          )}
          {isSuperAdmin && (
            <button
              type="button"
              disabled={busy || agent.isDefault}
              title={agent.isDefault ? at("Unset as homepage default before deleting") : undefined}
              onClick={() => run(() => onDelete(agent))}
              className="text-red-500 hover:text-red-600 bg-transparent border-none cursor-pointer p-1 disabled:opacity-30"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      <label className="block text-xs font-medium text-gray-700 mb-1">{at("System Prompt")}</label>
      <textarea
        value={promptDraft}
        onChange={(e) => {
          setPromptDraft(e.target.value);
          setPromptDirty(true);
        }}
        rows={3}
        className="w-full rounded-lg border border-gray-300 px-3 py-2 text-sm mb-2"
      />
      {promptDirty && (
        <button
          type="button"
          disabled={busy || !promptDraft.trim()}
          onClick={() =>
            run(async () => {
              await onSaveSystemPrompt(agent, promptDraft.trim());
              setPromptDirty(false);
            })
          }
          className="text-xs font-medium text-indigo-600 hover:text-indigo-800 bg-indigo-50 hover:bg-indigo-100 px-2.5 py-1 rounded-lg disabled:opacity-50 mb-3"
        >
          {at("Save Prompt")}
        </button>
      )}

      <label className="block text-xs font-medium text-gray-700 mt-2 mb-1.5">{at("Assigned Knowledge Base Documents")}</label>
      {knowledgeSources.length === 0 ? (
        <p className="text-xs text-gray-400">{at("No knowledge base documents uploaded yet — see the Knowledge Base tab.")}</p>
      ) : (
        <div className="flex flex-wrap gap-1.5 mb-2">
          {knowledgeSources.map((source) => (
            <button
              key={source.sourceFilename}
              type="button"
              onClick={() => toggleSource(source.sourceFilename)}
              className={`text-xs font-medium px-2.5 py-1 rounded-full border transition-colors ${
                selectedSources.includes(source.sourceFilename)
                  ? 'bg-indigo-600 border-indigo-600 text-white'
                  : 'bg-white border-gray-300 text-gray-600 hover:bg-gray-50'
              }`}
            >
              {source.sourceFilename}
            </button>
          ))}
        </div>
      )}
      <p className="text-[11px] text-gray-400 mb-2">
        {selectedSources.length === 0 ? at("None assigned — uses the full knowledge base.") : atf("{0} document(s) assigned.", selectedSources.length)}
      </p>
      {sourcesDirty && (
        <button
          type="button"
          disabled={busy}
          onClick={() => run(() => onSaveKnowledgeSources(agent, selectedSources))}
          className="text-xs font-medium text-indigo-600 hover:text-indigo-800 bg-indigo-50 hover:bg-indigo-100 px-2.5 py-1 rounded-lg disabled:opacity-50"
        >
          {at("Save Knowledge Sources")}
        </button>
      )}
    </div>
  );
}

export default function PlatformAgentsPanel() {
  const { user: viewer } = useAuth();
  const isSuperAdmin = viewer?.adminRole === 'SUPER_ADMIN';
  const [agents, setAgents] = useState<PlatformAgent[]>([]);
  const [knowledgeSources, setKnowledgeSources] = useState<KnowledgeSource[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [form, setForm] = useState({ name: '', nameEn: '', slug: '', systemPrompt: '' });
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [agentsData, sourcesData] = await Promise.all([getPlatformAgents(), getKnowledgeSources()]);
      setAgents(agentsData);
      setKnowledgeSources(sourcesData);
    } catch {
      setError('AI აგენტების ჩატვირთვა ვერ მოხერხდა.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const replaceAgent = (updated: PlatformAgent) => {
    setAgents((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
  };

  const runAction = async (fn: () => Promise<PlatformAgent>) => {
    setError(null);
    try {
      replaceAgent(await fn());
    } catch (err: any) {
      setError(err?.response?.data?.message ?? 'მოქმედება ვერ შესრულდა.');
    }
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    setCreating(true);
    try {
      const agent = await createPlatformAgent({
        name: form.name.trim(),
        nameEn: form.nameEn.trim() || undefined,
        slug: form.slug.trim(),
        systemPrompt: form.systemPrompt.trim(),
      });
      setAgents((prev) => [...prev, agent]);
      setForm({ name: '', nameEn: '', slug: '', systemPrompt: '' });
    } catch (err: any) {
      setCreateError(err?.response?.data?.message ?? 'აგენტის შექმნა ვერ მოხერხდა.');
    } finally {
      setCreating(false);
    }
  };

  const handleDelete = async (agent: PlatformAgent) => {
    if (!window.confirm(`წაიშალოს "${agent.name}"?`)) return;
    setError(null);
    try {
      await deletePlatformAgent(agent.id);
      setAgents((prev) => prev.filter((a) => a.id !== agent.id));
    } catch (err: any) {
      setError(err?.response?.data?.message ?? 'წაშლა ვერ მოხერხდა.');
    }
  };

  return (
    <div className="max-w-4xl">
      <div className="mb-8">
        <h2 className="text-xl font-semibold text-gray-900">AI აგენტები</h2>
        <p className="text-sm text-gray-500 mt-1">
          მართეთ CDC-ის საკუთარი AI ასისტენტები — გადართეთ სტატუსი, დაარედაქტირეთ პერსონა (system prompt) და მიანიჭეთ
          კონკრეტული ცოდნის ბაზის დოკუმენტები თითოეულს. ერთი აგენტი შეიძლება იყოს მთავარი გვერდის ასისტენტის
          &quot;Homepage Default&quot; — მისი პერსონა და ცოდნის ბაზა ცვლის დღევანდელ ავტომატურ პასუხს.
        </p>
      </div>

      <div className="bg-white border border-gray-200 rounded-xl p-5 mb-6">
        <h2 className="font-semibold text-sm text-gray-900 mb-3">ახალი აგენტის დამატება</h2>
        {createError && (
          <div className="mb-3 rounded-lg bg-red-50 border border-red-200 px-3 py-2 text-sm text-red-700">{createError}</div>
        )}
        <form onSubmit={handleCreate} className="grid gap-3 sm:grid-cols-2">
          <input
            required
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            placeholder="სახელი (ka) — e.g. კარიერული მრჩეველი"
            className="rounded-lg border border-gray-300 px-3 py-2 text-sm"
          />
          <input
            value={form.nameEn}
            onChange={(e) => setForm({ ...form, nameEn: e.target.value })}
            placeholder={at("Name (en, optional)")}
            className="rounded-lg border border-gray-300 px-3 py-2 text-sm"
          />
          <input
            required
            value={form.slug}
            onChange={(e) => setForm({ ...form, slug: e.target.value.toLowerCase() })}
            placeholder={at("slug — e.g. career-advisor")}
            pattern="[a-z0-9-]+"
            className="rounded-lg border border-gray-300 px-3 py-2 text-sm"
          />
          <div />
          <textarea
            required
            value={form.systemPrompt}
            onChange={(e) => setForm({ ...form, systemPrompt: e.target.value })}
            placeholder={at("System prompt — defines this agent's persona/scope")}
            rows={3}
            className="sm:col-span-2 rounded-lg border border-gray-300 px-3 py-2 text-sm"
          />
          <button
            type="submit"
            disabled={creating}
            className="sm:col-span-2 justify-self-start rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
          >
            {creating ? 'იქმნება…' : 'აგენტის დამატება'}
          </button>
        </form>
      </div>

      {error && <div className="mb-4 rounded-lg bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700">{error}</div>}

      {loading ? (
        <p className="text-sm text-gray-400">იტვირთება…</p>
      ) : agents.length === 0 ? (
        <p className="text-xs text-gray-400">ჯერ არცერთი აგენტი არ არის დამატებული.</p>
      ) : (
        <div className="space-y-4">
          {agents.map((agent) => (
            <AgentCard
              key={agent.id}
              agent={agent}
              knowledgeSources={knowledgeSources}
              isSuperAdmin={isSuperAdmin}
              onToggleActive={(a) => runAction(() => updatePlatformAgent(a.id, { isActive: !a.isActive }))}
              onSetDefault={(a) => runAction(() => setDefaultPlatformAgent(a.id))}
              onUnsetDefault={(a) => runAction(() => unsetDefaultPlatformAgent(a.id))}
              onSaveSystemPrompt={(a, systemPrompt) => runAction(() => updatePlatformAgent(a.id, { systemPrompt }))}
              onSaveKnowledgeSources={(a, sourceFilenames) => runAction(() => setPlatformAgentKnowledgeSources(a.id, sourceFilenames))}
              onDelete={handleDelete}
            />
          ))}
        </div>
      )}
    </div>
  );
}
