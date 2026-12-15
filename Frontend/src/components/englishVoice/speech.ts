/**
 * Browser speech for the English voice practice - the FREE Web Speech API, no paid voice service and no library:
 *   - listen(): SpeechRecognition (microphone -> text), en-US / en-GB;
 *   - speak(): speechSynthesis (text -> the agent's voice), preferring an installed voice of the chosen accent.
 * Both are missing in some browsers (Firefox has no recognition): `speechSupport()` lets the UI fall back to typing.
 * Nothing here talks to a server; audio never leaves the browser's own speech engine.
 */
export type Accent = 'en-US' | 'en-GB';

interface RecognitionResultLike { isFinal: boolean; 0: { transcript: string } }
interface RecognitionEventLike { resultIndex: number; results: ArrayLike<RecognitionResultLike> }
interface RecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((e: RecognitionEventLike) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type RecognitionCtor = new () => RecognitionLike;

function recognitionCtor(): RecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function speechSupport(): { recognition: boolean; synthesis: boolean } {
  return { recognition: !!recognitionCtor(), synthesis: typeof window !== 'undefined' && 'speechSynthesis' in window };
}

export interface ListenHandlers {
  onInterim: (text: string) => void;
  onFinal: (text: string) => void;
  /** Called once when listening stops; `error` is the browser's code (not-allowed, no-speech, ...) or null. */
  onEnd: (error: string | null) => void;
}

/** Starts one utterance of listening. Returns a stop function (safe to call twice), or null when the browser cannot listen. */
export function listen(accent: Accent, handlers: ListenHandlers): (() => void) | null {
  const Ctor = recognitionCtor();
  if (!Ctor) return null;
  const rec = new Ctor();
  rec.lang = accent;
  rec.interimResults = true;
  rec.continuous = false;
  rec.maxAlternatives = 1;
  let final = '';
  let error: string | null = null;
  let ended = false;
  rec.onresult = (e) => {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      if (r.isFinal) final += `${r[0].transcript} `;
      else interim += r[0].transcript;
    }
    handlers.onInterim(`${final}${interim}`.trim());
  };
  rec.onerror = (e) => { error = e.error === 'aborted' ? null : e.error; };
  rec.onend = () => {
    if (ended) return;
    ended = true;
    if (final.trim()) handlers.onFinal(final.trim());
    handlers.onEnd(error);
  };
  try {
    rec.start();
  } catch {
    return null;
  }
  return () => { try { rec.stop(); } catch { /* already stopped */ } };
}

function pickVoice(accent: Accent): SpeechSynthesisVoice | null {
  const voices = window.speechSynthesis.getVoices();
  return voices.find((v) => v.lang.replace('_', '-') === accent) ?? voices.find((v) => v.lang.toLowerCase().startsWith('en')) ?? null;
}

/** Speaks `text`; resolves when it ends (or at once when speech is unavailable). A new call cancels the previous one. */
export function speak(text: string, accent: Accent): Promise<void> {
  if (!speechSupport().synthesis) return Promise.resolve();
  return new Promise((resolve) => {
    const synth = window.speechSynthesis;
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = accent;
    const voice = pickVoice(accent);
    if (voice) u.voice = voice;
    u.rate = 0.95;
    u.onend = () => resolve();
    u.onerror = () => resolve();
    synth.speak(u);
  });
}

export function stopSpeaking(): void {
  if (speechSupport().synthesis) window.speechSynthesis.cancel();
}
