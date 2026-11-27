// Buyer-facing copy for the hidden Etsy page (pages/etsy/[slug].tsx) in all
// 9 site locales. Kept inline (not next-i18next) like gift-cards/redeem.tsx:
// the page has no getStaticProps, and Etsy buyers land on it from a PDF link.
//
// Where to find the order number (the two ways every locale must show):
//   1. the Etsy order confirmation email (the only place for guest checkout),
//   2. Etsy account: Your account -> Purchases and reviews.
export interface EtsyCopy {
  seoTitle: string;
  badge: string;
  subtitle: string;
  orderLabel: string;
  orderHint: string;
  findTitle: string;
  findEmailTitle: string;
  findEmailText: string;
  findAccountTitle: string;
  findAccountText: string;
  findStuck: string;
  emailLabel: string;
  emailHint: string;
  unlock: string;
  unlocking: string;
  privacy: string;
  files: string;
  download: string;
  preparing: string;
  links: string;
  empty: string;
  license: string;
  loading: string;
  errors: Record<string, string>;
}

const en: EtsyCopy = {
  seoTitle: 'Your Etsy purchase',
  badge: 'For Etsy buyers',
  subtitle: 'Enter your Etsy order number and email to unlock your files.',
  orderLabel: 'Etsy order number',
  orderHint: 'Usually 10 digits, e.g. 3123456789. A "#" or spaces are fine.',
  findTitle: 'Where do I find my order number?',
  findEmailTitle: 'In the Etsy order confirmation email',
  findEmailText:
    'Open the email Etsy sent you after checkout and look for "Order #" followed by the number. If you bought as a guest, without an Etsy account, the number is in this email. Check your spam folder too.',
  findAccountTitle: 'In your Etsy account',
  findAccountText: 'Sign in to Etsy, open Your account → Purchases and reviews and select this order. The order number is shown there.',
  findStuck: 'Still cannot find it? Message us on Etsy and we will help you open your files.',
  emailLabel: 'Email',
  emailHint: 'The email address you used for your Etsy purchase.',
  unlock: 'Unlock my files',
  unlocking: 'Checking…',
  privacy: 'We use your order number and email only to confirm your purchase.',
  files: 'Your files',
  download: 'Download',
  preparing: 'Preparing…',
  links: 'Extra resources',
  empty: 'Your files will appear here soon.',
  license: 'Personal use only. Please do not share or resell these files.',
  loading: 'Loading…',
  errors: {
    INVALID_ORDER:
      'The order number looks wrong. It usually has 10 digits, e.g. 3123456789 (a "#" or spaces are fine). Copy it from your Etsy order confirmation email or from Your account → Purchases and reviews. Still stuck? Message us on Etsy.',
    INVALID_EMAIL: 'The email address looks incomplete. Enter it like name@example.com, the same address you used for your Etsy purchase.',
    ORDER_NOT_FOUND:
      'We could not find this order yet. Check that the number matches the one in your Etsy confirmation email or under Purchases and reviews. New orders appear within 24 hours, so try again later or message us on Etsy with your order number.',
    ORDER_BLOCKED: 'This order can no longer open this page. Please message us on Etsy.',
    DEVICE_LIMIT: 'This order has already been used on the maximum number of devices. Please message us on Etsy.',
    NOT_FOUND: 'This link is no longer valid. Please message us on Etsy for a new one.',
    RATE_LIMIT: 'Too many attempts. Please wait 15 minutes, double-check the order number and try again.',
    GENERIC: 'Something went wrong. Please try again.',
  },
};

