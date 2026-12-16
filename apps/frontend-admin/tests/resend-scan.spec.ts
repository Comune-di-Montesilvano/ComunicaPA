import { describe, it, expect } from 'vitest';
import {
  RESEND_OUTCOME_META,
  RESEND_OUTCOMES,
  buildResendFilters,
  formatResendAddress,
  isResendDecisionAllowed,
  resendDecisionsEditable,
  resendItemsVisible,
} from '../src/resend-scan';

describe('buildResendFilters', () => {
  it('omette i campi vuoti e fa il trim della ricerca', () => {
    expect(
      buildResendFilters({ search: '  rossi ', status: '', deliveryStatus: 'NonConsegnato', postalDeliveryStatus: '', tags: [], hasDownload: '', downloadChannels: '' }),
    ).toEqual({ search: 'rossi', deliveryStatus: 'NonConsegnato' });
  });

  it('tiene i tag non vuoti', () => {
    expect(
      buildResendFilters({ search: '', status: 'failed', deliveryStatus: '', postalDeliveryStatus: 'X', tags: ['posteChecked', ''], hasDownload: 'no', downloadChannels: 'PEC' }),
    ).toEqual({ status: 'failed', postalDeliveryStatus: 'X', tags: ['posteChecked'], hasDownload: 'no', downloadChannels: 'PEC' });
  });
});

describe('RESEND_OUTCOME_META', () => {
  it('copre tutti gli 8 esiti con etichetta', () => {
    expect(RESEND_OUTCOMES).toHaveLength(8);
    for (const o of RESEND_OUTCOMES) expect(RESEND_OUTCOME_META[o].label.length, o).toBeGreaterThan(0);
    expect(RESEND_OUTCOME_META.missing_document.label).toBe('Documento mancante');
    expect(RESEND_OUTCOME_META.changed.label).toBe('Indirizzo cambiato');
  });
});

describe('isResendDecisionAllowed', () => {
  it('stesse regole del backend', () => {
    expect(isResendDecisionAllowed('missing_document', 'old')).toBe(false);
    expect(isResendDecisionAllowed('missing_document', 'exclude')).toBe(true);
    expect(isResendDecisionAllowed('not_found', 'new')).toBe(false);
    expect(isResendDecisionAllowed('changed', 'new')).toBe(true);
    expect(isResendDecisionAllowed(null, 'old')).toBe(false);
  });
});

describe('formatResendAddress', () => {
  it('una riga leggibile, estero con stato', () => {
    expect(formatResendAddress({ address: 'VIA ROMA 1', zip: '65015', municipality: 'MONTESILVANO', province: 'PE', country: '' })).toBe('VIA ROMA 1, 65015 MONTESILVANO (PE)');
    expect(formatResendAddress({ address: 'RUE X 5', zip: '1000', municipality: 'BRUXELLES', province: '', country: 'BELGIO', presso: 'BIANCHI' })).toBe('c/o BIANCHI, RUE X 5, 1000 BRUXELLES, BELGIO');
    expect(formatResendAddress(null)).toBe('');
  });
});

describe('righe della verifica per stato', () => {
  it('visibili a verifica conclusa, annullata o fallita; mai mentre è in corso', () => {
    expect(resendItemsVisible('done')).toBe(true);
    expect(resendItemsVisible('cancelled')).toBe(true);
    expect(resendItemsVisible('failed')).toBe(true);
    expect(resendItemsVisible('processing')).toBe(false);
  });

  it('scelte modificabili solo a verifica conclusa', () => {
    expect(resendDecisionsEditable('done')).toBe(true);
    expect(resendDecisionsEditable('cancelled')).toBe(false);
    expect(resendDecisionsEditable('failed')).toBe(false);
  });
});
