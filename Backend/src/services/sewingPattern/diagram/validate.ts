/**
 * Sewing pattern studio — validation of the front/back flats.
 * Exports: validateDiagramSpec, validateViews, expectedFeatures, REQUIRED_FEATURES, DiagramValidationError.
 *
 * Two checks: (1) the derived spec has what its garment type requires (a hoodie has a hood, long sleeves, rib cuffs and a
 * hem band; a sweatshirt never has a hood or an opening; ...), a body contour the routed renderer can read, and no piece
 * without a diagram rule; (2) every feature the spec declares was really drawn in the view it belongs to, and nothing
 * front-only (zip, buttons, front pockets, hood opening, drawstring) leaked onto the back. render.ts throws the errors
 * outside production (dev, tests) and logs them in production, where a kit must still be generated.
 */
import { GARMENT_SILHOUETTE, SET_COMPONENTS } from './derive';
import { legRuns, skirtRuns, torsoRuns } from './contours';
import type { GarmentType } from '../types';
import type { Closure, CollarKind, CuffKind, DiagramIssue, GarmentView, NeckFinish, PatternDiagramSpec, SleeveKind, StrapSpec, ViewSide } from './types';

interface Check {
  code: string;
  message: string;
  ok: (s: PatternDiagramSpec) => boolean;
}
const check = (code: string, message: string, ok: Check['ok']): Check => ({ code, message, ok });

const torso = check('contour:torso', 'front and back torso contours', (s) => !!s.contours.front && !!s.contours.back);
const legs = check('contour:legs', 'front and back leg contours', (s) => !!s.contours.legFront && !!s.contours.legBack);
const bodyContour = check('contour:body', 'a body contour', (s) => !!s.contours.front);
const sleeves = (k: SleeveKind) => check(`sleeves:${k}`, `${k === 'none' ? 'no' : k} sleeves`, (s) => s.sleeves.kind === k);
const anySleeves = check('sleeves', 'sleeves', (s) => s.sleeves.kind !== 'none');
const hood = check('hood', 'a hood', (s) => !!s.hood);
const noHood = check('no-hood', 'no hood', (s) => !s.hood);
const cuffs = (k: CuffKind) => check(`cuffs:${k}`, `${k} cuffs`, (s) => s.sleeves.cuff === k);
const hemband = check('hemband', 'a rib hem band', (s) => !!s.hemband);
const neck = (...f: NeckFinish[]) => check(`neck:${f.join('|')}`, `a ${f.join(' or ')} neckline`, (s) => f.includes(s.neckFinish));
const pullover = check('closure:none', 'a closed (pullover) front', (s) => s.closure === 'none' && !s.openFront);
const opening = check('closure', 'a front closure', (s) => s.closure !== 'none');
const closure = (k: Closure) => check(`closure:${k}`, `a ${k} closure`, (s) => s.closure === k);
const collar = (k?: CollarKind) => check(k ? `collar:${k}` : 'collar', k ? `a ${k} collar` : 'a collar', (s) => !!s.collar && (!k || s.collar.kind === k));
const waist = check('waist', 'a finished waist', (s) => !!s.waist);
const drawstring = check('waist:drawstring', 'a drawstring waistband', (s) => s.waist?.kind === 'waistband' && s.waist.drawstring);
const ankle = check('ankle-cuffs', 'rib ankle cuffs', (s) => !!s.ankleCuffs);
const strap = (k: StrapSpec['kind']) => check(`strap:${k}`, `a ${k}`, (s) => s.straps.some((x) => x.kind === k));
const hatShape = check('hat', 'crown, side band and brim', (s) => !!s.hat);
const outfit = check('parts', 'a top and bottoms', (s) => s.parts.length === 2 && s.parts[0].silhouette === 'top' && s.parts[1].silhouette === 'bottoms');

