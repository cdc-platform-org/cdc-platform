// State of the Pre-Flight clean-up editor (ContourEditor.tsx) for one generated file set: the contour model, the
// selection, the edit history (delete / undo / redo / reset), the Select / Pan mode and the outer-cut lock, plus the
// edited geometry, statistics and file frame the preview and the downloads show. All of it runs in the browser and
// costs no credits; the edited files themselves are written by services/cncEditedFiles.ts. Pure logic: utils/cncContours.ts.
import { useCallback, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import {
  buildContourModel, contoursInBox, editDelete, editedExtents, editedGeometry, editedStats, editRedo, editReset, editUndo,
  EMPTY_EDITS, expandDeletion, pickContour, type Box, type ContourModel, type EditState,
} from '../../../utils/cncContours';
import type { CncFiles, CncGeometry, CncStats } from '../../../services/cncDxfService';

export type EditorMode = 'select' | 'pan';

/** lockedNote: the last click hit the locked outer cut, so the status line says why nothing was selected. */
interface Session { model: ContourModel | null; edits: EditState; selected: ReadonlySet<string>; lockedNote: boolean }
const NONE: ReadonlySet<string> = new Set();

export function useContourEditor(files: CncFiles | null) {
  const model = useMemo(() => (files ? buildContourModel(files.geometry) : null), [files]);
  // Edits belong to one drawing: state made on another model reads as empty, so new files never flash old deletions.
  const fresh = (): Session => ({ model, edits: EMPTY_EDITS, selected: NONE, lockedNote: false });
  const [stored, setStored] = useState<Session>(fresh);
  const session: Session = stored.model === model ? stored : fresh();
  const update = useCallback((fn: (s: Session) => Session) => {
    setStored((s) => fn(s.model === model ? s : { model, edits: EMPTY_EDITS, selected: NONE, lockedNote: false }));
  }, [model]);

  // Phones and tablets start in Pan mode: in Select mode a finger on the preview selects instead of scrolling the page.
  // The editor only renders once files exist (in the browser), so reading matchMedia here cannot break hydration.
  const [mode, setMode] = useState<EditorMode>(() => (typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches ? 'pan' : 'select'));
  const [lockBorder, setLockBorderState] = useState(true);
  /** Space held: a drag pans the view even in Select mode (as in design tools). */
  const panKey = useRef(false);

  const { edits, selected, lockedNote } = session;
  const deleted = edits.deleted;
  const geometry: CncGeometry | null = useMemo(() => (model && files ? { ...files.geometry, ...editedGeometry(model, deleted) } : null), [model, files, deleted]);
  const stats: CncStats | null = useMemo(() => (model && files ? editedStats(model, deleted, files.stats) : null), [model, files, deleted]);
  const extents = useMemo(() => (model ? editedExtents(model, deleted) : null), [model, deleted]);
  /** What Delete would remove (the selection plus the holes or insides that go with it), drawn highlighted. */
  const pending = useMemo(() => (model ? expandDeletion(model, selected) : NONE), [model, selected]);
  const pendingPath = useMemo(() => (model ? model.contours.filter((c) => pending.has(c.id)).map((c) => c.d).join('') : ''), [model, pending]);

  const click = useCallback((x: number, y: number, toleranceMm: number, additive: boolean) => {
    if (!model) return;
    const hit = pickContour(model, x, y, { toleranceMm, lockBorder, skip: deleted });
    update((s) => {
      if (!hit.id) return additive ? { ...s, lockedNote: hit.lockedHit } : { ...s, selected: NONE, lockedNote: hit.lockedHit };
      const next = new Set(additive ? s.selected : []);
      if (additive && next.has(hit.id)) next.delete(hit.id); else next.add(hit.id);
      return { ...s, selected: next, lockedNote: false };
    });
  }, [model, lockBorder, deleted, update]);

  const boxSelect = useCallback((box: Box, additive: boolean) => {
    if (!model) return;
    const ids = contoursInBox(model, box, lockBorder, deleted);
    update((s) => ({ ...s, selected: new Set([...(additive ? s.selected : []), ...ids]), lockedNote: false }));
  }, [model, lockBorder, deleted, update]);

  const deleteSelected = useCallback(() => {
    if (!model) return;
    update((s) => (s.selected.size ? { ...s, edits: editDelete(s.edits, expandDeletion(model, s.selected)), selected: NONE } : s));
  }, [model, update]);
  const undo = useCallback(() => update((s) => ({ ...s, edits: editUndo(s.edits), selected: NONE })), [update]);
  const redo = useCallback(() => update((s) => ({ ...s, edits: editRedo(s.edits), selected: NONE })), [update]);
  const reset = useCallback(() => update((s) => ({ ...s, edits: editReset(s.edits), selected: NONE })), [update]);
  const clearSelection = useCallback(() => update((s) => (s.selected.size ? { ...s, selected: NONE } : s)), [update]);

  const setLockBorder = useCallback((on: boolean) => {
    setLockBorderState(on);
    // Locking again drops the outer cut from the selection, so Delete can never take it by surprise.
    update((s) => ({
      ...s,
      lockedNote: false,
      selected: on && model ? new Set([...s.selected].filter((id) => !model.byId.get(id)?.border)) : s.selected,
    }));
  }, [model, update]);

  /** Keyboard of the preview frame (PreFlightPanel binds it on the element around the viewport and toolbar). */
  const onKeyDown = useCallback((e: KeyboardEvent<HTMLElement>) => {
    const target = e.target as HTMLElement;
    if (target.closest('input, textarea, select, [contenteditable="true"]')) return;
    if (e.key === ' ') {
      panKey.current = true;
      // On a toolbar button Space presses the button; on the preview it must not scroll the page.
      if (!(target instanceof HTMLButtonElement)) e.preventDefault();
      return;
    }
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    if (mod && key === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
    if (mod && key === 'y') { e.preventDefault(); redo(); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && selected.size) { e.preventDefault(); deleteSelected(); return; }
    if (e.key === 'Escape') clearSelection();
  }, [selected, undo, redo, deleteSelected, clearSelection]);
  const onKeyUp = useCallback((e: KeyboardEvent<HTMLElement>) => { if (e.key === ' ') panKey.current = false; }, []);
  const onBlur = useCallback(() => { panKey.current = false; }, []);

  return {
    enabled: model !== null,
    model,
    mode,
    setMode,
    lockBorder,
    setLockBorder,
    lockedNote,
    selected,
    pendingPath,
    deleted,
    removedCount: deleted.size,
    /** Every contour deleted: nothing left to cut, so the downloads wait. */
    empty: model !== null && model.contours.length > 0 && deleted.size >= model.contours.length,
    geometry,
    stats,
    extents,
    canUndo: edits.past.length > 0,
    canRedo: edits.future.length > 0,
    panKey,
    click,
    boxSelect,
    deleteSelected,
    undo,
    redo,
    reset,
    clearSelection,
    onKeyDown,
    onKeyUp,
    onBlur,
  };
}

export type ContourEditorState = ReturnType<typeof useContourEditor>;
