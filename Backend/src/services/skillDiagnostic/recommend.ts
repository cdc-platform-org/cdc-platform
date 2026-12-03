/**
 * Free skill diagnostic - which CDC courses to suggest after the report.
 * Exports: CourseRecommendation, rankCourses, recommendCourses.
 *
 * Only PUBLISHED courses, matched to the track by its keywords (title counts more than category and description); when nothing fits, the most
 * popular published courses are offered instead, so the result screen always has a next step. Deterministic, one small query, no AI.
 */
import { prisma } from '../../lib/prisma';
import { DiagnosticLang, TrackDef } from '../../data/skillDiagnostic';

export interface CourseRecommendation {
  courseId: string;
  title: string;
  category: string | null;
  thumbnailUrl: string | null;
  reason: 'MATCH' | 'POPULAR';
}

interface CourseRow {
  id: string;
  title: string;
  titleEn: string | null;
  category: string | null;
  description: string;
  thumbnailUrl: string | null;
  enrolled: number;
}

const count = (haystack: string, words: readonly string[]) => words.filter((word) => haystack.includes(word)).length;

/** Pure ranking (tested without a database): keyword score first, enrollments as the tie-break, popularity when nothing matches. */
export function rankCourses(rows: readonly CourseRow[], track: TrackDef, lang: DiagnosticLang, limit: number): CourseRecommendation[] {
  const words = track.courseKeywords.map((word) => word.toLowerCase());
  const scored = rows.map((row) => ({
    row,
    score: 3 * count(`${row.title} ${row.titleEn ?? ''}`.toLowerCase(), words) + 2 * count((row.category ?? '').toLowerCase(), words) + count(row.description.toLowerCase(), words),
  }));
  const matched = scored.filter((item) => item.score > 0).sort((a, b) => b.score - a.score || b.row.enrolled - a.row.enrolled);
  const picked = matched.length > 0 ? matched : [...scored].sort((a, b) => b.row.enrolled - a.row.enrolled);
  const reason = matched.length > 0 ? 'MATCH' : 'POPULAR';
  return picked.slice(0, limit).map(({ row }) => ({
    courseId: row.id,
    title: lang === 'en' && row.titleEn ? row.titleEn : row.title,
    category: row.category,
    thumbnailUrl: row.thumbnailUrl,
    reason,
  }));
}

export async function recommendCourses(track: TrackDef, lang: DiagnosticLang, limit = 3): Promise<CourseRecommendation[]> {
  const courses = await prisma.course.findMany({
    where: { status: 'PUBLISHED' },
    select: { id: true, title: true, titleEn: true, category: true, description: true, thumbnailUrl: true, _count: { select: { enrollments: true } } },
    take: 300,
  });
  return rankCourses(courses.map((course) => ({ ...course, enrolled: course._count.enrollments })), track, lang, limit);
}
