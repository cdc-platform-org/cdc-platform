// Small badge showing which voice engine the next render really uses, per language group: Georgian is always Gemini TTS (model + voice,
// red "blocked" without GEMINI_API_KEY: it never falls back to Azure), the other languages Azure Neural 48 kHz, the free Edge fallback
// (amber, only when explicitly allowed) or "blocked" (red). Data: GET /admin/video-tutorials/voice-status (lessonNarration.narrationVoiceStatus).
// Shown on /admin/tutorials and in the course editor next to the AI video generation.
import { useEffect, useState } from 'react';
import { getVoiceStatus, type VoiceStatus } from '../../../services/adminVideoTutorialService';

type Tone = 'ok' | 'warn' | 'bad';
const TONE_CLS: Record<Tone, string> = {
  ok: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  warn: 'bg-amber-50 text-amber-900 border-amber-300',
  bad: 'bg-red-50 text-red-800 border-red-300',
};

/** "gemini-2.5-pro-preview-tts" -> "2.5 Pro": short enough for a badge; the full name is in the tooltip. */
const shortModel = (model: string) => {
  const m = /^gemini-([\d.]+)-(pro|flash-lite|flash)/.exec(model);
  return m ? `${m[1]} ${m[2].replace('flash-lite', 'Flash-Lite').replace('flash', 'Flash').replace('pro', 'Pro')}` : model;
};

function parts(status: VoiceStatus): { tone: Tone; text: string; title: string }[] {
  const g = status.gemini;
  // An older backend (deployed apart from Vercel) has no `gemini` field: fall back to its per-language `engines` map.
  const kaReady = g ? g.configured : status.engines?.ka === 'gemini';
  const georgian = kaReady
    ? { tone: 'ok' as Tone, text: g ? `ქართული: Gemini TTS ${shortModel(g.model)} · ${g.voice} ✓` : 'ქართული: Gemini TTS ✓', title: g ? `ka: ${g.model}, ხმა ${g.voice} (Azure-ზე გადართვა არ ხდება)` : 'ka: Gemini TTS' }
    : { tone: 'bad' as Tone, text: 'ქართული: დაბლოკილია — GEMINI_API_KEY არ არის ✕', title: 'ქართული მხოლოდ Gemini TTS-ით ხმოვანდება; გასაღების გარეშე რენდერი ჩერდება.' };
  const others = status.voices.filter((v) => !(g?.languages ?? ['ka']).includes(v.code));
  const other = {
    azure: { tone: 'ok' as Tone, text: 'სხვა ენები: Azure Neural 48 kHz ✓', title: others.map((v) => `${v.code}: ${v.voice}`).join('\n') },
    edge: { tone: 'warn' as Tone, text: 'სხვა ენები: Edge (უფასო, დაბალი ხარისხი) ⚠', title: 'Azure Speech არ არის მიერთებული; სარეზერვო Edge ხმა დაშვებულია.' },
    blocked: { tone: 'bad' as Tone, text: 'სხვა ენები: დაბლოკილია — Azure Speech არ არის ✕', title: 'რენდერი გაჩერდება, რომ ვიდეო რობოტული ხმით არ გამოქვეყნდეს.' },
  }[status.engine];
  return [georgian, other];
}

export default function VoiceEngineBadge({ className = '' }: { className?: string }) {
  const [status, setStatus] = useState<VoiceStatus | null>(null);
  useEffect(() => { void getVoiceStatus().then(setStatus); }, []);
  if (!status) return null;
  return (
    <span data-testid="voice-engine-badge" className={`inline-flex flex-wrap items-center gap-1.5 ${className}`}>
      {parts(status).map((p) => (
        <span key={p.text} title={p.title} className={`inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-semibold ${TONE_CLS[p.tone]}`}>{p.text}</span>
      ))}
    </span>
  );
}
