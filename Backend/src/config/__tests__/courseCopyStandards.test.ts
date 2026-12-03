import { findForbiddenCopy, FREE_LESSONS_FORMULA, COURSE_COPY_RULES_TEXT } from '../courseCopyStandards';

describe('courseCopyStandards', () => {
  it('flags "free N-day trial" wording in every language', () => {
    expect(findForbiddenCopy('Start your free 7-day trial', 'en')).not.toHaveLength(0);
    expect(findForbiddenCopy('7-day free trial', 'en')).not.toHaveLength(0);
    expect(findForbiddenCopy('7-დღიანი უფასო საცდელი პერიოდი', 'ka')).not.toHaveLength(0);
    expect(findForbiddenCopy('7 Tage kostenlos testen', 'de')).not.toHaveLength(0);
    expect(findForbiddenCopy('Prueba gratuita de 7 días', 'es')).not.toHaveLength(0);
    expect(findForbiddenCopy('Essai gratuit de 7 jours', 'fr')).not.toHaveLength(0);
    expect(findForbiddenCopy('7-денна безкоштовна пробна версія', 'uk')).not.toHaveLength(0);
    expect(findForbiddenCopy('7 günlük ücretsiz deneme', 'tr')).not.toHaveLength(0);
    expect(findForbiddenCopy('7-օրյա անվճար փորձաշրջան', 'hy')).not.toHaveLength(0);
    expect(findForbiddenCopy('7 günlük pulsuz sınaq', 'az')).not.toHaveLength(0);
  });

  it('accepts the "free lessons for N days" formula in every language', () => {
    for (const [locale, formula] of Object.entries(FREE_LESSONS_FORMULA)) {
      expect(findForbiddenCopy(formula.replace('{{days}}', '7'), locale)).toEqual([]);
    }
  });

  it('exposes the rules for the assistant prompt', () => {
    expect(COURSE_COPY_RULES_TEXT).toContain('free lessons for N days');
    expect(COURSE_COPY_RULES_TEXT).toContain('უფასო გაკვეთილები');
  });
});
