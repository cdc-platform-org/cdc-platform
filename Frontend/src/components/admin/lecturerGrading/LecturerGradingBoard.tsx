/**
 * Lecturer grading screen: pick a course, search, grade. Students still waiting for a grade come first.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import Head from 'next/head';
import { GradableCourse, GradingPage, getGradableCourses, getGradingStudents } from '../../../services/readinessPassportService';
import { at, atf } from '../../../i18n/admin';
import StudentGradeCard from './StudentGradeCard';

export default function LecturerGradingBoard() {
  const [courses, setCourses] = useState<GradableCourse[] | null>(null);
  const [courseId, setCourseId] = useState('');
  const [typed, setTyped] = useState('');
  const [query, setQuery] = useState({ search: '', page: 1 });
  const [data, setData] = useState<GradingPage | null>(null);
  const [failed, setFailed] = useState(false);
  // Only the newest request may fill the list (switching course quickly must not show the previous one's students).
  const latest = useRef(0);

  useEffect(() => {
    getGradableCourses()
      .then((list) => {
        setCourses(list);
        setCourseId((current) => current || (list[0]?.id ?? ''));
      })
      .catch(() => setFailed(true));
  }, []);

  const load = useCallback(async () => {
    if (!courseId) return;
    const request = ++latest.current;
    setFailed(false);
    try {
      const page = await getGradingStudents(courseId, query.search, query.page);
      if (request === latest.current) setData(page);
    } catch {
      if (request === latest.current) setFailed(true);
    }
  }, [courseId, query]);

  useEffect(() => {
    load();
  }, [load]);

  // A save can finish after the course, search or page changed: it must reload what is on screen NOW.
  const reload = useRef(load);
  reload.current = load;

  const pickCourse = (id: string) => {
    setData(null);
    setTyped('');
    setQuery({ search: '', page: 1 });
    setCourseId(id);
  };

  return (
    <>
      <Head>
        <title>{at('Lecturer Grading | Admin')}</title>
      </Head>
      <div className="max-w-4xl">
        <div className="mb-6">
          <h1 className="text-2xl font-semibold text-gray-900">{at('Lecturer Grading')}</h1>
          <p className="text-sm text-gray-500 mt-1">{atf('The lecturer score is one of the four readiness parts. The certificate exam needs {0}% readiness and every lesson completed.', data?.threshold ?? 90)}</p>
        </div>

        {courses && courses.length === 0 && <p className="text-sm text-gray-500">{at('No course with an exam yet.')}</p>}
        {courses && courses.length > 0 && (
          <form
            className="flex flex-col sm:flex-row gap-2 mb-4"
            onSubmit={(e) => {
              e.preventDefault();
              setQuery({ search: typed.trim(), page: 1 });
            }}
          >
            <select value={courseId} onChange={(e) => pickCourse(e.target.value)} aria-label={at('Course')} className="sm:max-w-xs rounded-lg border border-gray-300 px-3 py-2 text-xs bg-white">
              {courses.map((c) => (
                <option key={c.id} value={c.id}>{c.title}</option>
              ))}
            </select>
            <input type="search" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={at('Search by name or email')} aria-label={at('Search by name or email')} className="flex-1 rounded-lg border border-gray-300 px-3 py-2 text-xs" />
            <button type="submit" className="text-xs font-medium px-3 py-2 rounded-lg border border-gray-200 bg-white text-gray-700">{at('Search')}</button>
          </form>
        )}

        {failed && <p role="alert" className="text-sm text-red-600">{at('Could not load. Try again.')}</p>}
        {!failed && courseId && !data && <p className="text-sm text-gray-400">{at('Loading…')}</p>}
        {data && data.students.length === 0 && <p className="text-sm text-gray-500">{at('No students here.')}</p>}
        {data && (
          <div className="space-y-3">
            {data.students.map((s) => (
              <StudentGradeCard key={`${courseId}:${s.studentId}`} courseId={courseId} student={s} onSaved={() => reload.current()} />
            ))}
          </div>
        )}

        {data && data.pages > 1 && (
          <div className="flex items-center gap-3 mt-4 text-xs text-gray-600">
            <button type="button" disabled={data.page <= 1} onClick={() => setQuery((q) => ({ ...q, page: data.page - 1 }))} className="px-3 py-1.5 rounded-lg border border-gray-200 bg-white disabled:opacity-40">{at('Previous')}</button>
            <span>{atf('Page {0} of {1}', data.page, data.pages)}</span>
            <button type="button" disabled={data.page >= data.pages} onClick={() => setQuery((q) => ({ ...q, page: data.page + 1 }))} className="px-3 py-1.5 rounded-lg border border-gray-200 bg-white disabled:opacity-40">{at('Next')}</button>
          </div>
        )}
      </div>
    </>
  );
}
