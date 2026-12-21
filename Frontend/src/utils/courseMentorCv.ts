/**
 * What the "CV / Experience" button on a live workshop's mentor card opens: the admin's experience summary (in a dialog),
 * an external CV link, or both. null = nothing to show, so no button is rendered and there is never a dead link.
 */
interface MentorCvSource {
  deliveryMode?: string | null;
  mentorName?: string | null;
  mentorCvUrl?: string | null;
  mentorExperience?: string | null;
  mentorExperienceEn?: string | null;
}
export interface MentorCv { url: string | null; experience: string | null }

const clean = (v: string | null | undefined) => v?.trim() || null;

/** A complete http(s) address: the same rule the API applies (Backend schemas/courseSchemas.ts). */
export function isHttpUrl(value: string): boolean {
  if (!/^https?:\/\//i.test(value)) return false;
  try {
    return !!new URL(value).hostname;
  } catch {
    return false;
  }
}

export function courseMentorCv(course: MentorCvSource, lang: string): MentorCv | null {
  // An AI-agent course is taught by Aia; its mentor name is not a person with a CV.
  if (course.deliveryMode === 'AI_AGENT_COURSE' || !clean(course.mentorName)) return null;
  const link = clean(course.mentorCvUrl);
  const url = link && isHttpUrl(link) ? link : null;
  const [first, second] = lang === 'ka' ? [course.mentorExperience, course.mentorExperienceEn] : [course.mentorExperienceEn, course.mentorExperience];
  const experience = clean(first) ?? clean(second);
  return url || experience ? { url, experience } : null;
}
