import SimpleSiteLayout from '@/src/components/layout/SimpleSiteLayout';
import LegalSections from '@/src/components/layout/LegalSections';
import { privacyPolicy } from '@/src/data/legal';
import { merchantInfo } from '@/src/data/merchantInfo';
import { useRouter } from 'next/router';
import { analyticsSection } from '@/src/data/legal/analytics';
import type { FullLocale } from '@/src/data/legal';

const heading = { ka: 'კონფიდენციალურობის პოლიტიკა', en: 'Privacy Policy' };
const updatedLabel = { ka: 'ბოლო განახლება', en: 'Last updated' };

export default function PrivacyPolicyPage() {
  const router = useRouter();
  const locale = router.locale && Object.prototype.hasOwnProperty.call(analyticsSection, router.locale) ? router.locale as FullLocale : 'ka';
  return (
    <SimpleSiteLayout
      titleKa={heading.ka}
      titleEn={heading.en}
      descriptionKa="როგორ აგროვებს, იყენებს და იცავს CDC პლატფორმა თქვენს პერსონალურ მონაცემებს."
      descriptionEn="How the CDC Platform collects, uses, and protects your personal data."
    >
      {() => {
        const l = locale === 'ka' ? 'ka' : 'en';
        return (
          <>
            <h1 className="text-3xl font-black mb-2">{heading[l]}</h1>
            <p className="text-xs text-slate-500 mb-2">
              {updatedLabel[l]}: 2026-11-30
            </p>
            <p className="text-xs text-slate-500 mb-10">
              {merchantInfo.orgNameKa} / {merchantInfo.orgNameEn} — {l === 'ka' ? 'ს/კ' : 'ID Code'} {merchantInfo.identificationCode}
            </p>
            <LegalSections sections={[...privacyPolicy[l], analyticsSection[locale]]} />
          </>
        );
      }}
    </SimpleSiteLayout>
  );
}
