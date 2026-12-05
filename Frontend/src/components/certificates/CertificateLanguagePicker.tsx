// Language choice for the A4 certificate (Georgian only / English only, never mixed), shown inside each "confirm your
// name" dialog before the one allowed download. Own 9-language dictionary (the three dialogs use different
// translation setups). The server prints exactly what is chosen: Backend services/learning/certificateA4Service.ts.
import { useState } from 'react';
import { useRouter } from 'next/router';
import { isValidEnglishName, transliterateGeorgian } from '../../utils/georgianTransliteration';

export type CertificateLang = 'ka' | 'en';

interface Copy { title: string; ka: string; en: string; hint: string; nameLabel: string; nameHint: string }

const COPY: Record<string, Copy> = {
  en: { title: 'Certificate language', ka: 'Georgian only', en: 'English only', hint: 'A4, 2 pages: the certificate, then the course details, the competences developed and the assessment. You can download it once, so choose the language now.', nameLabel: 'English name on the certificate', nameHint: 'Spelling as in your passport. Without an English name in your profile we transliterated your Georgian name; correct it if needed.' },
  ka: { title: 'სერტიფიკატის ენა', ka: 'მხოლოდ ქართული', en: 'მხოლოდ ინგლისური', hint: 'A4, 2 გვერდი: სერტიფიკატი და მეორე გვერდზე კურსის დეტალები, განვითარებული კომპეტენციები და შეფასება. ჩამოტვირთვა ერთხელ შეგიძლია, ამიტომ ენა ახლავე აირჩიე.', nameLabel: 'ინგლისური სახელი სერტიფიკატზე', nameHint: 'დაწერე პასპორტის მიხედვით. პროფილში ინგლისური სახელი არ გაქვს, ამიტომ ქართული სახელი ავტომატურად გადავიყვანეთ ლათინურზე; საჭიროების შემთხვევაში შეასწორე.' },
  de: { title: 'Sprache des Zertifikats', ka: 'Nur Georgisch', en: 'Nur Englisch', hint: 'A4, 2 Seiten: das Zertifikat und danach die Kursdetails mit den entwickelten Kompetenzen und der Bewertung. Du kannst es nur einmal herunterladen, wähle die Sprache also jetzt.', nameLabel: 'Englischer Name auf dem Zertifikat', nameHint: 'Schreibweise wie im Reisepass. Ohne englischen Namen im Profil haben wir deinen georgischen Namen transliteriert; korrigiere ihn bei Bedarf.' },
  es: { title: 'Idioma del certificado', ka: 'Solo georgiano', en: 'Solo inglés', hint: 'A4, 2 páginas: el certificado y después los detalles del curso con las competencias desarrolladas y la evaluación. Solo puedes descargarlo una vez, así que elige el idioma ahora.', nameLabel: 'Nombre en inglés del certificado', nameHint: 'Escríbelo como en tu pasaporte. Sin nombre en inglés en tu perfil, hemos transliterado tu nombre georgiano; corrígelo si hace falta.' },
  fr: { title: 'Langue du certificat', ka: 'Géorgien uniquement', en: 'Anglais uniquement', hint: 'A4, 2 pages : le certificat, puis les détails du cours, les compétences développées et l’évaluation. Vous ne pouvez le télécharger qu’une fois : choisissez la langue maintenant.', nameLabel: 'Nom en anglais sur le certificat', nameHint: 'Orthographe du passeport. Sans nom anglais dans votre profil, nous avons translittéré votre nom géorgien ; corrigez-le si besoin.' },
  hy: { title: 'Վկայականի լեզուն', ka: 'Միայն վրացերեն', en: 'Միայն անգլերեն', hint: 'A4, 2 էջ՝ վկայականը, ապա դասընթացի մանրամասները, զարգացված իրավասությունները և գնահատումը։ Կարող ես ներբեռնել միայն մեկ անգամ, ուստի լեզուն ընտրիր հիմա։', nameLabel: 'Անգլերեն անունը վկայականում', nameHint: 'Գրիր անձնագրի համաձայն։ Պրոֆիլում անգլերեն անուն չկա, ուստի վրացերեն անունը տառադարձվել է. անհրաժեշտության դեպքում ուղղիր։' },
  tr: { title: 'Sertifika dili', ka: 'Yalnızca Gürcüce', en: 'Yalnızca İngilizce', hint: 'A4, 2 sayfa: sertifika, ardından kurs ayrıntıları, geliştirilen yetkinlikler ve değerlendirme. Yalnızca bir kez indirebilirsiniz, bu yüzden dili şimdi seçin.', nameLabel: 'Sertifikadaki İngilizce ad', nameHint: 'Pasaporttaki yazımla yazın. Profilinizde İngilizce ad yok, Gürcüce adınızı Latin harflerine çevirdik; gerekirse düzeltin.' },
  az: { title: 'Sertifikatın dili', ka: 'Yalnız gürcü dili', en: 'Yalnız ingilis dili', hint: 'A4, 2 səhifə: sertifikat, sonra kursun təfərrüatları, inkişaf etdirilən səriştələr və qiymətləndirmə. Yalnız bir dəfə yükləyə bilərsiniz, buna görə dili indi seçin.', nameLabel: 'Sertifikatdakı ingiliscə ad', nameHint: 'Pasportdakı kimi yazın. Profilinizdə ingiliscə ad yoxdur, gürcücə adınızı latın hərflərinə çevirdik; lazım olsa düzəldin.' },
  uk: { title: 'Мова сертифіката', ka: 'Лише грузинська', en: 'Лише англійська', hint: 'A4, 2 сторінки: сертифікат, а потім деталі курсу, розвинені компетентності та оцінювання. Завантажити можна лише раз, тож оберіть мову зараз.', nameLabel: 'Англійське ім’я в сертифікаті', nameHint: 'Пишіть як у паспорті. В профілі немає англійського імені, тому грузинське ім’я транслітеровано; за потреби виправте.' },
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
  const options: Array<{ id: CertificateLang; label: string }> = [{ id: 'ka', label: copy.ka }, { id: 'en', label: copy.en }];
  return (
    <fieldset className="mb-5 border-0 p-0" data-testid="certificate-language">
      <legend className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">{copy.title}</legend>
      <div className="grid gap-2" role="radiogroup" aria-label={copy.title}>
        {options.map((option) => (
          <label key={option.id} className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-sm font-semibold ${value === option.id ? 'border-cyan-500 bg-cyan-50 text-cyan-900 dark:bg-cyan-950/40 dark:text-cyan-100' : 'border-slate-200 text-slate-700 dark:border-slate-700 dark:text-slate-300'}`}>
            <input type="radio" name="certificate-language" value={option.id} checked={value === option.id} onChange={() => onChange(option.id)} />
            {option.label}
          </label>
        ))}
      </div>
      {value === 'en' && (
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
