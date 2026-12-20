// State of stage 1 ("the script") of the agent recording panel on /admin/tutorials, for one storyboard: the saved script of each
// language (from the server) and the unsaved draft the admin is editing. A draft starts from "prepare" (the walkthrough's own text,
// or a model draft for a language without one), from manual entry, or from editing the saved script. Used by AgentRecordingPanel
// and AgentScriptStage; API: services/adminTutorialRecorderService.ts.
import { useCallback, useEffect, useState } from 'react';
import type { TutorialLanguage } from '../../../services/adminVideoTutorialService';
import { AgentStep, SavedAgentScript, ScriptOrigin, getScripts, prepareScript, saveScript } from '../../../services/adminTutorialRecorderService';

export interface ScriptDraftState { steps: AgentStep[]; origin?: ScriptOrigin; reference?: string[] }
export type ScriptStatus = 'none' | 'saved' | 'unsaved';
type ByLanguage<T> = Partial<Record<TutorialLanguage, T>>;

export function useAgentScripts(storyboard: string) {
  const [saved, setSaved] = useState<ByLanguage<SavedAgentScript>>({});
  const [drafts, setDrafts] = useState<ByLanguage<ScriptDraftState>>({});
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    setSaved({}); setDrafts({}); setLoadError(false);
    if (!storyboard) return undefined;
    // An answer for a storyboard the admin already switched away from is dropped.
    let live = true;
    setLoading(true);
    getScripts(storyboard)
      .then((list) => { if (live) setSaved(Object.fromEntries(list.map((s) => [s.language, s]))); })
      .catch(() => { if (live) setLoadError(true); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [storyboard]);

  const prepare = useCallback(async (language: TutorialLanguage, mode: 'default' | 'manual') => {
    const draft = await prepareScript({ storyboard, language, mode });
    setDrafts((d) => ({ ...d, [language]: { steps: draft.steps, origin: draft.origin, reference: draft.reference } }));
    return draft;
  }, [storyboard]);

  /** Any edit makes (or updates) the draft; the saved script stays as it was until "save". */
  const edit = useCallback((language: TutorialLanguage, steps: AgentStep[]) => {
    setDrafts((d) => ({ ...d, [language]: { ...d[language], steps } }));
  }, []);

  const discard = useCallback((language: TutorialLanguage) => {
    setDrafts((d) => { const next = { ...d }; delete next[language]; return next; });
  }, []);

  const save = useCallback(async (language: TutorialLanguage, steps: AgentStep[]) => {
    const script = await saveScript({ storyboard, language, steps });
    setSaved((s) => ({ ...s, [language]: script }));
    setDrafts((d) => { const next = { ...d }; delete next[language]; return next; });
    return script;
  }, [storyboard]);

  const current = (language: TutorialLanguage): AgentStep[] | null => drafts[language]?.steps ?? saved[language]?.steps ?? null;
  const status = (language: TutorialLanguage): ScriptStatus => (drafts[language] ? 'unsaved' : saved[language] ? 'saved' : 'none');

  return { saved, drafts, loading, loadError, prepare, edit, discard, save, current, status };
}

export type AgentScripts = ReturnType<typeof useAgentScripts>;
