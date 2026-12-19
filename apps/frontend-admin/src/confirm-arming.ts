/**
 * Conferma a due clic con pausa: il 1° clic arma il pulsante, per `armDelayMs` i clic sono
 * ignorati (un doppio clic involontario non conferma), poi c'è una finestra di `timeoutMs`
 * per confermare; scaduta, il pulsante si disarma da solo. In `ready` la finestra si può
 * mettere in pausa (puntatore o focus sul bottone, WCAG 2.2.1) e riprende dal residuo.
 * Logica pura, senza React.
 */
export type ArmState = 'idle' | 'arming' | 'ready';

export const ARM_DELAY_MS = 600;
export const ARM_TIMEOUT_MS = 5000;

export interface ConfirmArmingOptions {
  armDelayMs: number;
  timeoutMs: number;
  onChange: (s: ArmState) => void;
  onConfirm: () => void;
  setTimer?: typeof setTimeout;
  clearTimer?: typeof clearTimeout;
  now?: () => number;
}

export interface ConfirmArming {
  click(): void;
  cancel(): void;
  /** In `ready` ferma la scadenza; negli altri stati non fa nulla. */
  pause(): void;
  /** Riprende la scadenza dal tempo residuo; senza pausa in corso non fa nulla. */
  resume(): void;
  dispose(): void;
  readonly state: ArmState;
}

export function createConfirmArming(opts: ConfirmArmingOptions): ConfirmArming {
  // Wrapper: setTimeout/clearTimeout globali richiedono `this` corretto se passati nudi.
  const setT = opts.setTimer ?? ((h: () => void, ms?: number) => setTimeout(h, ms)) as typeof setTimeout;
  const clearT = opts.clearTimer ?? ((id?: Parameters<typeof clearTimeout>[0]) => clearTimeout(id)) as typeof clearTimeout;
  const now = opts.now ?? (() => Date.now());
  let state: ArmState = 'idle';
  let timer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;
  // Finestra di conferma: scadenza assoluta mentre scorre, residuo mentre è in pausa
  let deadline = 0;
  let remaining: number | null = null;

  const stopTimer = () => {
    if (timer !== undefined) clearT(timer);
    timer = undefined;
    remaining = null;
  };
  const startWindow = (ms: number) => {
    deadline = now() + ms;
    timer = setT(() => {
      timer = undefined;
      set('idle');
    }, ms);
  };
  const set = (s: ArmState) => {
    if (disposed || state === s) return;
    state = s;
    opts.onChange(s);
  };

  return {
    click() {
      if (disposed) return;
      if (state === 'idle') {
        set('arming');
        timer = setT(() => {
          timer = undefined;
          // Finestra avviata prima di notificare: chi riceve 'ready' può già metterla in pausa
          startWindow(opts.timeoutMs);
          set('ready');
        }, opts.armDelayMs);
      } else if (state === 'ready') {
        stopTimer();
        set('idle');
        opts.onConfirm();
      }
      // 'arming': clic ignorato (pausa anti doppio clic)
    },
    cancel() {
      stopTimer();
      set('idle');
    },
    pause() {
      if (disposed || state !== 'ready' || remaining !== null) return;
      const left = Math.max(0, deadline - now());
      if (timer !== undefined) clearT(timer);
      timer = undefined;
      remaining = left;
    },
    resume() {
      if (disposed || state !== 'ready' || remaining === null) return;
      const left = remaining;
      remaining = null;
      startWindow(left);
    },
    dispose() {
      stopTimer();
      disposed = true;
    },
    get state() {
      return state;
    },
  };
}

export interface HitRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Il punto (x, y) cade nel rettangolo, bordi compresi. */
export function isInsideRect(x: number, y: number, rect: HitRect): boolean {
  return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
}

/**
 * Da armato la scritta di conferma è più larga del bottone e copre i vicini: un clic
 * del puntatore fuori dal rettangolo del bottone (misura a riposo, bloccata da armato)
 * è un clic "di passaggio" e annulla invece di confermare. Invio/Spazio (detail 0,
 * coordinate non significative) confermano sempre.
 */
export function isStrayClick(
  e: { detail: number; clientX: number; clientY: number },
  rect: HitRect | null,
): boolean {
  if (e.detail === 0 || !rect) return false;
  return !isInsideRect(e.clientX, e.clientY, rect);
}

/**
 * Spostamento orizzontale (px) della scritta di conferma [left, right] per stare dentro
 * [minX, maxX] (finestra o contenitore che taglia). Se è più larga dei limiti si allinea al
 * bordo sinistro: l'inizio della domanda resta leggibile, mai spinta fuori dall'altro lato.
 */
export function labelShift(left: number, right: number, minX: number, maxX: number): number {
  if (right - left > maxX - minX) return minX - left;
  if (left < minX) return minX - left;
  if (right > maxX) return maxX - right;
  return 0;
}
