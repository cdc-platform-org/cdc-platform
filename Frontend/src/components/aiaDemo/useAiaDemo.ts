// ============================================================
// The conversation of the Aia stage demo as one small state machine:
//   ready -> listening (mic) -> thinking (speech-to-text, then the model) -> speaking (Azure voice) -> ready.
// It owns the subtitles, the live course canvas and the voice plumbing, and talks
// only to Azure OpenAI + Azure Speech through the existing APIs (no video avatar).
// A request counter ("epoch") makes every async step drop its result when the
// demo was reset or interrupted meanwhile. A daily limit or a failing voice never
// ends the demo: the text keeps working (textOnly) and the subtitles stay.
// ============================================================
import { useEffect, useRef, useState } from 'react';
import { PcmPlayer, createPcmPlayer } from '../liveAvatar/pcmPlayer';
import { WavRecording, startWavRecording } from '../languageTeacher/wavRecorder';
import { UsageSnapshot, limitInfoFrom, recognizeSpeech, synthesizeAvatarSpeech } from '../../services/liveAvatarService';
import { DemoCanvas, DemoConfig, DemoLine, DemoModule, DemoScene, DemoTurnResult, EMPTY_CANVAS, askAboutModule, demoTurn, getDemoConfig } from '../../services/aiaDemoService';
import { loudnessEnvelope } from './speechLevel';

export type OrbState = 'ready' | 'listening' | 'thinking' | 'speaking';
export type DemoNotice = 'micDenied' | 'noSpeech' | 'limit' | 'voiceOff' | 'error';

const SPEECH_LANG = 'ka';
const MAX_CLIP_SECONDS = 20;
const HISTORY_LINES = 8;
const LEVEL_WINDOW_MS = 40;

