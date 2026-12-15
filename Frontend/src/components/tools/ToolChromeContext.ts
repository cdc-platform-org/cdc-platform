// Tells a tool page whether it is drawn inside a standalone app shell (e.g. Photo to CNC DXF on dxf.cdc.org.ge,
// src/components/standalone/DxfAppShell.tsx). There the shell owns the header, footer, page title and credit
// balance, so ToolShell drops the CDC SiteHeader/SiteFooter/back button and the tool skips its own copies.
import { createContext, useContext } from 'react';

export const ToolChromeContext = createContext<{ standalone: boolean }>({ standalone: false });

export function useStandaloneChrome(): boolean {
  return useContext(ToolChromeContext).standalone;
}
