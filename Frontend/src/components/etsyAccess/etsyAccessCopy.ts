// Buyer-facing copy for the hidden Etsy page (pages/etsy/[slug].tsx) in all
// 9 site locales. Kept inline (not next-i18next) like gift-cards/redeem.tsx:
// the page has no getStaticProps, and Etsy buyers land on it from a PDF link.
export interface EtsyCopy {
  seoTitle: string;
  badge: string;
  subtitle: string;
  orderLabel: string;
  orderHint: string;
  emailLabel: string;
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
  orderHint: 'Find it in your Etsy order confirmation email or under Purchases and reviews, e.g. 3123456789.',
  emailLabel: 'Email',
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
    INVALID_ORDER: 'Please check the order number. It has only digits, usually 10.',
    INVALID_EMAIL: 'Please enter a valid email address.',
    ORDER_NOT_FOUND: 'We could not find this order yet. New orders appear within 24 hours. Please try again later or message us on Etsy.',
    ORDER_BLOCKED: 'This order can no longer open this page. Please message us on Etsy.',
    DEVICE_LIMIT: 'This order has already been used on the maximum number of devices. Please message us on Etsy.',
    NOT_FOUND: 'This link is no longer valid. Please message us on Etsy for a new one.',
    RATE_LIMIT: 'Too many attempts. Please wait 15 minutes and try again.',
    GENERIC: 'Something went wrong. Please try again.',
  },
};

const ka: EtsyCopy = {
  seoTitle: 'შენი Etsy შენაძენი',
  badge: 'Etsy-ის მყიდველებისთვის',
  subtitle: 'ჩაწერე Etsy-ის შეკვეთის ნომერი და ელფოსტა, რომ გაიხსნას შენი ფაილები.',
  orderLabel: 'Etsy-ის შეკვეთის ნომერი',
  orderHint: 'ნახავ Etsy-ის დადასტურების წერილში ან Purchases and reviews გვერდზე, მაგ. 3123456789.',
  emailLabel: 'ელფოსტა',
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
    INVALID_ORDER: 'შეამოწმე შეკვეთის ნომერი. ის მხოლოდ ციფრებია, ჩვეულებრივ 10.',
    INVALID_EMAIL: 'ჩაწერე სწორი ელფოსტა.',
    ORDER_NOT_FOUND: 'ეს შეკვეთა ჯერ ვერ ვიპოვეთ. ახალი შეკვეთები 24 საათში ჩნდება. სცადე მოგვიანებით ან მოგვწერე Etsy-ზე.',
    ORDER_BLOCKED: 'ამ შეკვეთით გვერდი აღარ იხსნება. მოგვწერე Etsy-ზე.',
    DEVICE_LIMIT: 'ეს შეკვეთა უკვე გამოყენებულია მოწყობილობების მაქსიმალურ რაოდენობაზე. მოგვწერე Etsy-ზე.',
    NOT_FOUND: 'ეს ბმული აღარ მოქმედებს. ახალი ბმულისთვის მოგვწერე Etsy-ზე.',
    RATE_LIMIT: 'ძალიან ბევრი მცდელობა. დაელოდე 15 წუთს და სცადე თავიდან.',
    GENERIC: 'რაღაც შეცდომა მოხდა. სცადე თავიდან.',
  },
};

const de: EtsyCopy = {
  seoTitle: 'Dein Etsy-Kauf',
  badge: 'Für Etsy-Käufer',
  subtitle: 'Gib deine Etsy-Bestellnummer und E-Mail ein, um deine Dateien freizuschalten.',
  orderLabel: 'Etsy-Bestellnummer',
  orderHint: 'Du findest sie in der Bestellbestätigung von Etsy oder unter Käufe und Bewertungen, z. B. 3123456789.',
  emailLabel: 'E-Mail',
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
    INVALID_ORDER: 'Bitte prüfe die Bestellnummer. Sie besteht nur aus Ziffern, meist 10.',
    INVALID_EMAIL: 'Bitte gib eine gültige E-Mail-Adresse ein.',
    ORDER_NOT_FOUND: 'Wir finden diese Bestellung noch nicht. Neue Bestellungen erscheinen innerhalb von 24 Stunden. Versuche es später erneut oder schreib uns auf Etsy.',
    ORDER_BLOCKED: 'Mit dieser Bestellung lässt sich die Seite nicht mehr öffnen. Bitte schreib uns auf Etsy.',
    DEVICE_LIMIT: 'Diese Bestellung wurde bereits auf der maximalen Anzahl an Geräten genutzt. Bitte schreib uns auf Etsy.',
    NOT_FOUND: 'Dieser Link ist nicht mehr gültig. Schreib uns auf Etsy für einen neuen.',
    RATE_LIMIT: 'Zu viele Versuche. Bitte warte 15 Minuten.',
    GENERIC: 'Etwas ist schiefgelaufen. Bitte versuche es erneut.',
  },
};

