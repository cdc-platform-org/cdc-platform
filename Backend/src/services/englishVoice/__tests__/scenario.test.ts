// English voice practice - the pure rules: which courses count as English, drill vs roleplay by lesson number, the role from the
// lesson topic, and the free phrase extraction from (mostly Georgian) lesson text.
import { LEARNER_ANSWERS_PER_SESSION, MAX_ROLEPLAY_REPLICAS, extractEnglishPhrases, isEnglishCourse, practiceModeFor, roleFor } from '../scenario';

test('English courses are recognised in every site language, others are not', () => {
  for (const t of ['Startup English', 'ბიზნეს ინგლისური', 'Английский для стартапов', 'Англійська мова', 'İngilizce konuşma', 'Business-Englisch', 'Inglés de negocios', 'Anglais des affaires', 'Biznes ingilis dili', 'Անգլերեն']) {
    expect(isEnglishCourse([t])).toBe(true);
  }
  expect(isEnglishCourse(['Photoshop for beginners', 'ვებ-პროგრამირება', null])).toBe(false);
});

test('every 3rd lesson is a roleplay, the rest are drills; a session is 12 replicas = 6 answers', () => {
  expect([1, 2, 3, 4, 5, 6, 7, 8, 9].map(practiceModeFor)).toEqual(['DRILL', 'DRILL', 'ROLEPLAY', 'DRILL', 'DRILL', 'ROLEPLAY', 'DRILL', 'DRILL', 'ROLEPLAY']);
  expect(practiceModeFor(0)).toBe('DRILL');
  expect(MAX_ROLEPLAY_REPLICAS).toBe(12);
  expect(LEARNER_ANSWERS_PER_SESSION).toBe(6);
});

test('the role follows the lesson topic, a partner by default', () => {
  expect(roleFor('Investor Q&A: MRR, ARR and runway')).toBe('INVESTOR');
  expect(roleFor('პროდუქტის დემო კლიენტისთვის')).toBe('CLIENT');
  expect(roleFor('Negotiation with a partner')).toBe('PARTNER');
  expect(roleFor('Cold outreach and networking')).toBe('CONTACT');
  expect(roleFor('Small talk at the office')).toBe('PARTNER');
});

test('English phrases are taken from Georgian lesson text for free: sentences of 3-14 words, no code, links or duplicates', () => {
  const text = [
    '## Key phrases (წარმოთქმის ვარჯიშისთვის)',
    '- We help small businesses save ten hours a week on invoicing.',
    '- Our MRR is twelve thousand dollars. We have eighteen months of runway.',
    '- We help small businesses save ten hours a week on invoicing.',
    'English terms: MRR, ARR, CAC',
    'ნახე https://example.com/some/long/path here now please',
    '<div class="x">not a phrase at all here</div>',
    'ჯერ ჰკითხე: "How do you handle this today?"',
  ].join('\n');
  expect(extractEnglishPhrases(text)).toEqual([
    'We help small businesses save ten hours a week on invoicing.',
    'Our MRR is twelve thousand dollars.',
    'We have eighteen months of runway.',
    'How do you handle this today?',
  ]);
  expect(extractEnglishPhrases(text, 2)).toHaveLength(2);
});
