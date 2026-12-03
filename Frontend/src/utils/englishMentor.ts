const NAMES: Record<string, string> = {
  ka: 'ინგლისური ენის მენტორი', en: 'English Language Mentor',
  de: 'Englischmentor', es: 'Mentor de inglés', fr: 'Mentor en anglais',
  uk: 'Ментор англійської мови', tr: 'İngilizce Mentoru',
  hy: 'Անգլերենի մենթոր', az: 'İngilis dili mentoru',
};

/** Preserve custom CMS names, while replacing the retired brand in saved titles. */
export function englishMentorName(locale: string | undefined, savedTitle?: string): string {
  const title = savedTitle?.trim();
  return title && !/\bIMIAKO\b/i.test(title) ? title : NAMES[locale ?? 'en'] ?? NAMES.en;
}