/** What makes each garment of the catalogue that garment; variants (zip or pullover, with or without pockets) pass. */
export const REQUIRED_FEATURES: Record<GarmentType, Check[]> = {
  tshirt: [torso, sleeves('short'), neck('binding', 'rib-band'), noHood],
  dress: [torso, neck('binding', 'rib-band', 'facing')],
  skirt: [bodyContour, waist],
  hoodie: [torso, hood, sleeves('long'), cuffs('rib'), hemband],
  tote: [bodyContour, strap('handle')],
  vest: [torso, sleeves('none'), opening],
  trousers: [legs, waist],
  shorts: [legs, waist],
  apron: [bodyContour, strap('neck-strap'), strap('waist-tie')],
  jacket: [torso, sleeves('long'), opening, collar(), noHood],
  shirt: [torso, anySleeves, closure('buttons'), collar('shirt')],
  hat: [hatShape],
  scarf: [bodyContour],
  sweatshirt: [torso, sleeves('long'), neck('rib-band'), noHood, pullover, cuffs('rib'), hemband],
  joggers: [legs, drawstring, ankle],
  tracksuit: [outfit],
};

export class DiagramValidationError extends Error {
  constructor(
    readonly garment: GarmentType,
    readonly issues: DiagramIssue[]
  ) {
    super(`Flat sketch of "${garment}" failed validation:\n${issues.map((i) => `- [${i.code}]${i.view ? ` ${i.view}:` : ''} ${i.message}`).join('\n')}`);
    this.name = 'DiagramValidationError';
  }
}

export function validateDiagramSpec(s: PatternDiagramSpec): DiagramIssue[] {
  const issues: DiagramIssue[] = [];
  const err = (code: string, message: string) => issues.push({ severity: 'error', code, message: `${s.garmentType}: ${message}` });
  const expected = GARMENT_SILHOUETTE[s.garmentType];
  if (s.silhouette !== expected) err('silhouette-mismatch', `the pieces describe a ${s.silhouette}, the catalogue draws a ${expected}`);
  for (const c of REQUIRED_FEATURES[s.garmentType]) if (!c.ok(s)) err(`missing:${c.code}`, `required ${c.message} not found in the pattern pieces`);
  const readable: Partial<Record<PatternDiagramSpec['silhouette'], (sp: PatternDiagramSpec) => [string, boolean][]>> = {
    top: (sp) => (['front', 'back'] as const).flatMap((v) => (sp.contours[v] ? [[v, !!torsoRuns(sp.contours[v]!)] as [string, boolean]] : [])),
    skirt: (sp) => (['front', 'back'] as const).flatMap((v) => (sp.contours[v] ? [[v, !!skirtRuns(sp.contours[v]!)] as [string, boolean]] : [])),
    bottoms: (sp) => (['legFront', 'legBack'] as const).flatMap((v) => (sp.contours[v] ? [[v, !!legRuns(sp.contours[v]!)] as [string, boolean]] : [])),
  };
  for (const [role, ok] of readable[s.silhouette]?.(s) ?? []) if (!ok) err('contour-landmarks', `${role} contour: its landmarks (neck, shoulder, underarm, hem / waist, crotch) could not be found`);
  if (s.sleeves.cuff !== 'none' && s.sleeves.kind === 'none') err('cuffs-without-sleeves', 'cuff pieces but no sleeve');
  if (s.openFront && s.closure === 'none') err('closure-unknown', 'the front opens at the centre but the pattern names no zip or buttons');
  if (s.silhouette === 'set') {
    if (!SET_COMPONENTS[s.garmentType]) err('set-components', 'a set without a SET_COMPONENTS entry');
    for (const p of s.parts) issues.push(...validateDiagramSpec(p));
  }
  for (const id of s.unmappedPieces) err('unmapped-piece', `piece "${id}" has no diagram rule (diagram/derive.ts PIECE_RULES)`);
  return issues;
}

