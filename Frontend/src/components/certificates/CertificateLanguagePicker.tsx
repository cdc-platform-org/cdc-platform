// Language choice for the A4 certificate (Georgian only / English only / both), shown inside each "confirm your
// name" dialog before the one allowed download. Own 9-language dictionary (the three dialogs use different
// translation setups). The server prints exactly what is chosen: Backend services/learning/certificateA4Service.ts.
import { useRouter } from 'next/router';

export type CertificateLang = 'ka' | 'en' | 'both';

interface Copy { title: string; ka: string; en: string; both: string; hint: string; noEnName: string }

const COPY: Record<string, Copy> = {
  en: { title: 'Certificate language', ka: 'Georgian only', en: 'English only', both: 'Georgian + English', hint: 'A4, 2 pages: the certificate, then the course details, the competences developed and the assessment. You can download it once, so choose the language now.', noEnName: 'There is no English name in your profile, so your Georgian name is printed in the English version too.' },
  ka: { title: 'სერტიფიკატის ენა', ka: 'მხოლოდ ქართული', en: 'მხოლოდ ინგლისური', both: 'ქართული + ინგლისური', hint: 'A4, 2 გვერდი: სერტიფიკატი და მეორე გვერდზე კურსის დეტალები, განვითარებული კომპეტენციები და შეფასება. ჩამოტვირთვა ერთხელ შეგიძლია, ამიტომ ენა ახლავე აირჩიე.', noEnName: 'პროფილში ინგლისური სახელი არ გაქვს, ამიტომ ინგლისურ ვერსიაზეც ქართული სახელი დაიბეჭდება.' },
  de: { title: 'Sprache des Zertifikats', ka: 'Nur Georgisch', en: 'Nur Englisch', both: 'Georgisch + Englisch', hint: 'A4, 2 Seiten: das Zertifikat und danach die Kursdetails mit den entwickelten Kompetenzen und der Bewertung. Du kannst es nur einmal herunterladen, wähle die Sprache also jetzt.', noEnName: 'In deinem Profil fehlt der englische Name, daher wird auch in der englischen Version dein georgischer Name gedruckt.' },
  es: { title: 'Idioma del certificado', ka: 'Solo georgiano', en: 'Solo inglés', both: 'Georgiano + inglés', hint: 'A4, 2 páginas: el certificado y después los detalles del curso con las competencias desarrolladas y la evaluación. Solo puedes descargarlo una vez, así que elige el idioma ahora.', noEnName: 'No hay nombre en inglés en tu perfil, así que la versión en inglés también imprime tu nombre en georgiano.' },
  fr: { title: 'Langue du certificat', ka: 'Géorgien uniquement', en: 'Anglais uniquement', both: 'Géorgien + anglais', hint: 'A4, 2 pages : le certificat, puis les détails du cours, les compétences développées et l’évaluation. Vous ne pouvez le télécharger qu’une fois : choisissez la langue maintenant.', noEnName: 'Votre profil n’a pas de nom en anglais : la version anglaise imprime donc votre nom en géorgien.' },
  hy: { title: 'Վկայականի լեզուն', ka: 'Միայն վրացերեն', en: 'Միայն անգլերեն', both: 'Վրացերեն + անգլերեն', hint: 'A4, 2 էջ՝ վկայականը, ապա դասընթացի մանրամասները, զարգացված իրավասությունները և գնահատումը։ Կարող ես ներբեռնել միայն մեկ անգամ, ուստի լեզուն ընտրիր հիմա։', noEnName: 'Քո պրոֆիլում անգլերեն անուն չկա, ուստի անգլերեն տարբերակում էլ կտպվի քո վրացերեն անունը։' },
  tr: { title: 'Sertifika dili', ka: 'Yalnızca Gürcüce', en: 'Yalnızca İngilizce', both: 'Gürcüce + İngilizce', hint: 'A4, 2 sayfa: sertifika, ardından kurs ayrıntıları, geliştirilen yetkinlikler ve değerlendirme. Yalnızca bir kez indirebilirsiniz, bu yüzden dili şimdi seçin.', noEnName: 'Profilinizde İngilizce ad yok, bu nedenle İngilizce sürümde de Gürcüce adınız basılır.' },
  az: { title: 'Sertifikatın dili', ka: 'Yalnız gürcü dili', en: 'Yalnız ingilis dili', both: 'Gürcü + ingilis dili', hint: 'A4, 2 səhifə: sertifikat, sonra kursun təfərrüatları, inkişaf etdirilən səriştələr və qiymətləndirmə. Yalnız bir dəfə yükləyə bilərsiniz, buna görə dili indi seçin.', noEnName: 'Profilinizdə ingiliscə ad yoxdur, ona görə ingiliscə versiyada da gürcücə adınız çap olunur.' },
  uk: { title: 'Мова сертифіката', ka: 'Лише грузинська', en: 'Лише англійська', both: 'Грузинська + англійська', hint: 'A4, 2 сторінки: сертифікат, а потім деталі курсу, розвинені компетентності та оцінювання. Завантажити можна лише раз, тож оберіть мову зараз.', noEnName: 'У вашому профілі немає англійського імені, тому в англійській версії також друкується ваше грузинське ім’я.' },
};

export default function CertificateLanguagePicker({ value, onChange, hasEnglishName }: { value: CertificateLang; onChange: (lang: CertificateLang) => void; hasEnglishName: boolean }) {
  const { locale } = useRouter();
  const copy = COPY[locale ?? 'ka'] ?? COPY.en;
  const options: Array<{ id: CertificateLang; label: string }> = [{ id: 'both', label: copy.both }, { id: 'ka', label: copy.ka }, { id: 'en', label: copy.en }];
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
      <p className="mt-2 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">{copy.hint}</p>
      {value !== 'ka' && !hasEnglishName && <p role="note" className="mt-1 text-[11px] font-medium text-amber-700 dark:text-amber-400">{copy.noEnName}</p>}
    </fieldset>
  );
}
