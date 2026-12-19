import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createConfirmArming, ARM_DELAY_MS, ARM_TIMEOUT_MS, type ArmState } from '../src/confirm-arming';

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
});
