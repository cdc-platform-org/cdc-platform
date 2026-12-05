/**
 * Office Tutor settings (single DB row "default"): admin on/off switch, daily free limit per learner,
 * which model writes Georgian answers, and the platform-wide daily cap of main-model answers.
 * The chat is open only when the env gate (config/officeTutor.ts) AND `enabled` are both on.
 */
import { prisma } from '../../lib/prisma';
import { isOfficeTutorEnvEnabled } from '../../config/officeTutor';

export interface OfficeTutorSettingsView {
  enabled: boolean;
  dailyFreeLimit: number;
  kaModel: 'main' | 'mini';
  mainDailyCap: number;
  updatedByEmail: string | null;
  updatedAt: string | null;
}

const DEFAULTS: OfficeTutorSettingsView = { enabled: false, dailyFreeLimit: 20, kaModel: 'main', mainDailyCap: 200, updatedByEmail: null, updatedAt: null };

export async function getOfficeTutorSettings(): Promise<OfficeTutorSettingsView> {
  const row = await prisma.officeTutorSettings.findUnique({ where: { id: 'default' } });
  if (!row) return DEFAULTS;
  return {
    enabled: row.enabled,
    dailyFreeLimit: row.dailyFreeLimit,
    kaModel: row.kaModel === 'mini' ? 'mini' : 'main',
    mainDailyCap: row.mainDailyCap,
    updatedByEmail: row.updatedByEmail,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export type SettingsPatch = Partial<Pick<OfficeTutorSettingsView, 'enabled' | 'dailyFreeLimit' | 'kaModel' | 'mainDailyCap'>>;

export async function updateOfficeTutorSettings(patch: SettingsPatch, byEmail: string | null): Promise<OfficeTutorSettingsView> {
  await prisma.officeTutorSettings.upsert({
    where: { id: 'default' },
    create: { id: 'default', ...patch, updatedByEmail: byEmail },
    update: { ...patch, updatedByEmail: byEmail },
  });
  return getOfficeTutorSettings();
}

/** Both switches on? Returns the settings too so the caller does not read them twice. */
export async function chatGate(): Promise<{ open: boolean; envOn: boolean; settings: OfficeTutorSettingsView }> {
  const envOn = isOfficeTutorEnvEnabled();
  const settings = await getOfficeTutorSettings();
  return { open: envOn && settings.enabled, envOn, settings };
}