/** The feature tags a view of this spec must show. */
export function expectedFeatures(s: PatternDiagramSpec, view: ViewSide): string[] {
  if (s.silhouette === 'set') return s.parts.flatMap((p) => expectedFeatures(p, view).map((f) => `${p.silhouette}/${f}`)).sort();
  const front = view === 'front';
  const out = ['body'];
  const add = (cond: unknown, ...tags: string[]) => {
    if (cond) out.push(...tags);
  };
  switch (s.silhouette) {
    case 'top':
      add(s.sleeves.kind !== 'none', 'sleeves');
      add(s.sleeves.kind !== 'none' && s.sleeves.cuff !== 'none', `cuffs:${s.sleeves.cuff}`);
      add(s.hemband, 'hemband');
      add(s.armholeBinding && s.sleeves.kind === 'none', 'armhole-binding');
      add(!s.hood && !s.collar && (s.neckFinish === 'rib-band' || s.neckFinish === 'binding'), `neck:${s.neckFinish}`);
      add(!s.hood && !s.collar && s.neckFinish === 'facing' && front, 'neck:facing');
      add(s.hood, 'hood');
      add(s.hood && front, 'hood-opening');
      add(s.hood && !front && s.hood.panels >= 2, 'hood-seam');
      add(s.collar, `collar:${s.collar?.kind}`);
      add(front && s.closure === 'zip', 'zip');
      add(front && s.closure === 'buttons', 'buttons');
      for (const p of s.pockets) add(front && p.placement === 'front', `pocket:${p.kind}`);
      break;
    case 'bottoms':
      add(s.waist, s.waist?.kind === 'waistband' ? 'waistband' : 'waist-casing');
      add(s.waist?.elastic, 'elastic');
      add(front && s.waist?.drawstring, 'drawstring');
      add(s.ankleCuffs, 'ankle-cuffs');
      add(s.sidePanels, 'side-panels');
      add(front && s.pockets.some((p) => p.kind === 'in-seam'), 'pocket:in-seam');
      break;
    case 'skirt':
      add(s.waist, 'waist-casing');
      add(s.waist?.elastic, 'elastic');
      break;
    case 'apron':
      add(s.straps.some((x) => x.kind === 'neck-strap'), 'neck-strap');
      add(s.straps.some((x) => x.kind === 'waist-tie'), 'waist-ties');
      add(front && s.pockets.some((p) => p.kind === 'patch'), 'pocket:patch');
      break;
    case 'bag':
      add(s.straps.some((x) => x.kind === 'handle'), 'handles');
      add(front && s.pockets.some((p) => p.kind === 'inner'), 'pocket:inner');
      break;
    case 'hat':
      out.push('crown', 'brim');
      break;
    case 'scarf':
      add(s.straps.some((x) => x.kind === 'tab'), 'tab');
      break;
  }
  return [...new Set(out)].sort();
}

// Tags that stand for a spec feature (anything else a renderer draws — topstitching, seams — is decoration).
const DECLARABLE = /^(body|sleeves|cuffs:.+|hemband|armhole-binding|neck:.+|hood|hood-opening|hood-seam|collar:.+|zip|buttons|pocket:.+|waistband|waist-casing|elastic|drawstring|ankle-cuffs|side-panels|neck-strap|waist-ties|handles|crown|brim|tab)$/;

export function validateViews(s: PatternDiagramSpec, views: Record<ViewSide, GarmentView>): DiagramIssue[] {
  const issues: DiagramIssue[] = [];
  for (const view of ['front', 'back'] as const) {
    const drawn = new Set(views[view].features);
    const expected = expectedFeatures(s, view);
    for (const tag of expected) if (!drawn.has(tag)) issues.push({ severity: 'error', code: 'feature-missing', view, message: `${s.garmentType}: "${tag}" is in the pattern but was not drawn` });
    for (const tag of drawn) {
      const bare = tag.replace(/^[a-z]+\//, '');
      if (DECLARABLE.test(bare) && !expected.includes(tag)) issues.push({ severity: 'error', code: 'feature-unexpected', view, message: `${s.garmentType}: "${tag}" was drawn but does not belong to this view of the pattern` });
    }
  }
  return issues;
}
