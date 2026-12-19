/**
 * Book Studio — admin settings (singleton row): daily/monthly caps, module switches, provider choices.
 * Exports: StudioSettingsView, getStudioSettings, updateStudioSettings, defaultProjectCapUsd.
 *
 * Defaults are owner-approved (2026-12-15): $50/day, $400/month, Book Engine on, every other module off.
 * Raising a cap writes a StudioAuditLog row (done by the route, which knows the actor).
 */
import type { z } from 'zod';
import { prisma } from '../../lib/prisma';
import { studioSettingsUpdateSchema } from '../../schemas/bookStudio';
import { MODULE_DEFAULTS, STUDIO_MODULE_KEYS, StudioModuleKey } from './modules';

export interface StudioSettingsView {
  dailyCapUsd: number;
  monthlyCapUsd: number;
  projectCapEnUsd: number;
  projectCapKaUsd: number;
  modules: Record<StudioModuleKey, { enabled: boolean; capUsd: number }>;
  providers: { tts: { ka: string; en: string } };
}

const DEFAULTS = { dailyCapUsd: 50, monthlyCapUsd: 400, projectCapEnUsd: 15, projectCapKaUsd: 30 };
// Owner decision 4: Georgian TTS starts on Azure; the adapter stays swappable.
// ka is always Gemini (bookNarrationProviders.ts routes Georgian pages there); an old stored 'azure' is shown as what really runs.
const DEFAULT_PROVIDERS = { tts: { ka: 'gemini', en: 'azure' } };

function normalizeModules(raw: unknown): StudioSettingsView['modules'] {
  const source = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return Object.fromEntries(
    STUDIO_MODULE_KEYS.map((key) => {
      const stored = source[key] && typeof source[key] === 'object' ? (source[key] as Record<string, unknown>) : {};
      const base = MODULE_DEFAULTS[key];
      const capUsd = typeof stored.capUsd === 'number' && Number.isFinite(stored.capUsd) && stored.capUsd >= 0 ? stored.capUsd : base.capUsd;
      return [key, { enabled: typeof stored.enabled === 'boolean' ? stored.enabled : base.enabled, capUsd }];
    }),
  ) as StudioSettingsView['modules'];
}

function normalizeProviders(raw: unknown): StudioSettingsView['providers'] {
  const tts = (raw as { tts?: { ka?: unknown; en?: unknown } } | null)?.tts;
  return {
    tts: {
      ka: DEFAULT_PROVIDERS.tts.ka,
      en: typeof tts?.en === 'string' && tts.en ? tts.en : DEFAULT_PROVIDERS.tts.en,
    },
  };
}

export async function getStudioSettings(): Promise<StudioSettingsView> {
  const row = await prisma.studioSettings.findFirst({ orderBy: { updatedAt: 'desc' } });
  return {
    dailyCapUsd: row?.dailyCapUsd ?? DEFAULTS.dailyCapUsd,
    monthlyCapUsd: row?.monthlyCapUsd ?? DEFAULTS.monthlyCapUsd,
    projectCapEnUsd: row?.projectCapEnUsd ?? DEFAULTS.projectCapEnUsd,
    projectCapKaUsd: row?.projectCapKaUsd ?? DEFAULTS.projectCapKaUsd,
    modules: normalizeModules(row?.modules),
    providers: normalizeProviders(row?.providers),
  };
}

export async function updateStudioSettings(input: z.infer<typeof studioSettingsUpdateSchema>): Promise<StudioSettingsView> {
  const current = await getStudioSettings();
  const modules = { ...current.modules };
  for (const [key, patch] of Object.entries(input.modules ?? {})) {
    if (!(STUDIO_MODULE_KEYS as readonly string[]).includes(key)) continue;
    const k = key as StudioModuleKey;
    modules[k] = { enabled: patch.enabled ?? modules[k].enabled, capUsd: patch.capUsd ?? modules[k].capUsd };
  }
  const next: StudioSettingsView = {
    dailyCapUsd: input.dailyCapUsd ?? current.dailyCapUsd,
    monthlyCapUsd: input.monthlyCapUsd ?? current.monthlyCapUsd,
    projectCapEnUsd: input.projectCapEnUsd ?? current.projectCapEnUsd,
    projectCapKaUsd: input.projectCapKaUsd ?? current.projectCapKaUsd,
    modules,
    providers: { tts: { ...current.providers.tts, ...(input.providers?.tts ?? {}) } as StudioSettingsView['providers']['tts'] },
  };
  const existing = await prisma.studioSettings.findFirst({ orderBy: { updatedAt: 'desc' }, select: { id: true } });
  if (existing) await prisma.studioSettings.update({ where: { id: existing.id }, data: next });
  else await prisma.studioSettings.create({ data: next });
  return next;
}

export function defaultProjectCapUsd(settings: StudioSettingsView, language: 'EN' | 'KA'): number {
  return language === 'KA' ? settings.projectCapKaUsd : settings.projectCapEnUsd;
}
