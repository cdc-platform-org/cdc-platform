/**
 * Sewing pattern studio — sportswear blocks: sweatshirt, joggers and the two-piece tracksuit (sweatshirt + joggers).
 * Exports: SPORT_BUILDERS, sweatshirt, joggers.
 *
 * Same conventions as blocks.ts (mm, y down, allowances added later). The leg block is the trouser leg from
 * blocksMore.ts; the torso/sleeve come from blocks.ts. The tracksuit simply concatenates both garments, so every
 * piece id is unique across the set (nothing is prefixed) and the whole bundle grades, tiles and prints as one pattern.
 */
import { mm, rect, sleeve, torsoPieces } from './blocks';
import type { TorsoOpts } from './blocks';
import { leg } from './blocksMore';
import type { GarmentType, PieceDef, SizeDef } from './types';

const rib = (count: number): PieceDef['cut'] => ({ count, onFold: false, fabric: 'rib' });

// Crewneck, set-in sleeve with a relaxed (almost drop-shoulder) body, rib neckband, cuffs and hem band.
export function sweatshirt(sz: SizeDef): PieceDef[] {
  const m = sz.m;
  const kid = sz.group === 'kids';
  const neckW = mm(m.neck / 6) + mm(1);
  const bandH = mm(kid ? 5 : 6);
  const o: TorsoOpts = {
    ease: kid ? 14 : 20,
    length: mm(m.backLength + m.height * 0.1) - bandH,
    sleeveless: false,
    flare: 0,
    frontNeckDepth: neckW + mm(kid ? 2 : 2.5), // crew neck, a little deeper than a tee because of the thick rib
    backNeckDepth: mm(2),
    neckExtra: mm(1),
  };
  return [
    ...torsoPieces(sz, o, { front: ['Sweatshirt front', 'სვიტშერტის წინა ნაწილი'], back: ['Sweatshirt back', 'სვიტშერტის უკანა ნაწილი'] }),
    sleeve(sz, mm(m.armLength) - mm(kid ? 4 : 5), 5, o.ease),
    rect('neck-band', 'Neckband (rib)', 'ყელის ზოლი (რიბანა)', mm(m.neck * 0.88), mm(kid ? 6 : 7), rib(1)),
    rect('cuff', 'Cuff (rib)', 'სახელოს მანჟეტი (რიბანა)', mm(m.chest * 0.17 + 2) * 0.85, mm(kid ? 4 : 5) * 2, rib(2)),
    rect('hem-band', 'Hem band (rib)', 'ბოლოს ზოლი (რიბანა)', mm(m.chest + o.ease) * 0.88, bandH * 2, rib(1)),
  ];
}

// Tapered joggers: elastic + drawstring waist, in-seam pockets, optional side colour-block stripe, rib ankle cuffs.
export function joggers(sz: SizeDef): PieceDef[] {
  const m = sz.m;
  const kid = sz.group === 'kids';
  const cuffH = mm(kid ? 5 : 6) * 2; // folded in half
  // 3 cm stripe inserted into each outer side seam adds 2 × 3 cm at the hip, so the base ease is smaller than for trousers.
  const stripe = mm(kid ? 2.5 : 3);
  const legOpts = { lengthMm: mm(m.height * (kid ? 0.58 : 0.6)) - cuffH / 2, hemRatio: 0.45, ease: kid ? 5 : 6 };
  const legs = [leg(sz, legOpts, false), leg(sz, legOpts, true)];
  const hem = legs[0].edges[2].pts; // hem edge of one leg piece: front + back make the full ankle opening
  const ankle = Math.abs(hem[0].x - hem[hem.length - 1].x) * 2;
  const sideLen = legs[0].edges[1].pts[legs[0].edges[1].pts.length - 1].y;
  const stripePiece = rect('side-panel', 'Side colour-block panel (optional)', 'გვერდითი ფერადი ზოლი (სურვილისამებრ)', stripe, sideLen, { count: 2, onFold: false, mirror: true }, ['seam', 'seam', 'hem', 'seam']);
  return [
    ...legs.map((l) => ({ ...l, nameEn: `Joggers ${l.nameEn.toLowerCase()}`, nameKa: `ჯოგერის ${l.nameKa}` })),
    rect('waistband', 'Waistband', 'წელის ქამარი', mm(m.waist + 6), mm(kid ? 7 : 9), { count: 1, onFold: true }),
    stripePiece,
    rect('pocket-bag', 'Side pocket bag', 'გვერდითი ჯიბის ტომარა', mm(kid ? 12 : 17), mm(kid ? 16 : 24), { count: 4, onFold: false }),
    rect('ankle-cuff', 'Ankle cuff (rib)', 'ტერფის მანჟეტი (რიბანა)', ankle * 0.8, cuffH, rib(2)),
    rect('elastic', 'Waist elastic (cut length)', 'ელასტიკი წელზე', mm(m.waist * 0.92), mm(3), { count: 1, onFold: false }, ['none', 'none', 'none', 'none']),
    rect('drawstring', 'Drawstring (cord or fabric tie)', 'ქამარი-ბაწარი', mm(m.waist * 1.6 + 30), mm(2.5), { count: 1, onFold: false }),
  ];
}

// Two-piece set: the sweatshirt and the joggers graded together as one bundle.
function tracksuit(sz: SizeDef): PieceDef[] {
  return [...sweatshirt(sz), ...joggers(sz)];
}

export const SPORT_BUILDERS: Partial<Record<GarmentType, (sz: SizeDef) => PieceDef[]>> = { sweatshirt, joggers, tracksuit };
