import { useEffect, useState } from 'react';
import { useRouter } from 'next/router';
import { getSiteContent } from '../services/siteContentService';
import type { ToolCatalogContent } from '../types/siteContent';
import { englishMentorName } from '../utils/englishMentor';

/** The catalog's public title is also used on the homepage and inside the tool. */
export function useEnglishMentorName() {
  const { locale } = useRouter();
  const [titles, setTitles] = useState<{ ka?: string; en?: string }>({});
  useEffect(() => {
    let active = true;
    getSiteContent<ToolCatalogContent>('tool-catalog').then(row => {
      const tool = row?.content?.tools?.find(entry => entry.slug === 'english-tutor');
      if (active) setTitles({ ka: tool?.titleKa, en: tool?.titleEn });
    }).catch(() => {});
    return () => { active = false; };
  }, []);
  return englishMentorName(locale, locale === 'ka' ? titles.ka : titles.en);
}
