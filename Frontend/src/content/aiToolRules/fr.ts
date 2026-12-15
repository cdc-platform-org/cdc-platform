import type { ToolRulesLocale } from './types';

const fr: ToolRulesLocale = {
  ui: {
    title: 'Règles et mode d’emploi',
    accepts: 'Ce qui fonctionne',
    limits: 'Limites',
    wontWork: 'Ce qui ne fonctionnera pas',
    showRules: 'Ce qui fonctionne et ce qui ne fonctionne pas',
    hideRules: 'Masquer les règles',
    watchVideo: 'Voir la vidéo explicative',
    closeVideo: 'Fermer la vidéo',
    trialLine: (days, amount) => (amount ? `Essai gratuit : ${days} jours, jusqu’à ${amount}` : `Essai gratuit : ${days} jours`),
  },
  tools: {
    'childrens-book': {
      accepts: ['Le prénom, l’âge et une courte description de l’apparence et des centres d’intérêt de votre enfant', 'Une photo facultative : JPG, PNG ou WebP, jusqu’à 8 Mo', 'Langue du livre : géorgien ou anglais', 'Longueur : de 5 à 20 pages'],
      limits: ['Prix : 1 ₾ par page, payé après validation de l’aperçu', 'Options : narration +5 ₾, vidéo animée +10 ₾', 'Une révision gratuite après l’aperçu'],
      wontWork: ['HEIC, RAW ou fichiers de plus de 8 Mo : convertissez d’abord en JPG', 'Photos de groupe ou visages cachés par des lunettes de soleil, un masque ou des filtres', 'Célébrités ou personnages de marques et de dessins animés comme héros', 'Autres langues ou plus de 20 pages'],
    },
    'english-tutor': {
      accepts: ['Votre langue maternelle et votre niveau (A1–C2)', 'Un thème de leçon facultatif, jusqu’à 200 caractères', 'Réponses dans le dialogue, jusqu’à 2 000 caractères chacune'],
      limits: ['Un dialogue conserve les 40 derniers échanges', 'Chaque leçon, correction et réponse du dialogue compte comme une requête IA'],
      wontWork: ['Apprendre une autre langue que l’anglais', 'Un certificat officiel : les niveaux servent à s’entraîner', 'Envoyer des fichiers audio ou des documents à corriger'],
    },
    'smart-reader': {
      accepts: ['Le texte que vous collez ou saisissez', '11 langues : anglais, géorgien, allemand, espagnol, français, ukrainien, turc, arménien, azerbaïdjanais, russe, italien', 'Vérification de la prononciation au micro dans Chrome ou Edge'],
      limits: ['Gratuit pour tous, sans inscription', 'Jusqu’à 30 requêtes par 10 minutes et 200 par jour par appareil', 'Texte jusqu’à 6 000 caractères, expressions jusqu’à 200'],
      wontWork: ['Fichiers, PDF, livres numériques ou liens : collez le texte lui-même', 'Livres numériques protégés par DRM ou pages protégées contre la copie', 'Vérification de la prononciation dans les navigateurs sans reconnaissance vocale (Firefox, certains navigateurs iPhone)'],
    },
    'educator-hub': {
      accepts: ['Source du contrôle : JPG, PNG, WebP ou PDF jusqu’à 15 Mo, ou texte collé jusqu’à 12 000 caractères', 'Photo de devoir : JPG, PNG ou WebP jusqu’à 10 Mo, ou texte jusqu’à 20 000 caractères', 'Jusqu’à 30 questions par contrôle, cours de 5 à 180 minutes', 'Résultat en géorgien ou en anglais'],
      limits: ['Offre payante : jusqu’à 300 générations et 50 corrections par mois', '20 générations par tranche de 10 minutes'],
      wontWork: ['Fichiers Word, PowerPoint ou HEIC : enregistrez-les d’abord en PDF ou JPG', 'Écriture illisible sur la photo', 'Notes finales sans votre relecture : la correction IA est un brouillon pour l’enseignant'],
    },
    'ai-agents': {
      accepts: ['Une description de tâche de 3 à 2 000 caractères', 'Trois agents : rédaction, analyse, assistant business', 'Réponses en géorgien ou en anglais'],
      limits: ['20 requêtes toutes les 5 minutes'],
      wontWork: ['Envoyer des fichiers ou tableurs : collez les chiffres dans la tâche', 'Données internet ou de marché en temps réel : les agents ne naviguent pas', 'Décisions juridiques ou financières sans avis d’un spécialiste'],
    },
    'cnc-dxf': {
      accepts: ['Une photo JPG, PNG ou WebP jusqu’à 8 Mo', 'Largeur 20–600 mm ; la hauteur suit la photo', 'Pochoir bois / contreplaqué, ou gravure + découpe pour cuir / acrylique'],
      limits: ['Démo gratuite : un aperçu avec filigrane, sans fichier', 'Fichier standard 1 crédit, portrait IA 5 crédits', '16 crédits par jour avec le pass à 29 ₾ ; recharges de 5 / 10 / 15 ₾'],
      wontWork: ['Photos de groupe, lunettes de soleil ou filtres lourds : les contours du visage deviennent bruités', 'Images très sombres ou floues', 'Ombrage et couleur : le résultat est un dessin au trait noir et blanc', 'Machines qui ne lisent pas le DXF : utilisez le fichier SVG'],
    },
    'chatbot-builder': {
      accepts: ['Fichiers de connaissances : PDF, DOCX, MD ou TXT, jusqu’à 20 Mo chacun', 'Questions-réponses et consigne de 10 à 4 000 caractères', 'Jusqu’à 20 domaines où le chat peut apparaître'],
      limits: ['1 chatbot actif par compte', 'Jusqu’à 2 000 réponses par mois', 'Chaque visiteur peut envoyer 30 messages toutes les 5 minutes'],
      wontWork: ['PDF numérisés sans texte sélectionnable', 'Fichiers Excel ou PowerPoint', 'Lecture automatique de votre site : ajoutez son contenu en fichiers ou en Q&R', 'Sites absents de votre liste de domaines'],
    },
    'media-studio': {
      accepts: ['Fichiers audio ou vidéo : MP4, MOV, WEBM, MP3, WAV, M4A jusqu’à 300 Mo', 'Liens YouTube publics (youtube.com/watch, /shorts, youtu.be)', 'Texte à traduire jusqu’à 2 000 caractères ; texte à doubler jusqu’à 8 000'],
      limits: ['Chaque transcription, traduction ou voix off compte comme une génération'],
      wontWork: ['Vidéos YouTube privées, réservées aux membres ou soumises à une limite d’âge', 'Liens d’autres sites (Facebook, Instagram, TikTok, Google Drive) : téléchargez puis envoyez le fichier', 'Flux protégés par DRM comme Netflix ou des cours payants'],
    },
    'design-studio': {
      accepts: ['Images de votre ordinateur, retouchées dans le navigateur', 'Dessin vectoriel avec export', 'Questions au mentor jusqu’à 2 000 caractères, en 9 langues'],
      limits: ['Chaque réponse du mentor IA compte comme une requête', 'Vos fichiers restent dans le navigateur : enregistrez avant de fermer l’onglet'],
      wontWork: ['Demander au mentor de retoucher l’image : il explique, vous retouchez', 'Les très gros fichiers d’impression peuvent être lents', 'Les polices non installées sur votre ordinateur'],
    },
    'code-studio': {
      accepts: ['HTML, CSS et JavaScript avec aperçu en direct', 'SQL sur les tables d’exemple students, courses et orders : SELECT avec WHERE, ORDER BY et LIMIT, et INSERT'],
      limits: ['Tout s’exécute dans votre navigateur ; rien n’est enregistré sur le serveur'],
      wontWork: ['JOIN, CREATE TABLE ou connexion à une vraie base de données', 'Code serveur (Node.js, PHP, Python) ou paquets npm', 'Appels à des API externes bloqués par le navigateur'],
    },
    proctoring: {
      accepts: ['Thème de l’examen (3 à 500 caractères) et 1 à 50 QCM', 'Supports : PDF, DOCX, MD ou TXT jusqu’à 20 Mo ; photos de pages jusqu’à 15 Mo', 'Vidéo ou audio jusqu’à 300 Mo, ou un lien YouTube public'],
      limits: ['Chaque nouvel examen ou repassage compte comme un examen', 'Les candidats ont besoin d’un ordinateur avec caméra, micro et navigateur récent'],
      wontWork: ['Vidéos YouTube privées ou soumises à une limite d’âge', 'PDF numérisés sans texte sélectionnable : envoyez des photos des pages', 'Candidats qui bloquent la caméra : la session est signalée'],
    },
    'coloring-pages': {
      accepts: ['Un thème de 2 à 200 caractères, dans n’importe quelle langue', 'Pages noir et blanc prêtes à imprimer en A4'],
      limits: ['1 page gratuite, puis des packs de crédits ; les crédits n’expirent pas', 'Jusqu’à 20 pages par heure, un dessin à la fois'],
      wontWork: ['Contenu +18, haine, violence, armes ou drogues', 'Personnes réelles, personnages de marques ou de dessins animés', 'Images en couleur : l’outil ne dessine que des contours'],
    },
    'trainer-live-training': {
      accepts: ["Titre de 3 à 200 caractères, description de 20 à 2 000", "Image de couverture : JPG, PNG ou WebP, jusqu'à 10 Mo", "Lien de réunion (Zoom, Google Meet, Teams), https uniquement", "Vidéo promo en lien : YouTube, Vimeo ou .mp4", "Places de 1 à 10 000, prix en GEL (0 = gratuit)"],
      limits: ["Visible sur le site seulement après validation par un administrateur", "Après validation, seuls la date, l'heure, le planning, le lien et les places sont modifiables", "Un mentor IA est ajouté automatiquement et répond à chaque élève dans la langue de son site"],
      wontWork: ["Téléverser un fichier vidéo comme promo : colle un lien YouTube ou Vimeo", "Liens de réunion privés ou expirés que les élèves ne peuvent pas ouvrir", "Modifier le titre, la description ou le prix après validation : contacte un administrateur"],
    },
    'trainer-course-video': {
      accepts: ["Vidéo de leçon : MP4 (H.264) recommandé, MOV et WebM acceptés", "Jusqu'à 2 Go par vidéo", "Image de couverture et bannière : JPG, PNG ou WebP, jusqu'à 10 Mo"],
      limits: ["Le cours apparaît après vérification et validation par un administrateur", "Chaque cours a un assistant IA qui aide les élèves dans leur langue", "Les grandes vidéos prennent quelques minutes à téléverser et traiter"],
      wontWork: ["Fichiers de plus de 2 Go : découpe-les en plusieurs leçons", "Vidéos protégées par DRM ou dont tu n'as pas les droits", "Un lien YouTube privé comme vidéo de leçon"],
    },
    'course-mentor': {
      accepts: ["PDF, Word, PowerPoint, Excel, OpenDocument, EPUB, RTF, fichiers texte et code, ZIP, images (PNG, JPG, WEBP)", "Réponses saisies jusqu’à 20 000 caractères", "Photos et captures de ton travail : le mentor les regarde directement"],
      limits: ["Un fichier par réponse, jusqu’à 20 Mo", "Les PDF scannés sont lus par OCR et peuvent prendre plus de temps", "ZIP : seuls les fichiers texte, code, Office et PDF qu’il contient sont lus, jusqu’à 30 fichiers", "Le mentor lit jusqu’à environ 16 000 caractères d’un fichier joint"],
      wontWork: ["Les fichiers protégés par mot de passe ou DRM ne peuvent pas être lus", "Fichiers vidéo et audio", "Images dans un ZIP : envoie l’image seule", "Dossiers node_modules, .git et de build dans un ZIP : ils sont ignorés"],
    },
    'trainer-final-exam': {
      accepts: ["Titre de l’examen de 3 à 200 caractères, sujet de 3 à 500", "Support facultatif : notes ou texte de leçon collés, jusqu’à 120 000 caractères", "1 à 50 questions à choix multiples, durée de 5 à 180 minutes"],
      limits: ["Jusqu’à 10 examens par formation", "Les apprenants voient l’examen sur leur page tant qu’il est ouvert ; les résultats sont associés via l’e-mail saisi", "La génération prend environ une minute"],
      wontWork: ["Supprimer un examen déjà passé : fermez-le plutôt", "Téléverser un fichier ici : collez le texte", "Modifier les questions après génération : créez un nouvel examen"],
    },
    'trainer-live-classroom': {
      accepts: ["Partage d’écran dans Chrome, Edge ou Firefox sur ordinateur", "Messages de chat jusqu’à 1 000 caractères", "Enregistrement de session (formateur) : WebM, jusqu’à 100 Mo"],
      limits: ["Les écrans partagés se rafraîchissent toutes les 3 secondes ; ce n’est pas une vidéo en direct", "La présence ne compte que lorsque cette page est ouverte", "Le lien d’appel s’ouvre pour les apprenants 2 heures avant le début"],
      wontWork: ["Le partage d’écran sur la plupart des téléphones et tablettes", "Les enregistrements de plus d’environ 1 heure (plus de 100 Mo)", "Envoyer des fichiers dans le chat : partagez un lien"],
    },
  },
};

export default fr;
