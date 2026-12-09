/**
 * /dashboard/my-learning/lessons/[lessonId] - one lesson of a personal course: the lesson Aia wrote, practice, self-check quiz,
 * "mark as done" and the personal AI mentor beside it (it knows the learner's goal, level, deadline, this lesson and the progress).
 */
import { GetServerSideProps } from 'next';
import { useRouter } from 'next/router';
import { serverSideTranslations } from 'next-i18next/serverSideTranslations';
import LessonView from '../../../../src/components/personalCourses/LessonView';
import MyLearningLayout from '../../../../src/components/personalCourses/MyLearningLayout';

export default function MyLearningLessonPage() {
  const { query } = useRouter();
  const lessonId = typeof query.lessonId === 'string' ? query.lessonId : '';
  return (
    <MyLearningLayout backHref="/dashboard/my-learning" wide>
      {lessonId && <LessonView lessonId={lessonId} />}
    </MyLearningLayout>
  );
}

export const getServerSideProps: GetServerSideProps = async ({ locale }) => ({
  props: { ...(await serverSideTranslations(locale ?? 'ka', ['common', 'personalCourses', 'englishVoice'])) },
});
