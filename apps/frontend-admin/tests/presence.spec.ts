import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPresence, type Presence } from '../src/presence';

describe('createPresence', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  it('chiusura: closing subito, closed dopo exitMs', () => {
    const seen: Presence[] = [];
    const p = createPresence({ exitMs: 220, initial: true, onChange: (s) => seen.push(s) });
    expect(p.state).toBe('open');
    p.setOpen(false);
    expect(p.state).toBe('closing');
    vi.advanceTimersByTime(219);
    expect(p.state).toBe('closing');
    vi.advanceTimersByTime(1);
    expect(p.state).toBe('closed');
    expect(seen).toEqual(['closing', 'closed']);
  });

  it('apertura da chiusa: open subito', () => {
    const seen: Presence[] = [];
    const p = createPresence({ exitMs: 220, onChange: (s) => seen.push(s) });
    expect(p.state).toBe('closed');
    p.setOpen(true);
    expect(p.state).toBe('open');
    expect(seen).toEqual(['open']);
  });

  it('riapertura durante closing: torna open e non arriva mai closed', () => {
    const seen: Presence[] = [];
    const p = createPresence({ exitMs: 220, initial: true, onChange: (s) => seen.push(s) });
    p.setOpen(false);
    vi.advanceTimersByTime(100);
    p.setOpen(true);
    expect(p.state).toBe('open');
    vi.advanceTimersByTime(1000);
    expect(p.state).toBe('open');
    expect(seen).toEqual(['closing', 'open']);
  });

  it('setOpen con lo stesso valore non notifica', () => {
    const onChange = vi.fn();
    const p = createPresence({ exitMs: 220, initial: true, onChange });
    p.setOpen(true);
    expect(onChange).not.toHaveBeenCalled();
    p.setOpen(false);
    p.setOpen(false);
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('dispose cancella il timer di smontaggio', () => {
    const onChange = vi.fn();
    const p = createPresence({ exitMs: 220, initial: true, onChange });
    p.setOpen(false);
    onChange.mockClear();
    p.dispose();
    vi.advanceTimersByTime(1000);
    expect(onChange).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('timer iniettabili', () => {
    const timers: Array<() => void> = [];
    const clearTimer = vi.fn();
    const p = createPresence({
      exitMs: 120, initial: true, onChange: () => {},
      setTimer: (fn) => { timers.push(fn); return timers.length; },
      clearTimer,
    });
    p.setOpen(false);
    expect(timers).toHaveLength(1);
    p.setOpen(true);
    expect(clearTimer).toHaveBeenCalledWith(1);
  });
});
