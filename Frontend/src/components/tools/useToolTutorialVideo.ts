// The "how to use" video of an ecosystem tool: the link the admin sets in "Tool trials" (Backend
// tool_access_configs.tutorialVideoUrl, GET /api/tool-access/tools) wins; without it the older Tool Catalog CMS
// instruction video (ToolUsageRules) is used. Returns null when neither is a playable https link.
// Used by Photo to CNC DXF: studio empty preview, header button (DxfAppShell) and landing (DxfLanding).
import { useEffect, useState } from 'react';
import { getEcosystemToolsCached } from '../../services/toolAccessService';
import { playableInstructionVideo, useInstructionVideo } from './ToolUsageRules';

export function useToolTutorialVideo(toolKey: string): string | null {
  const cms = useInstructionVideo(toolKey);
  const [admin, setAdmin] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    getEcosystemToolsCached()
      .then((tools) => { if (active) setAdmin(playableInstructionVideo(tools.find((t) => t.key === toolKey)?.tutorialVideoUrl ?? undefined)); })
      .catch(() => undefined);
    return () => { active = false; };
  }, [toolKey]);
  return admin ?? cms;
}
