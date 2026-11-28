// ============================================================
// The saved personal plan of the Aia stage page, next to the conversation state of useAiaDemo.ts:
//   - after a turn that leaves a complete plan (modules + free days + minutes) it is created on the
//     server, later turns update it and append the new conversation lines (one request at a time, in
//     order, through a queue - two saves can never overtake each other);
//   - ticking a module is optimistic and then replaced by the server's answer (the server owns the
//     progress percentage); pause / resume go through the same queue;
//   - starting over (new demo, new diagnostic, another teaching language) first asks for a confirmation
//     when a plan exists, then archives it - an accidental click never loses a plan.
// A failing save never ends the demo: the page keeps working and shows one quiet notice.
// ============================================================
import { useRef, useState } from 'react';
import type { DemoCanvas, DemoLanguage, DemoLine, DemoModule } from '../../services/aiaDemoService';
import { PlanInfo, SavedPlanView, appendLines, archivePlan, createPlan, getCurrentPlan, getModuleMessages, pausePlan, planErrorCode, resumePlan, setModuleCompleted, syncPlan } from '../../services/aiaPlanService';
import { planInfoFor, withModuleCompleted } from './planProgress';

/** What the student asked for that would replace the saved plan; it waits for a confirmation. */
export type PendingAction = { kind: 'language'; language: DemoLanguage } | { kind: 'reset' } | { kind: 'diagnostic' } | { kind: 'design' };

interface Host {
  getCanvas: () => DemoCanvas;
  setCanvas: (canvas: DemoCanvas) => void;
  getLines: () => DemoLine[];
  getLanguage: () => DemoLanguage;
  /** One quiet "could not save" notice. */
  notifyFailure: () => void;
}

const same = (a: string, b: string) => a.replace(/\s+/g, ' ').trim().toLowerCase() === b.replace(/\s+/g, ' ').trim().toLowerCase();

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

  /** Takes the server's plan: the info, and the real module ids + statuses when the modules are the ones we show. */
  const adopt = (view: SavedPlanView) => {
    setPlan({ id: view.plan.id, status: view.plan.status, progressPercent: view.plan.progressPercent });
    const local = hostRef.current.getCanvas();
    const saved = view.canvas.modules;
    if (local.modules.length === saved.length && local.modules.every((m, i) => same(m.title, saved[i].title))) {
      hostRef.current.setCanvas({ ...local, modules: local.modules.map((m, i) => ({ ...m, id: saved[i].id, status: saved[i].status })) });
    }
  };

  const restore = (view: SavedPlanView) => {
    savedLines.current = view.messages.length;
    setPlan({ id: view.plan.id, status: view.plan.status, progressPercent: view.plan.progressPercent });
  };

  /** Leaves the plan behind without touching the server (the caller archived it, or there was none). */
  const forget = () => {
    session.current += 1;
    savedLines.current = 0;
    setPlan(null);
    setPending(null);
  };

  /** After a turn: save a complete plan, or bring the saved one up to date. */
  const persistTurn = () => {
    const first = hostRef.current.getCanvas();
    if (first.modules.length === 0 || !first.profile?.daysPerWeek || !first.profile.minutesPerSession) return;
    const mine = session.current;
    void enqueue(async () => {
      if (mine !== session.current) return;
      const h = hostRef.current;
      try {
        const canvas = h.getCanvas();
        const lines = h.getLines();
        if (!planRef.current) {
          const view = await createPlan({ canvas, language: h.getLanguage(), lines });
          if (mine !== session.current) return;
          savedLines.current = lines.length;
          adopt(view);
        } else {
          const view = await syncPlan({ canvas, language: h.getLanguage() });
          if (mine !== session.current) return;
          adopt(view);
          const fresh = lines.slice(savedLines.current).slice(-20);
          if (fresh.length > 0) await appendLines(fresh);
          savedLines.current = lines.length;
        }
      } catch (err) {
        if (mine !== session.current) return;
        if (planErrorCode(err) === 'NOT_FOUND') setPlan(null); // archived somewhere else: the next turn saves a new plan
        h.notifyFailure();
      }
    });
  };

  const resync = async (mine: number) => {
    try {
      const view = await getCurrentPlan();
      if (view && mine === session.current) adopt(view);
    } catch {
      /* the failure notice is already shown */
    }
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
      } catch {
        if (mine !== session.current) return;
        hostRef.current.notifyFailure();
        await resync(mine); // the server's truth replaces the optimistic tick
      }
    });
  };

  const setPaused = (pause: boolean) => {
    if (!planRef.current) return;
    const mine = session.current;
    void enqueue(async () => {
      try {
        const view = pause ? await pausePlan() : await resumePlan();
        if (mine === session.current) adopt(view);
      } catch {
        if (mine === session.current) hostRef.current.notifyFailure();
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

  /** The student confirmed: save what is pending, archive the plan, and leave it. False when archiving failed (the plan stays). */
  const archiveForNew = async (): Promise<boolean> => {
    setArchiving(true);
    try {
      await queue.current;
      await archivePlan();
      forget();
      return true;
    } catch {
      setPending(null);
      hostRef.current.notifyFailure();
      return false;
    } finally {
      setArchiving(false);
    }
  };

  return {
    plan,
    hasPlan: () => planRef.current !== null,
    pending,
    archiving,
    ask: (action: PendingAction) => setPending(action),
    cancel: () => setPending(null),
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
