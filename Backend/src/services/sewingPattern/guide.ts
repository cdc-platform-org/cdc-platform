/**
 * Sewing pattern studio — the "sew from scratch (0 to finish)" guide of one pattern, in English and Georgian.
 * Exports: SewingGuide, buildGuide, guideToText, metresToYards.
 *
 * Built from the garment (fabric advice, notions, numbered construction steps) and the real pieces (cutting notes and
 * yardage per size from the graded cut lines). The result is plain data so the admin can edit every line before the
 * PDFs and the Etsy package are generated.
 */
import { fabricAdvice, fabricMetres } from './specSheet';
import { NOTIONS, STEP, STEP_ORDER, type Bi } from './guideText';
import type { GradedPattern } from './types';

export type { Bi };
export interface SewingGuide {
  fabric: {
    recommended: Bi[];
    stretch: Bi | null; // knit garments: minimum stretch
    widthCm: number; // the cloth width the yardage is calculated for
    yardage: Array<{ size: string; metres: number; yards: number }>;
  };
  notions: Bi[];
  cutting: Bi[];
  steps: Bi[];
}

export const metresToYards = (m: number) => Math.round((m / 0.9144) * 10) / 10;
const KNIT = new Set(['tshirt', 'hoodie', 'sweatshirt', 'joggers', 'tracksuit']);

export function buildGuide(pattern: GradedPattern): SewingGuide {
  const { spec } = pattern;
  const advice = fabricAdvice[spec.garment];
  const recommended: Bi[] = advice.en.map((en, i) => ({ en, ka: advice.ka[i] ?? en }));
  const stretch: Bi | null = KNIT.has(spec.garment)
    ? { en: 'Knit fabric with at least 30% crosswise stretch (stretch across the cloth, not along it); recovery should be good.', ka: 'ტრიკოტაჟი, რომელსაც ენის გასწვრივ (განივად) მინიმუმ 30% გაჭიმვა აქვს, კარგი აღდგენით.' }
    : null;
  const cutting: Bi[] = [
    { en: `Seam allowance ${spec.seamAllowanceMm} mm and hem ${spec.hemAllowanceMm} mm are already included in every piece — do not add more.`, ka: `ნაკერის დაშვება ${spec.seamAllowanceMm} მმ და ქვედა ნაკეცის დაშვება ${spec.hemAllowanceMm} მმ უკვე შედის ყველა ნაწილში — დამატებით აღარაფერი დაამატოთ.` },
    { en: 'Place the grainline arrow parallel to the selvedge (the woven edge). Check the arrow end-to-end is the same distance from the edge.', ka: 'ძაფის მიმართულების ისარი ქსოვილის კიდის (ნაქსოვი ნაპირის) პარალელურად დააწყვეთ. შეამოწმეთ, რომ ისრის ორივე ბოლო კიდიდან თანაბრად დაშორებულია.' },
    { en: 'Pieces marked "on fold": place the dashed fold edge exactly on the folded edge of the cloth. "Mirrored pair": cut with the cloth folded right sides together, or cut one, flip the pattern and cut the second.', ka: '„ნაკეცზე“ მონიშნული ნაწილები: წყვეტილი ნაკეცის ხაზი ზუსტად ქსოვილის ნაკეცზე დააწყვეთ. „სარკისებური წყვილი“: ამოჭერით ქსოვილის ზედაპირებით შიგნით გადაკეცვით, ან ერთი ამოჭერით, თარგი გადაატრიალეთ და მეორე ამოჭერით.' },
    { en: 'Cut notches outwards as 3 mm snips (or mark them with chalk) and match them when sewing.', ka: 'საკონტროლო ნიშნულები გარეთ 3 მმ ჭრილებით გაჭერით (ან ცარცით მონიშნეთ) და კერვისას ერთმანეთს შეუთავსეთ.' },
    { en: 'Directional or striped fabric: cut all pieces in the same direction and match stripes at the side seams.', ka: 'მიმართულებიანი ან ზოლებიანი ქსოვილი: ყველა ნაწილი ერთი მიმართულებით ამოჭერით და ზოლები გვერდით ნაკერებზე შეუთავსეთ.' },
  ];
  if (pattern.pieces.some((p) => p.cut.fabric === 'rib')) cutting.push({ en: 'Rib pieces are cut with the stretch running around the body/limb (across the long side of the strip).', ka: 'რიბანის ნაწილები ისე ამოჭერით, რომ გაჭიმვა სხეულის/ხელის გარშემო მიდიოდეს (ზოლის გრძელი მხარის განივად).' });
  const steps: Bi[] = STEP_ORDER[spec.garment].map((k) => STEP[k]);
  const yardage = spec.sizes.map((size) => {
    const metres = fabricMetres(pattern, size);
    return { size, metres, yards: metresToYards(metres) };
  });
  return { fabric: { recommended, stretch, widthCm: 140, yardage }, notions: NOTIONS[spec.garment], cutting, steps };
}

/** Plain-text version of the guide for the Etsy package (one language). */
export function guideToText(g: SewingGuide, lang: 'en' | 'ka', title: string): string {
  const L = lang === 'en'
    ? { head: 'SEW IT FROM SCRATCH — 0 TO FINISH', fabric: 'FABRIC & YARDAGE', notions: 'NOTIONS & TOOLS', cutting: 'CUTTING LAYOUT & SEAM ALLOWANCE', steps: 'STEP-BY-STEP', size: 'Size', width: `Fabric width ${g.fabric.widthCm} cm` }
    : { head: 'ჩაიკერეთ ნულიდან — 0-დან დასრულებამდე', fabric: 'ქსოვილი და ხარჯი', notions: 'ფურნიტურა და ინსტრუმენტები', cutting: 'ჭრის განლაგება და ნაკერის დაშვება', steps: 'ეტაპობრივი ინსტრუქცია', size: 'ზომა', width: `ქსოვილის სიგანე ${g.fabric.widthCm} სმ` };
  const lines: string[] = [`${title}`, L.head, ''];
  lines.push(L.fabric, ...g.fabric.recommended.map((x) => `- ${x[lang]}`));
  if (g.fabric.stretch) lines.push(`- ${g.fabric.stretch[lang]}`);
  lines.push(`${L.width}:`, ...g.fabric.yardage.map((y) => `  ${L.size} ${y.size}: ${y.metres.toFixed(1)} m / ${y.yards.toFixed(1)} yd`), '');
  lines.push(L.notions, ...g.notions.map((x) => `[ ] ${x[lang]}`), '');
  lines.push(L.cutting, ...g.cutting.map((x) => `- ${x[lang]}`), '');
  lines.push(L.steps, ...g.steps.map((x, i) => `${i + 1}. ${x[lang]}`));
  return lines.join('\n');
}
