import { campaignSignatureState } from './campaign-signature-state.util.js';

const done = { status: 'done', totalRows: 10, invalidCount: 0, unchecked: false };

describe('campaignSignatureState', () => {
  it('firma remota in corso → awaiting, qualunque sia la verifica', () => {
    expect(campaignSignatureState({ remoteSignActive: true, latestJob: done })).toBe('awaiting');
    expect(campaignSignatureState({ remoteSignActive: true, latestJob: null })).toBe('awaiting');
  });

  it('verifica conclusa con allegati non firmati → awaiting', () => {
    expect(campaignSignatureState({ remoteSignActive: false, latestJob: { ...done, invalidCount: 3 } })).toBe('awaiting');
  });

  it('verifica conclusa, tutti firmati → signed', () => {
    expect(campaignSignatureState({ remoteSignActive: false, latestJob: done })).toBe('signed');
  });

  it('verifica assente, in corso, fallita, vuota o superata da un sync → null (Bozza)', () => {
    expect(campaignSignatureState({ remoteSignActive: false, latestJob: null })).toBeNull();
    expect(campaignSignatureState({ remoteSignActive: false, latestJob: { ...done, status: 'processing' } })).toBeNull();
    expect(campaignSignatureState({ remoteSignActive: false, latestJob: { ...done, status: 'failed' } })).toBeNull();
    expect(campaignSignatureState({ remoteSignActive: false, latestJob: { ...done, totalRows: 0 } })).toBeNull();
    expect(campaignSignatureState({ remoteSignActive: false, latestJob: { ...done, unchecked: true } })).toBeNull();
  });
});
