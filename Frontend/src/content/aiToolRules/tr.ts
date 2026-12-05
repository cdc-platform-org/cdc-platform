import type { ToolRulesLocale } from './types';

const tr: ToolRulesLocale = {
  ui: {
    title: 'Kurallar ve kullanım',
    accepts: 'Neler çalışır',
    limits: 'Sınırlar',
    wontWork: 'Neler çalışmaz',
    showRules: 'Neler çalışır, neler çalışmaz',
    hideRules: 'Kuralları gizle',
    watchVideo: 'Video talimatı izle',
    closeVideo: 'Videoyu kapat',
    trialLine: (days, amount) => (amount ? `Ücretsiz deneme: ${days} gün, en fazla ${amount}` : `Ücretsiz deneme: ${days} gün`),
  },
  tools: {
    'childrens-book': {
      accepts: ['Çocuğunuzun adı, yaşı ve görünüşü ile ilgi alanlarının kısa açıklaması', 'İsteğe bağlı bir fotoğraf: JPG, PNG veya WebP, en fazla 8 MB', 'Kitap dili: Gürcüce veya İngilizce', 'Uzunluk: 5 ile 20 sayfa arası'],
      limits: ['Fiyat: sayfa başına 1 ₾, önizleme onaylandıktan sonra ödenir', 'Ekler: seslendirme +5 ₾, animasyon videosu +10 ₾', 'Önizlemeden sonra bir ücretsiz düzeltme'],
      wontWork: ['HEIC, RAW veya 8 MB üzeri dosyalar — önce JPG’ye dönüştürün', 'Grup fotoğrafları ya da güneş gözlüğü, maske veya yoğun filtreyle kapanan yüzler', 'Ünlüler, marka veya çizgi film karakterleri kahraman olarak', 'Başka diller veya 20 sayfadan fazlası'],
    },
    'english-tutor': {
      accepts: ['Ana diliniz ve mevcut seviyeniz (A1–C2)', 'İsteğe bağlı ders konusu, en fazla 200 karakter', 'Diyalogda yanıtlar, her biri en fazla 2.000 karakter'],
      limits: ['Bir diyalog son 40 konuşmayı saklar', 'Her ders, cevap kontrolü ve diyalog yanıtı bir yapay zekâ isteğidir'],
      wontWork: ['İngilizce dışında dil öğrenmek', 'Resmî sertifika — seviyeler yalnızca pratik içindir', 'Kontrol için ses dosyası veya belge yüklemek'],
    },
    'smart-reader': {
      accepts: ['Yapıştırdığınız veya yazdığınız metin', '11 dil: İngilizce, Gürcüce, Almanca, İspanyolca, Fransızca, Ukraynaca, Türkçe, Ermenice, Azerbaycanca, Rusça, İtalyanca', 'Chrome veya Edge’de mikrofonla telaffuz kontrolü'],
      limits: ['Herkes için ücretsiz, kayıt gerekmez', 'Bir cihazdan 10 dakikada 30, günde 200 istek', 'Metin en fazla 6.000, ifade en fazla 200 karakter'],
      wontWork: ['Dosya, PDF, e-kitap veya bağlantı — metnin kendisini yapıştırın', 'DRM korumalı e-kitaplar veya kopyalamaya karşı korumalı sayfalar', 'Ses tanıma olmayan tarayıcılarda telaffuz kontrolü (Firefox, bazı iPhone tarayıcıları)'],
    },
    'educator-hub': {
      accepts: ['Sınav kaynağı: 15 MB’a kadar JPG, PNG, WebP veya PDF ya da 12.000 karaktere kadar metin', 'Ödev fotoğrafı: 10 MB’a kadar JPG, PNG veya WebP ya da 20.000 karaktere kadar metin', 'Sınav başına 30 soruya kadar, 5–180 dakikalık dersler', 'Sonuç Gürcüce veya İngilizce'],
      limits: ['Ücretli plan: ayda 300 üretim ve 50 ödev kontrolü', '10 dakikada 20 üretim'],
      wontWork: ['Word, PowerPoint veya HEIC dosyaları — önce PDF ya da JPG olarak kaydedin', 'Fotoğrafta okunamayan el yazısı', 'Sizin incelemeniz olmadan kesin notlar — yapay zekâ puanı öğretmen için bir taslaktır'],
    },
    'ai-agents': {
      accepts: ['3 ile 2.000 karakter arası görev açıklaması', 'Üç ajan: içerik yazarı, analiz, iş asistanı', 'Gürcüce veya İngilizce yanıtlar'],
      limits: ['5 dakikada 20 istek'],
      wontWork: ['Dosya veya tablo yüklemek — rakamları göreve yapıştırın', 'Anlık internet veya piyasa verisi — ajanlar web’de arama yapmaz', 'Uzman incelemesi olmadan hukuki veya mali kararlar'],
    },
    'cnc-dxf': {
      accepts: ['8 MB’a kadar JPG, PNG veya WebP fotoğraf', 'Genişlik 20–600 mm; yükseklik fotoğrafa göre belirlenir', 'Ahşap / kontrplak şablonu veya deri / akrilik için kazıma + kesim'],
      limits: ['Ücretsiz demo: filigranlı tek önizleme, dosya yok', 'Standart dosya 1 kredi, yapay zekâ portresi 5 kredi', '29 ₾’lik geçişle günde 16 kredi; yüklemeler 5 / 10 / 15 ₾'],
      wontWork: ['Grup fotoğrafları, güneş gözlüğü veya ağır filtreler: yüz konturları gürültülü çıkar', 'Çok karanlık veya bulanık görüntüler', 'Gölge ve renk: sonuç siyah-beyaz çizgi çalışmasıdır', 'DXF okumayan makineler: bunun yerine SVG dosyasını kullanın'],
    },
    'chatbot-builder': {
      accepts: ['Bilgi dosyaları: PDF, DOCX, MD veya TXT, her biri en fazla 20 MB', 'Soru-cevap kayıtları ve 10–4.000 karakterlik talimat', 'Sohbetin görünebileceği en fazla 20 site alan adı'],
      limits: ['Hesap başına 1 aktif sohbet botu', 'Ayda en fazla 2.000 yanıt', 'Her ziyaretçi 5 dakikada 30 mesaj gönderebilir'],
      wontWork: ['Seçilebilir metni olmayan taranmış PDF’ler', 'Excel veya PowerPoint dosyaları', 'Sitenizi otomatik okumak — içeriği dosya ya da soru-cevap olarak ekleyin', 'İzin verilen alan adları listesinde olmayan siteler'],
    },
    'media-studio': {
      accepts: ['Ses veya video: 300 MB’a kadar MP4, MOV, WEBM, MP3, WAV, M4A', 'Herkese açık YouTube bağlantıları (youtube.com/watch, /shorts, youtu.be)', '2.000 karaktere kadar çeviri metni; 8.000 karaktere kadar seslendirme metni'],
      limits: ['Her döküm, çeviri veya seslendirme bir üretimdir'],
      wontWork: ['Gizli, yalnızca üyelere açık veya yaş kısıtlamalı YouTube videoları', 'Başka sitelerin bağlantıları (Facebook, Instagram, TikTok, Google Drive) — dosyayı indirip yükleyin', 'Netflix veya ücretli kurslar gibi DRM korumalı yayınlar'],
    },
    'design-studio': {
      accepts: ['Bilgisayarınızdaki görseller, doğrudan tarayıcıda düzenlenir', 'Dışa aktarmalı vektör çizim', 'Mentora 2.000 karaktere kadar sorular, 9 dilde'],
      limits: ['Yapay zekâ mentorunun her yanıtı bir istektir', 'Dosyalar tarayıcınızda kalır — sekmeyi kapatmadan önce kaydedin'],
      wontWork: ['Görseli mentora düzenletmek — o anlatır, siz düzenlersiniz', 'Çok büyük baskı dosyaları tarayıcıda yavaş olabilir', 'Bilgisayarınızda yüklü olmayan yazı tipleri'],
    },
    'code-studio': {
      accepts: ['Canlı önizlemeli HTML, CSS ve JavaScript', 'students, courses ve orders örnek tablolarında SQL: WHERE, ORDER BY ve LIMIT ile SELECT ve INSERT'],
      limits: ['Her şey tarayıcınızda çalışır; sunucuda hiçbir şey saklanmaz'],
      wontWork: ['JOIN, CREATE TABLE veya gerçek bir veritabanına bağlanmak', 'Sunucu tarafı kod (Node.js, PHP, Python) veya npm paketleri', 'Tarayıcının engellediği harici API çağrıları'],
    },
    proctoring: {
      accepts: ['Sınav konusu (3–500 karakter) ve 1–50 çoktan seçmeli soru', 'Materyal: 20 MB’a kadar PDF, DOCX, MD veya TXT; 15 MB’a kadar sayfa fotoğrafları', '300 MB’a kadar video veya ses ya da herkese açık YouTube bağlantısı'],
      limits: ['Her yeni sınav veya tekrar sınavı bir sınav sayılır', 'Adayların kameralı, mikrofonlu bir bilgisayara ve güncel bir tarayıcıya ihtiyacı vardır'],
      wontWork: ['Gizli veya yaş kısıtlamalı YouTube videoları', 'Seçilebilir metni olmayan taranmış PDF’ler — sayfa fotoğraflarını yükleyin', 'Kamerayı engelleyen adaylar — oturum işaretlenir'],
    },
    'coloring-pages': {
      accepts: ['Herhangi bir dilde 2–200 karakterlik konu', 'A4 baskıya hazır siyah-beyaz sayfalar'],
      limits: ['1 sayfa ücretsiz, sonra kredi paketleri; kredilerin süresi dolmaz', 'Saatte en fazla 20 sayfa, aynı anda bir çizim'],
      wontWork: ['+18 içerik, nefret, şiddet, silah veya uyuşturucu', 'Gerçek kişiler, marka veya çizgi film karakterleri', 'Renkli resimler — araç yalnızca çizgi çizer'],
    },
    'trainer-live-training': {
      accepts: ["Başlık 3–200 karakter, açıklama 20–2.000 karakter", "Kapak görseli: JPG, PNG veya WebP, en fazla 10 MB", "Toplantı bağlantısı (Zoom, Google Meet, Teams), yalnızca https", "Tanıtım videosu bağlantı olarak: YouTube, Vimeo veya .mp4", "Kontenjan 1 ile 10.000 arası, fiyat GEL cinsinden (0 = ücretsiz)"],
      limits: ["Sitede yalnızca bir yönetici onayladıktan sonra görünür", "Onaydan sonra yalnızca tarih, saat, program, bağlantı ve kontenjan değiştirilebilir", "Otomatik olarak bir yapay zekâ mentoru eklenir ve her öğrenciye site dilinde yanıt verir"],
      wontWork: ["Tanıtım için video dosyası yüklemek — YouTube veya Vimeo bağlantısı yapıştır", "Öğrencilerin açamayacağı özel veya süresi dolan toplantı bağlantıları", "Onaydan sonra başlık, açıklama veya fiyatı değiştirmek — bir yöneticiye başvur"],
    },
    'trainer-course-video': {
      accepts: ["Ders videosu: MP4 (H.264) önerilir, MOV ve WebM de olur", "Video başına en fazla 2 GB", "Kapak ve banner görseli: JPG, PNG veya WebP, en fazla 10 MB"],
      limits: ["Kurs, bir yönetici inceleyip onayladıktan sonra sitede görünür", "Her kursta öğrencilere kendi dillerinde yardım eden bir yapay zekâ asistanı vardır", "Büyük videoların yüklenip işlenmesi birkaç dakika sürer"],
      wontWork: ["2 GB üzeri dosyalar — birkaç derse böl", "DRM korumalı veya hakkına sahip olmadığın videolar", "Ders videosu olarak özel bir YouTube bağlantısı"],
    },
    'course-mentor': {
      accepts: ["PDF, Word, PowerPoint, Excel, OpenDocument, EPUB, RTF, metin ve kod dosyaları, ZIP, görseller (PNG, JPG, WEBP)", "Yazılı cevaplar en fazla 20.000 karakter", "Çalışmanın fotoğrafları ve ekran görüntüleri — mentor onlara doğrudan bakar"],
      limits: ["Cevap başına bir dosya, en fazla 20 MB", "Taranmış PDF'ler OCR ile okunur ve daha uzun sürebilir", "ZIP: yalnızca içindeki metin, kod, Office ve PDF dosyaları okunur, en fazla 30 dosya", "Mentor ekli bir dosyadan yaklaşık 16.000 karaktere kadar okur"],
      wontWork: ["Parola veya DRM korumalı dosyalar okunamaz", "Video ve ses dosyaları", "ZIP içindeki görseller — görseli ayrı yükleyin", "ZIP içindeki node_modules, .git ve build klasörleri — atlanır"],
    },
    'trainer-final-exam': {
      accepts: ["Sınav başlığı 3–200 karakter, konu 3–500 karakter", "İsteğe bağlı materyal: yapıştırılmış notlar veya ders metni, 120.000 karaktere kadar", "1–50 çoktan seçmeli soru, süre 5–180 dakika"],
      limits: ["Eğitim başına en fazla 10 sınav", "Sınav açıkken öğrenciler onu kendi sayfalarında görür; sonuçlar yazdıkları e-postayla eşleştirilir", "Oluşturma yaklaşık bir dakika sürer"],
      wontWork: ["Birinin girdiği sınavı silmek: onun yerine kapat", "Buraya dosya yüklemek: metni yapıştır", "Oluşturduktan sonra soruları düzenlemek: yeni sınav oluştur"],
    },
    'trainer-live-classroom': {
      accepts: ["Masaüstü Chrome, Edge veya Firefox'ta ekran paylaşımı", "1.000 karaktere kadar sohbet mesajları", "Oturum kaydı (eğitmen): WebM, 100 MB'a kadar"],
      limits: ["Paylaşılan ekranlar 3 saniyede bir yenilenir; bu canlı video değildir", "Yoklama yalnızca bu sayfa açıkken sayılır", "Görüşme bağlantısı öğrenciler için başlangıçtan 2 saat önce açılır"],
      wontWork: ["Çoğu telefon ve tablette ekran paylaşımı", "Yaklaşık 1 saatten uzun kayıtlar (100 MB üzeri)", "Sohbette dosya göndermek: bağlantı paylaş"],
    },
  },
};

export default tr;
