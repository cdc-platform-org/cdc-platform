/**
 * /dashboard/my-learning/[courseId] - one personal course: Aia's syllabus (modules -> lessons), the goal, the deadline, the priority
 * controls and the way into each lesson. A saved idea or a course without access is a read-only syllabus preview.
 */
import { GetServerSideProps } from 'next';
import { useRouter } from 'next/router';
import { serverSideTranslations } from 'next-i18next/serverSideTranslations';
import CourseOverview from '../../../src/components/personalCourses/CourseOverview';
import MyLearningLayout from '../../../src/components/personalCourses/MyLearningLayout';

export default function MyLearningCoursePage() {
  const { query } = useRouter();
  const courseId = typeof query.courseId === 'string' ? query.courseId : '';
  return <MyLearningLayout backHref="/dashboard/my-learning">{courseId && <CourseOverview courseId={courseId} />}</MyLearningLayout>;
}

export const getServerSideProps: GetServerSideProps = async ({ locale }) => ({
  props: { ...(await serverSideTranslations(locale ?? 'ka', ['common', 'personalCourses'])) },
});