const ka: EtsyCopy = {
  seoTitle: 'შენი Etsy შენაძენი',
  badge: 'Etsy-ის მყიდველებისთვის',
  subtitle: 'ჩაწერე Etsy-ის შეკვეთის ნომერი და ელფოსტა, რომ გაიხსნას შენი ფაილები.',
  orderLabel: 'Etsy-ის შეკვეთის ნომერი',
  orderHint: 'ჩვეულებრივ 10 ციფრია, მაგ. 3123456789. „#“ და ჰარები ხელს არ შეუშლის.',
  findTitle: 'სად ვიპოვო შეკვეთის ნომერი?',
  findEmailTitle: 'Etsy-ის შეკვეთის დადასტურების მეილში',
  findEmailText:
    'გახსენი წერილი, რომელიც Etsy-მ გადახდის შემდეგ გამოგიგზავნა, და მოძებნე „Order #“ და მის შემდეგ ნომერი. თუ შეკვეთა Etsy-ის ანგარიშის გარეშე, სტუმრად გააფორმე, ნომერი ამ მეილშია. სპამის საქაღალდეც შეამოწმე.',
  findAccountTitle: 'შენს Etsy ანგარიშში',
  findAccountText: 'შედი Etsy-ში, გახსენი Your account → Purchases and reviews და აირჩიე ეს შეკვეთა. შეკვეთის ნომერი იქ წერია.',
  findStuck: 'ვერ იპოვე? მოგვწერე Etsy-ზე და ფაილების გახსნაში დაგეხმარებით.',
  emailLabel: 'ელფოსტა',
  emailHint: 'ის ელფოსტა, რომელიც Etsy-ზე შეკვეთისას გამოიყენე.',
  unlock: 'ფაილების გახსნა',
  unlocking: 'მოწმდება…',
  privacy: 'შეკვეთის ნომერს და ელფოსტას მხოლოდ შენაძენის დასადასტურებლად ვიყენებთ.',
  files: 'შენი ფაილები',
  download: 'ჩამოტვირთვა',
  preparing: 'მზადდება…',
  links: 'დამატებითი მასალა',
  empty: 'ფაილები მალე გამოჩნდება.',
  license: 'მხოლოდ პირადი გამოყენებისთვის. გთხოვ, ფაილები არ გააზიარო და არ გაყიდო.',
  loading: 'იტვირთება…',
  errors: {
    INVALID_ORDER:
      'შეკვეთის ნომერი არასწორად ჩანს. ის ჩვეულებრივ 10 ციფრისგან შედგება, მაგ. 3123456789 („#“ და ჰარები ხელს არ შეუშლის). დააკოპირე Etsy-ის დადასტურების წერილიდან ან Your account → Purchases and reviews-დან. თუ ვერ პოულობ, მოგვწერე Etsy-ზე.',
    INVALID_EMAIL: 'ელფოსტა არასრულად ჩანს. ჩაწერე ისე, როგორც name@example.com, იმავე მისამართით, რომელიც Etsy-ზე შეკვეთისას გამოიყენე.',
    ORDER_NOT_FOUND:
      'ეს შეკვეთა ჯერ ვერ ვიპოვეთ. შეამოწმე, ემთხვევა თუ არა ნომერი Etsy-ის დადასტურების წერილში ან Purchases and reviews-ში მითითებულს. ახალი შეკვეთები 24 საათში ჩნდება, ამიტომ სცადე მოგვიანებით ან მოგვწერე Etsy-ზე და შეკვეთის ნომერი მიუთითე.',
    ORDER_BLOCKED: 'ამ შეკვეთით გვერდი აღარ იხსნება. მოგვწერე Etsy-ზე.',
    DEVICE_LIMIT: 'ეს შეკვეთა უკვე გამოყენებულია მოწყობილობების მაქსიმალურ რაოდენობაზე. მოგვწერე Etsy-ზე.',
    NOT_FOUND: 'ეს ბმული აღარ მოქმედებს. ახალი ბმულისთვის მოგვწერე Etsy-ზე.',
    RATE_LIMIT: 'ძალიან ბევრი მცდელობა. დაელოდე 15 წუთს, კიდევ ერთხელ შეამოწმე შეკვეთის ნომერი და სცადე თავიდან.',
    GENERIC: 'რაღაც შეცდომა მოხდა. სცადე თავიდან.',
  },
};

