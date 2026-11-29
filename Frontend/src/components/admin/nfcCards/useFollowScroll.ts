// Keeps the live preview in view while the long editor form scrolls. CSS `position: sticky` cannot be used here: the app
// shell (pages/_app.tsx) has overflow-x hidden, which turns it into the sticky container and the element never sticks.
// On wide screens the aside is moved with a transform, clamped so it never leaves the form's own height.
import { RefObject, useEffect } from 'react';

const WIDE = '(min-width: 1024px)';
const TOP_GAP = 16;

export function useFollowScroll(container: RefObject<HTMLElement>, aside: RefObject<HTMLElement>): void {
  useEffect(() => {
    const box = container.current;
    const el = aside.current;
    if (!box || !el) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      if (!window.matchMedia(WIDE).matches) {
        el.style.transform = '';
        return;
      }
      const room = box.offsetHeight - el.offsetHeight;
      const shift = Math.min(Math.max(TOP_GAP - box.getBoundingClientRect().top, 0), Math.max(room, 0));
      el.style.transform = `translateY(${Math.round(shift)}px)`;
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(update); };
    update();
    // capture: true also catches scrolling of an inner container, not only the window
    window.addEventListener('scroll', schedule, true);
    window.addEventListener('resize', schedule);
    return () => {
      window.removeEventListener('scroll', schedule, true);
      window.removeEventListener('resize', schedule);
      if (frame) cancelAnimationFrame(frame);
      el.style.transform = '';
    };
  }, [container, aside]);
}
