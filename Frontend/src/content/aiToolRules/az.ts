import type { ToolRulesLocale } from './types';

const az: ToolRulesLocale = {
  ui: {
    title: 'Qaydalar və istifadə təlimatı',
    accepts: 'Nə işləyir',
    limits: 'Limitlər',
    wontWork: 'Nə işləməyəcək',
    showRules: 'Nə işləyir, nə işləmir',
    hideRules: 'Qaydaları gizlət',
    watchVideo: 'Video təlimata bax',
    closeVideo: 'Videonu bağla',
    trialLine: (days, amount) => (amount ? `Pulsuz sınaq: ${days} gün, ən çox ${amount}` : `Pulsuz sınaq: ${days} gün`),
  },
  tools: {
    'childrens-book': {
      accepts: ['Övladınızın adı, yaşı, görünüşü və maraqlarının qısa təsviri', 'İstəyə görə bir foto: JPG, PNG və ya WebP, 8 MB-a qədər', 'Kitabın dili: gürcü və ya ingilis', 'Həcm: 5-dən 20 səhifəyə qədər'],
      limits: ['Qiymət: səhifəsi 1 ₾, önbaxışı təsdiqlədikdən sonra ödənilir', 'Əlavələr: səsləndirmə +5 ₾, animasiya videosu +10 ₾', 'Önbaxışdan sonra bir pulsuz düzəliş'],
      wontWork: ['HEIC, RAW və ya 8 MB-dan böyük fayllar — əvvəlcə JPG-yə çevirin', 'Qrup fotoları və ya günəş eynəyi, maska, güclü filtrlə örtülmüş üz', 'Məşhurlar, brend və ya cizgi filmi personajları baş qəhrəman kimi', 'Başqa dillər və ya 20 səhifədən çox'],
    },
    'english-tutor': {
      accepts: ['Ana diliniz və hazırkı səviyyəniz (A1–C2)', 'İstəyə görə dərs mövzusu, 200 simvola qədər', 'Dialoqda cavablar, hər biri 2 000 simvola qədər'],
      limits: ['Dialoq son 40 replikanı saxlayır', 'Hər dərs, cavab yoxlaması və dialoq cavabı bir süni intellekt sorğusudur'],
      wontWork: ['İngilis dilindən başqa dil öyrənmək', 'Rəsmi sertifikat — səviyyələr yalnız məşq üçündür', 'Yoxlama üçün audio fayl və ya sənəd yükləmək'],
    },
    'smart-reader': {
      accepts: ['Yapışdırdığınız və ya yazdığınız mətn', '11 dil: ingilis, gürcü, alman, ispan, fransız, ukrayna, türk, erməni, azərbaycan, rus, italyan', 'Chrome və ya Edge-də mikrofonla tələffüz yoxlaması'],
      limits: ['Hamı üçün pulsuzdur, qeydiyyat tələb olunmur', 'Bir cihazdan 10 dəqiqədə 30, gündə 200 sorğu', 'Mətn 6 000 simvola, ifadə 200 simvola qədər'],
      wontWork: ['Fayl, PDF, elektron kitab və ya keçid — mətnin özünü yapışdırın', 'DRM ilə qorunan elektron kitablar və ya kopyalanmadan qorunan səhifələr', 'Nitq tanıması olmayan brauzerlərdə tələffüz yoxlaması (Firefox, bəzi iPhone brauzerləri)'],
    },
    'educator-hub': {
      accepts: ['Test mənbəyi: 15 MB-a qədər JPG, PNG, WebP və ya PDF, ya da 12 000 simvola qədər mətn', 'Ev tapşırığının fotosu: 10 MB-a qədər JPG, PNG və ya WebP, ya da 20 000 simvola qədər mətn', 'Testdə 30 suala qədər, 5–180 dəqiqəlik dərslər', 'Nəticə gürcü və ya ingilis dilində'],
      limits: ['Ödənişli plan: ayda 300 generasiya və 50 ev tapşırığı yoxlaması', '10 dəqiqədə 20 generasiya'],
      wontWork: ['Word, PowerPoint və ya HEIC faylları — əvvəlcə PDF və ya JPG kimi saxlayın', 'Fotoda oxunmayan əl yazısı', 'Sizin yoxlamanız olmadan yekun qiymətlər — süni intellektin qiyməti müəllim üçün qaralamadır'],
    },
    'ai-agents': {
      accepts: ['3-dən 2 000 simvola qədər tapşırıq təsviri', 'Üç agent: kontent müəllifi, analitik, biznes köməkçisi', 'Gürcü və ya ingilis dilində cavablar'],
      limits: ['5 dəqiqədə 20 sorğu'],
      wontWork: ['Fayl və ya cədvəl yükləmək — rəqəmləri tapşırığa yapışdırın', 'Canlı internet və ya bazar məlumatları — agentlər internetdə axtarış etmir', 'Mütəxəssis yoxlaması olmadan hüquqi və ya maliyyə qərarları'],
    },
    'cnc-dxf': {
      accepts: ['8 MB-a qədər JPG, PNG və ya WebP şəkil', 'En 20–600 mm; hündürlük şəklə uyğun olur', 'Taxta / faner şablonu və ya dəri / akril üçün həkk + kəsim'],
      limits: ['Pulsuz demo: su nişanlı bir önbaxış, fayl yoxdur', 'Standart fayl 1 kredit, süni intellekt portreti 5 kredit', '29 ₾ keçidlə gündə 16 kredit; artırma 5 / 10 / 15 ₾'],
      wontWork: ['Qrup şəkilləri, günəş eynəyi və ya ağır filtrlər: üz konturları səs-küylü çıxır', 'Çox qaranlıq və ya bulanıq şəkillər', 'Kölgə və rəng: nəticə qara-ağ xətt işidir', 'DXF oxumayan maşınlar: əvəzinə SVG faylından istifadə edin'],
    },
    'chatbot-builder': {
      accepts: ['Bilik faylları: PDF, DOCX, MD və ya TXT, hər biri 20 MB-a qədər', 'Sual-cavablar və 10–4 000 simvolluq təlimat', 'Çatın görünə biləcəyi 20-yə qədər sayt domeni'],
      limits: ['Hər hesabda 1 aktiv çatbot', 'Ayda 2 000-ə qədər cavab', 'Hər ziyarətçi 5 dəqiqədə 30 mesaj göndərə bilər'],
      wontWork: ['Seçilə bilən mətni olmayan skan edilmiş PDF-lər', 'Excel və ya PowerPoint faylları', 'Saytın avtomatik oxunması — məzmunu fayl və ya sual-cavab kimi əlavə edin', 'İcazəli domenlər siyahısında olmayan saytlar'],
    },
    'media-studio': {
      accepts: ['Audio və ya video: 300 MB-a qədər MP4, MOV, WEBM, MP3, WAV, M4A', 'Açıq YouTube keçidləri (youtube.com/watch, /shorts, youtu.be)', '2 000 simvola qədər tərcümə mətni; 8 000 simvola qədər səsləndirmə mətni'],
      limits: ['Hər transkripsiya, tərcümə və ya səsləndirmə bir generasiyadır'],
      wontWork: ['Şəxsi, yalnız üzvlər üçün və ya yaş məhdudiyyətli YouTube videoları', 'Başqa saytların keçidləri (Facebook, Instagram, TikTok, Google Drive) — faylı endirib yükləyin', 'Netflix və ya ödənişli kurslar kimi DRM ilə qorunan yayımlar'],
    },
    'design-studio': {
      accepts: ['Kompüterinizdəki şəkillər, birbaşa brauzerdə redaktə olunur', 'İxracla vektor çəkmə', 'Mentora 2 000 simvola qədər suallar, 9 dildə'],
      limits: ['Süni intellekt mentorunun hər cavabı bir sorğudur', 'Fayllar brauzerinizdə qalır — tabı bağlamazdan əvvəl yadda saxlayın'],
      wontWork: ['Şəkli mentora redaktə etdirmək — o izah edir, siz redaktə edirsiniz', 'Çox böyük çap faylları brauzerdə yavaş işləyə bilər', 'Kompüterinizdə quraşdırılmamış şriftlər'],
    },
    'code-studio': {
      accepts: ['Canlı önbaxışla HTML, CSS və JavaScript', 'students, courses və orders nümunə cədvəllərində SQL: WHERE, ORDER BY və LIMIT ilə SELECT və INSERT'],
      limits: ['Hər şey brauzerinizdə işləyir; serverdə heç nə saxlanılmır'],
      wontWork: ['JOIN, CREATE TABLE və ya real verilənlər bazasına qoşulma', 'Server kodu (Node.js, PHP, Python) və ya npm paketləri', 'Brauzerin blokladığı xarici API sorğuları'],
    },
    proctoring: {
      accepts: ['İmtahan mövzusu (3–500 simvol) və 1–50 test sualı', 'Material: 20 MB-a qədər PDF, DOCX, MD və ya TXT; 15 MB-a qədər səhifə fotoları', '300 MB-a qədər video və ya audio, ya da açıq YouTube keçidi'],
      limits: ['Hər yeni imtahan və ya təkrar test bir imtahan sayılır', 'Namizədlərə kamera, mikrofon və müasir brauzeri olan kompüter lazımdır'],
      wontWork: ['Şəxsi və ya yaş məhdudiyyətli YouTube videoları', 'Seçilə bilən mətni olmayan skan edilmiş PDF-lər — səhifə fotolarını yükləyin', 'Kameranı bloklayan namizədlər — sessiya işarələnir'],
    },
    'coloring-pages': {
      accepts: ['İstənilən dildə 2–200 simvolluq mövzu', 'A4 formatında çapa hazır ağ-qara səhifələr'],
      limits: ['1 səhifə pulsuz, sonra kredit paketləri; kreditlərin müddəti bitmir', 'Saatda 20 səhifəyə qədər, eyni anda bir rəsm'],
      wontWork: ['18+ məzmun, nifrət, zorakılıq, silah və ya narkotik', 'Real insanlar, brend və ya cizgi filmi personajları', 'Rəngli şəkillər — alət yalnız kontur çəkir'],
    },
    'trainer-live-training': {
      accepts: ["Başlıq 3–200 simvol, təsvir 20–2 000 simvol", "Üz qabığı şəkli: JPG, PNG və ya WebP, maksimum 10 MB", "Görüş linki (Zoom, Google Meet, Teams), yalnız https", "Promo video link kimi: YouTube, Vimeo və ya .mp4", "Yer sayı 1-dən 10 000-ə qədər, qiymət GEL ilə (0 = pulsuz)"],
      limits: ["Saytda yalnız admin təsdiqindən sonra görünür", "Təsdiqdən sonra yalnız tarix, vaxt, cədvəl, link və yer sayı dəyişdirilə bilər", "Süni intellekt mentoru avtomatik əlavə olunur və hər tələbəyə saytın dilində cavab verir"],
      wontWork: ["Promo üçün video faylı yükləmək — YouTube və ya Vimeo linki yapışdır", "Tələbələrin aça bilməyəcəyi şəxsi və ya müddəti bitən görüş linkləri", "Təsdiqdən sonra başlığı, təsviri və ya qiyməti dəyişmək — adminə müraciət et"],
    },
    'trainer-course-video': {
      accepts: ["Dərs videosu: MP4 (H.264) tövsiyə olunur, MOV və WebM də olar", "Hər video maksimum 2 GB", "Üz qabığı və banner şəkli: JPG, PNG və ya WebP, maksimum 10 MB"],
      limits: ["Kurs admin yoxlayıb təsdiqlədikdən sonra saytda görünür", "Hər kursun tələbələrə öz dillərində kömək edən süni intellekt köməkçisi var", "Böyük videoların yüklənməsi və emalı bir neçə dəqiqə çəkir"],
      wontWork: ["2 GB-dan böyük fayllar — bir neçə dərsə böl", "DRM ilə qorunan və ya hüququ sənə məxsus olmayan videolar", "Dərs videosu kimi şəxsi YouTube linki"],
    },
    'course-mentor': {
      accepts: ["PDF, Word, PowerPoint, Excel, OpenDocument, EPUB, RTF, mətn və kod faylları, ZIP, şəkillər (PNG, JPG, WEBP)", "Yazılmış cavablar 20 000 simvola qədər", "İşinizin foto və ekran görüntüləri — mentor onlara birbaşa baxır"],
      limits: ["Hər cavab üçün bir fayl, 20 MB-a qədər", "Skan edilmiş PDF-lər OCR ilə oxunur və daha çox vaxt apara bilər", "ZIP: içindəki yalnız mətn, kod, Office və PDF faylları oxunur, 30 fayla qədər", "Mentor əlavə edilmiş fayldan təxminən 16 000 simvola qədər oxuyur"],
      wontWork: ["Parol və ya DRM ilə qorunan fayllar oxuna bilməz", "Video və audio fayllar", "ZIP içindəki şəkillər — şəkli ayrıca yükləyin", "ZIP içində node_modules, .git və build qovluqları — onlar ötürülür"],
    },
    'trainer-final-exam': {
      accepts: ["İmtahan adı 3–200 simvol, mövzu 3–500 simvol", "İstəyə bağlı material: yapışdırılmış qeydlər və ya dərs mətni, 120 000 simvola qədər", "1–50 test sualı, vaxt 5–180 dəqiqə"],
      limits: ["Bir təlim üçün ən çox 10 imtahan", "İmtahan açıq olduqca tələbələr onu öz səhifələrində görür; nəticələr yazdıqları e-poçtla uyğunlaşdırılır", "Yaratmaq təxminən bir dəqiqə çəkir"],
      wontWork: ["Kiminsə artıq verdiyi imtahanı silmək: əvəzində bağlayın", "Bura fayl yükləmək: mətni yapışdırın", "Yaratdıqdan sonra sualları redaktə etmək: yeni imtahan yaradın"],
    },
    'trainer-live-classroom': {
      accepts: ["Kompüterdə Chrome, Edge və ya Firefox-da ekran paylaşımı", "1000 simvola qədər çat mesajları", "Sessiya yazısı (təlimçi): WebM, 100 MB-a qədər"],
      limits: ["Paylaşılan ekranlar 3 saniyədən bir yenilənir; bu canlı video deyil", "Davamiyyət yalnız bu səhifə açıq olduqda sayılır", "Zəng linki tələbələr üçün başlamazdan 2 saat əvvəl açılır"],
      wontWork: ["Əksər telefon və planşetlərdə ekran paylaşımı", "Təxminən 1 saatdan uzun yazılar (100 MB-dan çox)", "Çatda fayl göndərmək: link paylaşın"],
    },
  },
};

export default az;