const de: EtsyCopy = {
  seoTitle: 'Dein Etsy-Kauf',
  badge: 'Für Etsy-Käufer',
  subtitle: 'Gib deine Etsy-Bestellnummer und E-Mail ein, um deine Dateien freizuschalten.',
  orderLabel: 'Etsy-Bestellnummer',
  orderHint: 'Meist 10 Ziffern, z. B. 3123456789. „#“ und Leerzeichen sind kein Problem.',
  findTitle: 'Wo finde ich meine Bestellnummer?',
  findEmailTitle: 'In der Etsy-Bestellbestätigung per E-Mail',
  findEmailText:
    'Öffne die E-Mail, die Etsy dir nach dem Kauf geschickt hat. Die Bestellnummer steht dort hinter „Order #“. Hast du als Gast ohne Etsy-Konto bestellt, steht sie in dieser E-Mail. Schau auch im Spam-Ordner nach.',
  findAccountTitle: 'In deinem Etsy-Konto',
  findAccountText:
    'Melde dich bei Etsy an, öffne Dein Konto (Your account) → Käufe und Bewertungen (Purchases and reviews) und wähle diese Bestellung. Dort steht die Bestellnummer.',
  findStuck: 'Du findest sie nicht? Schreib uns auf Etsy, wir helfen dir beim Freischalten deiner Dateien.',
  emailLabel: 'E-Mail',
  emailHint: 'Die E-Mail-Adresse, mit der du bei Etsy gekauft hast.',
  unlock: 'Dateien freischalten',
  unlocking: 'Wird geprüft…',
  privacy: 'Wir nutzen Bestellnummer und E-Mail nur, um deinen Kauf zu bestätigen.',
  files: 'Deine Dateien',
  download: 'Herunterladen',
  preparing: 'Wird vorbereitet…',
  links: 'Zusätzliche Inhalte',
  empty: 'Deine Dateien erscheinen hier in Kürze.',
  license: 'Nur für den persönlichen Gebrauch. Bitte teile oder verkaufe diese Dateien nicht.',
  loading: 'Wird geladen…',
  errors: {
    INVALID_ORDER:
      'Die Bestellnummer sieht nicht richtig aus. Sie hat meist 10 Ziffern, z. B. 3123456789 („#“ und Leerzeichen sind okay). Kopiere sie aus der Etsy-Bestellbestätigung oder aus Dein Konto → Käufe und Bewertungen. Du kommst nicht weiter? Schreib uns auf Etsy.',
    INVALID_EMAIL: 'Die E-Mail-Adresse sieht unvollständig aus. Gib sie im Format name@example.com ein, so wie bei deinem Etsy-Kauf.',
    ORDER_NOT_FOUND:
      'Wir finden diese Bestellung noch nicht. Prüfe, ob die Nummer mit der in deiner Etsy-Bestellbestätigung oder unter Käufe und Bewertungen übereinstimmt. Neue Bestellungen erscheinen innerhalb von 24 Stunden. Versuche es später erneut oder schreib uns auf Etsy und nenne deine Bestellnummer.',
    ORDER_BLOCKED: 'Mit dieser Bestellung lässt sich die Seite nicht mehr öffnen. Bitte schreib uns auf Etsy.',
    DEVICE_LIMIT: 'Diese Bestellung wurde bereits auf der maximalen Anzahl an Geräten genutzt. Bitte schreib uns auf Etsy.',
    NOT_FOUND: 'Dieser Link ist nicht mehr gültig. Schreib uns auf Etsy für einen neuen.',
    RATE_LIMIT: 'Zu viele Versuche. Warte 15 Minuten, prüfe die Bestellnummer noch einmal und versuche es dann erneut.',
    GENERIC: 'Etwas ist schiefgelaufen. Bitte versuche es erneut.',
  },
};

