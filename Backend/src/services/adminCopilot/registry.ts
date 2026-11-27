/**
 * Admin copilot - the tool registry.
 * Exports: allTools, toolByName, toolCatalogText.
 */
import { readTools } from './readTools';
import { courseWriteTools } from './courseTools';
import { agentWriteTools } from './agentTools';
import { CopilotTool } from './types';

export const allTools: CopilotTool[] = [...readTools, ...courseWriteTools, ...agentWriteTools];

const byName = new Map(allTools.map((t) => [t.name, t]));
export const toolByName = (name: string): CopilotTool | undefined => byName.get(name);

export function toolCatalogText(): string {
  return allTools.map((t) => `- ${t.name} [${t.kind === 'read' ? 'READ: runs now' : 'WRITE: prepares a preview, admin must confirm'}]: ${t.description}\n  args: ${t.argsHint}`).join('\n');
}
