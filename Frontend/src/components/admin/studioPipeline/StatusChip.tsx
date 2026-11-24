// Status chips for the Studio Pipeline admin page: job/item statuses and
// the four per-item steps (Design, CDC store, Etsy, Social).
import { Ban, CircleCheck, CircleDashed, CircleMinus, CircleX, Clock, Hourglass, LoaderCircle, ShieldAlert } from 'lucide-react';
import type { ComponentType } from 'react';
import { at } from '../../../i18n/admin';
import type { PipelineJobStatus, PipelineStepStatus } from '../../../services/adminStudioPipelineService';

type Look = { label: () => string; cls: string; Icon: ComponentType<{ className?: string }> };

const STEP: Record<PipelineStepStatus, Look> = {
  PENDING: { label: () => at('Pending'), cls: 'bg-gray-100 text-gray-600', Icon: CircleDashed },
  RUNNING: { label: () => at('Running'), cls: 'bg-indigo-50 text-indigo-700', Icon: LoaderCircle },
  DONE: { label: () => at('Done'), cls: 'bg-emerald-50 text-emerald-700', Icon: CircleCheck },
  FAILED: { label: () => at('Failed'), cls: 'bg-red-50 text-red-700', Icon: CircleX },
  SKIPPED: { label: () => at('Skipped'), cls: 'bg-gray-100 text-gray-500', Icon: CircleMinus },
  NOT_ENABLED: { label: () => at('Not enabled yet'), cls: 'bg-gray-50 text-gray-400 border border-dashed border-gray-200', Icon: Ban },
  PENDING_APPROVAL: { label: () => at('Waiting for approval'), cls: 'bg-amber-50 text-amber-700', Icon: Hourglass },
  SCHEDULED: { label: () => at('Scheduled'), cls: 'bg-sky-50 text-sky-700', Icon: Clock },
};

const JOB: Record<PipelineJobStatus, Look> = {
  QUEUED: { label: () => at('Queued'), cls: 'bg-gray-100 text-gray-600', Icon: Clock },
  RUNNING: { label: () => at('Running'), cls: 'bg-indigo-50 text-indigo-700', Icon: LoaderCircle },
  WAITING_APPROVAL: { label: () => at('Waiting for approval'), cls: 'bg-amber-50 text-amber-700', Icon: Hourglass },
  DONE: { label: () => at('Done'), cls: 'bg-emerald-50 text-emerald-700', Icon: CircleCheck },
  FAILED: { label: () => at('Failed'), cls: 'bg-red-50 text-red-700', Icon: CircleX },
  CANCELLED: { label: () => at('Cancelled'), cls: 'bg-gray-100 text-gray-500', Icon: Ban },
  QA_FAILED: { label: () => at('Failed quality check'), cls: 'bg-rose-50 text-rose-700', Icon: ShieldAlert },
};

function Chip({ look, prefix }: { look: Look; prefix?: string }) {
  const { Icon } = look;
  const spinning = look.Icon === LoaderCircle;
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ${look.cls}`}>
      <Icon className={`w-3.5 h-3.5 ${spinning ? 'animate-spin' : ''}`} />
      {prefix && <span className="text-gray-500 font-normal">{prefix}:</span>}
      {look.label()}
    </span>
  );
}

export function StepChip({ status, step }: { status: PipelineStepStatus; step: string }) {
  return <Chip look={STEP[status] ?? STEP.PENDING} prefix={step} />;
}

export function JobStatusChip({ status }: { status: PipelineJobStatus }) {
  return <Chip look={JOB[status] ?? JOB.QUEUED} />;
}

export const isJobActive = (s: PipelineJobStatus) => s === 'QUEUED' || s === 'RUNNING';
