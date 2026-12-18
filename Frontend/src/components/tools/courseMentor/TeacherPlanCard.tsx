/**
 * Teacher plan card of the Cohort Manager & AI Assistant (/dashboard/tools/course-mentor): says whether the teacher pays anything
 * (free plan within safe limits, or a school / pilot plan), that the 29 GEL fee is PER LEARNER, where the free limits are spent
 * (courses, plan generations, OCR pages), how to save OCR pages and where to ask for more.
 * Data: mentorPassService.getTeacherQuota (Backend seats/teacherQuota.ts). Limits themselves live in Backend config/courseMentorPricing.ts.
 */
import Link from 'next/link';
import { useTranslation } from 'next-i18next';
import { BookOpen, FileText, Layers, Lightbulb, MessageCircle, Users } from 'lucide-react';
import { formatGel, TeacherQuota } from '../../../services/mentorPassService';

function Meter({ icon: Icon, label, used, limit }: { icon: typeof BookOpen; label: string; used: number; limit: number }) {
  const { t } = useTranslation('courseMentor');
  const left = Math.max(0, limit - used);
  const pct = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 100;
  return (
    <li className="min-w-0">
      <p className="flex items-center justify-between gap-2 text-sm font-bold text-cdc-ink">
        <span className="inline-flex items-center gap-1.5 min-w-0"><Icon className="w-4 h-4 shrink-0 text-cdc-primary" aria-hidden /><span className="truncate">{label}</span></span>
        <span className="shrink-0">{used} / {limit}</span>
      </p>
      <div className="mt-1 h-2 rounded-full bg-cdc-border overflow-hidden" role="progressbar" aria-valuemin={0} aria-valuemax={limit} aria-valuenow={Math.min(used, limit)} aria-label={label}>
        <div className={`h-full ${left === 0 ? 'bg-amber-500' : 'bg-cdc-primary'}`} style={{ width: `${pct}%` }} />
      </div>
      <p className={`mt-0.5 text-xs ${left === 0 ? 'font-bold text-amber-600' : 'text-cdc-muted'}`}>{left === 0 ? t('teacherPlan.usedUp') : t('teacherPlan.left', { n: left })}</p>
    </li>
  );
}

export default function TeacherPlanCard({ quota }: { quota: TeacherQuota }) {
  const { t } = useTranslation('courseMentor');
  const price = formatGel(quota.learnerPriceMinor);
  const tips = t('teacherPlan.saveOcrTips', { returnObjects: true }) as unknown;
  const tipList = Array.isArray(tips) ? (tips as string[]) : [];
  const status = !quota.unlimited ? t('teacherPlan.free') : quota.cohortLimit !== null ? t('teacherPlan.school', { max: quota.cohortLimit }) : t('quota.unlimited');
  return (
    <section className="rounded-2xl border border-cdc-border bg-cdc-surface p-4 md:p-5 mb-6" aria-labelledby="teacher-plan-title">
      <h2 id="teacher-plan-title" className="text-base font-extrabold text-cdc-ink">{t('teacherPlan.title')}</h2>
      <p className="mt-1 text-sm text-cdc-ink">{status}</p>
      <p className="mt-2 inline-flex items-start gap-2 rounded-xl bg-cdc-primary-soft px-3 py-2 text-sm font-semibold text-cdc-ink">
        <Users className="w-4 h-4 mt-0.5 shrink-0 text-cdc-primary" aria-hidden />{t('teacherPlan.perLearner', { price })}
      </p>
      {!quota.unlimited && quota.freeGroups && (
        <p className="mt-2 text-sm text-cdc-ink">{t('teacherPlan.freeGroups', { groups: quota.freeGroups.groups, max: quota.freeGroups.maxStudents })}</p>
      )}
      {!quota.unlimited && (
        <>
          <h3 className="mt-4 text-sm font-extrabold text-cdc-ink">{t('teacherPlan.usage')}</h3>
          <ul className="mt-2 grid grid-cols-1 sm:grid-cols-3 gap-4 list-none p-0 m-0">
            <Meter icon={BookOpen} label={t('teacherPlan.courses')} used={quota.courses.used} limit={quota.courses.limit} />
            <Meter icon={Layers} label={t('teacherPlan.planRuns')} used={quota.planRuns.used} limit={quota.planRuns.limit} />
            <Meter icon={FileText} label={t('teacherPlan.ocrPages')} used={quota.ocrPages.used} limit={quota.ocrPages.limit} />
          </ul>
          <div className="mt-4 rounded-xl border border-cdc-border bg-cdc-bg p-3">
            <p className="inline-flex items-center gap-1.5 text-sm font-extrabold text-cdc-ink"><Lightbulb className="w-4 h-4 text-amber-500" aria-hidden />{t('teacherPlan.saveOcrTitle')}</p>
            <ul className="mt-1.5 list-disc pl-5 space-y-1 text-sm text-cdc-muted">{tipList.map((tip, i) => <li key={i}>{tip}</li>)}</ul>
          </div>
          <div className="mt-4 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3">
            <p className="text-sm text-cdc-ink flex-1">{t('teacherPlan.more')}</p>
            <Link href="/contact" className="inline-flex items-center justify-center gap-2 rounded-xl border border-cdc-border bg-cdc-surface px-4 py-2 text-sm font-bold text-cdc-ink no-underline">
              <MessageCircle className="w-4 h-4" aria-hidden />{t('teacherPlan.contact')}
            </Link>
          </div>
        </>
      )}
    </section>
  );
}
