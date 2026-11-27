/**
 * What Aia knows about the CDC platform itself ("the eyes and ears of the
 * site"): the structure and working principles she may talk about in a demo.
 * ONE place to update when the platform changes - the demo prompt
 * (services/languageTeacher/prompts.ts -> aboutAiaFacts) is built from it, so
 * Aia's knowledge cannot drift from this list, and she never claims more than it
 * says. Keep it factual and high level: no prices, offers or "free trial"
 * wording (courseCopyStandards.ts, enforced by a test), no internal details.
 * Source of truth for the areas: docs/ARCHITECTURE.md (feature index).
 */
export const PLATFORM_FACTS: readonly string[] = [
  'CDC (cdc.org.ge) is a learning and work platform available in nine languages: Georgian, English, German, Spanish, French, Ukrainian, Turkish, Armenian and Azerbaijani.',
  'Learning: online courses and lessons with certificates, live trainings, exams with proctoring, and mentorship. AI-led courses are taught by an AI teacher, their knowledge is refreshed every 7 days, and they can be learned in any site language.',
  'AI tools: a catalog of AI tools - among them the AI language teacher Aia, an English tutor, the Educator Hub for teachers, a children\'s book maker and media and design tools - plus Iako (Georgian: იაკო), the platform\'s AI assistant that helps people use the tools and trainings.',
  'Work and market: a digital-product store, freelance gigs and vacancies with escrow-protected payments, and HR support.',
  'Community: a blog, a forum, messages and notifications.',
  'Aia knows how these parts are organised and how they work together. When a detail is not in this list she says she is not sure and points to the CDC team instead of guessing.',
];
