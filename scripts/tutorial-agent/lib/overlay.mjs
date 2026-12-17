// Injected into the recorded page: a visible cursor that presses on click, a click ripple and a highlight ring that fades in. Also hides the
// Next.js dev badge. Plain browser code - it must not reference anything outside the function.

export function installOverlay() {
  const mount = () => {
    if (document.getElementById('tut-cursor')) return;
    const style = document.createElement('style');
    style.textContent = `
      nextjs-portal { display: none !important; }
      #tut-cursor { position: fixed; left: 0; top: 0; z-index: 2147483647; pointer-events: none; width: 26px; height: 26px; filter: drop-shadow(0 2px 3px rgba(0,0,0,.45)); }
      #tut-cursor svg { transform-origin: 5px 2px; transition: transform .12s ease-out; }
      #tut-cursor.tut-press svg { transform: scale(.82); }
      .tut-ripple { position: fixed; z-index: 2147483646; pointer-events: none; width: 18px; height: 18px; margin: -9px 0 0 -9px; border-radius: 50%; border: 3px solid #22d3ee; background: rgba(34,211,238,.35); animation: tut-ripple .6s ease-out forwards; }
      @keyframes tut-ripple { to { transform: scale(3.4); opacity: 0; } }
      #tut-ring { position: fixed; z-index: 2147483645; pointer-events: none; border: 3px solid #8b5cf6; border-radius: 12px; box-shadow: 0 0 0 5px rgba(139,92,246,.25); opacity: 0; transform: scale(1.04); transition: opacity .3s, transform .3s ease-out; }
      #tut-ring.tut-on { opacity: 1; transform: scale(1); }`;
    document.documentElement.appendChild(style);
    const cursor = document.createElement('div');
    cursor.id = 'tut-cursor';
    cursor.innerHTML = '<svg viewBox="0 0 24 24" width="26" height="26"><path d="M5 2l14 11h-8l-3.5 8z" fill="#fff" stroke="#0f172a" stroke-width="1.5" stroke-linejoin="round"/></svg>';
    cursor.style.transform = 'translate(-100px,-100px)';
    const ring = document.createElement('div');
    ring.id = 'tut-ring';
    document.documentElement.append(ring, cursor);
    addEventListener('mousemove', (e) => { cursor.style.transform = `translate(${e.clientX - 5}px, ${e.clientY - 2}px)`; }, true);
    // The cursor "presses" (shrinks) while the button is down, like a real click.
    addEventListener('mouseup', () => cursor.classList.remove('tut-press'), true);
    addEventListener('mousedown', (e) => {
      cursor.classList.add('tut-press');
      const dot = document.createElement('div');
      dot.className = 'tut-ripple';
      dot.style.left = `${e.clientX}px`;
      dot.style.top = `${e.clientY}px`;
      document.documentElement.appendChild(dot);
      setTimeout(() => dot.remove(), 700);
    }, true);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();
}

export function showRing(box) {
  const ring = document.getElementById('tut-ring');
  if (!ring) return;
  if (!box) { ring.classList.remove('tut-on'); return; }
  Object.assign(ring.style, { left: `${box.x - 6}px`, top: `${box.y - 6}px`, width: `${box.width + 12}px`, height: `${box.height + 12}px` });
  ring.classList.add('tut-on');
}