const es: EtsyCopy = {
  seoTitle: 'Tu compra en Etsy',
  badge: 'Para compradores de Etsy',
  subtitle: 'Introduce tu número de pedido de Etsy y tu correo para desbloquear tus archivos.',
  orderLabel: 'Número de pedido de Etsy',
  orderHint: 'Normalmente tiene 10 dígitos, p. ej. 3123456789. Da igual si lleva «#» o espacios.',
  findTitle: '¿Dónde encuentro mi número de pedido?',
  findEmailTitle: 'En el correo de confirmación de pedido de Etsy',
  findEmailText:
    'Abre el correo que Etsy te envió tras el pago. El número de pedido aparece después de «Order #». Si compraste como invitado, sin cuenta de Etsy, el número está en ese correo. Revisa también la carpeta de spam.',
  findAccountTitle: 'En tu cuenta de Etsy',
  findAccountText:
    'Inicia sesión en Etsy, abre Tu cuenta (Your account) → Compras y reseñas (Purchases and reviews) y elige este pedido. Allí aparece el número de pedido.',
  findStuck: '¿No lo encuentras? Escríbenos en Etsy y te ayudamos a abrir tus archivos.',
  emailLabel: 'Correo electrónico',
  emailHint: 'El correo electrónico con el que compraste en Etsy.',
  unlock: 'Desbloquear mis archivos',
  unlocking: 'Comprobando…',
  privacy: 'Usamos tu número de pedido y correo solo para confirmar tu compra.',
  files: 'Tus archivos',
  download: 'Descargar',
  preparing: 'Preparando…',
  links: 'Recursos adicionales',
  empty: 'Tus archivos aparecerán aquí pronto.',
  license: 'Solo para uso personal. Por favor, no compartas ni revendas estos archivos.',
  loading: 'Cargando…',
  errors: {
    INVALID_ORDER:
      'El número de pedido no parece correcto. Normalmente tiene 10 dígitos, p. ej. 3123456789 («#» y espacios no importan). Cópialo del correo de confirmación de Etsy o de Tu cuenta → Compras y reseñas. ¿Sigues sin encontrarlo? Escríbenos en Etsy.',
    INVALID_EMAIL: 'El correo electrónico parece incompleto. Escríbelo con el formato nombre@example.com, el mismo de tu compra en Etsy.',
    ORDER_NOT_FOUND:
      'Aún no encontramos este pedido. Comprueba que el número coincida con el del correo de confirmación de Etsy o el de Compras y reseñas. Los pedidos nuevos aparecen en 24 horas: inténtalo más tarde o escríbenos en Etsy con tu número de pedido.',
    ORDER_BLOCKED: 'Este pedido ya no puede abrir esta página. Escríbenos en Etsy.',
    DEVICE_LIMIT: 'Este pedido ya se usó en el número máximo de dispositivos. Escríbenos en Etsy.',
    NOT_FOUND: 'Este enlace ya no es válido. Escríbenos en Etsy para recibir uno nuevo.',
    RATE_LIMIT: 'Demasiados intentos. Espera 15 minutos, revisa otra vez el número de pedido y vuelve a intentarlo.',
    GENERIC: 'Algo salió mal. Inténtalo de nuevo.',
  },
};

const fr: EtsyCopy = {
  seoTitle: 'Votre achat Etsy',
  badge: 'Pour les acheteurs Etsy',
  subtitle: 'Saisissez votre numéro de commande Etsy et votre e-mail pour débloquer vos fichiers.',
  orderLabel: 'Numéro de commande Etsy',
  orderHint: 'En général 10 chiffres, par ex. 3123456789. Un « # » ou des espaces ne posent pas de problème.',
  findTitle: 'Où trouver mon numéro de commande ?',
  findEmailTitle: 'Dans l’e-mail de confirmation de commande Etsy',
  findEmailText:
    'Ouvrez l’e-mail envoyé par Etsy après le paiement : le numéro de commande figure après « Order # ». Si vous avez commandé en tant qu’invité, sans compte Etsy, le numéro se trouve dans cet e-mail. Vérifiez aussi vos courriers indésirables.',
  findAccountTitle: 'Dans votre compte Etsy',
  findAccountText:
    'Connectez-vous à Etsy, ouvrez Votre compte (Your account) → Achats et avis (Purchases and reviews) et choisissez cette commande. Le numéro de commande y est affiché.',
  findStuck: 'Vous ne le trouvez pas ? Écrivez-nous sur Etsy, nous vous aiderons à débloquer vos fichiers.',
  emailLabel: 'E-mail',
  emailHint: 'L’adresse e-mail utilisée pour votre achat sur Etsy.',
  unlock: 'Débloquer mes fichiers',
  unlocking: 'Vérification…',
  privacy: 'Nous utilisons votre numéro de commande et votre e-mail uniquement pour confirmer l’achat.',
  files: 'Vos fichiers',
  download: 'Télécharger',
  preparing: 'Préparation…',
  links: 'Ressources supplémentaires',
  empty: 'Vos fichiers apparaîtront ici bientôt.',
  license: 'Usage personnel uniquement. Merci de ne pas partager ni revendre ces fichiers.',
  loading: 'Chargement…',
  errors: {
    INVALID_ORDER:
      'Le numéro de commande semble incorrect. Il compte généralement 10 chiffres, par ex. 3123456789 (un « # » ou des espaces sont acceptés). Copiez-le depuis l’e-mail de confirmation Etsy ou depuis Votre compte → Achats et avis. Toujours bloqué ? Écrivez-nous sur Etsy.',
    INVALID_EMAIL: 'L’adresse e-mail semble incomplète. Saisissez-la sous la forme nom@example.com, celle de votre achat sur Etsy.',
    ORDER_NOT_FOUND:
      'Nous ne trouvons pas encore cette commande. Vérifiez que le numéro correspond à celui de l’e-mail de confirmation Etsy ou de Achats et avis. Les nouvelles commandes apparaissent sous 24 heures : réessayez plus tard ou écrivez-nous sur Etsy en indiquant votre numéro de commande.',
    ORDER_BLOCKED: 'Cette commande ne peut plus ouvrir cette page. Écrivez-nous sur Etsy.',
    DEVICE_LIMIT: 'Cette commande a déjà été utilisée sur le nombre maximal d’appareils. Écrivez-nous sur Etsy.',
    NOT_FOUND: 'Ce lien n’est plus valide. Écrivez-nous sur Etsy pour en obtenir un nouveau.',
    RATE_LIMIT: 'Trop de tentatives. Patientez 15 minutes, vérifiez à nouveau le numéro de commande, puis réessayez.',
    GENERIC: 'Une erreur s’est produite. Veuillez réessayer.',
  },
};

