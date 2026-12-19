// Small badge showing which voice engine the next render really uses, per language group: a violet chip for Georgian (Gemini TTS only,
// model + voice such as Aoede; red "blocked" without GEMINI_API_KEY, never Azure) and a separate chip for every other language
// (green Azure Neural 48 kHz, amber Edge fallback, red blocked). Wording and colours: voiceEngineLabels.ts (tested under node --test).
// Data: GET /admin/video-tutorials/voice-status. Shown on /admin/tutorials and in the course editor next to the AI video generation.
import { useEffect, useState } from 'react';
import { getVoiceStatus, type VoiceStatus } from '../../../services/adminVideoTutorialService';
import { TONE_CLS, voiceEngineChips } from './voiceEngineLabels';

export default function VoiceEngineBadge({ className = '' }: { className?: string }) {
  const [status, setStatus] = useState<VoiceStatus | null>(null);
  useEffect(() => { void getVoiceStatus().then(setStatus); }, []);
  if (!status) return null;
  return (
    <span data-testid="voice-engine-badge" className={`inline-flex flex-wrap items-center gap-1.5 ${className}`}>
      {voiceEngineChips(status).map((p) => (
        <span key={p.text} title={p.title} className={`inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-semibold ${TONE_CLS[p.tone]}`}>{p.text}</span>
      ))}
    </span>
  );
}
