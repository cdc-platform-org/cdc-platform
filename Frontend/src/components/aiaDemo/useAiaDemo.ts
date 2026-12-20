// ============================================================
// The conversation of the Aia stage demo as one small state machine:
//   ready -> listening (mic) -> thinking (speech-to-text, then the model) -> speaking (Azure voice) -> ready.
// It owns the subtitles, the live course canvas, the teaching language and the voice plumbing,
// and talks only to Azure OpenAI + Azure Speech through the existing APIs (no video avatar).
// A request counter ("epoch") makes every async step drop its result when the demo was reset,
// interrupted or its language changed meanwhile. A daily limit or a failing voice never ends
// the demo: the text keeps working and the subtitles stay (textOnly), and the phase always
// returns to "ready". The saved personal plan (restore on load, save after a turn, progress,
// pause/resume, confirm-before-replace) lives in useAiaPlan.ts; this file wires it to the turns.
// The AI effort tier (auto / fast / deep + the one-time fallback pill) lives in useEffortTier.ts; every
// model request sends the current pick and hands the answer's `effort` back to it.
// ============================================================
import { useEffect, useRef, useState } from 'react';
import { PcmPlayer, createPcmPlayer } from '../liveAvatar/pcmPlayer';
import { WavRecording, startWavRecording } from '../languageTeacher/wavRecorder';
import { UsageSnapshot, limitInfoFrom, recognizeSpeech, synthesizeAvatarSpeech } from '../../services/liveAvatarService';
import { DemoCanvas, DemoLanguage, DemoLine, DemoModule, DemoScene, DemoTurnResponse, EMPTY_CANVAS, askAboutModule, demoTurn, getDemoConfig } from '../../services/aiaDemoService';
import { SavedPlanView, getCurrentPlan } from '../../services/aiaPlanService';
import { loudnessEnvelope } from './speechLevel';
import { useAiaPlan } from './useAiaPlan';
import { useEffortTier } from './useEffortTier';

export type OrbState = 'ready' | 'listening' | 'thinking' | 'speaking';
export type DemoNotice = 'micDenied' | 'noSpeech' | 'limit' | 'turnLimit' | 'voiceOff' | 'error' | 'saveFailed' | 'planChanged';

const MAX_CLIP_SECONDS = 20;
const HISTORY_LINES = 8;
const LEVEL_WINDOW_MS = 40;

