import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createConfirmArming, ARM_DELAY_MS, ARM_TIMEOUT_MS, isInsideRect, isStrayClick, labelShift, type ArmState } from '../src/confirm-arming';

describe('createConfirmArming', () => {
  let states: ArmState[];
  let onConfirm: ReturnType<typeof vi.fn<() => void>>;

  beforeEach(() => {
    vi.useFakeTimers();
    states = [];
    onConfirm = vi.fn<() => void>();
  });
  afterEach(() => vi.useRealTimers());

  const make = () =>
    createConfirmArming({
      armDelayMs: ARM_DELAY_MS,
      timeoutMs: ARM_TIMEOUT_MS,
      onChange: (s) => states.push(s),
      onConfirm,
    });

  it('costanti: 600 ms di pausa, 5 s di finestra', () => {
    expect(ARM_DELAY_MS).toBe(600);
    expect(ARM_TIMEOUT_MS).toBe(5000);
  });

  it('click -> arming; un secondo clic dopo 100 ms resta arming e non conferma', () => {
    const a = make();
    a.click();
    expect(a.state).toBe('arming');
    vi.advanceTimersByTime(100);
    a.click();
    expect(a.state).toBe('arming');
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('dopo 600 ms -> ready; il clic conferma una volta e torna idle', () => {
    const a = make();
    a.click();
    vi.advanceTimersByTime(ARM_DELAY_MS);
    expect(a.state).toBe('ready');
    a.click();
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(a.state).toBe('idle');
    vi.advanceTimersByTime(10_000);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('ready senza clic per 5 s -> idle, mai confermato', () => {
    const a = make();
    a.click();
    vi.advanceTimersByTime(ARM_DELAY_MS);
    vi.advanceTimersByTime(ARM_TIMEOUT_MS);
    expect(a.state).toBe('idle');
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('cancel() da arming e da ready -> idle', () => {
    const a = make();
    a.click();
    a.cancel();
    expect(a.state).toBe('idle');
    a.click();
    vi.advanceTimersByTime(ARM_DELAY_MS);
    expect(a.state).toBe('ready');
    a.cancel();
    expect(a.state).toBe('idle');
    vi.advanceTimersByTime(10_000);
    expect(onConfirm).not.toHaveBeenCalled();
    expect(a.state).toBe('idle');
  });

  it('dispose() durante arming: nessun onChange né onConfirm dopo', () => {
    const a = make();
    a.click();
    const calls = states.length;
    a.dispose();
    vi.advanceTimersByTime(10_000);
    expect(states.length).toBe(calls);
    expect(onConfirm).not.toHaveBeenCalled();
    a.click();
    expect(states.length).toBe(calls);
  });

  it('doppio clic involontario (50 ms) da idle -> arming, senza conferma', () => {
    const a = make();
    a.click();
    vi.advanceTimersByTime(50);
    a.click();
    expect(a.state).toBe('arming');
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('notifica gli stati nell ordine arming, ready, idle', () => {
    const a = make();
    a.click();
    vi.advanceTimersByTime(ARM_DELAY_MS);
    a.click();
    expect(states).toEqual(['arming', 'ready', 'idle']);
  });

  it('pause in ready ferma la scadenza, resume riprende dal residuo', () => {
    const a = make();
    a.click();
    vi.advanceTimersByTime(ARM_DELAY_MS);
    vi.advanceTimersByTime(2000);
    a.pause();
    vi.advanceTimersByTime(10_000);
    expect(a.state).toBe('ready');
    a.resume();
    vi.advanceTimersByTime(2999);
    expect(a.state).toBe('ready');
    vi.advanceTimersByTime(1);
    expect(a.state).toBe('idle');
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('pause/resume ripetuti non accumulano né azzerano il conto', () => {
    const a = make();
    a.click();
    vi.advanceTimersByTime(ARM_DELAY_MS);
    for (let i = 0; i < 4; i++) {
      vi.advanceTimersByTime(1000);
      a.pause();
      a.pause();
      vi.advanceTimersByTime(3000);
      a.resume();
      a.resume();
    }
    // 4000 ms consumati, ne resta 1000
    vi.advanceTimersByTime(999);
    expect(a.state).toBe('ready');
    vi.advanceTimersByTime(1);
    expect(a.state).toBe('idle');
  });

  it('pause/resume fuori da ready: nessun effetto', () => {
    const a = make();
    a.pause();
    a.resume();
    expect(a.state).toBe('idle');
    a.click();
    a.pause();
    vi.advanceTimersByTime(ARM_DELAY_MS);
    expect(a.state).toBe('ready');
    a.resume();
    vi.advanceTimersByTime(ARM_TIMEOUT_MS);
    expect(a.state).toBe('idle');
  });

  it('in pausa il clic conferma ancora; cancel da pausa -> idle', () => {
    const a = make();
    a.click();
    vi.advanceTimersByTime(ARM_DELAY_MS);
    a.pause();
    a.cancel();
    expect(a.state).toBe('idle');
    a.resume();
    vi.advanceTimersByTime(10_000);
    expect(states.filter((x) => x === 'idle')).toHaveLength(1);
    a.click();
    vi.advanceTimersByTime(ARM_DELAY_MS);
    a.pause();
    a.click();
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});

describe('clic sulla parte della scritta di conferma che esce dal bottone', () => {
  const rect = { left: 100, top: 50, right: 180, bottom: 82 };

  it('isInsideRect: dentro, sui bordi e fuori', () => {
    expect(isInsideRect(140, 60, rect)).toBe(true);
    expect(isInsideRect(100, 50, rect)).toBe(true);
    expect(isInsideRect(180, 82, rect)).toBe(true);
    expect(isInsideRect(99, 60, rect)).toBe(false);
    expect(isInsideRect(181, 60, rect)).toBe(false);
    expect(isInsideRect(140, 49, rect)).toBe(false);
    expect(isInsideRect(140, 83, rect)).toBe(false);
  });

  it('isStrayClick: clic del puntatore fuori dal bottone = annulla', () => {
    expect(isStrayClick({ detail: 1, clientX: 60, clientY: 60 }, rect)).toBe(true);
    expect(isStrayClick({ detail: 1, clientX: 220, clientY: 60 }, rect)).toBe(true);
  });

  it('isStrayClick: clic del puntatore dentro il bottone = conferma', () => {
    expect(isStrayClick({ detail: 1, clientX: 140, clientY: 60 }, rect)).toBe(false);
    expect(isStrayClick({ detail: 2, clientX: 101, clientY: 81 }, rect)).toBe(false);
  });

  it('isStrayClick: Invio/Spazio (detail 0, coordinate 0) confermano sempre', () => {
    expect(isStrayClick({ detail: 0, clientX: 0, clientY: 0 }, rect)).toBe(false);
    expect(isStrayClick({ detail: 0, clientX: 500, clientY: 500 }, rect)).toBe(false);
  });

  it('isStrayClick: senza misura del bottone non annulla', () => {
    expect(isStrayClick({ detail: 1, clientX: 0, clientY: 0 }, null)).toBe(false);
  });
});

describe('labelShift: scritta di conferma dentro il contenitore che la taglia', () => {
  it('già dentro: nessuno spostamento', () => {
    expect(labelShift(50, 150, 0, 300)).toBe(0);
  });

  it('esce a sinistra o a destra: rientra dal lato che esce', () => {
    expect(labelShift(-20, 80, 0, 300)).toBe(20);
    expect(labelShift(250, 350, 0, 300)).toBe(-50);
  });

  it('più larga del contenitore: allineata al bordo sinistro, mai spinta fuori a sinistra', () => {
    expect(labelShift(100, 500, 0, 300)).toBe(-100);
    expect(labelShift(-50, 350, 0, 300)).toBe(50);
  });
});
