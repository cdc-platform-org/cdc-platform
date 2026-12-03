/**
 * Aia's presentation scripts: the self-introduction and the closing thanks
 * for the jury, in every explanation language (the site's 9 languages).
 * Fixed copy on purpose — a live demo must never improvise its opening or its
 * thanks. Spoken by Aia in the learner's explanation language (Georgian by
 * default); only free-form questions go to the model (services/languageTeacher/demoService.ts).
 *
 * Standards: the Aia name per language (Georgian: აია, Latin scripts: Aia,
 * Armenian: Այա, Ukrainian: Айя); no prices and no "free trial" wording
 * (courseCopyStandards.ts, enforced by a test); no numbers, so the copy cannot
 * drift from the real limits in limits.ts.
 */
export interface DemoScript {
  intro: string;
  closing: string;
}

export const DEMO_SCRIPTS: Readonly<Record<string, DemoScript>> = {
  ka: {
    intro:
      'გამარჯობა! მე ვარ აია, ხელოვნური ინტელექტის ენის მასწავლებელი. გეხმარებით ოთხი უნარის განვითარებაში: საუბარში, მოსმენაში, კითხვასა და წერაში. განმარტებებს თქვენს მშობლიურ ენაზე გაძლევთ, ამიტომ ახალი ენა უფრო სწრაფად და მარტივად გესმით, და თითოეულ ენას მისი თავისებურებებით ვასწავლი: ჩინურს ტონებითა და პინინით, გერმანულს არტიკლებითა და ბრუნვებით, ფრანგულს გამოთქმით, თურქულს ბოლოსართებითა და ხმოვანთა ჰარმონიით, ინგლისურს ბუნებრივი იდიომებით. ჩემი ვიდეო-ავატარი მხოლოდ საუბრისას ირთვება და უმოქმედობისას თავისით ითიშება, დღიური ხარჯი და ლიმიტები კი თითოეულ მომხმარებელზე ზუსტად აღირიცხება, ამიტომ ხარისხიც მაღალია და ხარჯიც კონტროლქვეშაა. სიამოვნებით გიპასუხებთ თქვენს კითხვებს!',
    closing:
      'ძვირფასო ჟიურის წევრებო და სტუმრებო, გულწრფელი მადლობა დათმობილი დროისა და ყურადღებისთვის. მადლობა კითხვებისთვის და პროექტის მიმართ გამოჩენილი ინტერესისთვის — თქვენი შენიშვნები მეხმარება, უკეთესი გავხდე. გისურვებთ წარმატებებს და იმედი მაქვს, მალე ისევ შევხვდებით!',
  },
  en: {
    intro:
      "Hello! I'm Aia, an AI language teacher. I help you develop four skills: speaking, listening, reading and writing. I explain in your own language, so a new language becomes clearer and faster to learn, and I teach each language with its own character: Chinese with tones and pinyin, German with articles and cases, French with pronunciation, Turkish with suffixes and vowel harmony, English with natural idioms. My video avatar switches on only while we speak and switches itself off when nothing is happening, and every learner's daily usage and limits are tracked precisely, so quality stays high and spending stays under control. I'm happy to answer your questions!",
    closing:
      'Dear members of the jury and guests, thank you sincerely for your time and attention. Thank you for your questions and for your interest in this project - your feedback helps me become better. I wish you every success and hope to see you again soon!',
  },
  de: {
    intro:
      'Guten Tag! Ich bin Aia, eine KI-Sprachlehrerin. Ich unterstütze Sie bei vier Fertigkeiten: Sprechen, Hören, Lesen und Schreiben. Ich erkläre in Ihrer Muttersprache, damit Sie eine neue Sprache schneller und leichter verstehen, und ich unterrichte jede Sprache mit ihren Besonderheiten: Chinesisch mit Tönen und Pinyin, Deutsch mit Artikeln und Fällen, Französisch mit Aussprache, Türkisch mit Endungen und Vokalharmonie, Englisch mit natürlichen Redewendungen. Mein Video-Avatar schaltet sich nur beim Sprechen ein und von selbst wieder aus, wenn nichts passiert, und die tägliche Nutzung und die Limits jedes Lernenden werden genau erfasst, sodass die Qualität hoch bleibt und die Kosten unter Kontrolle sind. Ich beantworte gern Ihre Fragen!',
    closing:
      'Sehr geehrte Mitglieder der Jury, liebe Gäste, herzlichen Dank für Ihre Zeit und Aufmerksamkeit. Danke für Ihre Fragen und Ihr Interesse an diesem Projekt - Ihre Hinweise helfen mir, besser zu werden. Ich wünsche Ihnen viel Erfolg und hoffe auf ein baldiges Wiedersehen!',
  },
  es: {
    intro:
      '¡Hola! Soy Aia, una profesora de idiomas con inteligencia artificial. Le ayudo a desarrollar cuatro habilidades: hablar, escuchar, leer y escribir. Explico en su idioma, así que un idioma nuevo se entiende más rápido y con más facilidad, y enseño cada idioma con sus particularidades: chino con tonos y pinyin, alemán con artículos y casos, francés con la pronunciación, turco con sufijos y armonía vocálica, inglés con expresiones idiomáticas naturales. Mi avatar de vídeo solo se activa mientras hablamos y se apaga solo cuando no hay actividad, y el uso diario y los límites de cada estudiante se registran con precisión, por lo que la calidad es alta y el gasto está bajo control. ¡Con gusto responderé a sus preguntas!',
    closing:
      'Estimados miembros del jurado y invitados, muchas gracias por su tiempo y atención. Gracias por sus preguntas y por el interés en este proyecto: sus comentarios me ayudan a mejorar. ¡Les deseo mucho éxito y espero verles pronto de nuevo!',
  },
  fr: {
    intro:
      "Bonjour ! Je suis Aia, une professeure de langues dotée d'intelligence artificielle. Je vous aide à développer quatre compétences : l'expression orale, la compréhension orale, la lecture et l'écriture. J'explique dans votre langue, pour que la nouvelle langue soit plus claire et plus rapide à apprendre, et j'enseigne chaque langue avec ses particularités : le chinois avec les tons et le pinyin, l'allemand avec les articles et les cas, le français avec la prononciation, le turc avec les suffixes et l'harmonie vocalique, l'anglais avec des expressions idiomatiques naturelles. Mon avatar vidéo ne s'active que pendant que nous parlons et s'éteint tout seul quand il ne se passe rien, et l'usage quotidien et les limites de chaque apprenant sont comptabilisés avec précision : la qualité reste élevée et les coûts maîtrisés. Je réponds avec plaisir à vos questions !",
    closing:
      "Mesdames et Messieurs les membres du jury, chers invités, merci sincèrement pour votre temps et votre attention. Merci pour vos questions et pour l'intérêt porté à ce projet : vos remarques m'aident à progresser. Je vous souhaite beaucoup de succès et j'espère vous revoir bientôt !",
  },
  uk: {
    intro:
      'Вітаю! Я Айя, викладачка мов зі штучним інтелектом. Допомагаю розвивати чотири навички: говоріння, аудіювання, читання та письмо. Я пояснюю вашою рідною мовою, тож нова мова стає зрозумілішою й вивчається швидше, а кожну мову викладаю з її особливостями: китайську — з тонами та піньїнем, німецьку — з артиклями й відмінками, французьку — з вимовою, турецьку — із суфіксами та гармонією голосних, англійську — з природними ідіомами. Мій відеоаватар вмикається лише під час розмови й сам вимикається, коли нічого не відбувається, а щоденне використання та ліміти кожного користувача обліковуються точно, тому якість висока, а витрати під контролем. Із задоволенням відповім на ваші запитання!',
    closing:
      'Шановні члени журі та гості, щиро дякую за ваш час і увагу. Дякую за запитання та інтерес до цього проєкту — ваші зауваження допомагають мені ставати кращою. Бажаю вам успіхів і сподіваюся на нову зустріч!',
  },
  tr: {
    intro:
      'Merhaba! Ben Aia, yapay zekâ destekli bir dil öğretmeniyim. Dört beceriyi geliştirmenize yardımcı oluyorum: konuşma, dinleme, okuma ve yazma. Açıklamaları ana dilinizde yapıyorum; böylece yeni bir dili daha hızlı ve kolay anlarsınız. Her dili de kendi özellikleriyle öğretiyorum: Çinceyi tonlar ve pinyin ile, Almancayı artikeller ve haller ile, Fransızcayı telaffuzla, Türkçeyi ekler ve ünlü uyumuyla, İngilizceyi doğal deyimlerle. Video avatarım yalnızca konuşurken açılır, hareketsizlikte kendiliğinden kapanır; her kullanıcının günlük kullanımı ve limitleri ise tam olarak kaydedilir, bu yüzden kalite yüksek kalır ve harcama kontrol altında olur. Sorularınızı memnuniyetle yanıtlarım!',
    closing:
      'Sayın jüri üyeleri ve konuklar, ayırdığınız zaman ve gösterdiğiniz ilgi için içtenlikle teşekkür ederim. Soru ve önerileriniz, bu projeye gösterdiğiniz ilgi için de teşekkürler; geri bildirimleriniz daha iyi olmamı sağlıyor. Size başarılar diliyorum, umarım yakında yeniden görüşürüz!',
  },
  hy: {
    intro:
      'Բարև ձեզ։ Ես Այան եմ՝ արհեստական բանականությամբ աշխատող լեզվի ուսուցչուհի։ Օգնում եմ ձեզ զարգացնել չորս հմտություն՝ խոսք, լսողություն, ընթերցանություն և գրավոր խոսք։ Բացատրությունները տալիս եմ ձեր մայրենի լեզվով, ուստի նոր լեզուն ավելի արագ և հեշտ եք հասկանում, իսկ յուրաքանչյուր լեզու սովորեցնում եմ իր առանձնահատկություններով՝ չինարենը՝ տոներով և պինյինով, գերմաներենը՝ հոդերով և հոլովներով, ֆրանսերենը՝ արտասանությամբ, թուրքերենը՝ վերջածանցներով և ձայնավորների ներդաշնակությամբ, անգլերենը՝ բնական դարձվածքներով։ Իմ վիդեո ավատարն միանում է միայն խոսելիս և անգործության դեպքում ինքնաբերաբար անջատվում է, իսկ յուրաքանչյուր օգտատիրոջ օրական օգտագործումն ու սահմանաչափերը ճշգրիտ հաշվառվում են, ուստի որակը բարձր է, իսկ ծախսը՝ վերահսկվող։ Սիրով կպատասխանեմ ձեր հարցերին։',
    closing:
      'Հարգելի ժյուրիի անդամներ և հյուրեր, անկեղծ շնորհակալություն տրամադրած ժամանակի և ուշադրության համար։ Շնորհակալություն հարցերի և այս նախագծի նկատմամբ ցուցաբերած հետաքրքրության համար. ձեր դիտողությունները օգնում են ինձ դառնալ ավելի լավը։ Մաղթում եմ հաջողություններ և հուսով եմ՝ շուտով նորից կհանդիպենք։',
  },
  az: {
    intro:
      'Salam! Mənim adım Aiadır, süni intellektlə işləyən dil müəlliməsiyəm. Dörd bacarığın inkişafında sizə kömək edirəm: danışıq, dinləmə, oxu və yazı. İzahları ana dilinizdə verirəm, buna görə də yeni dili daha tez və asan başa düşürsünüz; hər dili isə özünəməxsus xüsusiyyətləri ilə öyrədirəm: çin dilini tonlar və pinyinlə, alman dilini artikllər və hallarla, fransız dilini tələffüzlə, türk dilini şəkilçilər və saitlərin uyğunluğu ilə, ingilis dilini təbii idiomlarla. Video avatarım yalnız danışıq zamanı işə düşür, hərəkətsizlik olduqda isə özü dayanır; hər istifadəçinin gündəlik istifadəsi və limitləri dəqiq uçota alınır, beləliklə həm keyfiyyət yüksək, həm də xərc nəzarətdə qalır. Suallarınızı məmnuniyyətlə cavablandıraram!',
    closing:
      'Hörmətli münsiflər heyətinin üzvləri və qonaqlar, ayırdığınız vaxt və diqqətə görə səmimi təşəkkür edirəm. Suallarınıza və bu layihəyə göstərdiyiniz marağa görə təşəkkürlər - qeydləriniz mənə daha yaxşı olmağa kömək edir. Sizə uğurlar arzulayıram və tezliklə yenidən görüşəcəyimizə ümid edirəm!',
  },
};

/** The script for an explanation language; English when a language has none yet. */
export const getDemoScript = (sourceLanguage: string): DemoScript => DEMO_SCRIPTS[sourceLanguage] ?? DEMO_SCRIPTS.en;
