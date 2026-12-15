/**
 * The grouped admin menu: section folding, plus (SUPER_ADMIN) "edit menu" mode, right-click delete and the Trash.
 * Rows are in AdminNavItems.tsx, dialogs in MenuOverlays.tsx, storage in useSidebarConfig.ts.
 */
import { MouseEvent, useCallback, useEffect, useState } from 'react';
import { ChevronDown, Lock, Pencil, Trash2 } from 'lucide-react';
import { NAV_ITEMS, NavItem, SECTION_ORDER } from '../adminNav';
import AdminNavItems from '../AdminNavItems';
import { adminDict } from '../../../data/adminDict';
import type { AdminSidebarBadgeCounts } from '../../../services/adminPanelService';
import { isProtectedPage, isProtectedSection, isRemoved, sectionKey, SectionName } from './menuKeys';
import { changeRemoved, setMenuEditing, useSidebarConfig } from './useSidebarConfig';
import { ConfirmRemoveDialog, ContextMenu, TrashDialog, TrashEntry } from './MenuOverlays';

interface Props {
  // Entries this admin's tier may see, already narrowed by the search box.
  items: NavItem[];
  searching: boolean;
  currentHref?: string;
  lang: 'ka' | 'en';
  canEdit: boolean;
  badgeCounts: AdminSidebarBadgeCounts | null;
  onNavigate: () => void;
}

type Target = { key: string; name: string; detail: string; locked: boolean };

