// /admin/course-agent - the ready-made course agent (Aia's sibling). Two separate lists: ready-made AI courses
// (AI_AGENT_COURSE: built by the agent or led by the AI teacher) and live courses (LIVE_WORKSHOP, instructor-led).
// "New ready-made course" -> /admin/course-agent/new. Per course: AI teacher, sources and versions -> /admin/course-agent/[courseId].
// List UI: src/components/admin/readyCourses/CourseKindList.tsx.
import { useState } from 'react';
import Head from 'next/head';
import Link from 'next/link';
import { Bot, Plus } from 'lucide-react';
import AdminGuard from '../../../src/components/admin/AdminGuard';
import AdminLayout from '../../../src/components/admin/AdminLayout';
import CourseKindList from '../../../src/components/admin/readyCourses/CourseKindList';
import type { CourseKind } from '../../../src/services/readyCourseService';

const TABS: [CourseKind, string, string][] = [
  ['AI_READY_MADE', 'მზა AI კურსები', 'აგენტის აწყობილი ან AI მასწავლებლით მიმავალი კურსები: სტუდენტი საკუთარ ტემპში სწავლობს, ბოლოს AI გამოცდა და QR სერტიფიკატი.'],
  ['LIVE', 'ლაივ კურსები', 'ინსტრუქტორით მიმავალი კურსები (ჯგუფური, ლაივ შეხვედრებით). აქ მხოლოდ ჩანს, AI აგენტი მათ არ აწყობს.'],
];

function CourseAgentHome() {
  const [tab, setTab] = useState<CourseKind>('AI_READY_MADE');
  const active = TABS.find(([k]) => k === tab)!;
  return (
    <>
      <Head><title>მზა კურსების აგენტი | ადმინი</title></Head>
      <div className="sm:p-6 max-w-5xl mx-auto space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-gray-900 flex items-center gap-2"><Bot className="w-6 h-6 text-indigo-600" /> მზა კურსების აგენტი</h1>
            <p className="text-sm text-gray-500 mt-1 max-w-2xl">აიას დის აგენტი: ქმნის და ანახლებს მზა კურსებს მხოლოდ ცოდნის ცენტრის ვერიფიცირებული მასალიდან.</p>
          </div>
          <Link href="/admin/course-agent/new" className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white no-underline hover:bg-indigo-700">
            <Plus className="h-4 w-4" /> ახალი მზა კურსის შექმნა აგენტით
          </Link>
        </div>
        <div className="flex gap-2" role="tablist">
          {TABS.map(([kind, label]) => (
            <button key={kind} type="button" role="tab" aria-selected={tab === kind} onClick={() => setTab(kind)} className={`rounded-full border px-4 py-1.5 text-sm font-semibold ${tab === kind ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-gray-300 text-gray-600 hover:text-gray-900'}`}>
              {label}
            </button>
          ))}
        </div>
        <p className="text-xs text-gray-500">{active[2]}</p>
        <CourseKindList kind={tab} />
      </div>
    </>
  );
}

export default function AdminCourseAgentListPage() {
  return (
    <AdminGuard requiredTiers={['SUPER_ADMIN', 'MANAGER']}>
      <AdminLayout responsive>
        <CourseAgentHome />
      </AdminLayout>
    </AdminGuard>
  );
}
