// Small badge showing which voice engine the next render will use: "Azure Neural 48 kHz" (green), the free Edge fallback (amber, only when explicitly
// allowed) or "blocked" (red: no Azure Speech key, so renders stop instead of publishing a robotic voice). Data: GET /admin/video-tutorials/voice-status.
// Shown on /admin/tutorials and in the course editor next to the AI video generation.
import { useEffect, useState } from 'react';
import { getVoiceStatus, type VoiceStatus } from '../../../services/adminVideoTutorialService';

export default function VoiceEngineBadge({ className = '' }: { className?: string }) {
  const [status, setStatus] = useState<VoiceStatus | null>(null);
  useEffect(() => { void getVoiceStatus().then(setStatus); }, []);
  if (!status) return null;
  const look = {
    azure: { cls: 'bg-emerald-50 text-emerald-800 border-emerald-200', text: 'ხმა: Azure Neural 48 kHz ✓', title: status.voices.map((v) => `${v.code}: ${v.voice}`).join('\n') },
    edge: { cls: 'bg-amber-50 text-amber-900 border-amber-300', text: 'ხმა: Edge (უფასო, დაბალი ხარისხი) ⚠', title: 'Azure Speech არ არის მიერთებული; სარეზერვო Edge ხმა დაშვებულია.' },
    blocked: { cls: 'bg-red-50 text-red-800 border-red-300', text: 'ხმა: დაბლოკილია — Azure Speech არ არის მიერთებული ✕', title: 'რენდერი გაჩერდება, რომ ვიდეო რობოტულ ხმით არ გამოქვეყნდეს.' },
  }[status.engine];
  return <span data-testid="voice-engine-badge" title={look.title} className={`inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-semibold ${look.cls} ${className}`}>{look.text}</span>;
}
