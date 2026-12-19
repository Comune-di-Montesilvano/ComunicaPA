import { useEffect } from 'react';
import { rubberBand } from './rubber-band';

const RELEASE_MS = 480;
const WHEEL_IDLE_MS = 140;
/** Uno scatto di rotella (~100-120) vale meno di un trascinamento touch della stessa lunghezza. */
const WHEEL_SCALE = 0.5;

/**
 * Rimbalzo elastico oltre il bordo di un contenitore scrollabile (rotella e touch).
 * Lo spostamento va nella variabile CSS `--rb` del contenitore (classi `rb-active`
 * mentre si tira, `rb-release` durante il ritorno a molla): lo stile è in motion.css.
 * Il rimbalzo nativo va spento (`overscroll-behavior: none`) per un effetto uguale ovunque.
 * Con prefers-reduced-motion non fa nulla.
 */
export function useRubberBand(el: HTMLElement | null): void {
  useEffect(() => {
    if (!el || typeof window.matchMedia !== 'function') return;
    const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let raw = 0;
    let wheelTimer: ReturnType<typeof setTimeout> | undefined;
    let releaseTimer: ReturnType<typeof setTimeout> | undefined;
    let touchY: number | null = null;

    const atTop = () => el.scrollTop <= 0;
    const atBottom = () => el.scrollTop + el.clientHeight >= el.scrollHeight - 1;
    const apply = () => {
      clearTimeout(releaseTimer);
      el.classList.remove('rb-release');
      el.classList.add('rb-active');
      el.style.setProperty('--rb', `${rubberBand(raw, el.clientHeight).toFixed(1)}px`);
    };
    const release = () => {
      if (raw === 0) return;
      raw = 0;
      el.classList.remove('rb-active');
      el.classList.add('rb-release');
      el.style.setProperty('--rb', '0px');
      releaseTimer = setTimeout(() => el.classList.remove('rb-release'), RELEASE_MS);
    };

    // Contenitore che non scorre (contenuto più corto): la rotella deve restare alla pagina
    const scrollable = () => el.scrollHeight > el.clientHeight + 1;

    const onWheel = (e: WheelEvent) => {
      if (reduced() || e.ctrlKey || !scrollable()) return;
      const pullingTop = e.deltaY < 0 && atTop();
      const pullingBottom = e.deltaY > 0 && atBottom();
      if (!pullingTop && !pullingBottom) {
        if (raw !== 0) release();
        return;
      }
      raw -= e.deltaY * WHEEL_SCALE;
      apply();
      clearTimeout(wheelTimer);
      wheelTimer = setTimeout(release, WHEEL_IDLE_MS);
    };
    const onTouchStart = (e: TouchEvent) => {
      touchY = e.touches[0]?.clientY ?? null;
    };
    const onTouchMove = (e: TouchEvent) => {
      if (reduced() || touchY === null || !scrollable()) return;
      const y = e.touches[0]?.clientY;
      if (y === undefined) return;
      const dy = y - touchY;
      if ((dy > 0 && atTop()) || (dy < 0 && atBottom())) {
        raw = dy;
        apply();
      } else {
        // lo scroll normale riparte da qui
        touchY = y;
        if (raw !== 0) release();
      }
    };
    const onTouchEnd = () => {
      touchY = null;
      release();
    };

    el.addEventListener('wheel', onWheel, { passive: true });
    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: true });
    el.addEventListener('touchend', onTouchEnd);
    el.addEventListener('touchcancel', onTouchEnd);
    return () => {
      clearTimeout(wheelTimer);
      clearTimeout(releaseTimer);
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchEnd);
      el.classList.remove('rb-active', 'rb-release');
      el.style.removeProperty('--rb');
    };
  }, [el]);
}
