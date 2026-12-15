// The validation stage of a knowledge entry as a coloured badge: VERIFIED (Aia uses it), PENDING (waits for a human check),
// TRASH (Aia ignores it; restorable). Used by HubEntriesPanel.tsx; the document library shows the same stages
// (knowledgeBase/knowledgeLibraryLabels.ts STATUS_LABEL, where they are the DB statuses PUBLISHED / DRAFT / ARCHIVED).
import { CheckCircle2, Clock3, Trash2 } from 'lucide-react';
import { at } from '../../../i18n/admin';
import type { KnowledgeStage } from '../../../services/adminAiaHubService';

const LOOK: Record<KnowledgeStage, { label: string; tone: string; icon: typeof Clock3 }> = {
  VERIFIED: { label: 'Verified', tone: 'bg-green-50 text-green-700 ring-green-200', icon: CheckCircle2 },
  PENDING: { label: 'Pending check', tone: 'bg-amber-50 text-amber-800 ring-amber-200', icon: Clock3 },
  TRASH: { label: 'In the trash', tone: 'bg-slate-100 text-slate-600 ring-slate-200', icon: Trash2 },
};

export default function StageBadge({ stage }: { stage: KnowledgeStage }) {
  const { label, tone, icon: Icon } = LOOK[stage];
  return (
    <span data-testid="stage-badge" data-stage={stage} className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ${tone}`}>
      <Icon className="h-3 w-3" aria-hidden />
      {stage} · {at(label)}
    </span>
  );
}
