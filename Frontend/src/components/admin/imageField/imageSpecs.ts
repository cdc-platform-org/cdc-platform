/**
 * Sizes and previews per image slot. They mirror the real containers: CourseCard.tsx (16:9), the course page
 * hero in pages/courses/[id]/index.tsx (16:9), /tools cards (16:10) and the store's tool cards (2:1).
 * Change a container there -> change it here.
 */
import { adminLocale } from '../../../i18n/admin';

/** Copy that exists only on these admin screens: Georgian, or English for every other admin language. */
export const L = (ka: string, en: string) => (adminLocale().startsWith('ka') ? ka : en);

export interface ImageSpec {
  size: string;
  safeZone: string;
  previews: { label: string; aspectClass: string; courseCardOverlay?: boolean }[];
}

export const courseThumbnailSpec = (): ImageSpec => ({
  size: '1280 × 720 px (16:9)',
  safeZone: L(
    'მნიშვნელოვანი ტექსტი/ლოგო განათავსეთ ცენტრში: ბარათზე ზედა მარცხნივ ბეჯები ედება, ზედა მარჯვნივ კი შენახვის ღილაკი.',
    'Keep text and logos in the centre: the card puts badges top-left and the bookmark top-right.',
  ),
  previews: [{ label: L('კატალოგის ბარათი (16:9)', 'Catalog card (16:9)'), aspectClass: 'aspect-video', courseCardOverlay: true }],
});

export const courseCoverSpec = (): ImageSpec => ({
  size: '1920 × 1080 px (16:9)',
  safeZone: L('სხვა პროპორციის სურათს კიდეები შეეჭრება. მნიშვნელოვანი ნაწილი ცენტრში დატოვეთ.', 'Other proportions get their edges cut. Keep what matters in the centre.'),
  previews: [{ label: L('კურსის გვერდის ჰედერი (16:9)', 'Course page header (16:9)'), aspectClass: 'aspect-video' }],
});

export const toolCoverSpec = (): ImageSpec => ({
  size: '1600 × 1000 px (16:10)',
  safeZone: L(
    'მაღაზიის ბარათი 2:1-ია: ზემოდან და ქვემოდან დაახლოებით 10-10% იჭრება, ამიტომ ტექსტი/ლოგო ცენტრში განათავსეთ.',
    'The store card is 2:1 and cuts about 10% off the top and bottom, so keep text and logos in the centre.',
  ),
  previews: [
    { label: L('/tools ბარათი (16:10)', '/tools card (16:10)'), aspectClass: 'aspect-[16/10]' },
    { label: L('მაღაზიის ბარათი (2:1)', 'Store card (2:1)'), aspectClass: 'aspect-[2/1]' },
  ],
});

/** Generic wide cover (blog, case study, live training): 16:9 card/page header. */
export const wideCoverSpec = (): ImageSpec => ({
  size: '1280 × 720 px (16:9)',
  safeZone: L('მნიშვნელოვანი ტექსტი/ლოგო ცენტრში დატოვეთ: კიდეები შეიძლება მოიჭრას.', 'Keep text and logos in the centre: the edges may be cropped.'),
  previews: [{ label: L('ბარათი / გვერდის ჰედერი (16:9)', 'Card / page header (16:9)'), aspectClass: 'aspect-video' }],
});
