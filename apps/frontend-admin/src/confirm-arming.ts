/**
 * Conferma a due clic con pausa: il 1° clic arma il pulsante, per `armDelayMs` i clic sono
 * ignorati (un doppio clic involontario non conferma), poi c'è una finestra di `timeoutMs`
 * per confermare; scaduta, il pulsante si disarma da solo. Logica pura, senza React.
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
}

export interface ConfirmArming {
  click(): void;
  cancel(): void;
  dispose(): void;
  readonly state: ArmState;
}

export function createConfirmArming(opts: ConfirmArmingOptions): ConfirmArming {
  // Wrapper: setTimeout/clearTimeout globali richiedono `this` corretto se passati nudi.
  const setT = opts.setTimer ?? ((h: () => void, ms?: number) => setTimeout(h, ms)) as typeof setTimeout;
  const clearT = opts.clearTimer ?? ((id?: Parameters<typeof clearTimeout>[0]) => clearTimeout(id)) as typeof clearTimeout;
  let state: ArmState = 'idle';
  let timer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;

  const stopTimer = () => {
    if (timer !== undefined) clearT(timer);
    timer = undefined;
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
          set('ready');
          timer = setT(() => set('idle'), opts.timeoutMs);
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
    dispose() {
      stopTimer();
      disposed = true;
    },
    get state() {
      return state;
    },
  };
}
