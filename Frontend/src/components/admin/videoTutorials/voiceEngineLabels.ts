// Words and colours of the admin voice badge (VoiceEngineBadge.tsx): one chip for Georgian, one for every other language.
// Georgian is spoken only by Gemini TTS (model + voice, e.g. Aoede; red "blocked" without GEMINI_API_KEY, never Azure); the others by
// Azure Neural 48 kHz, the free Edge fallback (amber, only when allowed) or "blocked" (red). The two healthy chips differ in colour and
// wording on purpose, so nobody reads Georgian as Azure or the rest as Gemini. Pure (type-only import) so it runs under `node --test`.
// Data: GET /admin/video-tutorials/voice-status (Backend services/learning/lessonNarration.ts narrationVoiceStatus).
import type { VoiceStatus } from '../../../services/adminVideoTutorialService';

export type Tone = 'gemini' | 'ok' | 'warn' | 'bad';
export const TONE_CLS: Record<Tone, string> = {
  gemini: 'bg-violet-50 text-violet-800 border-violet-300',
  ok: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  warn: 'bg-amber-50 text-amber-900 border-amber-300',
  bad: 'bg-red-50 text-red-800 border-red-300',
};

export interface VoiceChip { tone: Tone; text: string; title: string }

/** "gemini-2.5-pro-preview-tts" -> "2.5 Pro": short enough for a badge; the full name is in the tooltip. */
export const shortModel = (model: string) => {
  const m = /^gemini-([\d.]+)-(pro|flash-lite|flash)/.exec(model);
  return m ? `${m[1]} ${m[2].replace('flash-lite', 'Flash-Lite').replace('flash', 'Flash').replace('pro', 'Pro')}` : model;
};

const OTHERS = 'სხვა ენები (ქართულის გარდა)';

export function voiceEngineChips(status: VoiceStatus): [VoiceChip, VoiceChip] {
  const g = status.gemini;
  // An older backend (deployed apart from Vercel) has no `gemini` field: fall back to its per-language `engines` map.
  const kaReady = g ? g.configured : status.engines?.ka === 'gemini';
  const georgian: VoiceChip = kaReady
    ? {
      tone: 'gemini',
      text: g ? `ქართული (ka): Gemini TTS ${shortModel(g.model)} · ხმა ${g.voice} ✓` : 'ქართული (ka): Gemini TTS ✓',
      title: g
        ? `ქართულს მხოლოდ Gemini TTS ახმოვანებს: მოდელი ${g.model}, ხმა ${g.voice}. Azure-ზე გადართვა არასდროს ხდება.`
        : 'ქართულს მხოლოდ Gemini TTS ახმოვანებს. Azure-ზე გადართვა არასდროს ხდება.',
    }
    : {
      tone: 'bad',
      text: 'ქართული (ka): დაბლოკილია — GEMINI_API_KEY არ არის ✕',
      title: 'ქართული მხოლოდ Gemini TTS-ით ხმოვანდება; გასაღების გარეშე რენდერი ჩერდება და Azure-ზე არ გადაირთვება.',
    };
  const others = status.voices.filter((v) => !(g?.languages ?? ['ka']).includes(v.code));
  const other: VoiceChip = {
    azure: { tone: 'ok' as Tone, text: `${OTHERS}: Azure Neural 48 kHz ✓`, title: [`Azure AI Speech Neural, 48 kHz (ქართულს არ ეხება):`, ...others.map((v) => `${v.code}: ${v.voice}`)].join('\n') },
    edge: { tone: 'warn' as Tone, text: `${OTHERS}: Edge (უფასო, 24 kHz, დაბალი ხარისხი) ⚠`, title: 'Azure Speech არ არის მიერთებული; სარეზერვო Edge ხმა დაშვებულია. ქართულს არ ეხება (ის Gemini TTS-ზეა).' },
    blocked: { tone: 'bad' as Tone, text: `${OTHERS}: დაბლოკილია — Azure Speech არ არის ✕`, title: 'რენდერი გაჩერდება, რომ ვიდეო რობოტული ხმით არ გამოქვეყნდეს. ქართულს არ ეხება (ის Gemini TTS-ზეა).' },
  }[status.engine];
  return [georgian, other];
}
