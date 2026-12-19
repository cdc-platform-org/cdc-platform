// Unit test for utils/patchDomForTranslate.ts (stops browser translators from crashing React).
// Run: node --test src/utils/__tests__/patchDomForTranslate.test.ts (Node >= 22.18 strips TS types).
// Node has no DOM, so each test builds a tiny fake one whose removeChild/insertBefore throw NotFoundError
// exactly where the browser does: when the node passed in is not a child of the parent it is called on.
import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error TS5097: Node's built-in type stripping needs the explicit .ts extension.
import { patchDomForTranslate } from '../patchDomForTranslate.ts';

type Method = 'removeChild' | 'insertBefore';

// A fresh class per test, so patching one test's prototype never leaks into the next.
function makeFakeDom() {
  class FakeNode {
    parentNode: FakeNode | null = null;
    childNodes: FakeNode[] = [];
    name: string;
    // A plain field, not a `public name` constructor parameter: Node's type stripping rejects that syntax.
    constructor(name: string) {
      this.name = name;
    }

    removeChild(child: FakeNode): FakeNode {
      const i = this.childNodes.indexOf(child);
      if (i < 0) throw new DOMException(`Failed to execute 'removeChild' on 'Node'`, 'NotFoundError');
      this.childNodes.splice(i, 1);
      child.parentNode = null;
      return child;
    }

    insertBefore(node: FakeNode, ref: FakeNode | null): FakeNode {
      if (ref !== null && ref.parentNode !== this) throw new DOMException(`Failed to execute 'insertBefore' on 'Node'`, 'NotFoundError');
      if (node.parentNode) node.parentNode.removeChild(node);
      const i = ref === null ? this.childNodes.length : this.childNodes.indexOf(ref);
      this.childNodes.splice(i, 0, node);
      node.parentNode = this;
      return node;
    }

    appendChild(node: FakeNode): FakeNode {
      return this.insertBefore(node, null);
    }

    contains(other: FakeNode | null): boolean {
      for (let n = other; n; n = n.parentNode) if (n === this) return true;
      return false;
    }
  }
  const el = (name: string, ...children: FakeNode[]) => {
    const node = new FakeNode(name);
    children.forEach((c) => node.appendChild(c));
    return node;
  };
  // What Google Translate does to a text node: puts a <font> in its place and detaches the original.
  const translate = (text: FakeNode) => {
    const parent = text.parentNode!;
    const font = el('font', el('translated'));
    parent.insertBefore(font, text);
    parent.removeChild(text);
    return font;
  };
  const names = (node: FakeNode) => node.childNodes.map((c) => c.name);
  return { FakeNode, el, translate, names };
}

function patch(proto: object) {
  const recovered: Method[] = [];
  const patched = patchDomForTranslate(proto as unknown as Node, (method: Method) => { recovered.push(method); });
  return { patched, recovered };
}

test('without the patch, a translated text node makes insertBefore and removeChild throw NotFoundError (the crash)', () => {
  const { el, translate } = makeFakeDom();
  const text = el('text');
  const parent = el('p', text);
  translate(text);
  assert.throws(() => parent.insertBefore(el('b'), text), { name: 'NotFoundError' });
  assert.throws(() => parent.removeChild(text), { name: 'NotFoundError' });
});

test('normal removeChild and insertBefore behave exactly as before and are not reported', () => {
  const { FakeNode, el, names } = makeFakeDom();
  const { patched, recovered } = patch(FakeNode.prototype);
  assert.equal(patched, true);

  const a = el('a');
  const c = el('c');
  const parent = el('p', a, c);
  const b = el('b');
  assert.equal(parent.insertBefore(b, c), b);
  assert.deepEqual(names(parent), ['a', 'b', 'c']);
  assert.equal(parent.insertBefore(el('d'), null).name, 'd');
  assert.deepEqual(names(parent), ['a', 'b', 'c', 'd']);
  assert.equal(parent.removeChild(a), a);
  assert.equal(a.parentNode, null);
  assert.deepEqual(names(parent), ['b', 'c', 'd']);
  assert.deepEqual(recovered, []);
});

test('insertBefore a reference the translator detached: no throw, the new node is appended', () => {
  const { FakeNode, el, translate, names } = makeFakeDom();
  const text = el('text');
  const parent = el('p', text, el('span'));
  translate(text);
  const { recovered } = patch(FakeNode.prototype);

  const b = el('b');
  assert.equal(parent.insertBefore(b, text), b);
  assert.equal(b.parentNode, parent);
  assert.deepEqual(names(parent), ['font', 'span', 'b']);
  assert.deepEqual(recovered, ['insertBefore']);
});

test('insertBefore a reference wrapped deeper inside this parent: lands before the wrapper, where React meant it', () => {
  const { FakeNode, el, names } = makeFakeDom();
  const text = el('text');
  const parent = el('p', el('a'), el('font', el('font', text)), el('c'));
  const { recovered } = patch(FakeNode.prototype);

  parent.insertBefore(el('b'), text);
  assert.deepEqual(names(parent), ['a', 'b', 'font', 'c']);
  assert.deepEqual(recovered, ['insertBefore']);
});

test('removeChild of a node the translator detached: no throw, returns the node, the parent is left alone', () => {
  const { FakeNode, el, translate, names } = makeFakeDom();
  const text = el('text');
  const parent = el('p', text, el('span'));
  translate(text);
  const { recovered } = patch(FakeNode.prototype);

  assert.equal(parent.removeChild(text), text);
  assert.deepEqual(names(parent), ['font', 'span']);
  assert.deepEqual(recovered, ['removeChild']);
});

test('removeChild of a node wrapped inside this parent removes it from its real parent', () => {
  const { FakeNode, el, names } = makeFakeDom();
  const text = el('text');
  const font = el('font', text);
  const parent = el('p', font);
  const { recovered } = patch(FakeNode.prototype);

  assert.equal(parent.removeChild(text), text);
  assert.equal(text.parentNode, null);
  assert.deepEqual(names(font), []);
  assert.deepEqual(recovered, ['removeChild']);
});

test('removeChild of a node that moved under a different parent does not touch that other parent', () => {
  const { FakeNode, el, names } = makeFakeDom();
  const moved = el('moved');
  const elsewhere = el('elsewhere', moved);
  const parent = el('p', el('a'));
  patch(FakeNode.prototype);

  assert.equal(parent.removeChild(moved), moved);
  assert.equal(moved.parentNode, elsewhere);
  assert.deepEqual(names(elsewhere), ['moved']);
  assert.deepEqual(names(parent), ['a']);
});

test('a value that is not a node still reaches the original method (no error is swallowed)', () => {
  const { FakeNode, el } = makeFakeDom();
  const { recovered } = patch(FakeNode.prototype);
  const parent = el('p');
  const notANode = { parentNode: null, name: 'x', childNodes: [] } as unknown as InstanceType<typeof FakeNode>;
  // The fake's own method rejects it (indexOf < 0), just as the browser would reject a non-Node.
  assert.throws(() => parent.removeChild(notANode), { name: 'NotFoundError' });
  assert.deepEqual(recovered, []);
});

test('patching twice wraps only once; no DOM (server render) is a no-op', () => {
  const { FakeNode } = makeFakeDom();
  assert.equal(patch(FakeNode.prototype).patched, true);
  const once = FakeNode.prototype.removeChild;
  assert.equal(patch(FakeNode.prototype).patched, false);
  assert.equal(FakeNode.prototype.removeChild, once);
  assert.equal(typeof (globalThis as { Node?: unknown }).Node, 'undefined');
  assert.equal(patchDomForTranslate(), false);
});