const es: EtsyCopy = {
  seoTitle: 'Tu compra en Etsy',
  badge: 'Para compradores de Etsy',
  subtitle: 'Introduce tu número de pedido de Etsy y tu correo para desbloquear tus archivos.',
  orderLabel: 'Número de pedido de Etsy',
  orderHint: 'Lo encontrarás en el correo de confirmación de Etsy o en Compras y reseñas, p. ej. 3123456789.',
  emailLabel: 'Correo electrónico',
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
    INVALID_ORDER: 'Revisa el número de pedido. Solo contiene dígitos, normalmente 10.',
    INVALID_EMAIL: 'Introduce un correo electrónico válido.',
    ORDER_NOT_FOUND: 'Aún no encontramos este pedido. Los pedidos nuevos aparecen en 24 horas. Inténtalo más tarde o escríbenos en Etsy.',
    ORDER_BLOCKED: 'Este pedido ya no puede abrir esta página. Escríbenos en Etsy.',
    DEVICE_LIMIT: 'Este pedido ya se usó en el número máximo de dispositivos. Escríbenos en Etsy.',
    NOT_FOUND: 'Este enlace ya no es válido. Escríbenos en Etsy para recibir uno nuevo.',
    RATE_LIMIT: 'Demasiados intentos. Espera 15 minutos y vuelve a intentarlo.',
    GENERIC: 'Algo salió mal. Inténtalo de nuevo.',
  },
};

const fr: EtsyCopy = {
  seoTitle: 'Votre achat Etsy',
  badge: 'Pour les acheteurs Etsy',
  subtitle: 'Saisissez votre numéro de commande Etsy et votre e-mail pour débloquer vos fichiers.',
  orderLabel: 'Numéro de commande Etsy',
  orderHint: 'Il figure dans l’e-mail de confirmation Etsy ou dans Achats et avis, par ex. 3123456789.',
  emailLabel: 'E-mail',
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
    INVALID_ORDER: 'Vérifiez le numéro de commande. Il ne contient que des chiffres, généralement 10.',
    INVALID_EMAIL: 'Veuillez saisir une adresse e-mail valide.',
    ORDER_NOT_FOUND: 'Nous ne trouvons pas encore cette commande. Les nouvelles commandes apparaissent sous 24 heures. Réessayez plus tard ou écrivez-nous sur Etsy.',
    ORDER_BLOCKED: 'Cette commande ne peut plus ouvrir cette page. Écrivez-nous sur Etsy.',
    DEVICE_LIMIT: 'Cette commande a déjà été utilisée sur le nombre maximal d’appareils. Écrivez-nous sur Etsy.',
    NOT_FOUND: 'Ce lien n’est plus valide. Écrivez-nous sur Etsy pour en obtenir un nouveau.',
    RATE_LIMIT: 'Trop de tentatives. Patientez 15 minutes.',
    GENERIC: 'Une erreur s’est produite. Veuillez réessayer.',
  },
};

const uk: EtsyCopy = {
  seoTitle: 'Ваша покупка на Etsy',
  badge: 'Для покупців Etsy',
  subtitle: 'Введіть номер замовлення Etsy та email, щоб відкрити свої файли.',
  orderLabel: 'Номер замовлення Etsy',
  orderHint: 'Його можна знайти в листі-підтвердженні від Etsy або в розділі Purchases and reviews, напр. 3123456789.',
  emailLabel: 'Email',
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
    INVALID_ORDER: 'Перевірте номер замовлення. Він складається лише з цифр, зазвичай 10.',
    INVALID_EMAIL: 'Введіть правильну адресу email.',
    ORDER_NOT_FOUND: 'Ми ще не знайшли це замовлення. Нові замовлення з’являються протягом 24 годин. Спробуйте пізніше або напишіть нам на Etsy.',
    ORDER_BLOCKED: 'Це замовлення більше не відкриває цю сторінку. Напишіть нам на Etsy.',
    DEVICE_LIMIT: 'Це замовлення вже використано на максимальній кількості пристроїв. Напишіть нам на Etsy.',
    NOT_FOUND: 'Це посилання більше не дійсне. Напишіть нам на Etsy, щоб отримати нове.',
    RATE_LIMIT: 'Забагато спроб. Зачекайте 15 хвилин.',
    GENERIC: 'Щось пішло не так. Спробуйте ще раз.',
  },
};

