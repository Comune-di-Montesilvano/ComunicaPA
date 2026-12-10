import { describe, it, expect } from 'vitest';
import { isRemoteSignActive, remoteSignDoneText, remoteSignPercent, remoteSignProgressText } from '../src/components/signature/remoteSignStatus';
import type { RemoteSignStatus } from '../src/components/signature/types';

const base: RemoteSignStatus = {
  status: 'processing', totalFiles: 40, signedCount: 12, failedCount: 0,
  errorKind: null, errorMessage: null, signerCn: null,
};

describe('isRemoteSignActive', () => {
  it('attivo solo in coda o in elaborazione', () => {
    expect(isRemoteSignActive(null)).toBe(false);
    expect(isRemoteSignActive({ ...base, status: 'queued' })).toBe(true);
    expect(isRemoteSignActive(base)).toBe(true);
    expect(isRemoteSignActive({ ...base, status: 'done' })).toBe(false);
    expect(isRemoteSignActive({ ...base, status: 'failed' })).toBe(false);
  });
});

describe('remoteSignPercent', () => {
  it('conta firmati e scartati sul totale', () => {
    expect(remoteSignPercent(base)).toBe(30);
    expect(remoteSignPercent({ ...base, signedCount: 30, failedCount: 10 })).toBe(100);
  });
  it('0 finché il totale non è noto, mai oltre 100', () => {
    expect(remoteSignPercent({ ...base, totalFiles: 0 })).toBe(0);
    expect(remoteSignPercent({ ...base, totalFiles: 10, signedCount: 12 })).toBe(100);
  });
});

describe('testi', () => {
  it('avanzamento: in preparazione finché il totale non è noto', () => {
    expect(remoteSignProgressText({ ...base, status: 'queued', totalFiles: 0, signedCount: 0 })).toBe('Firma con Aruba in preparazione…');
    expect(remoteSignProgressText(base)).toBe('Firma con Aruba in corso: 12 di 40 file firmati');
  });
  it('esito con scartati e firmatario', () => {
    expect(remoteSignDoneText({ ...base, status: 'done', signedCount: 38, failedCount: 2, signerCn: 'ROSSI MARIO' }))
      .toBe('Firma con Aruba conclusa: firmati 38 file, 2 non firmati — firmatario ROSSI MARIO. La verifica della firma è ripartita da sola.');
  });
});
