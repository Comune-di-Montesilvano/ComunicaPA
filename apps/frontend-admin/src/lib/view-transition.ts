import { flushSync } from 'react-dom';

type Named = { style: { viewTransitionName: string } };
type ClassTarget = { classList: { add: (c: string) => void; remove: (c: string) => void } };

/** Dipendenze dal browser, iniettabili per i test (ambiente node, niente DOM). */
export interface TransitionEnv {
  startViewTransition?: (cb: () => void) => TransitionHandle | void;
  prefersReducedMotion: boolean;
  flushSync: (fn: () => void) => void;
  /** <html>: riceve `rootClass` per la durata della transizione. */
  root?: ClassTarget;
}

/** Le promesse di una ViewTransition che il chiamante osserva. */
export interface TransitionHandle {
  finished?: Promise<unknown>;
  ready?: Promise<unknown>;
  updateCallbackDone?: Promise<unknown>;
}

export interface TransitionOptions {
  /** "Stesso oggetto che si espande": elemento di partenza (nome solo nello snapshot "prima"). */
  el?: Named | null;
  /** Nome della transizione condivisa (`view-transition-name`). */
  name?: string;
  /** Elemento d'arrivo, cercato dopo l'update: riceve il nome solo per la durata della transizione. */
  target?: () => Named | null;
  /** Classe su <html> durante la transizione (es. direzione `vt-tab-forward`), per regole CSS dedicate. */
  rootClass?: string;
}

// Ultima transizione che ha messo ogni classe su ogni root: una transizione interrotta da una
// più recente con la stessa classe non deve togliergliela alla sua fine.
const rootClassOwner = new WeakMap<ClassTarget, Map<string, number>>();
let transitionSeq = 0;

export function browserTransitionEnv(): TransitionEnv {
  if (typeof document === 'undefined' || typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return { prefersReducedMotion: true, flushSync: (fn) => fn() };
  }
  return {
    startViewTransition: typeof document.startViewTransition === 'function'
      ? (cb) => document.startViewTransition(cb)
      : undefined,
    prefersReducedMotion: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    flushSync: (fn) => flushSync(fn),
    root: document.documentElement,
  };
}

/**
 * Esegue `update` dentro una View Transition quando il browser la supporta e
 * l'utente non ha chiesto movimento ridotto; altrimenti subito. I nomi di
 * transizione e la classe su <html> esistono solo per la durata della
 * transizione: nessun nome resta duplicato o permanente (che aborterebbe o
 * sporcherebbe le transizioni successive).
 */
export function withViewTransition(
  update: () => void,
  opts: TransitionOptions = {},
  env: TransitionEnv = browserTransitionEnv(),
): void {
  if (!env.startViewTransition || env.prefersReducedMotion) {
    update();
    return;
  }
  const { el = null, name, rootClass } = opts;
  let done = false;
  let target: Named | null = null;
  const seq = ++transitionSeq;
  const owners = env.root ? rootClassOwner.get(env.root) ?? new Map<string, number>() : null;
  if (env.root && owners) rootClassOwner.set(env.root, owners);
  const run = (): void => {
    if (done) return;
    done = true;
    if (el) el.style.viewTransitionName = '';
    env.flushSync(update);
    target = opts.target?.() ?? null;
    if (target && name) target.style.viewTransitionName = name;
  };
  const cleanup = (): void => {
    if (target) target.style.viewTransitionName = '';
    if (!rootClass || !owners || owners.get(rootClass) !== seq) return;
    owners.delete(rootClass);
    env.root?.classList.remove(rootClass);
  };
  if (el && name) el.style.viewTransitionName = name;
  // La transizione nuova sostituisce quella in corso: le classi di quella (es. vt-theme,
  // che toglie i nomi di transizione) non devono restare addosso a questa.
  if (env.root && owners) {
    for (const c of [...owners.keys()]) {
      if (c === rootClass) continue;
      owners.delete(c);
      env.root.classList.remove(c);
    }
  }
  if (rootClass && env.root && owners) {
    owners.set(rootClass, seq);
    env.root.classList.add(rootClass);
  }
  try {
    const t = env.startViewTransition(run);
    // Una transizione saltata (ne parte un'altra, es. Indietro e subito un clic sul menu)
    // rifiuta `ready` con AbortError: senza gestore diventa un errore di pagina non gestito.
    t?.ready?.catch(() => {});
    t?.updateCallbackDone?.catch(() => {});
    const finished = t ? t.finished : undefined;
    if (finished) finished.then(cleanup, cleanup);
    else cleanup();
  } catch {
    cleanup();
    if (el) el.style.viewTransitionName = '';
    if (!done) {
      done = true;
      update();
    }
  }
}