const uk: EtsyCopy = {
  seoTitle: 'Ваша покупка на Etsy',
  badge: 'Для покупців Etsy',
  subtitle: 'Введіть номер замовлення Etsy та email, щоб відкрити свої файли.',
  orderLabel: 'Номер замовлення Etsy',
  orderHint: 'Зазвичай 10 цифр, напр. 3123456789. «#» і пробіли не заважають.',
  findTitle: 'Де знайти номер замовлення?',
  findEmailTitle: 'У листі-підтвердженні замовлення від Etsy',
  findEmailText:
    'Відкрийте лист, який Etsy надіслав після оплати: номер стоїть після «Order #». Якщо ви купували як гість, без акаунта Etsy, номер є в цьому листі. Перевірте також папку «Спам».',
  findAccountTitle: 'В акаунті Etsy',
  findAccountText: 'Увійдіть в Etsy, відкрийте Your account → Purchases and reviews і виберіть це замовлення. Номер замовлення вказано там.',
  findStuck: 'Не вдається знайти? Напишіть нам на Etsy, і ми допоможемо відкрити ваші файли.',
  emailLabel: 'Email',
  emailHint: 'Адреса email, яку ви вказали при покупці на Etsy.',
  unlock: 'Відкрити файли',
  unlocking: 'Перевірка…',
  privacy: 'Ми використовуємо номер замовлення та email лише для підтвердження покупки.',
  files: 'Ваші файли',
  download: 'Завантажити',
  preparing: 'Готуємо…',
  links: 'Додаткові матеріали',
  empty: 'Ваші файли незабаром з’являться тут.',
  license: 'Лише для особистого використання. Будь ласка, не поширюйте та не перепродавайте ці файли.',
  loading: 'Завантаження…',
  errors: {
    INVALID_ORDER:
      'Номер замовлення виглядає неправильно. Зазвичай він має 10 цифр, напр. 3123456789 («#» і пробіли допустимі). Скопіюйте його з листа-підтвердження Etsy або з Your account → Purchases and reviews. Не виходить? Напишіть нам на Etsy.',
    INVALID_EMAIL: 'Адреса email виглядає неповною. Введіть її у форматі name@example.com, ту саму, що й при покупці на Etsy.',
    ORDER_NOT_FOUND:
      'Ми ще не знайшли це замовлення. Перевірте, чи збігається номер із указаним у листі-підтвердженні Etsy або в Purchases and reviews. Нові замовлення з’являються протягом 24 годин: спробуйте пізніше або напишіть нам на Etsy, вказавши номер замовлення.',
    ORDER_BLOCKED: 'Це замовлення більше не відкриває цю сторінку. Напишіть нам на Etsy.',
    DEVICE_LIMIT: 'Це замовлення вже використано на максимальній кількості пристроїв. Напишіть нам на Etsy.',
    NOT_FOUND: 'Це посилання більше не дійсне. Напишіть нам на Etsy, щоб отримати нове.',
    RATE_LIMIT: 'Забагато спроб. Зачекайте 15 хвилин, ще раз перевірте номер замовлення й повторіть спробу.',
    GENERIC: 'Щось пішло не так. Спробуйте ще раз.',
  },
};

