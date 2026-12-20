import {
  GraduationCap,
  Video,
  Sparkles,
  PlayCircle,
  BookOpen,
  Palette,
  ShoppingBag,
  Briefcase,
  Users,
  Building2,
  Info,
  GalleryHorizontal,
  Wand2,
  FolderKanban,
  Award,
  Handshake,
  type LucideIcon, ShieldCheck } from 'lucide-react';
import type { SupportedLocale } from '../utils/locale';
import { AI_TOOLS_FILTER, ProductCategoryKey } from './productCategories';

// Single source of truth for the public site navigation. Both the shared
// SiteHeader (all content pages) and the homepage use it, so the menu is
// identical everywhere instead of two hand-maintained link lists drifting
// apart.
//
// One platform: Digital College, Digital Market (including AI tools), Employment, Forum and About.
// Existing routes stay on the same domain; terms are discoverable from About and the footer.

export type NavItemKey =
  | 'courses' | 'liveTrainings' | 'aiDiagnostic' | 'tutorials'
  | 'ebooks' | 'designAssets' | 'allProducts' | 'aiToolsLink' | 'aiTutor'
  | 'jobs' | 'employerVerification' | 'mentors' | 'studio' | 'forum'
  | 'aboutCenter' | 'trainers' | 'team' | 'gallery' | 'contact' | 'terms' | 'blog'
  | 'projects' | 'successStories' | 'partners';

export type NavGroupKey = 'learn' | 'shop' | 'career' | 'about';

export interface NavItem {
  key: NavItemKey;
  href: string;
  icon: LucideIcon;
}

export interface NavGroup {
  kind: 'group';
  key: NavGroupKey;
  href: string;
  items: NavItem[];
}

export interface NavLink {
  kind: 'link';
  key: 'aiTools' | 'blog' | 'forum';
  href: string;
  highlight?: boolean;
}

export type NavEntry = NavGroup | NavLink;

// Store filters use fixed, language-independent keys (src/data/productCategories.ts).
const cat = (key: ProductCategoryKey | typeof AI_TOOLS_FILTER) => `/marketplace?category=${key}`;

export function getSiteNavigation(_locale: SupportedLocale): NavEntry[] {
  return [
    {
      kind: 'group',
      key: 'learn',
      href: '/courses',
      items: [
        { key: 'courses', href: '/courses', icon: GraduationCap },
        { key: 'liveTrainings', href: '/live-trainings', icon: Video },
        // Aia's free goal-based diagnostic (pages/skill-test.tsx) — the same route as the hero's main button; it replaced the old /career-test form.
        { key: 'aiDiagnostic', href: '/skill-test', icon: Sparkles },
        { key: 'tutorials', href: '/tutorials', icon: PlayCircle },
      ],
    },
    {
      kind: 'group',
      key: 'shop',
      href: '/marketplace',
      items: [
        { key: 'aiToolsLink', href: cat(AI_TOOLS_FILTER), icon: Wand2 },
        // AI რეპეტიტორი: landing page of the Course Mentor feature (pages/ai-tutor.tsx).
        { key: 'aiTutor', href: '/ai-tutor', icon: GraduationCap },
        { key: 'ebooks', href: cat('education'), icon: BookOpen },
        { key: 'designAssets', href: cat('design-business'), icon: Palette },
        { key: 'allProducts', href: '/marketplace', icon: ShoppingBag },
      ],
    },
    {
      kind: 'group',
      key: 'career',
      href: '/community',
      items: [
        { key: 'jobs', href: '/community', icon: Briefcase },
        { key: 'employerVerification', href: '/employer-verification', icon: ShieldCheck },
        { key: 'mentors', href: '/mentors', icon: Users },
        { key: 'studio', href: '/agency', icon: Building2 },
      ],
    },
    { kind: 'link', key: 'forum', href: '/forum' },
    {
      kind: 'group',
      key: 'about',
      href: '/about',
      items: [
        { key: 'aboutCenter', href: '/about', icon: Info },
        // The team section of the About hub (id="team"; globals.css smooth-scrolls to it).
        { key: 'team', href: '/about#team', icon: Users },
        { key: 'gallery', href: '/about/gallery', icon: GalleryHorizontal },
        { key: 'projects', href: '/about/projects', icon: FolderKanban },
        { key: 'successStories', href: '/about/success-stories', icon: Award },
        { key: 'partners', href: '/about/partners', icon: Handshake },
        { key: 'terms', href: '/terms', icon: Info },
      ],
    },
  ];
}