export function useAiaDemo() {
  const [phase, setPhaseState] = useState<OrbState>('ready');
  const [lines, setLines] = useState<DemoLine[]>([]);
  const [canvas, setCanvasState] = useState<DemoCanvas>(EMPTY_CANVAS);
  const [usage, setUsage] = useState<UsageSnapshot | null>(null);
  const [notice, setNotice] = useState<DemoNotice | null>(null);
  const [noticeText, setNoticeText] = useState('');
  const [textOnly, setTextOnlyState] = useState(false);
  const [fallbackUsed, setFallbackUsed] = useState(false);

  // Mirrors of state for async code that must see the latest value, not the render it started in.
  const phaseRef = useRef<OrbState>('ready');
  const linesRef = useRef<DemoLine[]>([]);
  const canvasRef = useRef<DemoCanvas>(EMPTY_CANVAS);
  const textOnlyRef = useRef(false);
  const epochRef = useRef(0);
  const playerRef = useRef<PcmPlayer | null>(null);
  const recordingRef = useRef<WavRecording | null>(null);
  const meterRef = useRef<ReturnType<typeof setInterval> | null>(null);
  /** 0..1 loudness of the voice being played; the orb reads it every frame (no re-render). */
  const levelRef = useRef(0);

  const setPhase = (next: OrbState) => {
    phaseRef.current = next;
    setPhaseState(next);
  };
  const setTextOnly = (value: boolean) => {
    textOnlyRef.current = value;
    setTextOnlyState(value);
  };
  const setCanvas = (next: DemoCanvas) => {
    canvasRef.current = next;
    setCanvasState(next);
  };
  const pushLine = (line: DemoLine) => {
    linesRef.current = [...linesRef.current, line];
    setLines(linesRef.current);
  };
  const getPlayer = (): PcmPlayer => (playerRef.current ??= createPcmPlayer());

  const stopMeter = () => {
    if (meterRef.current) clearInterval(meterRef.current);
    meterRef.current = null;
    levelRef.current = 0;
  };

  // What the first call tells us: is the voice available at all, and today's usage (for the small info popover).
  useEffect(() => {
    let alive = true;
    getDemoConfig()
      .then((config: DemoConfig) => {
        if (!alive) return;
        setUsage(config.usage);
        if (!config.speechAvailable) {
          setTextOnly(true);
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

  const failWith = (err: unknown) => {
    const limit = limitInfoFrom(err);
    if (limit) {
      setNotice('limit');
      setNoticeText(limit.message);
      if (limit.suggest === 'text' || limit.code === 'TTS_LIMIT') setTextOnly(true);
    } else {
      setNotice('error');
    }
  };

  const speak = async (text: string, epoch: number) => {
    if (textOnlyRef.current) return;
    setPhase('speaking');
    try {
      const pcm = await synthesizeAvatarSpeech(text, SPEECH_LANG);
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
      // The voice failed or hit its daily limit: keep going in text, never end the demo.
      if (epoch === epochRef.current) {
        setTextOnly(true);
        const limit = limitInfoFrom(err);
        setNotice(limit ? 'limit' : 'voiceOff');
        if (limit) setNoticeText(limit.message);
      }
    } finally {
      stopMeter();
      if (epoch === epochRef.current) setPhase('ready');
    }
  };

  const applyTurn = async (call: () => Promise<{ data: DemoTurnResult; usage: UsageSnapshot }>) => {
    const epoch = epochRef.current;
    setNotice(null);
    setPhase('thinking');
    try {
      const res = await call();
      if (epoch !== epochRef.current) return;
      setUsage(res.usage);
      const turn = res.data;
      if (turn.guestLine) pushLine({ role: 'guest', text: turn.guestLine });
      pushLine({ role: 'aia', text: turn.say });
      setCanvas(turn.canvas);
      if (turn.fallback) setFallbackUsed(true);
      await speak(turn.say, epoch);
    } catch (err) {
      if (epoch !== epochRef.current) return;
      failWith(err);
      setPhase('ready');
    }
  };

  const history = (): DemoLine[] => linesRef.current.slice(-HISTORY_LINES);
  const idle = () => phaseRef.current === 'ready';

  const runScene = (scene: DemoScene) => {
    if (!idle()) return Promise.resolve();
    // The design scene starts a fresh course: the server ignores the old canvas, so clear it here too.
    if (scene === 'design') {
      linesRef.current = [];
      setLines([]);
      setCanvas(EMPTY_CANVAS);
    }
    return applyTurn(() => demoTurn({ scene, history: history(), canvas: scene === 'design' ? null : canvasRef.current }));
  };

  const send = (text: string) => {
    const message = text.trim().slice(0, 600);
    if (!message || !idle()) return Promise.resolve();
    const before = history();
    pushLine({ role: 'guest', text: message });
    return applyTurn(() => demoTurn({ message, history: before, canvas: canvasRef.current }));
  };

  const startListening = async () => {
    if (phaseRef.current === 'speaking') interrupt();
    if (!idle()) return;
    setNotice(null);
    try {
      recordingRef.current = await startWavRecording(MAX_CLIP_SECONDS, () => void stopListening());
      setPhase('listening');
    } catch {
      setNotice('micDenied');
    }
  };

  const stopListening = async () => {
    const recording = recordingRef.current;
    recordingRef.current = null;
    if (!recording) return;
    const epoch = epochRef.current;
    setPhase('thinking');
    try {
      const text = await recognizeSpeech(await recording.stop(), SPEECH_LANG);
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
    setNotice(null);
    setFallbackUsed(false);
    setPhase('ready');
  };

  const refreshUsage = () => {
    void getDemoConfig().then((config) => setUsage(config.usage)).catch(() => undefined);
  };

  /** "Ask Aia" on a module card: a short written answer (one practice round). Throws on failure. */
  const askModule = async (module: DemoModule, question: string): Promise<string> => {
    const res = await askAboutModule({
      moduleTitle: module.title,
      resourceTitle: module.resource.title,
      practice: module.practice,
      goal: canvasRef.current.profile?.goal ?? null,
      question,
    });
    setUsage(res.usage);
    return res.answer;
  };

  return { phase, lines, canvas, usage, notice, noticeText, textOnly, fallbackUsed, levelRef, runScene, send, startListening, stopListening, interrupt, reset, refreshUsage, askModule };
}