const tr: EtsyCopy = {
  seoTitle: 'Etsy satın alımınız',
  badge: 'Etsy alıcıları için',
  subtitle: 'Dosyalarınızın kilidini açmak için Etsy sipariş numaranızı ve e-postanızı girin.',
  orderLabel: 'Etsy sipariş numarası',
  orderHint: 'Genellikle 10 haneli, örn. 3123456789. “#” veya boşluklar sorun olmaz.',
  findTitle: 'Sipariş numaramı nerede bulurum?',
  findEmailTitle: 'Etsy sipariş onay e-postasında',
  findEmailText:
    'Etsy’nin ödemeden sonra gönderdiği e-postayı açın; sipariş numarası “Order #” ifadesinden sonra yazar. Etsy hesabı olmadan misafir olarak alışveriş yaptıysanız numara bu e-postadadır. Spam klasörüne de bakın.',
  findAccountTitle: 'Etsy hesabınızda',
  findAccountText:
    'Etsy’de oturum açın, Hesabınız (Your account) → Satın alımlar ve yorumlar (Purchases and reviews) bölümünü açıp bu siparişi seçin. Sipariş numarası orada görünür.',
  findStuck: 'Bulamıyor musunuz? Bize Etsy üzerinden yazın, dosyalarınızı açmanıza yardımcı olalım.',
  emailLabel: 'E-posta',
  emailHint: 'Etsy’de satın alırken kullandığınız e-posta adresi.',
  unlock: 'Dosyalarımı aç',
  unlocking: 'Kontrol ediliyor…',
  privacy: 'Sipariş numaranızı ve e-postanızı yalnızca satın alımı doğrulamak için kullanırız.',
  files: 'Dosyalarınız',
  download: 'İndir',
  preparing: 'Hazırlanıyor…',
  links: 'Ek kaynaklar',
  empty: 'Dosyalarınız yakında burada görünecek.',
  license: 'Yalnızca kişisel kullanım içindir. Lütfen bu dosyaları paylaşmayın veya yeniden satmayın.',
  loading: 'Yükleniyor…',
  errors: {
    INVALID_ORDER:
      'Sipariş numarası hatalı görünüyor. Genellikle 10 haneden oluşur, örn. 3123456789 (“#” veya boşluklar sorun olmaz). Etsy sipariş onay e-postasından veya Hesabınız → Satın alımlar ve yorumlar bölümünden kopyalayın. Hâlâ bulamadıysanız bize Etsy üzerinden yazın.',
    INVALID_EMAIL: 'E-posta adresi eksik görünüyor. name@example.com biçiminde, Etsy satın alımında kullandığınız adresi girin.',
    ORDER_NOT_FOUND:
      'Bu siparişi henüz bulamadık. Numaranın Etsy onay e-postasındaki veya Satın alımlar ve yorumlar bölümündeki ile aynı olduğunu kontrol edin. Yeni siparişler 24 saat içinde görünür; daha sonra tekrar deneyin veya sipariş numaranızla birlikte bize Etsy üzerinden yazın.',
    ORDER_BLOCKED: 'Bu sipariş artık bu sayfayı açamaz. Lütfen bize Etsy üzerinden yazın.',
    DEVICE_LIMIT: 'Bu sipariş en fazla cihaz sayısında kullanıldı. Lütfen bize Etsy üzerinden yazın.',
    NOT_FOUND: 'Bu bağlantı artık geçerli değil. Yeni bağlantı için bize Etsy üzerinden yazın.',
    RATE_LIMIT: 'Çok fazla deneme. 15 dakika bekleyin, sipariş numarasını bir kez daha kontrol edin ve tekrar deneyin.',
    GENERIC: 'Bir sorun oluştu. Lütfen tekrar deneyin.',
  },
};

