/**
 * Reads Excel for the web's own UI: the Name Box (selected cell address) and the formula bar.
 * The grid itself is drawn by Excel and is not readable DOM, which is why checks go through
 * these two boxes. Selectors are GUESSED from Excel web's accessible names and historic ids
 * (not verified against a signed-in editor yet) — every reader tries several, in order.
 */
import type { Target } from '../lessons/types';
import { resolveTarget } from '../engine/resolver';

export const NAME_BOX: Target = {
  strategies: [
    { kind: 'ariaLabel', value: { en: 'Name Box', ka: 'სახელის ველი' } },
    { kind: 'css', value: '#m_excelWebRenderer_ewaCtl_NameBox' },
    { kind: 'css', value: 'input[id*="NameBox"]' },
  ],
};

export const FORMULA_BAR: Target = {
  strategies: [
    { kind: 'css', value: '#formulaBarTextDivId_textElement' },
    { kind: 'css', value: '[id^="formulaBarTextDivId"][contenteditable]' },
    { kind: 'ariaLabel', value: { en: 'formula bar', ka: 'ფორმულების ზოლი' } },
    { kind: 'css', value: '[role="textbox"][aria-label*="ormula"]' },
  ],
};

function textOf(el: HTMLElement): string {
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) return el.value;
  return (el.innerText ?? el.textContent ?? '').replace(/\u00a0/g, ' ');
}

export function readNameBox(root: ParentNode = document, isVisible?: (el: Element) => boolean): string | null {
  const r = resolveTarget(NAME_BOX, { root, isVisible });
  return r ? textOf(r.el).trim() || null : null;
}

export function readFormulaBar(root: ParentNode = document, isVisible?: (el: Element) => boolean): string | null {
  const r = resolveTarget(FORMULA_BAR, { root, isVisible });
  return r ? textOf(r.el) : null;
}

/** Toggle state of a ribbon button (Bold etc.): aria-pressed / aria-checked. */
export function readPressed(target: Target, root: ParentNode = document, isVisible?: (el: Element) => boolean): boolean | null {
  const r = resolveTarget(target, { root, isVisible });
  if (!r) return null;
  const v = r.el.getAttribute('aria-pressed') ?? r.el.getAttribute('aria-checked');
  return v === null ? null : v === 'true';
}

/** A visible error: an Excel error code in the formula bar result, or an alert dialog's text. */
export function readVisibleError(root: ParentNode = document): string | null {
  const alert = root.querySelector('[role="alertdialog"], [role="alert"]');
  const alertText = alert?.textContent?.trim();
  if (alertText) return alertText.slice(0, 200);
  const bar = readFormulaBar(root);
  const code = bar?.match(/#(DIV\/0!|NAME\?|VALUE!|REF!|N\/A|NUM!|NULL!|SPILL!)/);
  return code ? code[0] : null;
}
