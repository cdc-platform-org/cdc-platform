/**
 * Mentor command centre — data layer. One hook gathers everything the panel and
 * the /dashboard widget show: the teacher's courses (each course with its join
 * code is one group/cohort), per-course class overview + analytics for ACTIVE
 * courses, and the courses the user is enrolled in as a student. Rendering lives
 * in the sibling components; the API clients are in services/courseMentorService.ts.
 */
import { useCallback, useEffect, useState } from 'react';
import {
  ClassOverview,
  CourseAnalytics,
  MentorCourseListItem,
  MyMentorCourse,
  getClassOverview,
  getCourseAnalytics,
  listCourses,
  listMyMentorCourses,
} from '../../../../services/courseMentorService';

/** Mastery bar: below this a student needs a remediation loop. */
export const MASTERY_TARGET = 80;
// Analytics fan out one request pair per course; cap so a huge account cannot flood the API.
const MAX_DETAILED_COURSES = 12;

export interface CourseRollup {
  course: MentorCourseListItem;
  overview: ClassOverview | null;
  analytics: CourseAnalytics | null;
  students: number;
  totalLessons: number;
  /** Lessons a student can open now: the calendar-due ones or the teacher's unlock, whichever is further. */
  unlockedLessons: number;
  avgMastery: number | null;
  remediation: number;
}

export interface MentorKpi {
  activeCourses: number;
  groups: number;
  students: number;
  avgMastery: number | null;
  remediation: number;
}

export interface MentorCommandData {
  loading: boolean;
  /** False when the teacher API answered 403 (no seat on the tool): the user can still study as a student. */
  teacherAccess: boolean;
  teacherCourses: CourseRollup[];
  studentCourses: MyMentorCourse[];
  kpi: MentorKpi;
  reload: () => void;
}

const average = (values: number[]): number | null =>
  values.length ? Math.round(values.reduce((a, b) => a + b, 0) / values.length) : null;

async function rollup(course: MentorCourseListItem): Promise<CourseRollup> {
  const [overview, analytics] = await Promise.all([
    getClassOverview(course.id).catch(() => null),
    getCourseAnalytics(course.id).catch(() => null),
  ]);
  const active = overview?.students.filter((s) => s.active) ?? [];
  const mastery = (analytics?.students ?? []).map((s) => s.quizAvg).filter((v): v is number => v !== null);
  return {
    course,
    overview,
    analytics,
    students: active.length,
    totalLessons: overview?.totalLessons ?? course._count.lessons,
    unlockedLessons: overview ? Math.min(overview.totalLessons, Math.max(overview.dueLessons, overview.groupUnlockedThrough)) : 0,
    avgMastery: average(mastery),
    remediation: mastery.filter((v) => v < MASTERY_TARGET).length,
  };
}

export function useMentorCommandData(): MentorCommandData {
  const [loading, setLoading] = useState(true);
  const [teacherCourses, setTeacherCourses] = useState<CourseRollup[]>([]);
  const [studentCourses, setStudentCourses] = useState<MyMentorCourse[]>([]);
  const [teacherAccess, setTeacherAccess] = useState(true);
  const [nonce, setNonce] = useState(0);
  const reload = useCallback(() => setNonce((n) => n + 1), []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    (async () => {
      // A user without the tool seat gets 403 on the teacher list — that just means "no teacher side".
      let locked = false;
      const [mine, learning] = await Promise.all([
        listCourses().catch((err) => {
          locked = (err as { response?: { status?: number } })?.response?.status === 403;
          return [] as MentorCourseListItem[];
        }),
        listMyMentorCourses().catch(() => [] as MyMentorCourse[]),
      ]);
      const visible = mine.filter((c) => c.status !== 'ARCHIVED');
      const detailIds = new Set(visible.filter((c) => c.status === 'ACTIVE').slice(0, MAX_DETAILED_COURSES).map((c) => c.id));
      const rolled = await Promise.all(
        visible.map((c) =>
          detailIds.has(c.id)
            ? rollup(c)
            : Promise.resolve<CourseRollup>({ course: c, overview: null, analytics: null, students: 0, totalLessons: c._count.lessons, unlockedLessons: 0, avgMastery: null, remediation: 0 }),
        ),
      );
      if (cancelled) return;
      setTeacherAccess(!locked);
      setTeacherCourses(rolled);
      setStudentCourses(learning);
      setLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [nonce]);

  const active = teacherCourses.filter((c) => c.course.status === 'ACTIVE');
  const masteries = active.flatMap((c) => (c.analytics?.students ?? []).map((s) => s.quizAvg)).filter((v): v is number => v !== null);
  const kpi: MentorKpi = {
    activeCourses: active.length,
    groups: active.length,
    students: active.reduce((sum, c) => sum + c.students, 0),
    avgMastery: average(masteries),
    remediation: masteries.filter((v) => v < MASTERY_TARGET).length,
  };
  return { loading, teacherAccess, teacherCourses, studentCourses, kpi, reload };
}
