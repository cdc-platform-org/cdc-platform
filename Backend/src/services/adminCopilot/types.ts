/**
 * Admin copilot "Iako" - shared types and helpers.
 * Exports: CopilotError, Preview, PreviewChange, ToolContext, ReadTool, WriteTool, CopilotTool,
 * truncate, change, tbilisiDayStart.
 *
 * Read tools run immediately. Write tools never run inside the chat loop: they only PREPARE an action
 * (a preview computed by the server from validated args); the admin must confirm it, and only then
 * does apply() run (see executor.ts), followed by an audit log entry.
 */
import { z } from 'zod';

export class CopilotError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
    this.name = 'CopilotError';
  }
}

export interface PreviewChange {
  field: string;
  from: string;
  to: string;
}

export interface Preview {
  summary: string;
  target: { type: string; id: string; label: string };
  changes: PreviewChange[];
  // Shown to the admin as a caution (e.g. "costs AI money", "visible to customers").
  warnings?: string[];
}

export interface ToolContext {
  adminId: string;
}

interface BaseTool {
  name: string;
  description: string;
  // Compact JSON hint of the arguments for the model's tool catalog.
  argsHint: string;
  schema: z.ZodTypeAny;
}

export interface ReadTool extends BaseTool {
  kind: 'read';
  run(args: never, ctx: ToolContext): Promise<unknown>;
}

export interface WriteTool extends BaseTool {
  kind: 'write';
  // Validates against the live data and returns the (normalised) args to store plus the preview. Must not write.
  prepare(args: never, ctx: ToolContext): Promise<{ args: unknown; preview: Preview }>;
  // Performs the change. Called only after confirmation, with the stored args.
  apply(args: never, ctx: ToolContext): Promise<unknown>;
}

export type CopilotTool = ReadTool | WriteTool;

export function truncate(value: unknown, max = 400): string {
  const s = typeof value === 'string' ? value : JSON.stringify(value ?? '');
  return s.length > max ? `${s.slice(0, max)}...` : s;
}

export function change(field: string, from: unknown, to: unknown): PreviewChange {
  return { field, from: truncate(from ?? ''), to: truncate(to ?? '') };
}

// Start of the given calendar day (YYYY-MM-DD) in Georgia (UTC+4, no DST), as a UTC Date.
export function tbilisiDayStart(day?: string, now = new Date()): Date {
  const base = day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? new Date(`${day}T00:00:00Z`) : new Date(now.getTime() + 4 * 3_600_000);
  const d = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate()));
  return new Date(d.getTime() - 4 * 3_600_000);
}
