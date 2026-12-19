// Avvisi nell'angolo al posto di window.alert: store puro, usabile anche fuori da React
// (store di polling, job asincroni). La resa sta in components/ui/ToastHost.tsx.
export type ToastKind = 'error' | 'info' | 'success';

export interface Toast {
  id: number;
  kind: ToastKind;
  message: string;
  /** Info/successo che non si chiude da solo (es. avviso appena prima di un cambio vista). */
  sticky?: boolean;
}

export interface NotifyOptions {
  sticky?: boolean;
}

export const TOAST_AUTO_DISMISS_MS = 5000;
/** Errori: restano di più, ma non per sempre (chiusi prima anche al cambio vista). */
export const TOAST_ERROR_DISMISS_MS = 10_000;
export const TOAST_MAX_VISIBLE = 4;

type Timer = ReturnType<typeof setTimeout>;

export interface ToastStoreDeps {
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => Timer;
  clearTimer?: (h: Timer) => void;
}

export function createToastStore(deps: ToastStoreDeps = {}) {
  const now = deps.now ?? (() => Date.now());
  const setTimer = deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = deps.clearTimer ?? ((h) => clearTimeout(h));
  let list: Toast[] = [];
  let nextId = 1;
  const timers = new Map<number, Timer>();
  // Scadenza assoluta di chi scorre; residuo di chi è in pausa (puntatore/focus sopra)
  const deadlines = new Map<number, number>();
  const paused = new Map<number, number>();
  const listeners = new Set<(list: Toast[]) => void>();

  const emit = () => {
    for (const fn of [...listeners]) fn(list);
  };

  const clearFor = (id: number) => {
    const h = timers.get(id);
    if (h !== undefined) clearTimer(h);
    timers.delete(id);
    deadlines.delete(id);
  };

  const startTimer = (id: number, ms: number) => {
    deadlines.set(id, now() + ms);
    timers.set(id, setTimer(() => dismiss(id), ms));
  };

  const arm = (t: Toast) => {
    clearFor(t.id);
    // Gli sticky restano finché l'operatore non li chiude; gli errori si chiudono dopo
    // 10 s, o prima al cambio vista (dismissErrors)
    if (t.sticky) {
      paused.delete(t.id);
      return;
    }
    const full = t.kind === 'error' ? TOAST_ERROR_DISMISS_MS : TOAST_AUTO_DISMISS_MS;
    // In pausa (doppione con il puntatore sopra): il conto riparte pieno alla ripresa
    if (paused.has(t.id)) paused.set(t.id, full);
    else startTimer(t.id, full);
  };

  // Puntatore o focus sull'avviso: il conto si ferma e riprende dal residuo (WCAG 2.2.1)
  function pause(id: number): void {
    const deadline = deadlines.get(id);
    if (deadline === undefined || paused.has(id)) return;
    const left = Math.max(0, deadline - now());
    clearFor(id);
    paused.set(id, left);
  }

  function resume(id: number): void {
    const left = paused.get(id);
    if (left === undefined) return;
    paused.delete(id);
    if (list.some((t) => t.id === id)) startTimer(id, left);
  }

  function dismiss(id: number): void {
    if (!list.some((t) => t.id === id)) return;
    clearFor(id);
    paused.delete(id);
    list = list.filter((t) => t.id !== id);
    emit();
  }

  function push(kind: ToastKind, message: string, opts: NotifyOptions = {}): void {
    // Stesso tipo e stesso testo ancora visibile: niente doppione (info/successo ripartono
    // da 5 s; una nuova richiesta sticky rende persistente quello già visibile)
    const dup = list.find((t) => t.kind === kind && t.message === message);
    if (dup) {
      if (opts.sticky && !dup.sticky) {
        const upgraded = { ...dup, sticky: true };
        list = list.map((t) => (t.id === dup.id ? upgraded : t));
        arm(upgraded);
        emit();
        return;
      }
      arm(dup);
      return;
    }
    const toast: Toast = opts.sticky ? { id: nextId++, kind, message, sticky: true } : { id: nextId++, kind, message };
    if (list.length >= TOAST_MAX_VISIBLE) {
      const victim = list.find((t) => t.kind !== 'error') ?? (kind === 'error' ? list[0] : undefined);
      // Tutti errori e il nuovo non lo è: gli errori hanno la precedenza, il nuovo non si mostra
      if (!victim) return;
      clearFor(victim.id);
      paused.delete(victim.id);
      list = list.filter((t) => t.id !== victim.id);
    }
    list = [...list, toast];
    arm(toast);
    emit();
  }

  // Cambio vista voluto dall'operatore: gli errori appartengono alla vista dove sono
  // nati e non lo seguono altrove. Info/successo (anche sticky) restano.
  function dismissErrors(): void {
    const errors = list.filter((t) => t.kind === 'error');
    if (errors.length === 0) return;
    for (const t of errors) {
      clearFor(t.id);
      paused.delete(t.id);
    }
    list = list.filter((t) => t.kind !== 'error');
    emit();
  }

  // Il problema che l'errore segnalava è risolto (es. campo compilato): via subito.
  function dismissMessage(message: string): void {
    const t = list.find((x) => x.message === message);
    if (t) dismiss(t.id);
  }

  return {
    error: (message: string) => push('error', message),
    info: (message: string, opts?: NotifyOptions) => push('info', message, opts),
    success: (message: string, opts?: NotifyOptions) => push('success', message, opts),
    dismiss,
    dismissErrors,
    dismissMessage,
    pause,
    resume,
    subscribe(fn: (list: Toast[]) => void): () => void {
      listeners.add(fn);
      fn(list);
      return () => {
        listeners.delete(fn);
      };
    },
  };
}

export const notify = createToastStore();
