/**
 * /admin/lecturer-grading - the lecturer's 0-100 score, one of the four parts of exam readiness.
 * The list and the form live in src/components/admin/lecturerGrading/.
 */
import AdminGuard from '../../src/components/admin/AdminGuard';
import AdminLayout from '../../src/components/admin/AdminLayout';
import LecturerGradingBoard from '../../src/components/admin/lecturerGrading/LecturerGradingBoard';

export default function AdminLecturerGradingPage() {
  return (
    <AdminGuard requiredTiers={['SUPER_ADMIN', 'MANAGER']}>
      <AdminLayout>
        <LecturerGradingBoard />
      </AdminLayout>
    </AdminGuard>
  );
}
