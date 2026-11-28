// ============================================================
// The saved personal plan of the Aia stage page, next to the conversation state of useAiaDemo.ts:
//   - after a turn that leaves a complete plan (modules + free days + minutes) it is created on the
//     server, later turns update it and append the new conversation lines (one request at a time, in
//     order, through a queue - two saves can never overtake each other);
//   - every write names the plan this page shows. If another window archived or replaced it, the server
//     answers 404 and the page reloads the real plan (it never overwrites the newer one); if a plan exists
//     that this page did not know about, saving asks "replace it?" instead of silently archiving it;
//   - ticking a module is optimistic and then replaced by the server's answer (the server owns the
//     progress percentage); pause / resume go through the same queue;
//   - starting over (new demo, new diagnostic, another teaching language, the design demo) first asks for a
//     confirmation when a plan exists - or is just being created - then archives it, in the same queue.
// A failing save never ends the demo: the page keeps working and shows one quiet notice.
// ============================================================
import { useRef, useState } from 'react';
import type { DemoCanvas, DemoLanguage, DemoLine, DemoModule } from '../../services/aiaDemoService';
import { PlanInfo, SavedPlanView, appendLines, archivePlan, createPlan, getCurrentPlan, getModuleMessages, pausePlan, planErrorCode, resumePlan, setModuleCompleted, syncPlan } from '../../services/aiaPlanService';
import { planInfoFor, withModuleCompleted } from './planProgress';

/** What the student asked for that would replace the saved plan; it waits for a confirmation. */
export type PendingAction = { kind: 'language'; language: DemoLanguage } | { kind: 'reset' } | { kind: 'diagnostic' } | { kind: 'design' } | { kind: 'replace' };

interface Host {
  getCanvas: () => DemoCanvas;
  setCanvas: (canvas: DemoCanvas) => void;
  getLines: () => DemoLine[];
  getLanguage: () => DemoLanguage;
  /** Shows a plan loaded from the server (canvas, conversation, teaching language) instead of what the page had. */
  showSaved: (view: SavedPlanView) => void;
  /** One quiet "could not save" notice. */
  notifyFailure: () => void;
  /** One quiet "this plan changed in another window, reloaded" notice. */
  notifyChanged: () => void;
}

const same = (a: string, b: string) => a.replace(/\s+/g, ' ').trim().toLowerCase() === b.replace(/\s+/g, ' ').trim().toLowerCase();
const complete = (canvas: DemoCanvas) => canvas.modules.length > 0 && Boolean(canvas.profile?.daysPerWeek) && Boolean(canvas.profile?.minutesPerSession);
// The plan this page believed in is gone or different on the server (another window), or a save raced another save.
const STALE = new Set(['NOT_FOUND', 'LANGUAGE_CHANGED', 'CONCURRENT_SAVE']);

