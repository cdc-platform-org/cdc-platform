/**
 * Entry card of "Lego Aia" in the "My courses" tab of /dashboard: the clear "+ New learning goal / idea" button (opens Aia's short
 * screening on /dashboard/my-learning) and a link to the learner's board. The dashboard page has no server-side translations, so
 * this card uses the tab's own per-locale dictionary (dashboardDict); everything else of the feature is in the `personalCourses`
 * namespace on its own pages.
 */
import Link from 'next/link';
import { Sparkles } from 'lucide-react';
import { DashboardStrings } from './dashboardDict';
import { CARD_CLASS } from './dashboardShared';

export default function PersonalGoalsCard({ t }: { t: DashboardStrings }) {
  return (
    <div className={`${CARD_CLASS} flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between`}>
      <div className="flex min-w-0 items-start gap-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-cdc-primary-soft text-cdc-primary-ink">
          <Sparkles className="h-5 w-5" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h3 className="font-bold text-cdc-ink">{t.personalGoalsTitle}</h3>
          <p className="mt-0.5 text-sm text-cdc-muted">{t.personalGoalsHint}</p>
        </div>
      </div>
      <div className="flex shrink-0 flex-wrap gap-2">
        <Link href="/dashboard/my-learning" className="vip-btn-secondary no-underline">{t.personalGoalsOpen}</Link>
        <Link href="/dashboard/my-learning?new=1" className="vip-btn-primary no-underline">{t.personalGoalsButton}</Link>
      </div>
    </div>
  );
}