type Copy = { title: string; desc: string };
export interface NavDict {
  groups: Record<NavGroupKey, string>;
  links: Record<NavLink['key'], string>;
  items: Record<NavItemKey, Copy>;
}

const ka: NavDict = {
  groups: { learn: 'ციფრული კოლეჯი', shop: 'ციფრული მარკეტი', career: 'დასაქმება', about: 'ჩვენ შესახებ' },
  links: { forum: 'ფორუმი', aiTools: 'AI ხელსაწყოები', blog: 'ბლოგი' },
  items: {
    projects: { title: 'პროექტები', desc: 'საგანმანათლებლო და საგრანტო ინიციატივები' },
    successStories: { title: 'წარმატებული ქეისები', desc: 'სტუდენტების კარიერული გზა და მიღწევები' },
    partners: { title: 'პარტნიორები და დონორები', desc: 'ორგანიზაციები, რომლებიც მხარს გვიჭერენ' },
    terms: { title: 'გამოყენების წესები და პირობები', desc: 'პლატფორმის გამოყენებისა და წვდომის პირობები' },
    blog: { title: 'ბლოგი', desc: 'სტატიები და სიახლეები' },
    courses: { title: 'კურსები', desc: 'ონლაინ კურსები სერტიფიკატით' },
    liveTrainings: { title: 'ლაივ ტრენინგები', desc: 'პირდაპირი სესიები ტრენერთან' },
    aiDiagnostic: { title: 'უფასო AI დიაგნოსტიკა', desc: 'აია გაჩვენებს, რა იცი და რა გაკლია' },
    tutorials: { title: 'ვიდეო ინსტრუქციები', desc: 'როგორ გამოიყენო პლატფორმა' },
    ebooks: { title: 'ელექტრონული წიგნები', desc: 'ჩამოტვირთე და წაიკითხე' },
    designAssets: { title: 'ლოგოები და დიზაინი', desc: 'ბანერები და საბეჭდი მასალები' },
    allProducts: { title: 'ყველა პროდუქტი', desc: 'მაღაზიის სრული კატალოგი' },
    aiToolsLink: { title: 'AI ხელსაწყოები', desc: 'ონლაინ სერვისები, რომლებსაც პლატფორმაზე იყენებ' },
    aiTutor: { title: 'AI რეპეტიტორი', desc: 'კითხვები კურსზე — პასუხი ერთ წუთში' },
    jobs: { title: 'ვაკანსიები', desc: 'სამუშაო და სტაჟირება' },
    employerVerification: { title: 'დამსაქმებლის ვერიფიკაცია', desc: 'ვაკანსიის და ფასიანი შეკვეთის გამოსაქვეყნებლად' },
    mentors: { title: 'მენტორები', desc: 'ინდივიდუალური კონსულტაცია' },
    studio: { title: 'CDC სტუდიო', desc: 'ციფრული სერვისები ბიზნესისთვის' },
    forum: { title: 'ფორუმი', desc: 'კითხვები და განხილვები' },
    aboutCenter: { title: 'ცენტრის შესახებ', desc: 'მისია, ხედვა, გუნდი და ჩვენი ეკოსისტემა' },
    trainers: { title: 'ტრენერები', desc: 'ვინ გასწავლის' },
    team: { title: 'გუნდი', desc: 'გაიცანი CDC-ის გუნდი და მენტორები' },
    gallery: { title: 'გალერეა', desc: 'ფოტოები ღონისძიებებიდან' },
    contact: { title: 'კონტაქტი', desc: 'დაგვიკავშირდი' },
  },
};

