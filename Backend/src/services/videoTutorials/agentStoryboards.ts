// The click scripts the tutorial recorder job can play: one per scripts/tutorial-agent/tools/<slug>.json, which ships inside the
// recorder image (workers/tutorial-recorder). The backend cannot read those files, so this list mirrors them; a test in
// scripts/tutorial-agent/test/agent.test.mjs fails when the two drift apart. Adding a walkthrough = add the JSON + a line here.
export interface AgentStoryboard { slug: string; name: string; toolSlug?: string }

export const AGENT_STORYBOARDS: readonly AgentStoryboard[] = [
  { slug: 'aia', name: 'How to use AIA' },
  { slug: 'qr-generator', name: 'LEGO QR Generator', toolSlug: 'qr-generator' },
];

export const isAgentStoryboard = (slug: unknown): slug is string => typeof slug === 'string' && AGENT_STORYBOARDS.some((s) => s.slug === slug);
