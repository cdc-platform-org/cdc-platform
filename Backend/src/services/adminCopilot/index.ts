/**
 * Admin copilot "Iako" (SUPER_ADMIN only) - chat with read tools, preview-then-confirm write tools, audit log.
 * HTTP layer: routes/admin/adminCopilot.ts (mounted at /api/admin/copilot).
 */
export * from './planner';
export * from './executor';
export { CopilotError } from './types';
export type { Preview, PreviewChange } from './types';