const en: NavDict = {
  groups: { learn: 'Digital College', shop: 'Digital Market', career: 'Employment', about: 'About' },
  links: { forum: 'Forum', aiTools: 'AI Tools', blog: 'Blog' },
  items: {
    projects: { title: 'Projects', desc: 'Educational, regional and grant initiatives' },
    successStories: { title: 'Success stories', desc: 'Student journeys and career milestones' },
    partners: { title: 'Partners & donors', desc: 'The organisations supporting our work' },
    terms: { title: 'Terms & Conditions', desc: 'Platform usage and access conditions' },
    blog: { title: 'Blog', desc: 'Articles and news' },
    courses: { title: 'Courses', desc: 'Online courses with certificates' },
    liveTrainings: { title: 'Live trainings', desc: 'Live sessions with a trainer' },
    aiDiagnostic: { title: 'Free AI diagnostic', desc: 'Aia shows what you know and what is missing' },
    tutorials: { title: 'Video tutorials', desc: 'How to use the platform' },
    ebooks: { title: 'E-books', desc: 'Download and read' },
    designAssets: { title: 'Logos & design', desc: 'Banners and print assets' },
    allProducts: { title: 'All products', desc: 'The full shop catalog' },
    aiToolsLink: { title: 'AI Tools', desc: 'Online services you use on the platform' },
    aiTutor: { title: 'AI Tutor', desc: 'Ask about your course, get answers fast' },
    jobs: { title: 'Jobs', desc: 'Jobs and internships' },
    employerVerification: { title: 'Employer verification', desc: 'Required to publish jobs and paid orders' },
    mentors: { title: 'Mentors', desc: 'One-on-one guidance' },
    studio: { title: 'CDC Studio', desc: 'Digital services for business' },
    forum: { title: 'Forum', desc: 'Questions and discussions' },
    aboutCenter: { title: 'About the center', desc: 'Mission, vision, team and our ecosystem' },
    trainers: { title: 'Trainers', desc: 'Who teaches you' },
    team: { title: 'Team', desc: 'Meet the CDC team and mentors' },
    gallery: { title: 'Gallery', desc: 'Photos from our events' },
    contact: { title: 'Contact', desc: 'Get in touch' },
  },
};

const de: NavDict = {
  groups: { learn: 'Digitales College', shop: 'Digitaler Markt', career: 'Beschäftigung', about: 'Über uns' },
  links: { forum: 'Forum', aiTools: 'KI-Tools', blog: 'Blog' },
  items: {
    projects: { title: 'Projects', desc: 'Educational, regional and grant initiatives' },
    successStories: { title: 'Success stories', desc: 'Student journeys and career milestones' },
    partners: { title: 'Partners & donors', desc: 'The organisations supporting our work' },
    terms: { title: 'Nutzungsbedingungen', desc: 'Bedingungen für Nutzung und Zugang' },
    blog: { title: 'Blog', desc: 'Artikel und Neuigkeiten' },
    courses: { title: 'Kurse', desc: 'Online-Kurse mit Zertifikat' },
    liveTrainings: { title: 'Live-Trainings', desc: 'Live-Sitzungen mit Trainer' },
    aiDiagnostic: { title: 'Kostenlose KI-Diagnose', desc: 'Aia zeigt, was du kannst und was dir fehlt' },
    tutorials: { title: 'Video-Tutorials', desc: 'So nutzt du die Plattform' },
    ebooks: { title: 'E-Books', desc: 'Herunterladen und lesen' },
    designAssets: { title: 'Logos & Design', desc: 'Banner und Druckmaterialien' },
    allProducts: { title: 'Alle Produkte', desc: 'Der komplette Katalog' },
    aiToolsLink: { title: 'KI-Tools', desc: 'Online-Dienste auf der Plattform' },
    aiTutor: { title: 'KI-Nachhilfe', desc: 'Fragen zum Kurs, schnelle Antworten' },
    jobs: { title: 'Jobs', desc: 'Jobs und Praktika' },
    employerVerification: { title: 'Employer verification', desc: 'Required to publish jobs and paid orders' },
    mentors: { title: 'Mentoren', desc: 'Persönliche Beratung' },
    studio: { title: 'CDC Studio', desc: 'Digitale Dienste für Unternehmen' },
    forum: { title: 'Forum', desc: 'Fragen und Diskussionen' },
    aboutCenter: { title: 'Über das Zentrum', desc: 'Unsere Mission und Geschichte' },
    trainers: { title: 'Trainer', desc: 'Wer dich unterrichtet' },
    team: { title: 'Team', desc: 'Lerne das CDC-Team und die Mentoren kennen' },
    gallery: { title: 'Galerie', desc: 'Fotos von Veranstaltungen' },
    contact: { title: 'Kontakt', desc: 'Schreib uns' },
  },
};

