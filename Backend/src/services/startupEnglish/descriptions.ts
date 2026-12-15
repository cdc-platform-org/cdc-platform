/**
 * Flagship "Startup English" course - the course description in the nine site languages (stored in
 * CourseAgentConfig.descriptionByLocale; copy rules: config/courseCopyStandards.ts).
 */
export const LOCALES = ['ka', 'en', 'de', 'es', 'fr', 'uk', 'tr', 'hy', 'az'] as const;

// Course description per site language: AI teacher, weekly refresh, learn in any language, own pitch deck.
export const DESCRIPTIONS: Record<(typeof LOCALES)[number], string> = {
  ka: `## ბიზნეს ინგლისური სტარტაპერებისთვის: Pitching & Q&A ინვესტორებთან

ისწავლეთ, როგორ წარადგინოთ სტარტაპი ინგლისურად 7 მოდულში: Hook და Elevator Pitch, პრობლემა და "Why now?", TAM/SAM/SOM და ტრაქშენი, ბიზნეს მოდელი და unit economics, პროდუქტის დემო, რთული კითხვები და სრული pitch Q&A სიმულაციით.

- **კურსს თავიდან ბოლომდე უძღვება AI მასწავლებელი აგენტი:** ხსნის ტერმინებსა და ფრაზებს, გაძლევთ სავარჯიშოებს, უსწორებს თქვენს პიჩს, აფასებს პასუხებს და ინახავს პროგრესს.
- **ცოდნა ყოველ 7 დღეში ერთხელ ავტომატურად ახლდება:** თანამედროვე მეთოდები, ინსტრუმენტები, ბაზრის კონტექსტი და რეალური მაგალითები.
- **სწავლა შეგიძლიათ საიტის ნებისმიერ ენაზე:** AI მასწავლებელი გიხსნით თქვენს ენაზე, ხოლო პიჩს ინგლისურად ივარჯიშებთ.
- **თქვენი სტარტაპი კურსის შუაგულშია:** შეავსეთ ბრიფი და ატვირთეთ pitch deck (PDF / PPTX); AI მასწავლებელი და ინვესტორი კითხვებს თქვენი პრეზენტაციიდან დასვამენ.`,
  en: `## Business English for Startups: Pitching & Investor Q&A

Learn to present your startup in English in 7 modules: Hook and elevator pitch, Problem and "Why now?", TAM/SAM/SOM and traction, business model and unit economics, product demo, tough questions, and a full pitch with a Q&A simulation.

- **An AI teacher agent leads the course from start to finish:** it explains terms and phrases, gives exercises, corrects your pitch, grades your answers and keeps your progress.
- **Its knowledge refreshes automatically every 7 days:** modern methods, tools, market context and real examples.
- **Learn in any language of this site:** the AI teacher explains in your language while you practise your pitch in English.
- **Your startup is at the centre:** fill in a short brief and upload your pitch deck (PDF / PPTX); the AI teacher and the investor ask questions from your own presentation.`,
  de: `## Business-Englisch für Startups: Pitching & Investoren-Q&A

Lerne in 7 Modulen, dein Startup auf Englisch zu präsentieren: Hook und Elevator Pitch, Problem und „Why now?“, TAM/SAM/SOM und Traction, Geschäftsmodell und Unit Economics, Produktdemo, harte Fragen und ein kompletter Pitch mit Q&A-Simulation.

- **Eine KI-Lehrkraft führt dich vom Anfang bis zum Ende durch den Kurs:** sie erklärt Begriffe und Formulierungen, gibt Übungen, verbessert deinen Pitch, bewertet deine Antworten und speichert deinen Fortschritt.
- **Ihr Wissen wird automatisch alle 7 Tage aktualisiert:** moderne Methoden, Tools, Marktkontext und reale Beispiele.
- **Lernen in jeder Sprache dieser Website:** Die KI-Lehrkraft erklärt in deiner Sprache, während du deinen Pitch auf Englisch übst.
- **Dein Startup steht im Mittelpunkt:** Fülle ein kurzes Briefing aus und lade dein Pitch Deck hoch (PDF / PPTX); KI-Lehrkraft und Investor fragen anhand deiner Präsentation.`,
  es: `## Inglés de negocios para startups: Pitching y preguntas de inversores

Aprende en 7 módulos a presentar tu startup en inglés: Hook y elevator pitch, problema y "Why now?", TAM/SAM/SOM y tracción, modelo de negocio y unit economics, demo del producto, preguntas difíciles y un pitch completo con simulación de preguntas.

- **Un agente profesor de IA dirige el curso de principio a fin:** explica términos y frases, propone ejercicios, corrige tu pitch, califica tus respuestas y guarda tu progreso.
- **Su conocimiento se actualiza automáticamente cada 7 días:** métodos modernos, herramientas, contexto de mercado y ejemplos reales.
- **Aprende en cualquier idioma de este sitio:** el profesor de IA explica en tu idioma y tú practicas tu pitch en inglés.
- **Tu startup es el centro:** completa un breve resumen y sube tu pitch deck (PDF / PPTX); el profesor de IA y el inversor preguntan a partir de tu presentación.`,
  fr: `## Anglais des affaires pour startups : Pitching et Q&R avec les investisseurs

Apprenez en 7 modules à présenter votre startup en anglais : Hook et elevator pitch, problème et « Why now ? », TAM/SAM/SOM et traction, modèle économique et unit economics, démo produit, questions difficiles et un pitch complet avec simulation de questions.

- **Un agent professeur IA dirige le cours du début à la fin :** il explique les termes et les expressions, propose des exercices, corrige votre pitch, note vos réponses et conserve votre progression.
- **Ses connaissances sont mises à jour automatiquement tous les 7 jours :** méthodes modernes, outils, contexte de marché et exemples réels.
- **Apprenez dans n'importe quelle langue de ce site :** le professeur IA explique dans votre langue pendant que vous pratiquez votre pitch en anglais.
- **Votre startup est au centre :** remplissez un court brief et importez votre pitch deck (PDF / PPTX) ; le professeur IA et l’investisseur posent des questions à partir de votre présentation.`,
  uk: `## Бізнес-англійська для стартаперів: Pitching і Q&A з інвесторами

Навчіться за 7 модулів презентувати стартап англійською: Hook та elevator pitch, проблема і «Why now?», TAM/SAM/SOM і traction, бізнес-модель та unit economics, демо продукту, складні запитання та повний пітч із симуляцією Q&A.

- **Курс від початку до кінця веде AI-викладач:** він пояснює терміни й фрази, дає вправи, виправляє ваш пітч, оцінює відповіді та зберігає прогрес.
- **Його знання автоматично оновлюються раз на 7 днів:** сучасні методи, інструменти, ринковий контекст і реальні приклади.
- **Навчайтеся будь-якою мовою цього сайту:** AI-викладач пояснює вашою мовою, а пітч ви тренуєте англійською.
- **У центрі — ваш стартап:** заповніть короткий бриф і завантажте pitch deck (PDF / PPTX); AI-викладач та інвестор ставлять запитання за вашою презентацією.`,
  tr: `## Girişimciler için İş İngilizcesi: Pitching ve Yatırımcı Soru-Cevap

7 modülde girişiminizi İngilizce sunmayı öğrenin: Hook ve elevator pitch, problem ve "Why now?", TAM/SAM/SOM ve traction, iş modeli ve unit economics, ürün demosu, zor sorular ve soru-cevap simülasyonlu tam pitch.

- **Kursu baştan sona bir yapay zekâ öğretmen ajanı yönetir:** terimleri ve ifadeleri açıklar, alıştırmalar verir, pitch'inizi düzeltir, cevaplarınızı değerlendirir ve ilerlemenizi kaydeder.
- **Bilgisi her 7 günde bir otomatik olarak güncellenir:** modern yöntemler, araçlar, pazar bağlamı ve gerçek örnekler.
- **Bu sitedeki her dilde öğrenin:** yapay zekâ öğretmeni kendi dilinizde anlatır, pitch'inizi ise İngilizce çalışırsınız.
- **Merkezde sizin girişiminiz var:** kısa bir özet doldurun ve pitch deck’inizi yükleyin (PDF / PPTX); yapay zekâ öğretmeni ve yatırımcı sorularını sunumunuzdan sorar.`,
  hy: `## Գործնական անգլերեն ստարտափերի համար. Pitching և Q&A ներդրողների հետ

7 մոդուլում սովորեք ներկայացնել ձեր ստարտափը անգլերեն. Hook և elevator pitch, խնդիր և «Why now?», TAM/SAM/SOM և traction, բիզնես մոդել և unit economics, արտադրանքի դեմո, բարդ հարցեր և ամբողջական փիչ Q&A սիմուլյացիայով։

- **Դասընթացը սկզբից մինչև վերջ վարում է AI ուսուցիչ-գործակալը.** նա բացատրում է տերմինները և արտահայտությունները, տալիս է վարժություններ, ուղղում է ձեր փիչը, գնահատում է պատասխանները և պահպանում է առաջընթացը։
- **Նրա գիտելիքը ավտոմատ թարմացվում է յուրաքանչյուր 7 օրը մեկ.** ժամանակակից մեթոդներ, գործիքներ, շուկայական համատեքստ և իրական օրինակներ։
- **Սովորեք այս կայքի ցանկացած լեզվով.** AI ուսուցիչը բացատրում է ձեր լեզվով, իսկ փիչը վարժեցնում եք անգլերեն։
- **Կենտրոնում ձեր ստարտափն է.** լրացրեք կարճ բրիֆ և վերբեռնեք pitch deck-ը (PDF / PPTX); AI ուսուցիչը և ներդրողը հարցեր են տալիս ձեր ներկայացումից։`,
  az: `## Startaperlər üçün biznes ingiliscəsi: Pitching və investorlarla Q&A

7 modulda startapınızı ingiliscə təqdim etməyi öyrənin: Hook və elevator pitch, problem və "Why now?", TAM/SAM/SOM və traction, biznes modeli və unit economics, məhsul demosu, çətin suallar və Q&A simulyasiyalı tam pitch.

- **Kursu əvvəldən sona qədər süni intellekt müəllim agenti aparır:** terminləri və ifadələri izah edir, tapşırıqlar verir, pitch-inizi düzəldir, cavablarınızı qiymətləndirir və irəliləyişinizi saxlayır.
- **Biliyi hər 7 gündən bir avtomatik yenilənir:** müasir metodlar, alətlər, bazar konteksti və real nümunələr.
- **Bu saytın istənilən dilində öyrənin:** süni intellekt müəllimi sizin dilinizdə izah edir, pitch-i isə ingiliscə məşq edirsiniz.
- **Mərkəzdə sizin startapınızdır:** qısa brif doldurun və pitch deck yükləyin (PDF / PPTX); süni intellekt müəllimi və investor sualları təqdimatınızdan verir.`,
};