const tr: EtsyCopy = {
  seoTitle: 'Etsy satın alımınız',
  badge: 'Etsy alıcıları için',
  subtitle: 'Dosyalarınızın kilidini açmak için Etsy sipariş numaranızı ve e-postanızı girin.',
  orderLabel: 'Etsy sipariş numarası',
  orderHint: 'Etsy onay e-postanızda veya Satın alımlar ve yorumlar bölümünde bulabilirsiniz, örn. 3123456789.',
  emailLabel: 'E-posta',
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
    INVALID_ORDER: 'Lütfen sipariş numarasını kontrol edin. Yalnızca rakamlardan oluşur, genellikle 10 hane.',
    INVALID_EMAIL: 'Lütfen geçerli bir e-posta adresi girin.',
    ORDER_NOT_FOUND: 'Bu siparişi henüz bulamadık. Yeni siparişler 24 saat içinde görünür. Daha sonra tekrar deneyin veya bize Etsy üzerinden yazın.',
    ORDER_BLOCKED: 'Bu sipariş artık bu sayfayı açamaz. Lütfen bize Etsy üzerinden yazın.',
    DEVICE_LIMIT: 'Bu sipariş en fazla cihaz sayısında kullanıldı. Lütfen bize Etsy üzerinden yazın.',
    NOT_FOUND: 'Bu bağlantı artık geçerli değil. Yeni bağlantı için bize Etsy üzerinden yazın.',
    RATE_LIMIT: 'Çok fazla deneme. Lütfen 15 dakika bekleyin.',
    GENERIC: 'Bir sorun oluştu. Lütfen tekrar deneyin.',
  },
};

const hy: EtsyCopy = {
  seoTitle: 'Ձեր Etsy գնումը',
  badge: 'Etsy-ի գնորդների համար',
  subtitle: 'Մուտքագրեք Etsy-ի պատվերի համարը և էլ. փոստը՝ ձեր ֆայլերը բացելու համար։',
  orderLabel: 'Etsy-ի պատվերի համար',
  orderHint: 'Այն կգտնեք Etsy-ի հաստատման նամակում կամ Purchases and reviews բաժնում, օր.՝ 3123456789։',
  emailLabel: 'Էլ. փոստ',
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
    INVALID_ORDER: 'Ստուգեք պատվերի համարը։ Այն միայն թվեր է, սովորաբար 10։',
    INVALID_EMAIL: 'Մուտքագրեք ճիշտ էլ. փոստի հասցե։',
    ORDER_NOT_FOUND: 'Այս պատվերը դեռ չենք գտել։ Նոր պատվերները հայտնվում են 24 ժամվա ընթացքում։ Փորձեք ավելի ուշ կամ գրեք մեզ Etsy-ում։',
    ORDER_BLOCKED: 'Այս պատվերով էջն այլևս չի բացվում։ Գրեք մեզ Etsy-ում։',
    DEVICE_LIMIT: 'Այս պատվերն արդեն օգտագործվել է առավելագույն թվով սարքերում։ Գրեք մեզ Etsy-ում։',
    NOT_FOUND: 'Այս հղումն այլևս վավեր չէ։ Նորի համար գրեք մեզ Etsy-ում։',
    RATE_LIMIT: 'Չափազանց շատ փորձեր։ Սպասեք 15 րոպե։',
    GENERIC: 'Ինչ-որ բան սխալ գնաց։ Փորձեք կրկին։',
  },
};

const az: EtsyCopy = {
  seoTitle: 'Etsy alışınız',
  badge: 'Etsy alıcıları üçün',
  subtitle: 'Fayllarınızı açmaq üçün Etsy sifariş nömrənizi və e-poçtunuzu daxil edin.',
  orderLabel: 'Etsy sifariş nömrəsi',
  orderHint: 'Onu Etsy təsdiq məktubunda və ya Purchases and reviews bölməsində tapa bilərsiniz, məs. 3123456789.',
  emailLabel: 'E-poçt',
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
    INVALID_ORDER: 'Sifariş nömrəsini yoxlayın. O, yalnız rəqəmlərdən ibarətdir, adətən 10.',
    INVALID_EMAIL: 'Düzgün e-poçt ünvanı daxil edin.',
    ORDER_NOT_FOUND: 'Bu sifarişi hələ tapmadıq. Yeni sifarişlər 24 saat ərzində görünür. Sonra yenidən cəhd edin və ya Etsy-də bizə yazın.',
    ORDER_BLOCKED: 'Bu sifarişlə səhifə artıq açılmır. Etsy-də bizə yazın.',
    DEVICE_LIMIT: 'Bu sifariş artıq maksimum sayda cihazda istifadə olunub. Etsy-də bizə yazın.',
    NOT_FOUND: 'Bu keçid artıq etibarlı deyil. Yenisi üçün Etsy-də bizə yazın.',
    RATE_LIMIT: 'Həddən artıq cəhd. 15 dəqiqə gözləyin.',
    GENERIC: 'Xəta baş verdi. Yenidən cəhd edin.',
  },
};

const COPY: Record<string, EtsyCopy> = { en, ka, de, es, fr, uk, tr, hy, az };

export function etsyCopy(locale: string | undefined): EtsyCopy {
  return COPY[locale ?? ''] ?? en;
}
