/**
 * /dashboard/my-learning - "Lego Aia": the learner's own AI-built courses grouped by priority (Focus now / Parallel / Saved ideas),
 * with the "+ New learning goal / idea" button that opens Aia's short screening (?new=1 opens it straight away, used by the
 * dashboard's "My courses" tab). Backend: routes/personalCourses.ts. Not indexed (personal data).
 */
import { GetServerSideProps } from 'next';
import { serverSideTranslations } from 'next-i18next/serverSideTranslations';
import MyLearningLayout from '../../../src/components/personalCourses/MyLearningLayout';
import PersonalCoursesBoard from '../../../src/components/personalCourses/PersonalCoursesBoard';

export default function MyLearningPage() {
  return (
    <MyLearningLayout>
      <PersonalCoursesBoard />
    </MyLearningLayout>
  );
}

export const getServerSideProps: GetServerSideProps = async ({ locale }) => ({
  props: { ...(await serverSideTranslations(locale ?? 'ka', ['common', 'personalCourses'])) },
});
