/**
 * /ai-tutor: public landing page of the "AI რეპეტიტორი" (AI Tutor) feature. Same block as on the homepage
 * (components/home/AiTutorSection); the buttons lead into the Course Mentor tool.
 */
import { GetStaticProps } from 'next';
import SimpleSiteLayout from '../src/components/layout/SimpleSiteLayout';
import AiTutorSection from '../src/components/home/AiTutorSection';
import { serverSideTranslations } from 'next-i18next/serverSideTranslations';

export default function AiTutorPage() {
  return (
    <SimpleSiteLayout
      ogCard="ai-tutor"
      titleKa="AI რეპეტიტორი"
      titleEn="AI Tutor"
      descriptionKa="პირადი AI რეპეტიტორი 24/7: ადაპტიური პრაქტიკა სუსტ თემებზე, ღრმა თეორია, ტესტები და მასწავლებლის ანალიტიკა."
      descriptionEn="A personal AI tutor 24/7: adaptive practice on weak spots, deep theory, tests and teacher analytics."
    >
      {() => (
        <main className="px-4 pb-16">
          <AiTutorSection headingLevel={1} />
        </main>
      )}
    </SimpleSiteLayout>
  );
}

export const getStaticProps: GetStaticProps = async ({ locale }) => ({
  props: { ...(await serverSideTranslations(locale ?? 'ka', ['common'])) },
});
