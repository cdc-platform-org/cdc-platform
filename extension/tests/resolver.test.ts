// Selector resolver: strategy order, en/ka aria-labels, Office's "Label (shortcut)" suffix,
// role+text with implicit roles, bad CSS never throws, hidden elements are skipped.
import { resolveTarget } from '../src/engine/resolver';
import type { Target } from '../src/lessons/types';

const visible = (el: Element) => !el.hasAttribute('data-hidden');

beforeEach(() => {
  document.body.innerHTML = `
    <div role="tablist"><div role="tab" id="t1">Home</div><div role="tab">Insert</div></div>
    <button id="sum1" data-unique-id="AutoSum" aria-label="AutoSum (Alt+=)">Σ</button>
    <button id="bold" aria-label="მუქი">B</button>
    <button id="hidden" aria-label="Fill Color" data-hidden>x</button>
    <button id="fill2" aria-label="Fill Color">x</button>
    <button id="plain">Create blank workbook</button>
    <div role="menuitem" id="asc"> Sort  Ascending </div>`;
});

const ids = (t: Target) => resolveTarget(t, { isVisible: visible })?.el.id ?? null;

describe('resolveTarget', () => {
  it('matches automation ids (data-unique-id / id)', () => {
    expect(ids({ strategies: [{ kind: 'automationId', value: 'AutoSum' }] })).toBe('sum1');
    expect(ids({ strategies: [{ kind: 'automationId', value: 'plain' }] })).toBe('plain');
  });

  it('matches aria-label in ka and with an Office shortcut suffix', () => {
    expect(ids({ strategies: [{ kind: 'ariaLabel', value: { en: 'Bold', ka: 'მუქი' } }] })).toBe('bold');
    expect(ids({ strategies: [{ kind: 'ariaLabel', value: { en: 'autosum' } }] })).toBe('sum1');
  });

  it('skips hidden matches', () => {
    expect(ids({ strategies: [{ kind: 'ariaLabel', value: { en: 'Fill Color' } }] })).toBe('fill2');
  });

  it('role + text, including implicit button role and collapsed whitespace', () => {
    expect(ids({ strategies: [{ kind: 'roleText', role: 'tab', text: { en: 'Home' } }] })).toBe('t1');
    expect(ids({ strategies: [{ kind: 'roleText', role: 'button', text: { en: 'Create blank workbook' } }] })).toBe('plain');
    expect(ids({ strategies: [{ kind: 'roleText', role: 'menuitem', text: { en: 'Sort Ascending' } }] })).toBe('asc');
  });

  it('tries strategies in order and falls through', () => {
    const t: Target = {
      strategies: [
        { kind: 'automationId', value: 'Missing' },
        { kind: 'css', value: '[[[bad selector' },
        { kind: 'ariaLabel', value: { en: 'Fill Color' } },
      ],
    };
    expect(resolveTarget(t, { isVisible: visible })).toEqual({ el: document.getElementById('fill2'), strategyIndex: 2 });
  });

  it('returns null when nothing matches', () => {
    expect(ids({ strategies: [{ kind: 'ariaLabel', value: { en: 'Nope' } }] })).toBeNull();
  });
});
