import { useEffect } from 'react';

const EDGE_ZONE = 84;
const MAX_SPEED = 18;
const MIN_SPEED = 3;

/**
 * Edge-triggered auto-scroll for `.desktop__main` while dragging a song row.
 * Scrolls up/down smoothly when the cursor approaches the top or bottom edge.
 */
export function useDragAutoScroll(active) {
  useEffect(() => {
    if (!active) return;
    const scrollEl = document.querySelector('.desktop__main');
    if (!scrollEl) return;

    let pointerY = null;
    let rafId = null;

    const tick = () => {
      if (pointerY !== null) {
        const rect = scrollEl.getBoundingClientRect();
        const distTop = pointerY - rect.top;
        const distBottom = rect.bottom - pointerY;
        if (distTop < EDGE_ZONE) {
          const ratio = Math.min(1, Math.max(0, (EDGE_ZONE - distTop) / EDGE_ZONE));
          scrollEl.scrollTop -= Math.max(MIN_SPEED, ratio * MAX_SPEED);
        } else if (distBottom < EDGE_ZONE) {
          const ratio = Math.min(1, Math.max(0, (EDGE_ZONE - distBottom) / EDGE_ZONE));
          scrollEl.scrollTop += Math.max(MIN_SPEED, ratio * MAX_SPEED);
        }
      }
      rafId = requestAnimationFrame(tick);
    };

    const onDragOver = (e) => {
      pointerY = e.clientY;
    };
    const stop = () => {
      pointerY = null;
    };

    window.addEventListener('dragover', onDragOver);
    window.addEventListener('drop', stop);
    window.addEventListener('dragend', stop);
    rafId = requestAnimationFrame(tick);

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('drop', stop);
      window.removeEventListener('dragend', stop);
    };
  }, [active]);
}
