import type { RemoteSignStatus } from './types';

export function isRemoteSignActive(s: RemoteSignStatus | null): boolean {
  return s !== null && (s.status === 'queued' || s.status === 'processing');
}

/** Percentuale 0-100 dei file già elaborati (firmati o scartati); 0 finché il totale non è noto. */
export function remoteSignPercent(s: RemoteSignStatus): number {
  if (!s.totalFiles) return 0;
  const done = s.signedCount + s.failedCount;
  return Math.min(100, Math.max(0, Math.round((done / s.totalFiles) * 100)));
}

export function remoteSignProgressText(s: RemoteSignStatus): string {
  if (s.status === 'queued' || !s.totalFiles) return 'Firma con Aruba in preparazione…';
  return `Firma con Aruba in corso: ${s.signedCount} di ${s.totalFiles} file firmati`;
}

export function remoteSignDoneText(s: RemoteSignStatus): string {
  const failed = s.failedCount > 0 ? `, ${s.failedCount} non firmati` : '';
  const signer = s.signerCn ? ` — firmatario ${s.signerCn}` : '';
  return `Firma con Aruba conclusa: firmati ${s.signedCount} file${failed}${signer}. La verifica della firma è ripartita da sola.`;
}
