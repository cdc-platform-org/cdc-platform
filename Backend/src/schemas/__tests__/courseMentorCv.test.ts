// Mentor CV fields of a course: only complete http(s) links pass, '' clears a field, an omitted field stays untouched.
import { courseCreateSchema, courseUpdateSchema } from '../courseSchemas';

const newCourse = {
  title: 'Graphic design',
  description: 'A live workshop for beginners in design.',
  category: 'Design',
  originalPrice: 0,
  lessons: [{ title: 'Intro', content: 'Welcome to the course', durationMinutes: 1 }],
};

describe('course mentor CV fields', () => {
  it.each(['https://www.linkedin.com/in/mentor', 'http://example.com/cv.pdf', '  https://example.com/cv  '])('accepts the link %p', (v) => {
    const r = courseUpdateSchema.safeParse({ mentorCvUrl: v });
    expect(r.success && r.data.mentorCvUrl).toBe(v.trim());
  });

  it.each(['javascript:alert(1)', 'data:text/html,x', '/uploads/cv.pdf', '//evil.example', 'linkedin.com/in/mentor', 'https://'])('rejects the link %p', (v) => {
    expect(courseUpdateSchema.safeParse({ mentorCvUrl: v }).success).toBe(false);
    expect(courseCreateSchema.safeParse({ ...newCourse, mentorCvUrl: v }).success).toBe(false);
  });

  it('turns a blank value into null so the admin can clear it', () => {
    const r = courseUpdateSchema.safeParse({ mentorCvUrl: '', mentorExperience: '   ', mentorExperienceEn: null });
    expect(r.success && r.data).toEqual({ mentorCvUrl: null, mentorExperience: null, mentorExperienceEn: null });
  });

  it('leaves omitted fields out of an update, and an older create payload still passes', () => {
    const update = courseUpdateSchema.safeParse({ title: 'Some title' });
    expect(update.success && update.data.mentorCvUrl).toBeUndefined();
    expect(update.success && update.data.mentorExperience).toBeUndefined();
    expect(courseCreateSchema.safeParse(newCourse).success).toBe(true);
  });

  it('limits the summary length', () => {
    expect(courseUpdateSchema.safeParse({ mentorExperience: 'a'.repeat(5000) }).success).toBe(true);
    expect(courseUpdateSchema.safeParse({ mentorExperience: 'a'.repeat(5001) }).success).toBe(false);
  });
});