export function useAiaDemo() {
  const [phase, setPhaseState] = useState<OrbState>('ready');
  const [lines, setLines] = useState<DemoLine[]>([]);
  const [canvas, setCanvasState] = useState<DemoCanvas>(EMPTY_CANVAS);
  const [usage, setUsage] = useState<UsageSnapshot | null>(null);
  const [notice, setNotice] = useState<DemoNotice | null>(null);
  const [fallbackUsed, setFallbackUsed] = useState(false);
  const [language, setLanguageState] = useState<DemoLanguage>('ka');
  const [soundOn, setSoundOnState] = useState(true);
  const [speechUnavailable, setSpeechUnavailable] = useState(false);
  const [voiceBroken, setVoiceBrokenState] = useState(false);
  /** Language of the latest Aia line: Georgian when the prepared fallback was shown in another teaching language. */
  const [lineLanguage, setLineLanguage] = useState<DemoLanguage>('ka');
  /** The AI effort tier: the pick, the server's tier list and the one-time fallback pill. */
  const effort = useEffortTier();

  // Mirrors of state for async code that must see the latest value, not the render it started in.
  const phaseRef = useRef<OrbState>('ready');
  const linesRef = useRef<DemoLine[]>([]);
  const canvasRef = useRef<DemoCanvas>(EMPTY_CANVAS);
  const languageRef = useRef<DemoLanguage>('ka');
  const soundOnRef = useRef(true);
  const speechUnavailableRef = useRef(false);
  const voiceBrokenRef = useRef(false);
  const epochRef = useRef(0);
  const startingMicRef = useRef(false);
  const playerRef = useRef<PcmPlayer | null>(null);
  const recordingRef = useRef<WavRecording | null>(null);
  const meterRef = useRef<ReturnType<typeof setInterval> | null>(null);
  /** 0..1 loudness of the voice being played; the orb reads it every frame (no re-render). */
  const levelRef = useRef(0);

  const setPhase = (next: OrbState) => {
    phaseRef.current = next;
    setPhaseState(next);
  };
  const setCanvas = (next: DemoCanvas) => {
    canvasRef.current = next;
    setCanvasState(next);
  };
  const setVoiceBroken = (value: boolean) => {
    voiceBrokenRef.current = value;
    setVoiceBrokenState(value);
  };
  const pushLine = (line: DemoLine) => {
    linesRef.current = [...linesRef.current, line];
    setLines(linesRef.current);
  };
  const getPlayer = (): PcmPlayer => (playerRef.current ??= createPcmPlayer());
  const voiceOff = () => !soundOnRef.current || speechUnavailableRef.current || voiceBrokenRef.current;

  // Shows a plan loaded from the server (a reload, or another window changed it): its canvas with the real module ids
  // and progress, the conversation and the teaching language. Whatever Aia was saying or thinking belonged to the old screen.
  const showSaved = (view: SavedPlanView) => {
    interrupt();
    const saved = view.plan.teachingLanguage as DemoLanguage;
    languageRef.current = saved;
    setLanguageState(saved);
    setLineLanguage(saved);
    linesRef.current = view.messages;
    setLines(view.messages);
    setCanvas(view.canvas);
  };

  const plan = useAiaPlan({
    getCanvas: () => canvasRef.current,
    setCanvas,
    getLines: () => linesRef.current,
    getLanguage: () => languageRef.current,
    showSaved,
    notifyFailure: () => setNotice('saveFailed'),
    notifyChanged: () => setNotice('planChanged'),
  });

  const stopMeter = () => {
    if (meterRef.current) clearInterval(meterRef.current);
    meterRef.current = null;
    levelRef.current = 0;
  };

  // The first call tells us whether the voice exists at all, and today's usage (for the small info popover).
  useEffect(() => {
    let alive = true;
    getDemoConfig()
      .then((config) => {
        if (!alive) return;
        setUsage(config.usage);
        effort.applyStatuses(config.effortTiers);
        if (!config.speechAvailable) {
          speechUnavailableRef.current = true;
          setSpeechUnavailable(true);
          setNotice('voiceOff');
        }
      })
      .catch(() => undefined);
    return () => {
      alive = false;
      epochRef.current += 1;
      stopMeter();
      void recordingRef.current?.stop().catch(() => undefined);
      playerRef.current?.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A reload brings the saved plan back: its canvas (real module ids and progress), the conversation and the
  // teaching language. Skipped when the student already started talking before the answer arrived.
  useEffect(() => {
    let alive = true;
    getCurrentPlan()
      .then((view) => {
        if (!alive || !view || phaseRef.current !== 'ready' || linesRef.current.length > 0 || canvasRef.current.modules.length > 0) return;
        showSaved(view);
        plan.restore(view);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const failWith = (err: unknown) => {
    const limit = limitInfoFrom(err);
    if (!limit) return setNotice('error');
    // A voice limit leaves the text working; an answers/budget limit stops new answers for today.
    if (limit.code === 'TTS_LIMIT') {
      voiceBrokenRef.current = true;
      setVoiceBrokenState(true);
      setNotice('limit');
    } else {
      setNotice('turnLimit');
    }
  };

  const speak = async (text: string, epoch: number, voiceLanguage: DemoLanguage) => {
    if (voiceOff()) return;
    setPhase('speaking');
    try {
      const pcm = await synthesizeAvatarSpeech(text, voiceLanguage);
      if (epoch !== epochRef.current) return;
      const envelope = loudnessEnvelope(pcm, LEVEL_WINDOW_MS);
      const startedAt = performance.now();
      stopMeter();
      meterRef.current = setInterval(() => {
        const target = envelope[Math.floor((performance.now() - startedAt) / LEVEL_WINDOW_MS)] ?? 0;
        levelRef.current += (target - levelRef.current) * 0.5; // light smoothing
      }, LEVEL_WINDOW_MS);
      await getPlayer().play(pcm);
    } catch (err) {
      // The voice failed: keep going in text, never end the demo. Only a daily voice limit latches text-only mode;
      // a one-off failure (5xx, timeout, rate limit) skips just this clip and the next answer tries the voice again.
      if (epoch === epochRef.current) {
        const limit = limitInfoFrom(err);
        if (limit) setVoiceBroken(true);
        setNotice(limit ? 'limit' : 'voiceOff');
      }
    } finally {
      if (epoch === epochRef.current) {
        stopMeter(); // a superseded speak must not clear the meter of the one that replaced it
        setPhase('ready');
      }
    }
  };

  const applyTurn = async (call: () => Promise<DemoTurnResponse>) => {
    const epoch = epochRef.current;
    setNotice(null);
    setPhase('thinking');
    try {
      const res = await call();
      if (epoch !== epochRef.current) return;
      setUsage(res.usage);
      effort.applyEffort(res.data.effort, res.effortTiers);
      const turn = res.data;
      if (turn.guestLine) pushLine({ role: 'guest', text: turn.guestLine });
      pushLine({ role: 'aia', text: turn.say });
      setCanvas(turn.canvas);
      plan.persistTurn(); // runs beside the voice; a failed save only shows a quiet notice
      setLineLanguage(turn.language as DemoLanguage);
      if (turn.fallback) setFallbackUsed(true);
      await speak(turn.say, epoch, turn.language as DemoLanguage);
    } catch (err) {
      if (epoch !== epochRef.current) return;
      failWith(err);
    } finally {
      // Whatever happened above, a turn that is still current ends in "ready" (the speak path sets it too).
      if (epoch === epochRef.current && phaseRef.current === 'thinking') setPhase('ready');
    }
  };

  const history = (): DemoLine[] => linesRef.current.slice(-HISTORY_LINES);
  const idle = () => phaseRef.current === 'ready';

  const runScene = (scene: DemoScene) => {
    if (!idle()) return Promise.resolve();
    // The design scene starts a fresh course, which would replace the saved plan: ask first.
    if (scene === 'design' && plan.hasPlan()) {
      plan.ask({ kind: 'design' });
      return Promise.resolve();
    }
    // The design scene starts a fresh course: the server ignores the old canvas, so clear it here too.
    if (scene === 'design') {
      linesRef.current = [];
      setLines([]);
      setCanvas(EMPTY_CANVAS);
    }
    return applyTurn(() => demoTurn({ scene, history: history(), canvas: scene === 'design' ? null : canvasRef.current, language: languageRef.current, tier: effort.tierRef.current }));
  };

  const send = (text: string) => {
    const message = text.trim().slice(0, 600);
    if (!message || !idle()) return Promise.resolve();
    const before = history();
    pushLine({ role: 'guest', text: message });
    return applyTurn(() => demoTurn({ message, history: before, canvas: canvasRef.current, language: languageRef.current, tier: effort.tierRef.current }));
  };

  async function stopListening(expected?: WavRecording) {
    const recording = recordingRef.current;
    if (!recording || (expected && recording !== expected)) return;
    recordingRef.current = null;
    const epoch = epochRef.current;
    setPhase('thinking');
    try {
      const text = await recognizeSpeech(await recording.stop(), languageRef.current);
      if (epoch !== epochRef.current) return;
      if (!text) {
        setNotice('noSpeech');
        setPhase('ready');
        return;
      }
      setPhase('ready');
      await send(text);
    } catch (err) {
      if (epoch !== epochRef.current) return;
      failWith(err);
      setPhase('ready');
    }
  }

  const startListening = async () => {
    if (phaseRef.current === 'speaking') interrupt();
    if (!idle() || startingMicRef.current || recordingRef.current) return;
    // Without Azure Speech there is no speech-to-text either: say so instead of failing on every try.
    if (speechUnavailableRef.current) return setNotice('voiceOff');
    setNotice(null);
    startingMicRef.current = true;
    const epoch = epochRef.current;
    try {
      const recording: WavRecording = await startWavRecording(MAX_CLIP_SECONDS, () => void stopListening(recording));
      // The demo moved on while the browser asked for the microphone (a click elsewhere, a reset, unmount): let go of it.
      if (epoch !== epochRef.current || !idle()) {
        void recording.stop().catch(() => undefined);
        return;
      }
      recordingRef.current = recording;
      setPhase('listening');
    } catch {
      if (epoch === epochRef.current) setNotice('micDenied');
    } finally {
      startingMicRef.current = false;
    }
  };

  function interrupt() {
    epochRef.current += 1;
    playerRef.current?.stop();
    stopMeter();
    setPhase('ready');
  }

  const reset = () => {
    epochRef.current += 1;
    playerRef.current?.stop();
    stopMeter();
    void recordingRef.current?.stop().catch(() => undefined);
    recordingRef.current = null;
    linesRef.current = [];
    setLines([]);
    setCanvas(EMPTY_CANVAS);
    plan.forget(); // callers that had a saved plan archived it first (confirmPending)
    setNotice(null);
    setFallbackUsed(false);
    setVoiceBroken(false); // a transient voice failure must not mute Aia for the rest of the presentation
    setPhase('ready');
  };

  /** The course is generated per language, so a new teaching language starts a new demo. */
  const setLanguage = (next: DemoLanguage) => {
    if (next === languageRef.current) return;
    languageRef.current = next;
    setLanguageState(next);
    setLineLanguage(next);
    reset();
  };

  // With a saved plan, anything that would replace it asks first; the plan is archived only after the "yes".
  const requestLanguage = (next: DemoLanguage) => {
    if (next === languageRef.current) return;
    if (plan.hasPlan()) plan.ask({ kind: 'language', language: next });
    else setLanguage(next);
  };
  const requestReset = () => (plan.hasPlan() ? plan.ask({ kind: 'reset' }) : reset());
  const requestNewDiagnostic = () => plan.ask({ kind: 'diagnostic' });
  const confirmPending = async () => {
    const action = plan.pending;
    if (!action || !(await plan.archiveForNew())) return;
    if (action.kind === 'replace') {
      // The saved plan this page did not know about is archived: the course on screen is saved as the new plan.
      plan.persistTurn();
      return;
    }
    if (action.kind === 'language') setLanguage(action.language);
    else reset();
    if (action.kind === 'design') void runScene('design');
  };

  const toggleSound = () => {
    soundOnRef.current = !soundOnRef.current;
    setSoundOnState(soundOnRef.current);
    if (soundOnRef.current) setVoiceBroken(false); // switching the voice on is a fresh start for it
    if (!soundOnRef.current && phaseRef.current === 'speaking') interrupt();
  };

  const refreshUsage = () => {
    void getDemoConfig()
      .then((config) => {
        setUsage(config.usage);
        effort.applyStatuses(config.effortTiers);
      })
      .catch(() => undefined);
  };

  /** "Ask Aia" on a module card: a short written answer (one practice round). Throws on failure. */
  const askModule = async (module: DemoModule, question: string): Promise<string> => {
    const res = await askAboutModule({
      moduleTitle: module.title,
      resourceTitle: module.resource.title,
      practice: module.practice,
      goal: canvasRef.current.profile?.goal ?? null,
      question,
      language: languageRef.current,
      // A module of the saved plan keeps its mini chat on the server.
      moduleId: plan.hasPlan() && module.status ? module.id : undefined,
      tier: effort.tierRef.current,
    });
    setUsage(res.usage);
    effort.applyEffort(res.effort, res.effortTiers);
    return res.answer;
  };

  return {
    phase, lines, canvas, usage, notice, fallbackUsed, levelRef, language, lineLanguage, soundOn,
    textOnly: !soundOn || speechUnavailable || voiceBroken, speechUnavailable,
    runScene, send, startListening, stopListening: () => stopListening(), interrupt, reset, refreshUsage, askModule, toggleSound,
    effort,
    // the saved plan
    plan: plan.plan, pending: plan.pending, archiving: plan.archiving,
    requestLanguage, requestReset, requestNewDiagnostic, confirmPending, cancelPending: plan.cancel,
    toggleModule: plan.toggleModule, pausePlan: plan.pause, resumePlan: plan.resume, loadModuleHistory: plan.loadModuleHistory,
  };
}
