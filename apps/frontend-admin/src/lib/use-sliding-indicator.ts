import { useLayoutEffect, useRef } from 'react';
import { indicatorStyle } from './sliding-indicator';

/**
 * Indicatore che scivola sotto la voce attiva di un gruppo (classe `slide-host` sul
 * contenitore, `<span ref={indicatorRef} className="slide-ind" aria-hidden="true" />`
 * come ultimo figlio). La voce attiva è il primo figlio che corrisponde ad
 * `activeSelector`; `activeKey` cambia quando cambia la voce. Prima posizione senza
 * transizione (attributo `data-placed` aggiunto dopo il primo frame). Stile in motion.css.
 */
export function useSlidingIndicator<T extends HTMLElement>(activeKey: unknown, activeSelector: string) {
  const hostRef = useRef<T>(null);
  const indicatorRef = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const host = hostRef.current;
    const ind = indicatorRef.current;
    if (!host || !ind) return;
    const place = () => {
      const el = host.querySelector<HTMLElement>(activeSelector);
      const box = el ? { left: el.offsetLeft, top: el.offsetTop, width: el.offsetWidth, height: el.offsetHeight } : null;
      Object.assign(ind.style, indicatorStyle(box));
    };
    place();
    const raf = requestAnimationFrame(() => { ind.dataset.placed = ''; });
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place);
    ro?.observe(host);
    return () => {
      cancelAnimationFrame(raf);
      ro?.disconnect();
    };
  }, [activeKey, activeSelector]);

  return { hostRef, indicatorRef };
}
