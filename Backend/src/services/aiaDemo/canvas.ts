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
  // Which entry path the student chose: a thorough diagnostic test, or a light simple test plus naming a goal.
  // null until they have chosen (also for any other value the model might invent).
  diagnosticMode: z.enum(['thorough', 'light']).nullable().catch(null),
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
        // "Figma", "VS Code" or "vscode" all mean the whitelist key; anything else is "no tool".
        toolKey: z.preprocess((v) => (typeof v === 'string' ? v.toLowerCase().replace(/[^a-z]/g, '') : v), z.enum(TOOL_KEYS)).nullable().catch(null),
        practice: z.string().transform((s) => s.replace(/\s+/g, ' ').trim().slice(0, 200)).catch(''),
      })
    )
    .max(MAX_MODULES),
  showFinale: z.boolean().catch(false),
});
export type Canvas = z.infer<typeof canvasSchema>;

export const emptyCanvas = (): Canvas => ({ diagnosticMode: null, diagnostic: [], profile: null, modules: [], showFinale: false });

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
 * Lays the modules end to end on a timeline of study minutes and cuts it into sessions of
 * `minutesPerSession`: short modules share a session, a long module spans several. The
 * sessions are spread evenly over the week: session k (1-based) lands on day
 * floor((k-1) * 7 / daysPerWeek) + 1. A module's span runs from the session it starts in to
 * the one it ends in.
 */
export function computePlan(canvas: Canvas): { plan: Plan; spans: Array<{ startDay: number; endDay: number }> } | null {
  const { profile, modules } = canvas;
  if (!profile?.daysPerWeek || !profile.minutesPerSession || modules.length === 0) return null;
  const { daysPerWeek, minutesPerSession } = profile;
  const dayOfSession = (k: number) => Math.floor(((k - 1) * 7) / daysPerWeek) + 1;

  let cursor = 0; // minutes studied before the current module
  const spans = modules.map((m) => {
    const firstSession = Math.floor(cursor / minutesPerSession) + 1;
    cursor += m.minutes;
    return { startDay: dayOfSession(firstSession), endDay: dayOfSession(Math.ceil(cursor / minutesPerSession)) };
  });
  const sessions = Math.max(1, Math.ceil(cursor / minutesPerSession));
  const calendarDays = dayOfSession(sessions);
  const pkg: PackageKey = calendarDays <= 7 ? 'payg7' : calendarDays <= 14 ? 'payg14' : 'monthly';
  return { plan: { totalMinutes: cursor, sessions, calendarDays, package: pkg }, spans };
}

/**
 * `installOverride` (optional) maps a tool key to a VERIFIED official install page from the knowledge base
 * (services/knowledgeBase officialInstallUrlFor: https, allow-listed host, checked and not broken); without one,
 * or when it knows nothing for the key, the built-in official page of TOOL_LINKS is used. The model never writes a link.
 */
export function toPublicCanvas(canvas: Canvas, installOverride?: (toolKey: string) => string | null): PublicCanvas {
  const computed = computePlan(canvas);
  return {
    ...canvas,
    modules: canvas.modules.map((m, i) => ({
      ...m,
      id: `m${i + 1}`,
      startDay: computed?.spans[i].startDay ?? null,
      endDay: computed?.spans[i].endDay ?? null,
      installUrl: m.toolKey ? (installOverride?.(m.toolKey) ?? TOOL_LINKS[m.toolKey]) : null,
    })),
    plan: computed?.plan ?? null,
  };
}