export default function AdminSidebarNav({ items, searching, currentHref, lang, canEdit, badgeCounts, onNavigate }: Props) {
  const t = adminDict[lang];
  const text = t.menuEditor;
  const config = useSidebarConfig();
  const editing = canEdit && config.editing;

  // Sections fold open / closed (remembered in this browser). The section with the current page is always open, and
  // searching or editing opens them all, so nothing can hide a page the admin is looking for.
  const activeSection = NAV_ITEMS.find((i) => i.href === currentHref)?.section;
  const [openSections, setOpenSections] = useState<string[]>(['overview', 'aia']);
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('cdc-admin-nav-open') ?? 'null');
      if (Array.isArray(saved)) setOpenSections(saved.filter((x): x is string => typeof x === 'string'));
    } catch { /* a broken saved value only means the default folding */ }
  }, []);
  const toggleSection = (section: string) => {
    const next = openSections.includes(section) ? openSections.filter((x) => x !== section) : [...openSections, section];
    setOpenSections(next);
    try { localStorage.setItem('cdc-admin-nav-open', JSON.stringify(next)); } catch { /* private mode: not remembered */ }
  };

  const [menu, setMenu] = useState<(Target & { x: number; y: number }) | null>(null);
  const [confirm, setConfirm] = useState<Target | null>(null);
  const [trashOpen, setTrashOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const closeMenu = useCallback(() => setMenu(null), []);
  const closeConfirm = useCallback(() => setConfirm(null), []);
  const closeTrash = useCallback(() => setTrashOpen(false), []);

  const save = (change: (current: string[]) => string[]) => {
    setFailed(false);
    changeRemoved(change).catch(() => setFailed(true));
  };

  const pageTarget = (item: NavItem): Target => ({
    key: item.href,
    name: t.nav[item.labelKey],
    detail: text.removePageHint,
    locked: isProtectedPage(item.href),
  });
  const sectionTarget = (section: SectionName): Target => ({
    key: sectionKey(section),
    name: t.navSections[section],
    detail: text.removeSectionHint,
    locked: isProtectedSection(section),
  });
  const openMenu = (e: MouseEvent, target: Target) => {
    if (!canEdit) return; // everyone else keeps the browser's own menu
    e.preventDefault();
    setMenu({ ...target, x: e.clientX, y: e.clientY });
  };

  const groups = SECTION_ORDER.map((section) => ({
    section,
    items: items.filter((item) => item.section === section && !isRemoved(item, config.removed)),
  })).filter((group) => group.items.length > 0);

  const trashEntries: TrashEntry[] = config.removed.map((key) => {
    const item = NAV_ITEMS.find((i) => i.href === key);
    if (item) {
      const sectionGone = config.removed.includes(sectionKey(item.section));
      return { key, name: t.nav[item.labelKey], detail: sectionGone ? `${key} — ${text.sectionAlsoRemoved}` : key };
    }
    const section = SECTION_ORDER.find((s) => sectionKey(s) === key);
    if (!section) return { key, name: key, detail: key };
    const pages = NAV_ITEMS.filter((i) => i.section === section).map((i) => t.nav[i.labelKey]);
    return { key, name: t.navSections[section], detail: `${text.section}: ${pages.join(', ')}` };
  });

  const barButton = 'flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-700 bg-transparent px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-white';

  return (
    <nav className="flex-1 px-3 py-4 space-y-3">
      {canEdit && (
        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" aria-pressed={editing} onClick={() => setMenuEditing(!editing)} className={`${barButton} ${editing ? 'border-cyan-500 text-white' : ''}`}>
            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
            {editing ? text.done : text.edit}
          </button>
          {(editing || config.removed.length > 0) && (
            <button type="button" onClick={() => setTrashOpen(true)} className={barButton}>
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              {text.trash} ({config.removed.length})
            </button>
          )}
        </div>
      )}
      {failed && <p role="alert" className="m-0 px-1 text-xs text-red-400">{text.saveFailed}</p>}
      {groups.length === 0 && <p className="px-3 text-xs text-slate-500">{t.common.noResults}</p>}
      {groups.map(({ section, items: sectionItems }) => {
        const expanded = searching || editing || section === activeSection || openSections.includes(section);
        const forced = searching || editing || section === activeSection;
        const target = sectionTarget(section);
        return (
          <div key={section}>
            <div className="mb-1.5 flex items-center gap-1" onContextMenu={(e) => openMenu(e, target)}>
              <button
                type="button"
                onClick={() => !forced && toggleSection(section)}
                aria-expanded={expanded}
                aria-disabled={forced}
                className="flex min-w-0 flex-1 items-center justify-between rounded-md border-none bg-transparent px-3 text-left text-[10px] font-bold uppercase tracking-widest text-slate-500 cursor-pointer hover:text-slate-300 aria-disabled:cursor-default"
              >
                <span>{t.navSections[section]}</span>
                <ChevronDown className={`h-3 w-3 transition-transform ${expanded ? '' : '-rotate-90'}`} aria-hidden="true" />
              </button>
              {editing && (target.locked
                ? <span title={text.protected} className="shrink-0 p-1.5 text-slate-600"><Lock className="h-3.5 w-3.5" aria-label={text.protected} /></span>
                : (
                  <button type="button" onClick={() => setConfirm(target)} title={text.delete} aria-label={`${text.delete}: ${target.name}`} className="shrink-0 cursor-pointer rounded-lg border-none bg-transparent p-1.5 text-red-400 hover:bg-slate-800">
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                ))}
            </div>
            {expanded && (
              <AdminNavItems
                items={sectionItems}
                currentHref={currentHref}
                labels={t.nav}
                badgeCounts={badgeCounts}
                searching={searching}
                onNavigate={onNavigate}
                editing={editing}
                text={text}
                onRemove={(item) => setConfirm(pageTarget(item))}
                onContextMenu={(e, item) => openMenu(e, pageTarget(item))}
              />
            )}
          </div>
        );
      })}

      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          label={menu.locked ? text.protected : text.delete}
          disabled={menu.locked}
          onDelete={() => { setConfirm(menu); setMenu(null); }}
          onClose={closeMenu}
        />
      )}
      {confirm && (
        <ConfirmRemoveDialog
          text={text}
          name={confirm.name}
          detail={confirm.detail}
          onConfirm={() => {
            const key = confirm.key;
            setConfirm(null);
            save((current) => [...current.filter((k) => k !== key), key]);
          }}
          onClose={closeConfirm}
        />
      )}
      {trashOpen && (
        <TrashDialog text={text} entries={trashEntries} onRestore={(key) => save((current) => current.filter((k) => k !== key))} onClose={closeTrash} />
      )}
    </nav>
  );
}
