import { useLayoutEffect, type RefObject } from 'react';

/**
 * Barra fissa in fondo (wizard, Salva impostazioni): la sua altezza reale (anche su
 * più righe, schermi stretti) va in --bottom-bar-h, così gli avvisi nell'angolo
 * salgono sopra di lei e non coprono i bottoni (motion.css).
 */
export function useBottomBarOffset(ref: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const root = document.documentElement;
    const set = () => root.style.setProperty('--bottom-bar-h', `${Math.ceil(el.offsetHeight)}px`);
    set();
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(set);
    ro?.observe(el);
    return () => {
      ro?.disconnect();
      root.style.removeProperty('--bottom-bar-h');
    };
  }, [ref]);
}
