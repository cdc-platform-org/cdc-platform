/**
 * Aia demo — the "Lego course canvas": its JSON shape, the checks every piece of
 * it goes through, and the plain arithmetic the model is NOT trusted with.
 * Exports: TOOL_LINKS, ToolKey, canvasSchema, Canvas, PublicCanvas, emptyCanvas, toPublicCanvas, computePlan.
 *
 * Why this file exists: the model proposes the canvas (what the guest knows, a
 * goal, modules), but (a) every string is clipped and re-validated, so a
 * misbehaving answer can never push a huge or odd value into the browser;
 * (b) install links come ONLY from the whitelist below - the model names a tool
 * key, the server turns it into an official https URL, so a link can never be
 * invented; (c) module days, the total duration and the recommended package are
 * computed here from the numbers (minutes, free days per week), not by the model.
 * Packages are named, never priced (courseCopyStandards.ts).
 */
import { z } from 'zod';

// Official download / product pages only (https). The model picks a KEY from this list.
export const TOOL_LINKS = {
  photoshop: 'https://www.adobe.com/products/photoshop.html',
  illustrator: 'https://www.adobe.com/products/illustrator.html',
  figma: 'https://www.figma.com/downloads/',
  canva: 'https://www.canva.com/download/',
  vscode: 'https://code.visualstudio.com/download',
  git: 'https://git-scm.com/downloads',
  nodejs: 'https://nodejs.org/en/download',
  python: 'https://www.python.org/downloads/',
  blender: 'https://www.blender.org/download/',
  gimp: 'https://www.gimp.org/downloads/',
  inkscape: 'https://inkscape.org/release/',
  davinci: 'https://www.blackmagicdesign.com/products/davinciresolve',
  obs: 'https://obsproject.com/download',
} as const;
export type ToolKey = keyof typeof TOOL_LINKS;
export const TOOL_KEYS = Object.keys(TOOL_LINKS) as [ToolKey, ...ToolKey[]];

export const MAX_MODULES = 8;
export const MAX_DIAGNOSTIC = 8;

// Collapse whitespace and cut to `max`; empty after trimming is rejected.
const text = (max: number) =>
  z
    .string()
    .transform((s) => s.replace(/\s+/g, ' ').trim().slice(0, max))
    .pipe(z.string().min(1));
const optionalText = (max: number) => z.string().transform((s) => s.replace(/\s+/g, ' ').trim().slice(0, max)).nullable().catch(null);
const whole = (min: number, max: number) => z.number().int().min(min).max(max).nullable().catch(null);

export const canvasSchema = z.object({
  // What the guest already knows / still lacks - only what they said or answered.
  diagnostic: z
    .array(z.object({ topic: text(80), status: z.enum(['confirmed', 'partial', 'gap']), note: z.string().transform((s) => s.replace(/\s+/g, ' ').trim().slice(0, 160)).catch('') }))
    .max(MAX_DIAGNOSTIC),
  profile: z
    .object({
      goal: optionalText(160),
      adjacentTool: optionalText(80),
      daysPerWeek: whole(1, 7),
      minutesPerSession: whole(15, 240),
    })
    .nullable()
    .catch(null),
  modules: z
    .array(
      z.object({
        title: text(90),
        minutes: z.number().int().min(10).max(180),
        resource: z.object({ kind: z.enum(['video', 'text']).catch('text'), title: text(120) }),
        toolKey: z.enum(TOOL_KEYS).nullable().catch(null),
        practice: z.string().transform((s) => s.replace(/\s+/g, ' ').trim().slice(0, 200)).catch(''),
      })
    )
    .max(MAX_MODULES),
  showFinale: z.boolean().catch(false),
});
export type Canvas = z.infer<typeof canvasSchema>;

export const emptyCanvas = (): Canvas => ({ diagnostic: [], profile: null, modules: [], showFinale: false });

export type PackageKey = 'payg7' | 'payg14' | 'monthly';

export interface Plan {
  totalMinutes: number;
  sessions: number;
  /** Calendar days from the first to the last session, inclusive. */
  calendarDays: number;
  /** Recommended package by duration (named, never priced). */
  package: PackageKey;
}

export type PublicModule = Canvas['modules'][number] & {
  id: string;
  /** First and last study day (1-based) of this module in the plan; null until days/minutes are known. */
  startDay: number | null;
  endDay: number | null;
  installUrl: string | null;
};

export type PublicCanvas = Omit<Canvas, 'modules'> & {
  modules: PublicModule[];
  plan: Plan | null;
};

/**
 * Packs the modules into study sessions of `minutesPerSession` (a module that is
 * longer takes several sessions) and spreads the sessions evenly over the week:
 * session k (1-based) lands on day floor((k-1) * 7 / daysPerWeek) + 1.
 */
export function computePlan(canvas: Canvas): { plan: Plan; spans: Array<{ startDay: number; endDay: number }> } | null {
  const { profile, modules } = canvas;
  if (!profile?.daysPerWeek || !profile.minutesPerSession || modules.length === 0) return null;
  const { daysPerWeek, minutesPerSession } = profile;
  const dayOfSession = (k: number) => Math.floor(((k - 1) * 7) / daysPerWeek) + 1;

  let session = 0;
  const spans = modules.map((m) => {
    const needed = Math.max(1, Math.ceil(m.minutes / minutesPerSession));
    const startDay = dayOfSession(session + 1);
    session += needed;
    return { startDay, endDay: dayOfSession(session) };
  });
  const calendarDays = dayOfSession(session);
  const totalMinutes = modules.reduce((sum, m) => sum + m.minutes, 0);
  const pkg: PackageKey = calendarDays <= 7 ? 'payg7' : calendarDays <= 14 ? 'payg14' : 'monthly';
  return { plan: { totalMinutes, sessions: session, calendarDays, package: pkg }, spans };
}

export function toPublicCanvas(canvas: Canvas): PublicCanvas {
  const computed = computePlan(canvas);
  return {
    ...canvas,
    modules: canvas.modules.map((m, i) => ({
      ...m,
      id: `m${i + 1}`,
      startDay: computed?.spans[i].startDay ?? null,
      endDay: computed?.spans[i].endDay ?? null,
      installUrl: m.toolKey ? TOOL_LINKS[m.toolKey] : null,
    })),
    plan: computed?.plan ?? null,
  };
}