const hy: EtsyCopy = {
  seoTitle: 'Ձեր Etsy գնումը',
  badge: 'Etsy-ի գնորդների համար',
  subtitle: 'Մուտքագրեք Etsy-ի պատվերի համարը և էլ. փոստը՝ ձեր ֆայլերը բացելու համար։',
  orderLabel: 'Etsy-ի պատվերի համար',
  orderHint: 'Սովորաբար 10 թվանշան է, օր.՝ 3123456789։ «#»-ը և բացատները խնդիր չեն։',
  findTitle: 'Որտեղ գտնել պատվերի համարը։',
  findEmailTitle: 'Etsy-ի պատվերի հաստատման նամակում',
  findEmailText:
    'Բացեք այն նամակը, որ Etsy-ն ուղարկել է վճարումից հետո․ համարը գրված է «Order #»-ից հետո։ Եթե գնել եք որպես հյուր՝ առանց Etsy հաշվի, համարը հենց այս նամակում է։ Ստուգեք նաև սպամի պանակը։',
  findAccountTitle: 'Ձեր Etsy հաշվում',
  findAccountText: 'Մուտք գործեք Etsy, բացեք Your account → Purchases and reviews և ընտրեք այս պատվերը։ Պատվերի համարը երևում է այնտեղ։',
  findStuck: 'Չեք գտնում։ Գրեք մեզ Etsy-ում, և կօգնենք բացել ձեր ֆայլերը։',
  emailLabel: 'Էլ. փոստ',
  emailHint: 'Այն էլ. փոստը, որով գնել եք Etsy-ում։',
  unlock: 'Բացել ֆայլերը',
  unlocking: 'Ստուգվում է…',
  privacy: 'Պատվերի համարը և էլ. փոստը օգտագործում ենք միայն գնումը հաստատելու համար։',
  files: 'Ձեր ֆայլերը',
  download: 'Ներբեռնել',
  preparing: 'Պատրաստվում է…',
  links: 'Լրացուցիչ նյութեր',
  empty: 'Ձեր ֆայլերը շուտով կհայտնվեն այստեղ։',
  license: 'Միայն անձնական օգտագործման համար։ Խնդրում ենք չտարածել և չվերավաճառել այս ֆայլերը։',
  loading: 'Բեռնվում է…',
  errors: {
    INVALID_ORDER:
      'Պատվերի համարը սխալ է թվում։ Սովորաբար այն 10 թվանշան է, օր.՝ 3123456789 («#»-ը և բացատները թույլատրելի են)։ Պատճենեք այն Etsy-ի հաստատման նամակից կամ Your account → Purchases and reviews բաժնից։ Եթե չի ստացվում, գրեք մեզ Etsy-ում։',
    INVALID_EMAIL: 'Էլ. փոստի հասցեն թերի է թվում։ Մուտքագրեք name@example.com ձևաչափով՝ նույն հասցեն, որ օգտագործել եք Etsy-ում գնելիս։',
    ORDER_NOT_FOUND:
      'Այս պատվերը դեռ չենք գտել։ Ստուգեք՝ արդյոք համարը համընկնում է Etsy-ի հաստատման նամակի կամ Purchases and reviews բաժնի համարի հետ։ Նոր պատվերները հայտնվում են 24 ժամվա ընթացքում․ փորձեք ավելի ուշ կամ գրեք մեզ Etsy-ում՝ նշելով պատվերի համարը։',
    ORDER_BLOCKED: 'Այս պատվերով էջն այլևս չի բացվում։ Գրեք մեզ Etsy-ում։',
    DEVICE_LIMIT: 'Այս պատվերն արդեն օգտագործվել է առավելագույն թվով սարքերում։ Գրեք մեզ Etsy-ում։',
    NOT_FOUND: 'Այս հղումն այլևս վավեր չէ։ Նորի համար գրեք մեզ Etsy-ում։',
    RATE_LIMIT: 'Չափազանց շատ փորձեր։ Սպասեք 15 րոպե, կրկին ստուգեք պատվերի համարը և փորձեք նորից։',
    GENERIC: 'Ինչ-որ բան սխալ գնաց։ Փորձեք կրկին։',
  },
};

