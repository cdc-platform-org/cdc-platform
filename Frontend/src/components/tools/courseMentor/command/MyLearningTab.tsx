/**
 * "My groups" tab (key "learning"): the classes the user is enrolled in as a student, with
 * unlocked days, current mastery (average score) and a continue button.
 * Per-course detail is fetched here (the list endpoint only has completion).
 */
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useTranslation } from 'next-i18next';
import { ArrowRight } from 'lucide-react';
import { MyMentorCourse, StudentCourse, getStudentCourse } from '../../../../services/courseMentorService';
import { masteryTone } from './masteryTone';

export default function MyLearningTab({ courses }: { courses: MyMentorCourse[] }) {
  const { t } = useTranslation('courseMentor');
  const [details, setDetails] = useState<Record<string, StudentCourse>>({});

  useEffect(() => {
    let cancelled = false;
    courses.forEach((c) => {
      getStudentCourse(c.courseId)
        .then((d) => !cancelled && setDetails((prev) => ({ ...prev, [c.courseId]: d })))
        .catch(() => undefined);
    });
    return () => { cancelled = true; };
  }, [courses]);

  if (courses.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-cdc-border p-8 text-center">
        <p className="text-sm text-cdc-muted mb-3">{t('command.learning.empty')}</p>
        <Link href="/dashboard/tools/course-mentor/learn" className="inline-flex rounded-xl bg-cdc-primary px-4 py-2.5 text-sm font-bold text-white no-underline">{t('command.learning.join')}</Link>
      </div>
    );
  }

  return (
    <div className="grid gap-3">
      {courses.map((c) => {
        const d = details[c.courseId];
        const unlocked = d ? d.lessons.filter((l) => !l.locked).length : null;
        const score = d?.progress.averageScore ?? null;
        const tone = masteryTone(score === null ? null : Math.round(score));
        return (
          <article key={c.courseId} className="rounded-2xl border border-cdc-border bg-cdc-surface p-4 flex flex-wrap items-center gap-x-6 gap-y-2">
            <div className="flex-1 min-w-[12rem]">
              <p className="font-extrabold text-cdc-ink">{c.title}</p>
              <p className="text-xs text-cdc-muted">{t('learn.progressShort', { done: c.completedLessons, total: c.lessonCount })}</p>
            </div>
            <p className="text-sm text-cdc-ink">{t('command.learning.unlockedDays')}: <span className="font-extrabold">{unlocked === null ? '…' : `${unlocked} / ${c.lessonCount}`}</span></p>
            <p className="text-sm text-cdc-ink">{t('command.learning.mastery')}: <span className={`font-extrabold ${tone.text}`}>{score === null ? '—' : `${Math.round(score)}%`}</span></p>
            <Link href={`/dashboard/tools/course-mentor/learn/${c.courseId}`} className="inline-flex items-center gap-1.5 rounded-xl bg-cdc-primary px-4 py-2.5 text-sm font-bold text-white no-underline">
              {t('command.learning.continue')}<ArrowRight className="w-4 h-4" aria-hidden />
            </Link>
          </article>
        );
      })}
    </div>
  );
}
