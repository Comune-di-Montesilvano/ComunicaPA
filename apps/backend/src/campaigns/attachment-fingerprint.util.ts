import { createHash } from 'crypto';
import { createReadStream } from 'fs';

/** Finestra in cui lo stesso documento allo stesso destinatario è un doppio invio. */
export const DUPLICATE_ATTACHMENT_WINDOW_DAYS = 30;

/** sha256 hex del file, in streaming (PDF anche grossi, mai tutto in memoria). */
export function hashFile(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    createReadStream(path)
      .on('error', reject)
      .on('data', (chunk) => hash.update(chunk))
      .on('end', () => resolve(hash.digest('hex')));
  });
}

/**
 * Impronta dell'insieme di allegati di un destinatario: sha256 degli hash dei
 * singoli file, ordinati e senza ripetizioni (ordine/nome file irrilevanti).
 * Nessun allegato → null (niente da confrontare). Un allegato comune a più
 * campagne (es. informativa) da solo non basta a fare un doppio invio: conta
 * l'insieme completo.
 */
export function attachmentFingerprint(fileHashes: string[]): string | null {
  const unique = [...new Set(fileHashes)].sort();
  if (unique.length === 0) return null;
  return createHash('sha256').update(unique.join('\n')).digest('hex');
}

export interface FingerprintedRecipient {
  codiceFiscale: string;
  fingerprint: string | null;
}

export interface PreviousSend extends FingerprintedRecipient {
  campaignId: string;
  campaignName: string;
  createdAt: Date;
}

export interface DuplicateSend {
  codiceFiscale: string;
  campaignId: string;
  campaignName: string;
  createdAt: Date;
}

/** Destinatari del lancio con stesso CF/P.IVA e stessa impronta di un invio precedente. */
export function findDuplicateSends(current: FingerprintedRecipient[], previous: PreviousSend[]): DuplicateSend[] {
  const byKey = new Map<string, PreviousSend>();
  for (const p of previous) {
    if (!p.fingerprint) continue;
    const key = `${p.codiceFiscale.trim().toUpperCase()}|${p.fingerprint}`;
    const known = byKey.get(key);
    if (!known || p.createdAt > known.createdAt) byKey.set(key, p);
  }
  const out: DuplicateSend[] = [];
  const seen = new Set<string>();
  for (const c of current) {
    if (!c.fingerprint) continue;
    const key = `${c.codiceFiscale.trim().toUpperCase()}|${c.fingerprint}`;
    const hit = byKey.get(key);
    if (!hit || seen.has(key)) continue;
    seen.add(key);
    out.push({ codiceFiscale: c.codiceFiscale.trim().toUpperCase(), campaignId: hit.campaignId, campaignName: hit.campaignName, createdAt: hit.createdAt });
  }
  return out;
}

const MAX_LISTED = 5;

export function duplicateSendsMessage(duplicates: DuplicateSend[]): string {
  const fmt = (d: Date) => d.toLocaleDateString('it-IT', { timeZone: 'Europe/Rome' });
  const lines = duplicates
    .slice(0, MAX_LISTED)
    .map((d) => `- ${d.codiceFiscale}: già inviato con «${d.campaignName}» il ${fmt(d.createdAt)}`);
  const more = duplicates.length > MAX_LISTED ? `\n- … e altri ${duplicates.length - MAX_LISTED}` : '';
  const n = duplicates.length;
  return `Invio bloccato: ${n === 1 ? '1 destinatario ha' : `${n} destinatari hanno`} già ricevuto lo stesso documento negli ultimi ${DUPLICATE_ATTACHMENT_WINDOW_DAYS} giorni.\n${lines.join('\n')}${more}\nRimuovi ${n === 1 ? 'il destinatario' : 'questi destinatari'} o allega un documento diverso.`;
}