const es: NavDict = {
  groups: { learn: 'Colegio Digital', shop: 'Mercado Digital', career: 'Empleo', about: 'Nosotros' },
  links: { forum: 'Foro', aiTools: 'Herramientas IA', blog: 'Blog' },
  items: {
    projects: { title: 'Projects', desc: 'Educational, regional and grant initiatives' },
    successStories: { title: 'Success stories', desc: 'Student journeys and career milestones' },
    partners: { title: 'Partners & donors', desc: 'The organisations supporting our work' },
    terms: { title: 'Términos y condiciones', desc: 'Condiciones de uso y acceso' },
    blog: { title: 'Blog', desc: 'Artículos y noticias' },
    courses: { title: 'Cursos', desc: 'Cursos en línea con certificado' },
    liveTrainings: { title: 'Formaciones en vivo', desc: 'Sesiones en directo con un formador' },
    aiDiagnostic: { title: 'Diagnóstico de IA gratis', desc: 'Aia te muestra lo que sabes y lo que te falta' },
    tutorials: { title: 'Video tutoriales', desc: 'Cómo usar la plataforma' },
    ebooks: { title: 'Libros electrónicos', desc: 'Descarga y lee' },
    designAssets: { title: 'Logos y diseño', desc: 'Banners y material impreso' },
    allProducts: { title: 'Todos los productos', desc: 'El catálogo completo' },
    aiToolsLink: { title: 'Herramientas IA', desc: 'Servicios en línea de la plataforma' },
    aiTutor: { title: 'Tutor IA', desc: 'Pregunta sobre tu curso y recibe respuestas' },
    jobs: { title: 'Empleos', desc: 'Empleos y prácticas' },
    employerVerification: { title: 'Employer verification', desc: 'Required to publish jobs and paid orders' },
    mentors: { title: 'Mentores', desc: 'Orientación personalizada' },
    studio: { title: 'CDC Studio', desc: 'Servicios digitales para empresas' },
    forum: { title: 'Foro', desc: 'Preguntas y debates' },
    aboutCenter: { title: 'Sobre el centro', desc: 'Nuestra misión e historia' },
    trainers: { title: 'Formadores', desc: 'Quién te enseña' },
    team: { title: 'Equipo', desc: 'Conoce al equipo y a los mentores de CDC' },
    gallery: { title: 'Galería', desc: 'Fotos de nuestros eventos' },
    contact: { title: 'Contacto', desc: 'Escríbenos' },
  },
};

