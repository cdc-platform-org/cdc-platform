/**
 * Aia knowledge - what Aia tells the student when the knowledge base has no material on the topic.
 * Exports: KNOWLEDGE_GAP_MESSAGES, knowledgeGapMessage.
 *
 * One fixed sentence per teaching language (the nine site languages), no model call: it must be
 * truthful (the topic really is passed on - gapService.ts records it for the admin panel), short
 * enough to be spoken, and free of prices, offers and web addresses (it goes through the same wording
 * rules as everything Aia says: services/aiaDemo/claims.ts). The text is neutral about Aia's gender.
 * Georgian and English are the reviewed copy; the others are machine-written and wait for a native check.
 */
export const KNOWLEDGE_GAP_MESSAGES: Record<string, string> = {
  ka: 'ამ ეტაპზე ჩვენი ცოდნის ბაზა ივსება, ამიტომ ამ თემაზე კურსს ჯერ ვერ დაგიგენერირებთ. თემა გადაეცა გუნდს და საჭირო მასალებს დაამატებენ. სცადეთ სხვა თემა ან დაბრუნდით მოგვიანებით.',
  en: "Right now our knowledge base is still being filled, so I can't build a course on this topic for you yet. The topic has been passed to the team, and they will add the missing materials. Please try another topic, or come back a little later.",
  de: 'Unsere Wissensbasis wird gerade noch befüllt, deshalb kann ich zu diesem Thema noch keinen Kurs für Sie erstellen. Das Thema wurde an das Team weitergegeben, das die fehlenden Materialien ergänzt. Versuchen Sie es bitte mit einem anderen Thema oder kommen Sie später wieder.',
  es: 'Nuestra base de conocimiento todavía se está completando, por lo que aún no puedo crear un curso sobre este tema para usted. El tema se ha pasado al equipo, que añadirá los materiales que faltan. Pruebe con otro tema o vuelva un poco más tarde.',
  fr: "Notre base de connaissances est encore en cours de remplissage, je ne peux donc pas encore créer de cours sur ce sujet pour vous. Le sujet a été transmis à l'équipe, qui ajoutera les ressources manquantes. Essayez un autre sujet ou revenez un peu plus tard.",
  uk: 'Наша база знань наразі ще наповнюється, тому поки що не вдається створити для вас курс із цієї теми. Тему передано команді, і вона додасть потрібні матеріали. Спробуйте іншу тему або поверніться трохи пізніше.',
  tr: 'Bilgi tabanımız şu anda hâlâ dolduruluyor, bu yüzden bu konuda sizin için henüz bir kurs oluşturamıyorum. Konu ekibe iletildi, eksik materyalleri ekleyecekler. Lütfen başka bir konu deneyin ya da biraz sonra tekrar gelin.',
  hy: 'Այս պահին մեր գիտելիքների բազան դեռ լրացվում է, ուստի դեռևս չեմ կարող ձեզ համար դասընթաց ստեղծել այս թեմայով։ Թեման փոխանցվել է թիմին, և նրանք կավելացնեն անհրաժեշտ նյութերը։ Փորձեք մեկ այլ թեմա կամ վերադարձեք ավելի ուշ։',
  az: 'Hazırda bilik bazamız hələ doldurulur, ona görə bu mövzu üzrə sizin üçün hələlik kurs yarada bilmirəm. Mövzu komandaya ötürüldü, çatışmayan materialları əlavə edəcəklər. Başqa mövzu cəhd edin və ya bir az sonra qayıdın.',
};

export function knowledgeGapMessage(language: string): string {
  return KNOWLEDGE_GAP_MESSAGES[language] ?? KNOWLEDGE_GAP_MESSAGES.en;
}
