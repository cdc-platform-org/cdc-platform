/**
 * The entries of one sidebar section: a main page with related pages gets a fold (sub-menu) under it.
 * The data (who is whose child) is in adminNav.ts. In "edit menu" mode each row also gets a delete button.
 */
import { MouseEvent, useState } from 'react';
import Link from 'next/link';
import { ChevronDown, Lock, Trash2 } from 'lucide-react';
import { BADGE_COLOR_CLASS, NavItem } from './adminNav';
import type { adminDict } from '../../data/adminDict';
import type { AdminSidebarBadgeCounts } from '../../services/adminPanelService';
import { isProtectedPage } from './sidebarConfig/menuKeys';
import type { MenuText } from './sidebarConfig/MenuOverlays';

interface Props {
  items: NavItem[];
  currentHref?: string;
  labels: Record<keyof typeof adminDict.en.nav, string>;
  badgeCounts: AdminSidebarBadgeCounts | null;
  searching: boolean;
  onNavigate: () => void;
  editing: boolean;
  text: MenuText;
  onRemove: (item: NavItem) => void;
  onContextMenu: (event: MouseEvent, item: NavItem) => void;
}

export default function AdminNavItems({ items, currentHref, labels, badgeCounts, searching, onNavigate, editing, text, onRemove, onContextMenu }: Props) {
  const [opened, setOpened] = useState<string[]>([]);
  const hrefs = new Set(items.map((i) => i.href));
  const roots = items.filter((i) => !i.parent || !hrefs.has(i.parent));

  const link = (item: NavItem) => {
    const Icon = item.icon;
    const badge = item.badgeKey ? badgeCounts?.[item.badgeKey] : undefined;
    return (
      <Link
        href={item.href}
        scroll={false}
        onClick={onNavigate}
        className={`flex min-w-0 flex-1 items-center gap-3 px-3 py-2 rounded-xl text-sm font-medium no-underline transition-colors ${
          currentHref === item.href
            ? 'bg-gradient-to-r from-cyan-500/20 to-purple-600/20 text-white border border-cyan-500/30 shadow-[0_0_16px_rgba(34,211,238,0.15)]'
            : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
        }`}
      >
        <Icon className="w-4 h-4 shrink-0" />
        <span className="flex-1 min-w-0">{labels[item.labelKey]}</span>
        {!!badge && <Badge count={badge} item={item} />}
      </Link>
    );
  };

  const removeControl = (item: NavItem) => {
    if (!editing) return null;
    if (isProtectedPage(item.href)) {
      return <span title={text.protected} className="shrink-0 self-center p-1.5 text-slate-600"><Lock className="h-3.5 w-3.5" aria-label={text.protected} /></span>;
    }
    return (
      <button
        type="button"
        onClick={() => onRemove(item)}
        title={text.delete}
        aria-label={`${text.delete}: ${labels[item.labelKey]}`}
        className="shrink-0 cursor-pointer self-center rounded-lg border-none bg-transparent p-1.5 text-red-400 hover:bg-slate-800"
      >
        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    );
  };
  const row = (item: NavItem) => (
    <div key={item.href} className="flex" onContextMenu={(e) => onContextMenu(e, item)}>
      {link(item)}
      {removeControl(item)}
    </div>
  );

  return (
    <div className="space-y-0.5">
      {roots.map((root) => {
        const children = items.filter((i) => i.parent === root.href);
        if (children.length === 0) return row(root);
        // Open when the admin is inside it or is searching, so a fold never hides the page being looked for.
        const forced = searching || editing || currentHref === root.href || children.some((c) => c.href === currentHref);
        const open = forced || opened.includes(root.href);
        // A closed fold still shows that something inside needs attention.
        const waiting = open ? [] : children.filter((c) => c.badgeKey && badgeCounts?.[c.badgeKey]);
        return (
          <div key={root.href}>
            <div className="flex items-center gap-1" onContextMenu={(e) => onContextMenu(e, root)}>
              {link(root)}
              {removeControl(root)}
              {waiting.length > 0 && <Badge count={waiting.reduce((sum, c) => sum + (badgeCounts?.[c.badgeKey!] ?? 0), 0)} item={waiting[0]} />}
              <button
                type="button"
                disabled={forced}
                aria-expanded={open}
                aria-label={`${labels[root.labelKey]} +${children.length}`}
                onClick={() => setOpened((o) => (o.includes(root.href) ? o.filter((h) => h !== root.href) : [...o, root.href]))}
                className="shrink-0 rounded-lg border-none bg-transparent p-1.5 text-slate-500 enabled:cursor-pointer enabled:hover:bg-slate-800/60 enabled:hover:text-white"
              >
                <ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? '' : '-rotate-90'}`} aria-hidden="true" />
              </button>
            </div>
            {open && (
              <div className="ml-5 border-l border-slate-800 pl-1">
                {children.map(row)}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function Badge({ count, item }: { count: number; item: NavItem }) {
  return (
    <span className={`shrink-0 inline-flex items-center justify-center min-w-[1.25rem] h-5 px-1.5 rounded-full text-[10px] font-black ${BADGE_COLOR_CLASS[item.badgeColor ?? 'red']}`}>
      {count > 9 ? '9+' : count}
    </span>
  );
}
