/**
 * ECOSYSTEM_TOOLS: the registry of CDC ecosystem tools that the universal access system manages
 * (prisma UserToolAccess + ToolAccessConfig, logic in services/toolAccess/). Adding a tool here makes it appear in
 * the admin "Ecosystem tool access" section and lets <ToolAccessGate toolKey="..."> start its auto-trial.
 * Every key must also be a Digital Tool key (config/digitalTools.ts): the access decision itself stays in
 * services/marketplace/digitalToolAccessService.ts, where this system is one more source (ECOSYSTEM).
 * Prices, credits and the capped AiToolTrial live elsewhere (config/aiToolSubscriptions.ts, aiCredits/, aiToolTrials.ts).
 */
import { isDigitalToolKey } from './digitalTools';

export interface EcosystemToolDefinition {
  key: string;
  /** Product name; it is a brand name, so it is not translated. */
  name: string;
  /** Where the tool lives on the main site, and its own domain if it has one. */
  path: string;
  standaloneHost: string | null;
  /** Used until an admin saves a ToolAccessConfig row for the tool. */
  defaults: { autoTrialEnabled: boolean; defaultTrialDays: number; trialCredits: number };
}

export const ECOSYSTEM_TOOLS: readonly EcosystemToolDefinition[] = [
  {
    key: 'cnc-dxf',
    name: 'Photo to CNC DXF',
    path: '/dashboard/tools/cnc-dxf',
    standaloneHost: 'dxf.cdc.org.ge',
    // 10 credits = ten DXF files or two AI portraits (worst-case provider cost ~10 tetri per trial).
    defaults: { autoTrialEnabled: true, defaultTrialDays: 7, trialCredits: 10 },
  },
];

/** Bounds for any trial or manual grant length an admin can type. */
export const TOOL_ACCESS_LIMITS = { minDays: 1, maxDays: 3650, maxTrialDays: 90, maxTestCredits: 10_000, maxTrialCredits: 500 } as const;

const KEYS = new Set(ECOSYSTEM_TOOLS.map((tool) => tool.key));

export function isEcosystemToolKey(key: string): boolean {
  return KEYS.has(key);
}

export function ecosystemTool(key: string): EcosystemToolDefinition | null {
  return ECOSYSTEM_TOOLS.find((tool) => tool.key === key) ?? null;
}

// A registry entry that is not a Digital Tool could never be enforced by the tool's own routes: fail at start-up.
for (const tool of ECOSYSTEM_TOOLS) {
  if (!isDigitalToolKey(tool.key)) throw new Error(`Ecosystem tool ${tool.key} is not a Digital Tool key (config/digitalTools.ts).`);
}
