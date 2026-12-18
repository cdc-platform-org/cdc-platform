// Keeps browser auto-translation (Google Translate, Chrome/Edge "Translate this page") and DOM-rewriting
// extensions from crashing React with `NotFoundError: Failed to execute 'insertBefore' on 'Node'`.
//
// Why it crashes: a translator swaps the text nodes React rendered for its own <font> wrappers, and some
// extensions move nodes around. React still holds the original nodes, so its next removeChild/insertBefore
// names a node that is no longer a child of the parent React remembers; the browser throws and the whole
// page unmounts (facebook/react#11538).
//
// The first line of defence lives in pages/_document.tsx: translate="no", class="notranslate" and
// <meta name="google" content="notranslate">, because the site has its own language switcher. This patch is
// the fallback for translators and extensions that ignore those hints. It changes the two methods only in the
// exact case that would otherwise throw; every other call goes straight to the browser's own method.
// Installed once from pages/_app.tsx. Test: node --test src/utils/__tests__/patchDomForTranslate.test.ts

export type RecoverLogger = (method: 'removeChild' | 'insertBefore', node: Node, parent: Node) => void;

// Marks our wrappers so a second call (Fast Refresh re-running _app, a second import) does not wrap twice.
const PATCHED = Symbol.for('cdc.patchDomForTranslate');

const devWarn: RecoverLogger = (method, node, parent) => {
  if (process.env.NODE_ENV !== 'production') {
    console.warn(`[patchDomForTranslate] ${method}: the node was moved by a browser translator or extension; recovered instead of throwing NotFoundError.`, node, parent);
  }
};

/**
 * Wraps `removeChild` and `insertBefore` on `proto` (the DOM's Node.prototype by default).
 * Returns true when it patched now, false when there is no DOM (server render) or it was already patched.
 */
export function patchDomForTranslate(
  proto: Node | undefined = typeof Node === 'function' ? Node.prototype : undefined,
  onRecover: RecoverLogger = devWarn,
): boolean {
  if (!proto || (proto.removeChild as unknown as Record<symbol, unknown>)[PATCHED]) return false;

  const originalRemoveChild = proto.removeChild;
  const originalInsertBefore = proto.insertBefore;
  // A value that is not a node falls through to the original method, so it still throws its usual TypeError.
  const isNode = (value: unknown): value is Node =>
    typeof value === 'object' && value !== null && Object.prototype.isPrototypeOf.call(proto, value);

  function removeChild<T extends Node>(this: Node, child: T): T {
    if (isNode(child) && child.parentNode !== this) {
      onRecover('removeChild', child, this);
      // Still somewhere inside this parent (e.g. wrapped in a translator's <font>): remove it from where it
      // really is, which is what React asked for. Detached or moved elsewhere: nothing of ours is left to remove.
      const realParent = child.parentNode;
      if (realParent && this.contains(realParent)) return originalRemoveChild.call(realParent, child) as T;
      return child;
    }
    return originalRemoveChild.call(this, child) as T;
  }

  function insertBefore<T extends Node>(this: Node, newNode: T, referenceNode: Node | null): T {
    if (isNode(referenceNode) && referenceNode.parentNode !== this) {
      onRecover('insertBefore', referenceNode, this);
      // Insert before the child of this parent that now holds the reference node (the translator's wrapper),
      // so the new node lands where React meant it to; if the reference left this parent entirely, append.
      let anchor: Node | null = referenceNode;
      while (anchor && anchor.parentNode !== this) anchor = anchor.parentNode;
      return originalInsertBefore.call(this, newNode, anchor) as T;
    }
    return originalInsertBefore.call(this, newNode, referenceNode) as T;
  }

  Object.defineProperty(removeChild, PATCHED, { value: true });
  Object.defineProperty(insertBefore, PATCHED, { value: true });
  proto.removeChild = removeChild;
  proto.insertBefore = insertBefore;
  return true;
}
