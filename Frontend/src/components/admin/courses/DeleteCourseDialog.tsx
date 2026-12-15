/**
 * Delete-course confirmation. A SUPER_ADMIN additionally gets force delete (any status, students and payments
 * included), gated behind an explicit checkbox. The deletion rules live in the backend (routes/courses/catalog.ts).
 */
import { useState } from 'react';
import { Course } from '../../../types/lms';
import { deleteCourse } from '../../../services/courseService';

interface Props {
  course: Course;
  isSuperAdmin: boolean;
  onClose: () => void;
  onDeleted: (id: string) => void;
}

export function DeleteCourseDialog({ course, isSuperAdmin, onClose, onDeleted }: Props) {
  const [error, setError] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [confirmed, setConfirmed] = useState(false);

  const remove = async (force: boolean) => {
    setDeleting(true);
    setError('');
    try {
      await deleteCourse(course.id, force);
      onDeleted(course.id);
    } catch (err: any) {
      setError(err?.response?.data?.message || 'კურსის წაშლა ვერ მოხერხდა. სცადეთ ხელახლა.');
      setDeleting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-labelledby="delete-course-title">
      <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
        <h2 id="delete-course-title" className="text-lg font-bold text-gray-900">კურსის წაშლა: {course.title}</h2>
        <p className="mt-3 text-sm text-gray-700">წაიშლება კურსი, მისი სასწავლო პროგრამა და პროგრესი. თუ კურსს დაკავშირებული ჩანაწერები აქვს, ჩვეულებრივი წაშლა დაიბლოკება.</p>
        {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
        {isSuperAdmin && (
          <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-4">
            <p className="text-sm text-red-800">
              <b>იძულებითი წაშლა</b> შლის კურსს ნებისმიერ სტატუსში, ყველა ჩარიცხვასთან, სერტიფიკატთან, პროგრესთან, გადახდისა და თანხის დაბრუნების ჩანაწერებთან ერთად. მოქმედება შეუქცევადია.
              სტუდენტებს თანხა ავტომატურად არ დაუბრუნდებათ, ხოლო დაუსრულებელი საბანკო გადახდა შეიძლება მოგვიანებით მაინც ჩამოიჭრას. გადახდების ასლი ინახება აუდიტის ჟურნალში.
            </p>
            <label className="mt-3 flex items-start gap-2 text-sm font-semibold text-red-800">
              <input type="checkbox" checked={confirmed} disabled={deleting} onChange={(e) => setConfirmed(e.target.checked)} className="mt-0.5" />
              ვადასტურებ, რომ მინდა ამ კურსის და ყველა მასთან დაკავშირებული ჩანაწერის სამუდამოდ წაშლა
            </label>
          </div>
        )}
        <div className="mt-5 flex flex-wrap justify-end gap-3">
          <button type="button" disabled={deleting} onClick={onClose} className="rounded-lg border px-4 py-2 text-gray-700">გაუქმება</button>
          <button type="button" disabled={deleting} onClick={() => remove(false)} className="rounded-lg border border-red-300 px-4 py-2 text-red-700 disabled:opacity-50">წაშლა</button>
          {isSuperAdmin && (
            <button type="button" disabled={deleting || !confirmed} onClick={() => remove(true)} className="rounded-lg bg-red-700 px-4 py-2 text-white disabled:opacity-40">
              {deleting ? 'იშლება…' : 'იძულებით წაშლა'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
