// Language choice for the A4 certificate (one of the platform's 9 languages, never mixed), shown inside each "confirm your
// name" dialog before the one allowed download. Own 9-language dictionary (the three dialogs use different
// translation setups). The server prints exactly what is chosen: Backend services/learning/certificateA4Service.ts.
import { useState } from 'react';
import { useRouter } from 'next/router';
import { isValidEnglishName, transliterateGeorgian } from '../../utils/georgianTransliteration';

export const CERTIFICATE_LANGUAGES = [
  { id: 'ka', label: 'ქართული' }, { id: 'en', label: 'English' }, { id: 'de', label: 'Deutsch' },
  { id: 'es', label: 'Español' }, { id: 'fr', label: 'Français' }, { id: 'uk', label: 'Українська' },
  { id: 'tr', label: 'Türkçe' }, { id: 'hy', label: 'Հայերեն' }, { id: 'az', label: 'Azərbaycanca' },
] as const;
export type CertificateLang = (typeof CERTIFICATE_LANGUAGES)[number]['id'];

interface Copy { title: string; hint: string; nameLabel: string; nameHint: string }

const COPY: Record<string, Copy> = {
  en: { title: 'Certificate language', hint: "A4, 2 pages: the certificate, then the course details, the competences developed and the assessment. You can download it in as many languages as you like, one at a time.", nameLabel: 'English name on the certificate', nameHint: 'Spelling as in your passport. Without an English name in your profile we transliterated your Georgian name; correct it if needed.' },
  ka: { title: 'სერტიფიკატის ენა', hint: "A4, 2 გვერდი: სერტიფიკატი და მეორე გვერდზე კურსის დეტალები, კომპეტენციები და შეფასება. ჩამოტვირთვა შეგიძლია ნებისმიერ ენაზე, სათითაოდ, შეზღუდვის გარეშე.", nameLabel: 'ინგლისური სახელი სერტიფიკატზე', nameHint: 'დაწერე პასპორტის მიხედვით. პროფილში ინგლისური სახელი არ გაქვს, ამიტომ ქართული სახელი ავტომატურად გადავიყვანეთ ლათინურზე; საჭიროების შემთხვევაში შეასწორე.' },
  de: { title: 'Sprache des Zertifikats', hint: "A4, 2 Seiten: das Zertifikat, dann Kursdetails, entwickelte Kompetenzen und Bewertung. Du kannst es in beliebig vielen Sprachen herunterladen, jeweils einzeln.", nameLabel: 'Englischer Name auf dem Zertifikat', nameHint: 'Schreibweise wie im Reisepass. Ohne englischen Namen im Profil haben wir deinen georgischen Namen transliteriert; korrigiere ihn bei Bedarf.' },
  es: { title: 'Idioma del certificado', hint: "A4, 2 páginas: el certificado y después los detalles del curso, las competencias y la evaluación. Puedes descargarlo en todos los idiomas que quieras, uno a uno.", nameLabel: 'Nombre en inglés del certificado', nameHint: 'Escríbelo como en tu pasaporte. Sin nombre en inglés en tu perfil, hemos transliterado tu nombre georgiano; corrígelo si hace falta.' },
  fr: { title: 'Langue du certificat', hint: "A4, 2 pages : le certificat, puis les détails du cours, les compétences et l’évaluation. Vous pouvez le télécharger dans autant de langues que vous le souhaitez, une à la fois.", nameLabel: 'Nom en anglais sur le certificat', nameHint: 'Orthographe du passeport. Sans nom anglais dans votre profil, nous avons translittéré votre nom géorgien ; corrigez-le si besoin.' },
  hy: { title: 'Վկայականի լեզուն', hint: "A4, 2 էջ՝ վկայականը, ապա դասընթացի մանրամասները, իրավասությունները և գնահատումը։ Կարող ես ներբեռնել ցանկացած լեզվով՝ հերթով, առանց սահմանափակման։", nameLabel: 'Անգլերեն անունը վկայականում', nameHint: 'Գրիր անձնագրի համաձայն։ Պրոֆիլում անգլերեն անուն չկա, ուստի վրացերեն անունը տառադարձվել է. անհրաժեշտության դեպքում ուղղիր։' },
  tr: { title: 'Sertifika dili', hint: "A4, 2 sayfa: sertifika, ardından kurs ayrıntıları, yetkinlikler ve değerlendirme. İstediğiniz kadar dilde, tek tek indirebilirsiniz.", nameLabel: 'Sertifikadaki İngilizce ad', nameHint: 'Pasaporttaki yazımla yazın. Profilinizde İngilizce ad yok, Gürcüce adınızı Latin harflerine çevirdik; gerekirse düzeltin.' },
  az: { title: 'Sertifikatın dili', hint: "A4, 2 səhifə: sertifikat, sonra kursun təfərrüatları, səriştələr və qiymətləndirmə. İstədiyiniz qədər dildə, tək-tək yükləyə bilərsiniz.", nameLabel: 'Sertifikatdakı ingiliscə ad', nameHint: 'Pasportdakı kimi yazın. Profilinizdə ingiliscə ad yoxdur, gürcücə adınızı latın hərflərinə çevirdik; lazım olsa düzəldin.' },
  uk: { title: 'Мова сертифіката', hint: "A4, 2 сторінки: сертифікат, а потім деталі курсу, компетентності та оцінювання. Завантажувати можна будь-якою мовою, по одній, без обмежень.", nameLabel: 'Англійське ім’я в сертифікаті', nameHint: 'Пишіть як у паспорті. В профілі немає англійського імені, тому грузинське ім’я транслітеровано; за потреби виправте.' },
};

/**
 * The English name to print on the English version: what the student typed, else the profile's English name, else a
 * transliteration of the Georgian one (shown pre-filled so it can be corrected). `valid` gates the download button.
 */
export function useCertificateNameEn(georgianName: string, profileNameEn: string | null) {
  const [edited, setEdited] = useState<string | null>(null);
  const nameEn = edited ?? profileNameEn ?? transliterateGeorgian(georgianName);
  return { nameEn, setNameEn: setEdited, valid: isValidEnglishName(nameEn) };
}

interface PickerProps {
  value: CertificateLang;
  onChange: (lang: CertificateLang) => void;
  nameEn: string;
  onNameEnChange: (name: string) => void;
}

export default function CertificateLanguagePicker({ value, onChange, nameEn, onNameEnChange }: PickerProps) {
  const { locale } = useRouter();
  const copy = COPY[locale ?? 'ka'] ?? COPY.en;
  return (
    <fieldset className="mb-5 border-0 p-0" data-testid="certificate-language">
      <legend className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">{copy.title}</legend>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as CertificateLang)}
        aria-label={copy.title}
        data-testid="certificate-language-select"
        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
      >
        {CERTIFICATE_LANGUAGES.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
      </select>
      {value !== 'ka' && (
        <label className="mt-3 block text-xs font-bold text-slate-600 dark:text-slate-300">
          {copy.nameLabel}
          <input
            type="text"
            value={nameEn}
            maxLength={79}
            onChange={(e) => onNameEnChange(e.target.value)}
            aria-invalid={!isValidEnglishName(nameEn)}
            data-testid="certificate-name-en"
            className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
          />
          <span className="mt-1 block text-[11px] font-normal leading-relaxed text-slate-500 dark:text-slate-400">{copy.nameHint}</span>
        </label>
      )}
      <p className="mt-2 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">{copy.hint}</p>
    </fieldset>
  );
}
