/**
 * One student on the lecturer grading screen: the four readiness parts and the form for the lecturer's own score.
 */
import { useState } from 'react';
import { GradingStudent, saveLecturerGrade } from '../../../services/readinessPassportService';
import { at, atf } from '../../../i18n/admin';

export default function StudentGradeCard({ courseId, student, onSaved }: { courseId: string; student: GradingStudent; onSaved: () => void }) {
  const [score, setScore] = useState(student.graded ? String(student.lecturerScore) : '');
  const [note, setNote] = useState(student.lecturerNote ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const save = async () => {
    const value = Number(score);
    if (!score.trim() || !Number.isInteger(value) || value < 0 || value > 100) {
      setError(at('Enter a whole number from 0 to 100.'));
      return;
    }
    setSaving(true);
    setError('');
    try {
      await saveLecturerGrade(courseId, student.studentId, value, note.trim());
      onSaved();
    } catch {
      setError(at('The grade was not saved. The student may no longer have access to this course.'));
    } finally {
      setSaving(false);
    }
  };

  const parts: Array<[string, number]> = [
    [at('Attendance'), student.attendanceScore],
    [at('Assignments score'), student.assignmentsScore],
    [at('AI mentor'), student.aiMentorScore],
    [at('Lecturer'), student.lecturerScore],
    [at('Total'), student.totalScore],
  ];

  return (
    <div className="bg-white border border-gray-200 rounded-xl p-4">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <p className="text-sm font-semibold text-gray-900 break-words">
          {student.name} <span className="text-gray-400 font-normal">({student.email})</span>
        </p>
        <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded border ${student.eligibleForExam ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-amber-50 text-amber-700 border-amber-200'}`}>
          {student.eligibleForExam ? at('Readiness reached') : at('Readiness not reached')}
        </span>
      </div>
      <p className="text-xs text-gray-500 mt-1">{student.graded ? atf('Graded by {0}', student.lecturerName) : at('Not graded yet')}</p>
      <dl className="grid grid-cols-3 sm:grid-cols-5 gap-2 mt-3">
        {parts.map(([label, value]) => (
          <div key={label} className="rounded-lg bg-gray-50 px-2 py-1.5">
            <dt className="text-[10px] text-gray-500">{label}</dt>
            <dd className="text-sm font-semibold text-gray-900">{value}%</dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-col sm:flex-row gap-2 mt-3">
        <input
          type="number"
          min={0}
          max={100}
          value={score}
          onChange={(e) => setScore(e.target.value)}
          aria-label={at('Lecturer score (0-100)')}
          placeholder={at('Lecturer score (0-100)')}
          className="sm:w-48 rounded-lg border border-gray-300 px-3 py-2 text-xs"
        />
        <input
          type="text"
          maxLength={2000}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          aria-label={at('Comment for the student (optional)')}
          placeholder={at('Comment for the student (optional)')}
          className="flex-1 rounded-lg border border-gray-300 px-3 py-2 text-xs"
        />
        <button type="button" onClick={save} disabled={saving} className="text-xs font-medium text-white bg-indigo-600 px-3 py-2 rounded-lg hover:bg-indigo-700 disabled:opacity-60">
          {at('Save grade')}
        </button>
      </div>
      {error && <p role="alert" className="text-xs text-red-600 mt-2">{error}</p>}
    </div>
  );
}
