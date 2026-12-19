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
 * Il rimbalzo nativo è spento solo su html/body (motion.css): un contenitore interno NON
 * deve avere `overscroll-behavior: none/contain`, altrimenti la rotella sopra di esso non
 * passa più alla pagina (pagina bloccata se il contenitore è corto o già al bordo).
 * Contenitore interno: rimbalza solo quando anche la pagina è al bordo in quella direzione.
 * Con prefers-reduced-motion non fa nulla.
 */
export function useRubberBand(el: HTMLElement | null, opts: { page?: boolean } = {}): void {
  const page = opts.page === true;
  useEffect(() => {
    if (!el || typeof window.matchMedia !== 'function') return;
    const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let raw = 0;
    let wheelTimer: ReturnType<typeof setTimeout> | undefined;
    let releaseTimer: ReturnType<typeof setTimeout> | undefined;
    let touchY: number | null = null;
    // Pagina: bersaglio del tocco, controllato (pageBlocked) solo quando si tira al bordo
    let touchTarget: EventTarget | null = null;
    let touchBlocked: boolean | null = null;

    // Modalità pagina: scorre il documento, `el` è solo il contenitore da traslare
    const scroller = (): HTMLElement => (page ? (document.scrollingElement as HTMLElement | null) ?? document.documentElement : el);
    const viewH = () => scroller().clientHeight;
    const atTop = () => scroller().scrollTop <= 0;
    const atBottom = () => scroller().scrollTop + viewH() >= scroller().scrollHeight - 1;
    // Pagina: se la rotella è su un contenitore interno scorrevole o c'è una finestra, un menu
    // a tendina aperto (Azioni del dettaglio, SearchableSelect), il rimbalzo di pagina non interviene (traslerebbe il contenuto
    // sotto un elemento posizionato rispetto alla pagina).
    const pageBlocked = (target: EventTarget | null): boolean => {
      if (document.querySelector('.mshell, .modal.show, .cd-menu-list, .ss-menu')) return true;
      for (let n = target instanceof Element ? target : null; n && n !== document.body; n = n.parentElement) {
        const oy = getComputedStyle(n).overflowY;
        if ((oy === 'auto' || oy === 'scroll') && n.scrollHeight > n.clientHeight + 1) return true;
      }
      return false;
    };
    const apply = () => {
      clearTimeout(releaseTimer);
      el.classList.remove('rb-release');
      el.classList.add('rb-active');
      el.style.setProperty('--rb', `${rubberBand(raw, viewH()).toFixed(1)}px`);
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
    const scrollable = () => page || el.scrollHeight > el.clientHeight + 1;
    // Contenitore interno al bordo: se la pagina può ancora scorrere in quella direzione,
    // lo scorrimento passa alla pagina e il contenitore non rimbalza.
    const pageCanScroll = (down: boolean): boolean => {
      if (page) return false;
      const se = (document.scrollingElement as HTMLElement | null) ?? document.documentElement;
      return down ? se.scrollTop + se.clientHeight < se.scrollHeight - 1 : se.scrollTop > 0;
    };

    const onWheel = (e: WheelEvent) => {
      if (reduced() || e.ctrlKey || !scrollable()) return;
      const pullingTop = e.deltaY < 0 && atTop();
      const pullingBottom = e.deltaY > 0 && atBottom();
      if (!pullingTop && !pullingBottom) {
        if (raw !== 0) release();
        return;
      }
      // Solo al bordo: risalire gli antenati con getComputedStyle a ogni scatto costa
      if (page && pageBlocked(e.target)) return;
      if (pageCanScroll(pullingBottom)) {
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
      touchTarget = e.target;
      touchBlocked = null;
    };
    const onTouchMove = (e: TouchEvent) => {
      if (reduced() || touchY === null || !scrollable()) return;
      const y = e.touches[0]?.clientY;
      if (y === undefined) return;
      const dy = y - touchY;
      if ((dy > 0 && atTop()) || (dy < 0 && atBottom())) {
        if (page) {
          touchBlocked ??= pageBlocked(touchTarget);
          if (touchBlocked) return;
        } else if (pageCanScroll(dy < 0)) {
          touchY = y;
          if (raw !== 0) release();
          return;
        }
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
      touchTarget = null;
      release();
    };

    const ev: HTMLElement | Window = page ? window : el;
    ev.addEventListener('wheel', onWheel as EventListener, { passive: true });
    ev.addEventListener('touchstart', onTouchStart as EventListener, { passive: true });
    ev.addEventListener('touchmove', onTouchMove as EventListener, { passive: true });
    ev.addEventListener('touchend', onTouchEnd);
    ev.addEventListener('touchcancel', onTouchEnd);
    return () => {
      clearTimeout(wheelTimer);
      clearTimeout(releaseTimer);
      ev.removeEventListener('wheel', onWheel as EventListener);
      ev.removeEventListener('touchstart', onTouchStart as EventListener);
      ev.removeEventListener('touchmove', onTouchMove as EventListener);
      ev.removeEventListener('touchend', onTouchEnd);
      ev.removeEventListener('touchcancel', onTouchEnd);
      el.classList.remove('rb-active', 'rb-release');
      el.style.removeProperty('--rb');
    };
  }, [el, page]);
}
