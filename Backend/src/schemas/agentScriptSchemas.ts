/**
 * The click-and-narration script an admin reviews on /admin/tutorials before the tutorial recorder job plays it (stage 1 of
 * "record with the agent"). The rules are the same as scripts/tutorial-agent/lib/storyboard.mjs validateSteps, which checks the
 * script again inside the recorder: 1-8 steps, 1-300 characters of narration, at most 10 actions, navigation only to a path on the
 * same site. Unknown fields are dropped. Used by routes/admin/adminTutorialRecorder.ts and services/videoTutorials/agentScripts.ts.
 */
import { z } from 'zod';
import { TUTORIAL_LANGUAGES } from '../services/videoTutorials/plan';

export const MAX_SCRIPT_STEPS = 8;
export const MAX_STEP_ACTIONS = 10;
export const MAX_NARRATION = 300;

/** Control characters would reach the recorder's terminal, and braces/backslashes are styling tags to the subtitle renderer. */
export const cleanNarration = (text: string) => text.replace(/[\p{Cc}{}\\]+/gu, ' ').replace(/\s+/g, ' ').trim();

// A same-site path: "/ka/aia", never "//host" or "/\host" (a script must not send the recording browser elsewhere).
const sitePath = z.string().max(300).regex(/^\/(?![/\\])[^\s\\]*$/, 'A "go to" address must be a path on this site, e.g. /ka/aia.');
const selector = z.string().trim().min(1, 'Each action needs an element (selector).').max(300).refine((s) => !/\p{Cc}/u.test(s), 'Invalid selector.');
const sideEffect = z.boolean().optional();

export const agentActionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('navigate'), url: sitePath }),
  z.object({ type: z.literal('click'), selector, sideEffect }),
  z.object({ type: z.literal('highlight'), selector, sideEffect }),
  z.object({ type: z.literal('hover'), selector, sideEffect }),
  z.object({ type: z.literal('fill'), selector, value: z.string().max(500), sideEffect }),
  z.object({ type: z.literal('wait'), ms: z.number().int().min(0).max(5000) }),
  z.object({ type: z.literal('signIn') }),
  z.object({
    type: z.literal('scroll'),
    selector: selector.optional(),
    by: z.number().int().min(-20000).max(20000).optional(),
    ms: z.number().int().min(300).max(5000).optional(),
  }).refine((a) => !!a.selector || a.by !== undefined, 'A scroll needs an element or a distance in pixels.'),
]);

export const agentStepSchema = z.object({
  narration: z.string().transform(cleanNarration).pipe(z.string().min(1, 'Every step needs narration text.').max(MAX_NARRATION, `Narration is at most ${MAX_NARRATION} characters per step.`)),
  actions: z.array(agentActionSchema).max(MAX_STEP_ACTIONS, `At most ${MAX_STEP_ACTIONS} actions per step.`),
});

export const agentStepsSchema = z.array(agentStepSchema).min(1, 'The script needs at least one step.').max(MAX_SCRIPT_STEPS, `At most ${MAX_SCRIPT_STEPS} steps.`);

const language = z.enum(TUTORIAL_LANGUAGES);
const storyboard = z.string().min(1).max(60);

export const saveAgentScriptBody = z.object({ storyboard, language, steps: agentStepsSchema });
export const prepareAgentScriptBody = z.object({ storyboard, language, mode: z.enum(['default', 'manual']) });

export type AgentAction = z.infer<typeof agentActionSchema>;
export type AgentStep = z.infer<typeof agentStepSchema>;
