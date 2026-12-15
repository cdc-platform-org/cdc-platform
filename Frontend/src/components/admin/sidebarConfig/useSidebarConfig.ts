/**
 * One in-memory store for the removed menu entries, shared by every AdminLayout instance (each admin page mounts its
 * own). localStorage holds a copy so a removed entry never flashes back while the server is being asked.
 * Also remembers "edit menu" mode across page switches.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { getSidebarConfig, saveSidebarConfig } from '../../../services/adminSidebarService';

const CACHE_KEY = 'cdc-admin-sidebar-removed';
const NONE: string[] = [];

let removed: string[] | null = null; // null until the cache has been read
let editing = false;
let version = 0; // bumped by every local change, so an older server answer cannot undo it
let pending = 0;
let queue: Promise<unknown> = Promise.resolve(); // saves go out one at a time, in click order
const listeners = new Set<() => void>();

function readCache(): string[] {
  try {
    const saved = JSON.parse(localStorage.getItem(CACHE_KEY) ?? '[]');
    return Array.isArray(saved) ? saved.filter((x): x is string => typeof x === 'string') : NONE;
  } catch {
    return NONE; // blocked or broken storage only means one flash before the server answers
  }
}

const emit = () => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
const snapshot = () => (removed ??= readCache());

function publish(next: string[]) {
  removed = next;
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(next));
  } catch { /* private mode: no cache */ }
  emit();
}

async function refresh() {
  const asked = version;
  const fromServer = await getSidebarConfig();
  if (asked === version && pending === 0) publish(fromServer);
}

// Applies the change at once and saves it; on failure the menu goes back to what it was and the promise rejects.
export function changeRemoved(change: (current: string[]) => string[]): Promise<void> {
  const before = snapshot();
  const next = change(before);
  const mine = ++version;
  pending += 1;
  publish(next);
  const run = queue.then(() => saveSidebarConfig(next));
  queue = run.catch(() => {});
  return run.then(
    () => { pending -= 1; },
    (error) => {
      pending -= 1;
      if (mine === version) {
        publish(before);
        refresh().catch(() => {});
      }
      throw error;
    },
  );
}

export function setMenuEditing(value: boolean) {
  editing = value;
  emit();
}

export function useSidebarConfig() {
  const current = useSyncExternalStore(subscribe, snapshot, () => NONE);
  const isEditing = useSyncExternalStore(subscribe, () => editing, () => false);
  useEffect(() => {
    refresh().catch(() => {}); // offline or not allowed: the cached menu stays
  }, []);
  return { removed: current, editing: isEditing };
}
