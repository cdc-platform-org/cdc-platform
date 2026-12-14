/**
 * Sewing pattern studio — store/Etsy listing copy for a pattern (deterministic, no AI call, so it is testable and free).
 * Exports: buildPatternListing, PatternListing, PRICING.
 *
 * English title ≤ 140 chars with buyer search phrases first, 13 Etsy tags (≤ 20 chars, unique), EN + KA descriptions in the
 * same section layout as every other CDC listing (listingText.composeDescription), and a small price ladder.
 */
import { etsyTags, sanitizeEtsyTitle } from '../etsy/listing';
import { composeDescription } from '../productAgent/listingText';
import { GARMENT_LABELS } from './spec';
import { RANGE_INFO } from './sizes';
import type { GradedPattern } from './types';

export interface PatternListing {
  titleEn: string;
  titleKa: string;
  tags: string[];
  descriptionEn: string;
  descriptionKa: string;
  pricing: { cdcGel: number; etsyUsd: number; tiers: Array<{ key: string; labelEn: string; labelKa: string; cdcGel: number; etsyUsd: number }> };
}

// Standard price ladder (GEL for the CDC store, USD for Etsy). Only the first tier is created as the product; the rest document the plan.
export const PRICING = {
  personal: { cdcGel: 14, etsyUsd: 6.99 },
  atelier: { cdcGel: 39, etsyUsd: 14.99 },
};

const TAGS: Record<string, string[]> = {
  tshirt: ['t-shirt pattern', 'tee sewing pattern', 'kids tee pattern', 'unisex t-shirt pdf'],
  dress: ['dress sewing pattern', 'sundress pattern', 'womens dress pdf', 'easy dress pattern'],
  skirt: ['skirt sewing pattern', 'a-line skirt pdf', 'elastic skirt pattern', 'girls skirt pattern'],
  hoodie: ['hoodie sewing pattern', 'zip hoodie pattern', 'hooded jacket pdf', 'kangaroo pocket'],
  vest: ['vest sewing pattern', 'waistcoat pattern pdf', 'gilet pattern', 'sleeveless vest pdf'],
  trousers: ['trousers sewing pattern', 'pants pattern pdf', 'elastic waist pants', 'chino pattern'],
  shorts: ['shorts sewing pattern', 'summer shorts pdf', 'elastic shorts pattern', 'kids shorts pattern'],
  apron: ['apron sewing pattern', 'bib apron pdf', 'chef apron pattern', 'kitchen apron diy'],
  jacket: ['jacket sewing pattern', 'zip jacket pdf', 'bomber jacket pattern', 'rib cuff jacket'],
  shirt: ['shirt sewing pattern', 'button up shirt pdf', 'collar shirt pattern', 'kids shirt pattern'],
  hat: ['bucket hat pattern', 'sun hat sewing pdf', 'reversible hat pattern', 'hat sewing pattern'],
  scarf: ['scarf sewing pattern', 'fleece scarf pdf', 'neck warmer pattern', 'easy scarf diy'],
  sweatshirt: ['sweatshirt sewing pattern', 'crewneck pattern pdf', 'pullover sewing pattern', 'rib cuff sweatshirt'],
  joggers: ['joggers sewing pattern', 'sweatpants pattern pdf', 'drawstring pants pattern', 'kids joggers pattern'],
  tracksuit: ['tracksuit sewing pattern', 'sweatsuit pattern pdf', 'jogger set pattern', 'matching set sewing pdf'],
  tote: ['tote bag pattern', 'bag sewing pattern', 'diy tote bag pdf', 'market bag pattern'],
};