const az: EtsyCopy = {
  seoTitle: 'Etsy alışınız',
  badge: 'Etsy alıcıları üçün',
  subtitle: 'Fayllarınızı açmaq üçün Etsy sifariş nömrənizi və e-poçtunuzu daxil edin.',
  orderLabel: 'Etsy sifariş nömrəsi',
  orderHint: 'Adətən 10 rəqəmdir, məs. 3123456789. “#” və ya boşluqlar problem deyil.',
  findTitle: 'Sifariş nömrəsini harada tapım?',
  findEmailTitle: 'Etsy sifariş təsdiq məktubunda',
  findEmailText:
    'Etsy-nin ödənişdən sonra göndərdiyi məktubu açın: nömrə “Order #” ifadəsindən sonra yazılır. Etsy hesabı olmadan qonaq kimi almısınızsa, nömrə bu məktubdadır. Spam qovluğuna da baxın.',
  findAccountTitle: 'Etsy hesabınızda',
  findAccountText: 'Etsy-yə daxil olun, Your account → Purchases and reviews bölməsini açın və bu sifarişi seçin. Sifariş nömrəsi orada göstərilir.',
  findStuck: 'Tapa bilmirsiniz? Etsy-də bizə yazın, fayllarınızı açmaqda kömək edək.',
  emailLabel: 'E-poçt',
  emailHint: 'Etsy-də alış zamanı istifadə etdiyiniz e-poçt ünvanı.',
  unlock: 'Fayllarımı aç',
  unlocking: 'Yoxlanılır…',
  privacy: 'Sifariş nömrənizi və e-poçtunuzu yalnız alışı təsdiqləmək üçün istifadə edirik.',
  files: 'Fayllarınız',
  download: 'Yüklə',
  preparing: 'Hazırlanır…',
  links: 'Əlavə materiallar',
  empty: 'Fayllarınız tezliklə burada görünəcək.',
  license: 'Yalnız şəxsi istifadə üçün. Zəhmət olmasa bu faylları paylaşmayın və yenidən satmayın.',
  loading: 'Yüklənir…',
  errors: {
    INVALID_ORDER:
      'Sifariş nömrəsi yanlış görünür. Adətən 10 rəqəmdən ibarətdir, məs. 3123456789 (“#” və ya boşluqlar problem deyil). Onu Etsy təsdiq məktubundan və ya Your account → Purchases and reviews bölməsindən kopyalayın. Hələ də tapa bilmirsinizsə, Etsy-də bizə yazın.',
    INVALID_EMAIL: 'E-poçt ünvanı natamam görünür. Onu name@example.com formatında, Etsy alışında istifadə etdiyiniz ünvanla daxil edin.',
    ORDER_NOT_FOUND:
      'Bu sifarişi hələ tapmadıq. Nömrənin Etsy təsdiq məktubundakı və ya Purchases and reviews bölməsindəki ilə eyni olduğunu yoxlayın. Yeni sifarişlər 24 saat ərzində görünür: sonra yenidən cəhd edin və ya sifariş nömrənizlə Etsy-də bizə yazın.',
    ORDER_BLOCKED: 'Bu sifarişlə səhifə artıq açılmır. Etsy-də bizə yazın.',
    DEVICE_LIMIT: 'Bu sifariş artıq maksimum sayda cihazda istifadə olunub. Etsy-də bizə yazın.',
    NOT_FOUND: 'Bu keçid artıq etibarlı deyil. Yenisi üçün Etsy-də bizə yazın.',
    RATE_LIMIT: 'Həddən artıq cəhd. 15 dəqiqə gözləyin, sifariş nömrəsini bir daha yoxlayın və yenidən cəhd edin.',
    GENERIC: 'Xəta baş verdi. Yenidən cəhd edin.',
  },
};

const COPY: Record<string, EtsyCopy> = { en, ka, de, es, fr, uk, tr, hy, az };

export function etsyCopy(locale: string | undefined): EtsyCopy {
  return COPY[locale ?? ''] ?? en;
}
