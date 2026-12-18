import { describe, it, expect } from 'vitest';
import { makeEpoch } from '../src/app-context';

describe('makeEpoch', () => {
  it('stale() è false finché l\'epoca non cambia', () => {
    const ref = { current: 3 };
    const { captureEpoch } = makeEpoch(ref);
    const stale = captureEpoch();
    expect(stale()).toBe(false);
    expect(stale()).toBe(false);
  });

  it('stale() diventa true dopo un incremento dell\'epoca', () => {
    const ref = { current: 0 };
    const { captureEpoch } = makeEpoch(ref);
    const stale = captureEpoch();
    ref.current++;
    expect(stale()).toBe(true);
  });

  it('ogni cattura ricorda la propria epoca', () => {
    const ref = { current: 0 };
    const { captureEpoch } = makeEpoch(ref);
    const first = captureEpoch();
    ref.current++;
    const second = captureEpoch();
    expect(first()).toBe(true);
    expect(second()).toBe(false);
  });
});
