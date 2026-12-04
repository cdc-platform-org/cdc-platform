// Usage rules for every AI tool: what it accepts, its limits and what will
// NOT work. Each rule mirrors something the code actually enforces (multer
// file filters / size limits, Zod max lengths, rate limits, provider
// behaviour) — when a limit changes in the Backend, update the matching line
// in every locale file here.
//
// Adding a tool (e.g. the Personal Assistant Mentor): add an entry under its
// Digital Tool key (Backend config/digitalTools.ts) to `tools` in all 9 locale
// files, then render <ToolUsageRules toolKey="<key>" /> on its page and
// <ToolUsageRules toolKey="<key>" variant="compact" /> next to its input.
// The trial cap line is added automatically from /api/digital-tools/catalog.

export interface ToolUsageRuleSet {
  /** Inputs the tool takes: file types, sizes, lengths, languages. */
  accepts: string[];
  /** Quotas, rate limits, prices that shape usage. */
  limits: string[];
  /** Things users try that will not work, and why. */
  wontWork: string[];
}

export interface ToolRulesUi {
  title: string;
  accepts: string;
  limits: string;
  wontWork: string;
  /** Compact variant toggle. */
  showRules: string;
  hideRules: string;
  watchVideo: string;
  closeVideo: string;
  /** e.g. "Free trial: 7 days, up to 3 books" — amount is already formatted. */
  trialLine: (days: number, amount: string) => string;
}

export interface ToolRulesLocale {
  ui: ToolRulesUi;
  /** Keyed by Digital Tool key; other features may add their own keys. */
  tools: Record<string, ToolUsageRuleSet>;
}