export function buildPatternListing(pattern: GradedPattern): PatternListing {
  const { spec } = pattern;
  const label = GARMENT_LABELS[spec.garment];
  const kids = spec.range === 'kids-0-11';
  const info = RANGE_INFO[spec.range];
  const rangeEn = `Sizes ${info.span.replace('years', 'Years')}`;
  const rangeKa = kids ? 'ზომები 0–11 წელი' : `ზომები ${info.span}`;
  const titleEn = sanitizeEtsyTitle(`${label.en} Sewing Pattern PDF, ${rangeEn}, ${info.audienceEn} ${label.en} Pattern, A4 Home Print + A0 Copyshop, Instant Download`);
  const titleKa = `${label.ka} — საბეჭდი საკერავი თარგი PDF, ${rangeKa}, A4 + A0`;
  const tags = etsyTags(
    TAGS[spec.garment] ?? [],
    ['sewing pattern', 'pdf sewing pattern', 'printable pattern', 'a4 sewing pattern', 'a0 copyshop pdf', kids ? 'kids sewing pattern' : spec.range === 'men-s-3xl' ? 'mens sewing pattern' : 'womens sewing pattern', 'digital download', 'beginner sewing', 'instant download', 'diy clothing', 'sewing pdf', 'handmade clothes', 'pattern pieces'],
  );
  const parts = pattern.pieces.map((p) => p.nameEn).join(', ');
  const partsKa = pattern.pieces.map((p) => p.nameKa).join(', ');
  const common = (lang: 'en' | 'ka') => ({
    receive:
      lang === 'en'
        ? [
            `Graded pattern, ${spec.sizes.length} sizes (${spec.sizes[0]}–${spec.sizes[spec.sizes.length - 1]}) — each size in its own colour and line style`,
            'Home-print A4 PDF — numbered pages with alignment diamonds and an assembly map',
            'Copyshop / plotter PDF (A0 or wide roll) — one full-size 1:1 sheet',
            'Vector SVG of the graded pattern',
            'Cover sheet: flat sketches (front & back), parts list with cut counts, fabric and notions',
            'Size chart in cm and inches — printed in all three PDFs',
            'Step-by-step 0-to-finish sewing guide (English + Georgian): fabric & yardage, notions, cutting notes, numbered steps',
            `Pieces: ${parts}`,
            `Seam allowance ${spec.seamAllowanceMm} mm and hem ${spec.hemAllowanceMm} mm are included`,
          ]
        : [
            `დაგრადირებული თარგი, ${spec.sizes.length} ზომა (${spec.sizes[0]}–${spec.sizes[spec.sizes.length - 1]}) — თითო ზომა თავისი ფერითა და ხაზით`,
            'სახლში დასაბეჭდი A4 PDF — გადანომრილი გვერდები, დამთხვევის რომბები და ასაწყობი რუკა',
            'კოპირების ცენტრის / პლოტერის PDF (A0 ან განიერი რულონი) — ერთი სრული 1:1 ფურცელი',
            'თარგის ვექტორული SVG',
            'ინსტრუქციის ფურცელი: ტექნიკური ესკიზი (წინა და უკანა), ნაწილების სია, ნაჭერი და ფურნიტურა',
            'ზომების ცხრილი სმ-სა და დუიმებში — სამივე PDF-ში',
            'ეტაპობრივი შეკერვის გზამკვლევი 0-დან დასრულებამდე (ინგლისურად და ქართულად): ქსოვილი და ხარჯი, ფურნიტურა, ჭრის შენიშვნები, გადანომრილი ნაბიჯები',
            `ნაწილები: ${partsKa}`,
            `ნაკერის დაშვება ${spec.seamAllowanceMm} მმ და ქვედა ნაკეცის დაშვება ${spec.hemAllowanceMm} მმ შედის თარგში`,
          ],
    use:
      lang === 'en'
        ? ['Print the A4 file at 100% / Actual size (turn off "Fit to page") and check the 100 mm square.', 'Trim the pages, tape them along the numbered diamonds following the assembly map, cut your size.', 'Or send the A0 file to a copy shop / plotter.']
        : ['A4 ფაილი დაბეჭდეთ 100%-ზე („Fit to page“ გამორთეთ) და შეამოწმეთ 100 მმ კვადრატი.', 'მოჭერით გვერდები, გადააწებეთ ნომრებისა და რომბების მიხედვით, ამოჭერით თქვენი ზომა.', 'ან A0 ფაილი გაუგზავნეთ კოპირების ცენტრს / პლოტერს.'],
  });
  const note = spec.styleNotes ? `${spec.styleNotes}` : undefined;
  const descriptionEn = composeDescription('en', {
    intro: `${spec.title}. A graded PDF sewing pattern from ${spec.brand}: ${label.en.toLowerCase()} in ${spec.sizes.length} sizes, ready to print at home on A4 or at a copy shop.`,
    ...common('en'),
    license: 'PERSONAL_USE',
    note: note ? `Style notes: ${note}` : 'Tip: sew a test version (toile) from cheap fabric before cutting your good fabric.',
  });
  const descriptionKa = composeDescription('ka', {
    intro: `${spec.title}. ${spec.brand}-ის დაგრადირებული PDF საკერავი თარგი: ${label.ka}, ${spec.sizes.length} ზომა — დაბეჭდეთ სახლში A4-ზე ან კოპირების ცენტრში.`,
    ...common('ka'),
    license: 'PERSONAL_USE',
    note: note ? `სტილის შენიშვნები: ${note}` : 'რჩევა: ძვირფას ქსოვილზე გადასვლამდე შეკერეთ საცდელი ვერსია იაფი ქსოვილისგან.',
  });
  return {
    titleEn,
    titleKa,
    tags,
    descriptionEn,
    descriptionKa,
    pricing: {
      cdcGel: PRICING.personal.cdcGel,
      etsyUsd: PRICING.personal.etsyUsd,
      tiers: [
        { key: 'personal', labelEn: 'Personal use', labelKa: 'პირადი გამოყენება', ...PRICING.personal },
        { key: 'atelier', labelEn: 'Atelier / small-batch licence', labelKa: 'ატელიეს / მცირე სერიის ლიცენზია', ...PRICING.atelier },
      ],
    },
  };
}
