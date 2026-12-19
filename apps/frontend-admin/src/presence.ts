// Presenza di una finestra con uscita animata: alla chiusura resta montata per
// exitMs ('closing', animazione di uscita), poi si smonta ('closed'). Riaprirla
// durante l'uscita la riporta subito 'open' e annulla lo smontaggio.
// Logica pura (timer iniettabili), usata da ModalShell.

export type Presence = 'open' | 'closing' | 'closed';

type TimerId = unknown;

export interface PresenceOptions {
  exitMs: number;
  onChange(state: Presence): void;
  /** Stato iniziale: true = già aperta (montata con open=true). */
  initial?: boolean;
  setTimer?: (fn: () => void, ms: number) => TimerId;
  clearTimer?: (id: TimerId) => void;
}

export function createPresence({
  exitMs,
  onChange,
  initial = false,
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
}: PresenceOptions) {
  let state: Presence = initial ? 'open' : 'closed';
  let timer: TimerId | null = null;

  const cancel = () => {
    if (timer !== null) clearTimer(timer);
    timer = null;
  };
  const set = (next: Presence) => {
    if (next === state) return;
    state = next;
    onChange(next);
  };

  return {
    setOpen(open: boolean): void {
      if (open) {
        cancel();
        set('open');
        return;
      }
      if (state !== 'open') return;
      set('closing');
      timer = setTimer(() => {
        timer = null;
        set('closed');
      }, exitMs);
    },
    dispose(): void {
      cancel();
    },
    get state(): Presence {
      return state;
    },
  };
}
