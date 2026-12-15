// On-screen micro-LEGO QR: draws the same SVG node tree that the SVG / PNG export serialises (qrExportUtils.buildMicroLegoQr).
import { createElement, type ReactNode } from 'react';
import type { SvgNode } from './qrExportUtils';

// SVG attributes are kebab-case in markup, camelCase in React.
const camel = (k: string) => k.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());

function toReact(node: SvgNode, key?: number): ReactNode {
  const props: Record<string, unknown> = { key };
  for (const [k, v] of Object.entries(node.attrs)) props[camel(k)] = v;
  const kids = node.children?.map((ch, i) => (typeof ch === 'string' ? ch : toReact(ch, i)));
  return createElement(node.tag, props, ...(kids ?? []));
}

export default function MicroLegoQrRenderer({ root, label }: { root: SvgNode; label: string }) {
  const { width: _w, height: _h, ...rest } = root.attrs;
  void _w; void _h;
  return createElement('svg', { ...Object.fromEntries(Object.entries(rest).map(([k, v]) => [camel(k), v])), role: 'img', 'aria-label': label, className: 'block h-full w-full' }, ...(root.children?.map((c, i) => (typeof c === 'string' ? c : toReact(c, i))) ?? []));
}