export function useAiaPlan(host: Host) {
  const [plan, setPlanState] = useState<PlanInfo | null>(null);
  const [pending, setPending] = useState<PendingAction | null>(null);
  const [archiving, setArchiving] = useState(false);
  const planRef = useRef<PlanInfo | null>(null);
  const hostRef = useRef(host);
  hostRef.current = host;
  const queue = useRef<Promise<void>>(Promise.resolve());
  /** Bumped whenever the plan is left behind (new demo, language change, archive): late answers are dropped. */
  const session = useRef(0);
  /** The session in which the first save is queued or running (-1: none) - such a plan counts as "there is a plan". */
  const creating = useRef(-1);
  /** How many conversation lines the server already has. */
  const savedLines = useRef(0);

  const setPlan = (next: PlanInfo | null) => {
    planRef.current = next;
    setPlanState(next);
  };
  const enqueue = (job: () => Promise<void>) => {
    queue.current = queue.current.then(job).catch(() => undefined);
    return queue.current;
  };
  const infoOf = (view: SavedPlanView): PlanInfo => ({ id: view.plan.id, status: view.plan.status, progressPercent: view.plan.progressPercent });

  /** Takes the server's plan: the info, and the real module ids + statuses when the modules are the ones we show. */
  const adopt = (view: SavedPlanView) => {
    setPlan(infoOf(view));
    const local = hostRef.current.getCanvas();
    const saved = view.canvas.modules;
    if (local.modules.length === saved.length && local.modules.every((m, i) => same(m.title, saved[i].title))) {
      hostRef.current.setCanvas({ ...local, modules: local.modules.map((m, i) => ({ ...m, id: saved[i].id, status: saved[i].status })) });
    }
  };

  const restore = (view: SavedPlanView) => {
    savedLines.current = view.messages.length;
    setPlan(infoOf(view));
  };

  /** Leaves the plan behind without touching the server (the caller archived it, or there was none). */
  const forget = () => {
    session.current += 1;
    savedLines.current = 0;
    setPlan(null);
    setPending(null);
  };

  /** Another window changed or replaced the plan: show what the server really holds (and tell the student, quietly). */
  const recover = async (mine: number) => {
    try {
      const view = await getCurrentPlan();
      if (mine !== session.current) return;
      if (view) {
        hostRef.current.showSaved(view);
        restore(view);
        hostRef.current.notifyChanged();
      } else {
        // Nothing is saved any more: keep what is on screen, the next complete turn saves it again.
        savedLines.current = 0;
        setPlan(null);
      }
    } catch {
      if (mine === session.current) hostRef.current.notifyFailure();
    }
  };

  /** After a turn: save a complete plan, or bring the saved one up to date. */
  const persistTurn = () => {
    if (!complete(hostRef.current.getCanvas())) return;
    const mine = session.current;
    if (!planRef.current) creating.current = mine;
    void enqueue(async () => {
      try {
        if (mine !== session.current) return;
        const h = hostRef.current;
        const canvas = h.getCanvas();
        if (!complete(canvas)) return; // a quicker turn took the schedule away: nothing to save now
        const lines = h.getLines();
        const info = planRef.current;
        if (!info) {
          const view = await createPlan({ canvas, language: h.getLanguage(), lines });
          if (mine !== session.current) return;
          savedLines.current = lines.length;
          adopt(view);
        } else {
          const view = await syncPlan({ planId: info.id, canvas, language: h.getLanguage() });
          if (mine !== session.current) return;
          adopt(view);
          const fresh = lines.slice(savedLines.current).slice(-20);
          if (fresh.length > 0) {
            const base = lines.length - fresh.length;
            await appendLines(info.id, fresh, (n) => {
              if (mine === session.current) savedLines.current = base + n; // what arrived is never sent twice
            });
          }
          if (mine === session.current) savedLines.current = lines.length;
        }
      } catch (err) {
        if (mine !== session.current) return;
        const code = planErrorCode(err);
        if (code === 'PLAN_EXISTS') setPending({ kind: 'replace' }); // a plan this page did not know about: ask first
        else if (code && STALE.has(code)) await recover(mine);
        else hostRef.current.notifyFailure();
      } finally {
        if (creating.current === mine) creating.current = -1;
      }
    });
  };

  /** Ticks / unticks a module of the saved plan. */
  const toggleModule = (module: DemoModule) => {
    const info = planRef.current;
    if (!info || !module.status || info.status === 'PAUSED') return;
    const completed = module.status !== 'COMPLETED';
    const optimistic = withModuleCompleted(hostRef.current.getCanvas(), module.id, completed);
    hostRef.current.setCanvas(optimistic);
    setPlan(planInfoFor(info, optimistic));
    const mine = session.current;
    void enqueue(async () => {
      if (mine !== session.current) return;
      try {
        const view = await setModuleCompleted(module.id, completed);
        if (mine === session.current) adopt(view);
      } catch (err) {
        if (mine !== session.current) return;
        if (planErrorCode(err) !== 'NOT_FOUND') hostRef.current.notifyFailure();
        await recover(mine); // the server's truth replaces the optimistic tick
      }
    });
  };

  const setPaused = (pause: boolean) => {
    const info = planRef.current;
    if (!info) return;
    const mine = session.current;
    void enqueue(async () => {
      if (mine !== session.current) return;
      try {
        const view = pause ? await pausePlan(info.id) : await resumePlan(info.id);
        if (mine === session.current) adopt(view);
      } catch (err) {
        if (mine !== session.current) return;
        if (planErrorCode(err) === 'NOT_FOUND') await recover(mine);
        else hostRef.current.notifyFailure();
      }
    });
  };

  /** The mini chat of one module, as saved (empty for a module that is not saved yet). */
  const loadModuleHistory = async (module: DemoModule): Promise<DemoLine[]> => {
    if (!planRef.current || !module.status) return [];
    try {
      return await getModuleMessages(module.id);
    } catch {
      return [];
    }
  };

  /**
   * The student confirmed: archive the plan (in the queue, after whatever is still being saved) and leave it. The session is
   * bumped first, so the answers of everything still in flight are dropped. False when archiving failed (the plan stays).
   */
  const archiveForNew = async (): Promise<boolean> => {
    setArchiving(true);
    const target = planRef.current?.id; // none: a plan this page never saw - archive whatever is open
    session.current += 1;
    let archived = false;
    await enqueue(async () => {
      try {
        await archivePlan(target);
        archived = true;
      } catch {
        /* reported below */
      }
    });
    if (archived) {
      savedLines.current = 0;
      setPlan(null);
    } else {
      hostRef.current.notifyFailure();
    }
    setPending(null);
    setArchiving(false);
    return archived;
  };

  /** "Keep my plan": for a plan this page did not know about that means showing it instead of the unsaved course. */
  const cancel = () => {
    const was = pending;
    setPending(null);
    if (was?.kind === 'replace') {
      session.current += 1;
      void recover(session.current);
    }
  };

  return {
    plan,
    hasPlan: () => planRef.current !== null || creating.current === session.current,
    pending,
    archiving,
    ask: (action: PendingAction) => setPending(action),
    cancel,
    persistTurn,
    toggleModule,
    pause: () => setPaused(true),
    resume: () => setPaused(false),
    loadModuleHistory,
    restore,
    forget,
    archiveForNew,
  };
}
