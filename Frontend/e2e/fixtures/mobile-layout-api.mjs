// Local, read-only API for layout QA, including Next's server-side detail fetches.
// Never connects to the production API or database.
import { createServer } from 'node:http';

const image = '/images/cdc-logo.png';
const longWord = 'სუპერკალიფრაგილისტიკური'.repeat(3);
const course = {
  id: 'mobile-course', title: 'ციფრული დიზაინის პრაქტიკული კურსი', titleEn: 'Practical digital design',
  description: `ისწავლე ციფრული დიზაინი.\n\n${longWord}\n\n\`\`\`text\n${'wide-code-'.repeat(35)}\n\`\`\``,
  category: 'დიზაინი', language: 'KA', teachingLanguages: ['ka'],
  originalPrice: 9900, currentPrice: 9900, saleActive: false, published: true,
  status: 'PUBLISHED', mentorName: longWord, mentorTitle: longWord,
  thumbnailUrl: image, coverImageUrl: image, mentorAvatarUrl: image,
  skillsTaught: [longWord], enrolledCount: 12, isFull: false,
  createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
};
const product = {
  id: 'mobile-product', title: 'ციფრული დიზაინის ნაკრები', titleEn: 'Digital design bundle',
  description: `${longWord}\n\nდეტალური აღწერა. `.repeat(12), descriptionEn: 'Design assets',
  price: 2900, currentPrice: 2900, saleActive: false, category: 'templates',
  imageUrl: image, previewImages: Array.from({ length: 12 }, (_, i) => `${image}?preview=${i}`),
  fileFormat: 'PDF', licenseType: 'PERSONAL_USE', salesCount: 10, reviewCount: 0,
  purchased: false, createdAt: '2026-01-01T00:00:00.000Z',
};
const user = { id: 'layout-admin', name: 'მობილური აუდიტი', email: 'layout@example.test', role: 'Student',
  adminRole: 'SUPER_ADMIN', status: 'APPROVED', termsAcceptedAt: '2026-01-01', freelancerSkills: [] };

createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Content-Type', 'application/json');
  if (req.method === 'OPTIONS') { res.end(); return; }
  if (req.method !== 'GET') { res.writeHead(405); res.end('{}'); return; }
  const path = new URL(req.url, 'http://localhost').pathname.replace(/^\/api/, '');
  let body = { data: [] };
  if (path === '/products') body = { data: [product] };
  if (path === '/products/mobile-product') body = { data: product };
  if (path === '/courses') body = { data: [course] };
  if (path === '/courses/mobile-course') body = { data: course };
  if (path.endsWith('/syllabus')) body = { data: [{ id: 'module', title: longWord, lessons: [
    { id: 'lesson', title: longWord, durationSeconds: 300, isFreePreview: false },
  ] }] };
  if (path.endsWith('/progress')) { res.writeHead(403); res.end('{}'); return; }
  if (path === '/auth/me') body = { user };
  if (path.includes('site-content')) body = { data: { content: {} } };
  if (path.includes('course-agent')) body = { data: null };
  if (path.includes('product-reviews')) body = { data: { reviews: [], totalCount: 0, averageRating: 0, ratingDistribution: {} } };
  if (path.includes('ratings')) body = { data: { reviews: [], reviewCount: 0, averageRating: 0 } };
  if (path === '/payments/learning-pass/offers') body = { data: [
    { kind: 'PAYG_7_DAY', priceMinor: 1900, priceGel: 19, days: 7, needsCourse: true },
    { kind: 'MONTHLY_30_DAY', priceMinor: 2900, priceGel: 29, days: 30, needsCourse: false },
  ] };
  if (path === '/digital-tools/catalog') body = { data: ['ai-agents', 'chatbot-builder', 'coloring-pages', 'design-studio', 'english-tutor', 'educator-hub', 'media-studio', 'smart-reader', 'proctoring', 'childrens-book'].map(key => ({ key, model: 'MONTHLY', priceMinor: 2900, periodDays: 30 })) };
  if (/digital-tools\/.*\/access/.test(path)) body = { data: { allowed: false, trial: { state: 'AVAILABLE' } } };
  if (path.includes('notifications')) body = { data: { notifications: [], unreadCount: 0 } };
  if (path.includes('featured')) body = { data: null };
  res.end(JSON.stringify(body));
}).listen(4318, '127.0.0.1', () => console.log('Layout fixture API: http://127.0.0.1:4318'));
