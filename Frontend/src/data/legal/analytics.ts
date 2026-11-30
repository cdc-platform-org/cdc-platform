import type { LegalSection } from '@/src/components/layout/LegalSections';
import type { FullLocale } from './index';

// This section is translated independently; the remaining legal text is maintained in ka/en.
export const analyticsSection: Record<FullLocale, LegalSection> = {
  ka: {
    heading: 'ქცევითი და ანალიტიკური მონაცემების დამუშავება',
    paragraphs: [
      'CDC აგროვებს და აანალიზებს ტექნიკურ და მომხმარებლის ქცევასთან დაკავშირებულ მონაცემებს, მათ შორის გვერდების ნახვებს, ბმულებსა და მონიშნულ ელემენტებზე დაწკაპუნებებს, სესიის აქტივობასა და ჩარიცხვების მაჩვენებლებს. მონაცემები, მათ შორის აგრეგირებული სტატისტიკა, გამოიყენება მხოლოდ შიდა ბიზნესანალიტიკისთვის, სერვისის ოპტიმიზაციისა და მომხმარებლის გამოცდილების გასაუმჯობესებლად.',
      'ანალიტიკისთვის თანხმობის შემთხვევაში შეიძლება გამოყენებულ იქნეს ვიზიტორისა და სესიის იდენტიფიკატორები; თანხმობის გარეშე ისინი არ ინახება, თუმცა ანალიტიკური მოვლენები და დღიური ვიზიტორის ტექნიკური ჰეში კვლავ მუშავდება. დამუშავება ხორციელდება მონაცემთა დაცვის მოქმედი კანონმდებლობისა და კონფიდენციალურობის პოლიტიკის (/privacy) შესაბამისად.',
    ],
  },
  en: {
    heading: 'Behavioral and Analytics Data Processing',
    paragraphs: [
      'CDC collects and analyzes technical and user behavioral data, including page views, clicks on links and marked elements, session activity, and enrollment metrics. The data, including aggregated statistics, is used solely for internal business analytics, service optimization, and improving the user experience.',
      'With analytics consent, visitor and session identifiers may be used. Without consent, these identifiers are not stored, although analytics events and a daily technical visitor hash are still processed. Processing is carried out in accordance with applicable data protection laws and the Privacy Policy (/privacy).',
    ],
  },
  de: {
    heading: 'Verarbeitung von Verhaltens- und Analysedaten',
    paragraphs: [
      'CDC erhebt und analysiert technische Daten und Daten zum Nutzerverhalten, darunter Seitenaufrufe, Klicks auf Links und gekennzeichnete Elemente, Sitzungsaktivitäten und Einschreibungskennzahlen. Die Daten, einschließlich aggregierter Statistiken, werden ausschließlich für interne Geschäftsanalysen, die Optimierung des Dienstes und die Verbesserung der Nutzererfahrung verwendet.',
      'Bei Einwilligung in die Analyse können Besucher- und Sitzungskennungen verwendet werden. Ohne Einwilligung werden diese Kennungen nicht gespeichert; Analyseereignisse und ein täglich wechselnder technischer Besucher-Hash werden jedoch weiterhin verarbeitet. Die Verarbeitung erfolgt gemäß den geltenden Datenschutzgesetzen und der Datenschutzerklärung (/privacy).',
    ],
  },
  es: {
    heading: 'Tratamiento de datos de comportamiento y analíticos',
    paragraphs: [
      'CDC recopila y analiza datos técnicos y de comportamiento de los usuarios, incluidas las visitas a páginas, las interacciones con enlaces y elementos identificados, la actividad de las sesiones y las métricas de inscripción. Los datos, incluidas las estadísticas agregadas, se utilizan exclusivamente para el análisis interno del negocio, la optimización del servicio y la mejora de la experiencia de usuario.',
      'Con el consentimiento para analítica pueden utilizarse identificadores de visitante y sesión. Sin consentimiento no se almacenan estos identificadores, aunque se siguen tratando eventos analíticos y un hash técnico diario de visitante. El tratamiento se realiza conforme a la legislación aplicable sobre protección de datos y a la Política de Privacidad (/privacy).',
    ],
  },
  fr: {
    heading: 'Traitement des données comportementales et analytiques',
    paragraphs: [
      'CDC collecte et analyse des données techniques et comportementales, notamment les pages consultées, les clics sur les liens et les éléments identifiés, l’activité des sessions et les indicateurs d’inscription. Ces données, y compris les statistiques agrégées, sont utilisées exclusivement pour les analyses internes de l’activité, l’optimisation du service et l’amélioration de l’expérience utilisateur.',
      'Avec le consentement à l’analyse, des identifiants de visiteur et de session peuvent être utilisés. Sans ce consentement, ces identifiants ne sont pas conservés, mais les événements analytiques et une empreinte technique quotidienne du visiteur sont néanmoins traités. Le traitement est effectué conformément aux lois applicables sur la protection des données et à la Politique de confidentialité (/privacy).',
    ],
  },
  uk: {
    heading: 'Обробка поведінкових та аналітичних даних',
    paragraphs: [
      'CDC збирає та аналізує технічні дані й дані про поведінку користувачів, зокрема перегляди сторінок, натискання посилань і позначених елементів, активність сеансів та показники зарахування. Дані, зокрема агрегована статистика, використовуються виключно для внутрішньої бізнес-аналітики, оптимізації сервісу та покращення користувацького досвіду.',
      'За згодою на аналітику можуть використовуватися ідентифікатори відвідувача та сеансу. Без згоди ці ідентифікатори не зберігаються, однак аналітичні події та щоденний технічний хеш відвідувача й надалі обробляються. Обробка здійснюється відповідно до застосовного законодавства про захист даних і Політики конфіденційності (/privacy).',
    ],
  },
  tr: {
    heading: 'Davranışsal ve Analitik Verilerin İşlenmesi',
    paragraphs: [
      'CDC; sayfa görüntülemeleri, bağlantılara ve işaretli öğelere yapılan tıklamalar, oturum etkinliği ve kayıt ölçümleri dâhil olmak üzere teknik verileri ve kullanıcı davranışı verilerini toplar ve analiz eder. Toplu istatistikler de dâhil bu veriler yalnızca kurum içi iş analizleri, hizmetin optimize edilmesi ve kullanıcı deneyiminin iyileştirilmesi amacıyla kullanılır.',
      'Analitik için onay verilmesi hâlinde ziyaretçi ve oturum tanımlayıcıları kullanılabilir. Onay verilmediğinde bu tanımlayıcılar saklanmaz; ancak analitik olaylar ve günlük teknik ziyaretçi özeti işlenmeye devam eder. İşleme, yürürlükteki veri koruma mevzuatına ve Gizlilik Politikasına (/privacy) uygun olarak gerçekleştirilir.',
    ],
  },
  az: {
    heading: 'Davranış və analitika məlumatlarının emalı',
    paragraphs: [
      'CDC səhifələrə baxışlar, keçidlərə və işarələnmiş elementlərə kliklər, sessiya fəaliyyəti və qeydiyyat göstəriciləri daxil olmaqla texniki və istifadəçi davranışı məlumatlarını toplayır və təhlil edir. Məlumatlar, o cümlədən ümumiləşdirilmiş statistika yalnız daxili biznes analitikası, xidmətin optimallaşdırılması və istifadəçi təcrübəsinin yaxşılaşdırılması üçün istifadə olunur.',
      'Analitikaya razılıq verildikdə ziyarətçi və sessiya identifikatorlarından istifadə oluna bilər. Razılıq verilmədikdə bu identifikatorlar saxlanılmır, lakin analitik hadisələr və gündəlik texniki ziyarətçi heşi yenə də emal olunur. Emal tətbiq olunan məlumatların mühafizəsi qanunvericiliyinə və Məxfilik Siyasətinə (/privacy) uyğun həyata keçirilir.',
    ],
  },
  hy: {
    heading: 'Վարքագծային և վերլուծական տվյալների մշակում',
    paragraphs: [
      'CDC-ն հավաքում և վերլուծում է տեխնիկական և օգտատերերի վարքագծին վերաբերող տվյալներ, ներառյալ էջերի դիտումները, հղումների և նշված տարրերի սեղմումները, աշխատաշրջանների ակտիվությունը և դասընթացներին գրանցման ցուցանիշները։ Տվյալները, ներառյալ ամփոփ վիճակագրությունը, օգտագործվում են բացառապես ներքին բիզնես վերլուծության, ծառայության օպտիմալացման և օգտատերերի փորձի բարելավման համար։',
      'Վերլուծության համար համաձայնության դեպքում կարող են օգտագործվել այցելուի և աշխատաշրջանի նույնացուցիչներ։ Առանց համաձայնության այդ նույնացուցիչները չեն պահվում, սակայն վերլուծական իրադարձություններն ու այցելուի ամենօրյա տեխնիկական հեշը շարունակում են մշակվել։ Մշակումն իրականացվում է տվյալների պաշտպանության կիրառելի օրենսդրության և Գաղտնիության քաղաքականության (/privacy) համաձայն։',
    ],
  },
};
