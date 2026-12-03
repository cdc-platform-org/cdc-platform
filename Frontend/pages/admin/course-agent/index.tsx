// /admin/course-agent — pick a course to manage its AI teacher agent (weekly knowledge refresh, sources,
// versions). Management page: /admin/course-agent/[courseId].
import { useEffect, useState } from 'react';
import Head from 'next/head';
import Link from 'next/link';
import { Bot } from 'lucide-react';
import AdminGuard from '../../../src/components/admin/AdminGuard';
import AdminLayout from '../../../src/components/admin/AdminLayout';
import { getCourses } from '../../../src/services/courseService';
import type { Course } from '../../../src/types/lms';

function CourseAgentList() {
  const [courses, setCourses] = useState<Course[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getCourses(true).then(setCourses).catch(() => setError('კურსები ვერ ჩაიტვირთა.'));
  }, []);

  return (
    <>
      <Head><title>AI კურსის აგენტი | ადმინი</title></Head>
      <div className="sm:p-6 max-w-4xl mx-auto space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2"><Bot className="w-6 h-6 text-indigo-600" /> AI კურსის აგენტი</h1>
          <p className="text-sm text-gray-500 mt-1">აირჩიეთ კურსი, რომელსაც AI მასწავლებელი უძღვება: ცოდნის 7-დღიანი განახლება, წყაროები, ვერსიები.</p>
        </div>
        {error && <p className="text-sm text-red-600">{error}</p>}
        {!courses && !error && <p className="text-sm text-gray-400">იტვირთება…</p>}
        {courses && (
          <ul className="divide-y divide-gray-200 rounded-xl border border-gray-200 bg-white">
            {courses.map((c) => (
              <li key={c.id}>
                <Link href={`/admin/course-agent/${c.id}`} className="flex items-center justify-between gap-3 px-4 py-3 text-sm text-gray-900 no-underline hover:bg-gray-50">
                  <span className="font-semibold">{c.title}</span>
                  <span className="text-xs text-gray-500">{c.category}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}

export default function AdminCourseAgentListPage() {
  return (
    <AdminGuard requiredTiers={['SUPER_ADMIN', 'MANAGER']}>
      <AdminLayout responsive>
        <CourseAgentList />
      </AdminLayout>
    </AdminGuard>
  );
}
