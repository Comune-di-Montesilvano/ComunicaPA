import { flushSync } from 'react-dom';

/** Dipendenze dal browser, iniettabili per i test (ambiente node, niente DOM). */
export interface TransitionEnv {
  startViewTransition?: (cb: () => void) => { finished?: Promise<unknown> } | void;
  prefersReducedMotion: boolean;
  flushSync: (fn: () => void) => void;
}

type Named = { style: { viewTransitionName: string } };

/** Transizione "stesso oggetto che si espande": `el` di partenza, `target` d'arrivo. */
export interface SharedElement {
  el: Named | null;
  name: string;
  /** Elemento d'arrivo, cercato dopo l'update: riceve il nome solo per la durata della transizione. */
  target?: () => Named | null;
}

export function browserTransitionEnv(): TransitionEnv {
  if (typeof document === 'undefined' || typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return { prefersReducedMotion: true, flushSync: (fn) => fn() };
  }
  return {
    startViewTransition: typeof document.startViewTransition === 'function'
      ? (cb) => document.startViewTransition(cb) as { finished: Promise<unknown> }
      : undefined,
    prefersReducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    flushSync: (fn) => flushSync(fn),
  };
}

/**
 * Esegue `update` dentro una View Transition quando il browser la supporta e
 * l'utente non ha chiesto movimento ridotto; altrimenti subito. `shared` dà il
 * nome di transizione all'elemento di partenza solo per lo snapshot "prima":
 * lo toglie dentro il callback, così il nome non è mai duplicato nello stato
 * "dopo" (che aborterebbe la transizione).
 */
export function withViewTransition(
  update: () => void,
  shared?: SharedElement,
  env: TransitionEnv = browserTransitionEnv(),
): void {
  if (!env.startViewTransition || env.prefersReducedMotion) {
    update();
    return;
  }
  const el = shared?.el ?? null;
  let done = false;
  const run = (): void => {
    if (done) return;
    done = true;
    if (el) el.style.viewTransitionName = '';
    env.flushSync(update);
    // Nome solo per lo snapshot "dopo": mai permanente, così Indietro/tab non lo catturano
    target = shared?.target?.() ?? null;
    if (target && shared) target.style.viewTransitionName = shared.name;
  };
  let target: Named | null = null;
  const clearTarget = (): void => { if (target) target.style.viewTransitionName = ''; };
  if (el && shared) el.style.viewTransitionName = shared.name;
  try {
    const t = env.startViewTransition(run);
    const finished = t ? t.finished : undefined;
    if (finished) finished.then(clearTarget, clearTarget);
    else clearTarget();
  } catch {
    clearTarget();
    if (el) el.style.viewTransitionName = '';
    if (!done) {
      done = true;
      update();
    }
  }
}