const fr: NavDict = {
  groups: { learn: 'Collège numérique', shop: 'Marché numérique', career: 'Emploi', about: 'À propos' },
  links: { forum: 'Forum', aiTools: 'Outils IA', blog: 'Blog' },
  items: {
    projects: { title: 'Projects', desc: 'Educational, regional and grant initiatives' },
    successStories: { title: 'Success stories', desc: 'Student journeys and career milestones' },
    partners: { title: 'Partners & donors', desc: 'The organisations supporting our work' },
    terms: { title: 'Conditions d’utilisation', desc: 'Conditions d’utilisation et d’accès' },
    blog: { title: 'Blog', desc: 'Articles et actualités' },
    courses: { title: 'Cours', desc: 'Cours en ligne avec certificat' },
    liveTrainings: { title: 'Formations en direct', desc: 'Sessions en direct avec un formateur' },
    aiDiagnostic: { title: 'Diagnostic IA gratuit', desc: 'Aia montre ce que vous savez et ce qui manque' },
    tutorials: { title: 'Tutoriels vidéo', desc: 'Comment utiliser la plateforme' },
    ebooks: { title: 'Livres numériques', desc: 'Téléchargez et lisez' },
    designAssets: { title: 'Logos et design', desc: 'Bannières et supports imprimés' },
    allProducts: { title: 'Tous les produits', desc: 'Le catalogue complet' },
    aiToolsLink: { title: 'Outils IA', desc: 'Services en ligne de la plateforme' },
    aiTutor: { title: 'Tuteur IA', desc: 'Posez vos questions sur le cours' },
    jobs: { title: 'Emplois', desc: 'Emplois et stages' },
    employerVerification: { title: 'Employer verification', desc: 'Required to publish jobs and paid orders' },
    mentors: { title: 'Mentors', desc: 'Accompagnement individuel' },
    studio: { title: 'CDC Studio', desc: 'Services numériques pour les entreprises' },
    forum: { title: 'Forum', desc: 'Questions et discussions' },
    aboutCenter: { title: 'À propos du centre', desc: 'Notre mission et notre histoire' },
    trainers: { title: 'Formateurs', desc: 'Qui vous enseigne' },
    team: { title: 'Équipe', desc: "Découvrez l'équipe et les mentors de CDC" },
    gallery: { title: 'Galerie', desc: 'Photos de nos événements' },
    contact: { title: 'Contact', desc: 'Écrivez-nous' },
  },
};

const uk: NavDict = {
  groups: { learn: 'Цифровий коледж', shop: 'Цифровий маркет', career: "Кар'єра", about: 'Про нас' },
  links: { forum: 'Форум', aiTools: 'AI-інструменти', blog: 'Блог' },
  items: {
    projects: { title: 'Projects', desc: 'Educational, regional and grant initiatives' },
    successStories: { title: 'Success stories', desc: 'Student journeys and career milestones' },
    partners: { title: 'Partners & donors', desc: 'The organisations supporting our work' },
    terms: { title: 'Умови використання', desc: 'Умови використання платформи та доступу' },
    blog: { title: 'Блог', desc: 'Статті та новини' },
    courses: { title: 'Курси', desc: 'Онлайн-курси з сертифікатом' },
    liveTrainings: { title: 'Живі тренінги', desc: 'Сесії наживо з тренером' },
    aiDiagnostic: { title: 'Безкоштовна ШІ-діагностика', desc: 'Айя покаже, що ти знаєш і чого бракує' },
    tutorials: { title: 'Відеоуроки', desc: 'Як користуватися платформою' },
    ebooks: { title: 'Електронні книги', desc: 'Завантажуй і читай' },
    designAssets: { title: 'Логотипи та дизайн', desc: 'Банери та поліграфія' },
    allProducts: { title: 'Усі товари', desc: 'Повний каталог магазину' },
    aiToolsLink: { title: 'AI-інструменти', desc: 'Онлайн-сервіси на платформі' },
    aiTutor: { title: 'AI-репетитор', desc: 'Питання щодо курсу — швидка відповідь' },
    jobs: { title: 'Вакансії', desc: 'Робота та стажування' },
    employerVerification: { title: 'Employer verification', desc: 'Required to publish jobs and paid orders' },
    mentors: { title: 'Ментори', desc: 'Індивідуальні консультації' },
    studio: { title: 'CDC Studio', desc: 'Цифрові послуги для бізнесу' },
    forum: { title: 'Форум', desc: 'Питання та обговорення' },
    aboutCenter: { title: 'Про центр', desc: 'Наша місія та історія' },
    trainers: { title: 'Тренери', desc: 'Хто тебе навчає' },
    team: { title: 'Команда', desc: 'Познайомся з командою та менторами CDC' },
    gallery: { title: 'Галерея', desc: 'Фото з наших подій' },
    contact: { title: 'Контакти', desc: 'Напиши нам' },
  },
};

export const NAV_DICT: Record<SupportedLocale, NavDict> = { ka, en, de, es, fr, uk };
