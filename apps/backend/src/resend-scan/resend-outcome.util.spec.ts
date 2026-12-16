import { describe, expect, it } from 'vitest';
import { classifyOutcome, defaultDecision, isDecisionAllowed, isDeceasedFromInfo, type ResendOutcome } from './resend-outcome.util.js';
import type { ResendAddress } from './resend-address.util.js';

const a: ResendAddress = { address: 'VIA ROMA 10', zip: '65015', municipality: 'MONTESILVANO', province: 'PE', country: '' };
const b: ResendAddress = { ...a, address: 'VIA FIRENZE 2' };

describe('isDeceasedFromInfo', () => {
  it('N → deceduto, S o assente → no', () => {
    expect(isDeceasedFromInfo([{ chiave: 'Verifica esistenza in vita', valore: 'N' }])).toBe(true);
    expect(isDeceasedFromInfo([{ chiave: 'Verifica esistenza in vita', valore: 'S' }])).toBe(false);
    expect(isDeceasedFromInfo(undefined)).toBe(false);
  });
});

describe('classifyOutcome', () => {
  it('precedenze', () => {
    expect(classifyOutcome({ found: false, oldAddress: a, newAddress: null })).toBe('not_found');
    expect(classifyOutcome({ found: true, deceased: true, oldAddress: a, newAddress: b })).toBe('deceased');
    expect(classifyOutcome({ found: true, ceased: true, oldAddress: a, newAddress: b })).toBe('ceased');
    expect(classifyOutcome({ found: true, oldAddress: a, newAddress: null })).toBe('not_found');
    expect(classifyOutcome({ found: true, oldAddress: null, newAddress: b })).toBe('changed');
    expect(classifyOutcome({ found: true, oldAddress: a, newAddress: { ...a, address: 'V. ROMA, 10' } })).toBe('same');
    expect(classifyOutcome({ found: true, oldAddress: a, newAddress: b })).toBe('changed');
  });
});

describe('defaultDecision', () => {
  it('per ciascun esito', () => {
    const expected: Record<ResendOutcome, string> = {
      changed: 'new', same: 'old', not_found: 'old', not_checked: 'old', error: 'old',
      deceased: 'exclude', ceased: 'exclude', missing_document: 'exclude',
    };
    for (const [o, d] of Object.entries(expected)) expect(defaultDecision(o as ResendOutcome), o).toBe(d);
  });
});

describe('isDecisionAllowed', () => {
  it('missing_document solo exclude, new solo con nuovo indirizzo', () => {
    expect(isDecisionAllowed('missing_document', 'old')).toBe(false);
    expect(isDecisionAllowed('missing_document', 'exclude')).toBe(true);
    expect(isDecisionAllowed('not_found', 'new')).toBe(false);
    expect(isDecisionAllowed('error', 'new')).toBe(false);
    expect(isDecisionAllowed('not_checked', 'new')).toBe(false);
    expect(isDecisionAllowed('changed', 'new')).toBe(true);
    expect(isDecisionAllowed('same', 'new')).toBe(true);
    expect(isDecisionAllowed('deceased', 'old')).toBe(true);
  });
});
