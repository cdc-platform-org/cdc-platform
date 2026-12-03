import { useRouter } from 'next/router';
import SimpleSiteLayout from '@/src/components/layout/SimpleSiteLayout';
import LegalSections from '@/src/components/layout/LegalSections';
import { termsAndConditions, FullLocale } from '@/src/data/legal';
import { merchantInfo } from '@/src/data/merchantInfo';
import { analyticsSection } from '@/src/data/legal/analytics';

const heading = { ka: 'წესები და პირობები', en: 'Terms & Conditions' };
const updatedLabel = { ka: 'ბოლო განახლება', en: 'Last updated' };

// Localized heading/"last updated" label for every site locale. The body
// itself exists in ka and en only (see TRANSLATION_NOTICE below).
const pageHeading: Record<FullLocale, string> = {
  ka: 'წესები და პირობები',
  en: 'Terms & Conditions',
  de: 'Allgemeine Geschäftsbedingungen',
  es: 'Términos y Condiciones',
  fr: 'Conditions Générales',
  uk: 'Умови та Положення',
  tr: 'Şartlar ve Koşullar',
  hy: 'Պայմաններ և Դրույթներ',
  az: 'Şərtlər və Qaydalar',
};
const pageUpdatedLabel: Record<FullLocale, string> = {
  ka: 'ბოლო განახლება',
  en: 'Last updated',
  de: 'Zuletzt aktualisiert',
  es: 'Última actualización',
  fr: 'Dernière mise à jour',
  uk: 'Останнє оновлення',
  tr: 'Son güncelleme',
  hy: 'Վերջին թարմացումը',
  az: 'Son yenilənmə',
};
const idCodeLabel: Record<FullLocale, string> = {
  ka: 'ს/კ',
  en: 'ID Code',
  de: 'ID-Nr.',
  es: 'Cód. de ID',
  fr: 'N° d\'identification',
  uk: 'Ідент. код',
  tr: 'Kimlik Kodu',
  hy: 'ID Կոդ',
  az: 'ID Kodu',
};

// Only ka/en terms are maintained (see src/data/legal/index.ts); other
// locales read the current English text instead of an outdated translation.
const TRANSLATION_NOTICE = 'The Georgian and English versions are the official texts. The existing terms are shown in English below; the analytics section is also provided in your selected language.';

function isFullLocale(locale: string | undefined): locale is FullLocale {
  return !!locale && locale in pageHeading;
}

export default function TermsPage() {
  const router = useRouter();
  const locale: FullLocale = isFullLocale(router.locale) ? router.locale : 'ka';

  return (
    <SimpleSiteLayout
      titleKa={heading.ka}
      titleEn={heading.en}
      descriptionKa="CDC პლატფორმის გამოყენების წესები და პირობები — რეგისტრაცია, გადახდები, კურსებზე წვდომა და მომხმარებლის ვალდებულებები."
      descriptionEn="CDC Platform's terms and conditions covering registration, payments, course access, and user obligations."
    >
      {() => (
        <>
          <h1 className="text-3xl font-black mb-2">{pageHeading[locale]}</h1>
          <p className="text-xs text-slate-500 mb-2">
            {pageUpdatedLabel[locale]}: 2026-11-30
          </p>
          <p className="text-xs text-slate-500 mb-10">
            {merchantInfo.orgNameKa} / {merchantInfo.orgNameEn} — {idCodeLabel[locale]} {merchantInfo.identificationCode}
          </p>
          {locale !== 'ka' && locale !== 'en' && (
            <p className="text-xs text-amber-500 mb-8">{TRANSLATION_NOTICE}</p>
          )}
          <LegalSections sections={[...(locale === 'ka' ? termsAndConditions.ka : termsAndConditions.en), analyticsSection[locale]]} />
        </>
      )}
    </SimpleSiteLayout>
  );
}
