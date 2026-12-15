/**
 * Book Studio — module registry (plan §9B.1 rule 4).
 * Exports: STUDIO_MODULE_KEYS, StudioModuleKey, isStudioModuleKey, StudioModuleInfo, StudioModule,
 * MODULE_DEFAULTS, registerStudioModule, getStudioModule, listStudioModules.
 *
 * Modules never call each other: they communicate through the Bible and asset rows (arrive in Phase A1+).
 * A0 registers the four modules as descriptors so the admin console, the cost guard and the settings know
 * their keys, default caps and phase. Each later phase replaces its descriptor with a real implementation via
 * registerStudioModule(); until then it stays disabled.
 */

export const STUDIO_MODULE_KEYS = ['book-engine', 'marketing', 'audio', 'film'] as const;
export type StudioModuleKey = (typeof STUDIO_MODULE_KEYS)[number];

export function isStudioModuleKey(value: unknown): value is StudioModuleKey {
  return typeof value === 'string' && (STUDIO_MODULE_KEYS as readonly string[]).includes(value);
}

export interface StudioModuleInfo {
  key: StudioModuleKey;
  phase: 'A' | 'B' | 'C' | 'D';
  labelEn: string;
  labelKa: string;
  /** Whether the module can run yet (false until its phase ships). */
  implemented: boolean;
}

/** What a real module provides once its phase is built. */
export interface StudioModule extends StudioModuleInfo {
  /** Bible sections the module reads (e.g. "characters", "visual"). */
  requiredBibleParts: readonly string[];
  /** Estimated USD for one run of a stage, shown on the button before the click and reserved by the cost guard. */
  estimateCostUsd(stage: string, input: unknown): number;
}

// Owner-approved defaults (plan §9H): only the Book Engine is on; caps are per project in USD.
export const MODULE_DEFAULTS: Readonly<Record<StudioModuleKey, { enabled: boolean; capUsd: number }>> = {
  'book-engine': { enabled: true, capUsd: 15 },
  marketing: { enabled: false, capUsd: 5 },
  audio: { enabled: false, capUsd: 15 },
  film: { enabled: false, capUsd: 30 },
};

const DESCRIPTORS: Readonly<Record<StudioModuleKey, StudioModuleInfo>> = {
  'book-engine': { key: 'book-engine', phase: 'A', labelEn: 'Book Engine', labelKa: 'წიგნის ძრავა', implemented: false },
  marketing: { key: 'marketing', phase: 'B', labelEn: 'Marketing & Mockups', labelKa: 'მარკეტინგი და მოკაპები', implemented: false },
  audio: { key: 'audio', phase: 'C', labelEn: 'Audiobook Studio', labelKa: 'აუდიოწიგნის სტუდია', implemented: false },
  film: { key: 'film', phase: 'D', labelEn: 'Film Studio', labelKa: 'ფილმის სტუდია', implemented: false },
};

const registry = new Map<StudioModuleKey, StudioModuleInfo | StudioModule>(Object.entries(DESCRIPTORS) as Array<[StudioModuleKey, StudioModuleInfo]>);

export function registerStudioModule(module: StudioModule): void {
  registry.set(module.key, module);
}

export function getStudioModule(key: StudioModuleKey): StudioModuleInfo | StudioModule {
  const found = registry.get(key);
  if (!found) throw new Error(`unknown studio module: ${key}`);
  return found;
}

export function listStudioModules(): StudioModuleInfo[] {
  return STUDIO_MODULE_KEYS.map((key) => registry.get(key) as StudioModuleInfo);
}
